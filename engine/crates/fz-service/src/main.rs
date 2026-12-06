use std::net::SocketAddr;

use anyhow::Result;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use fz_core::{
    DrawOutcome, LatLng, PackType, Rarity, StayInput, battle, can_exchange, draw_pack_with_luck,
    dust_reward, gcj02_to_wgs84, in_fence, speed_kmh, stay_state,
};
use serde::{Deserialize, Serialize};
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;

#[derive(Clone)]
struct App;

#[derive(Debug, Deserialize)]
struct GachaRequest {
    seed_hex: String,
    pack_type: String,
    ur_unlocked: bool,
    /// Apply the shop lucky-charm rarity weight multiplier.
    #[serde(default)]
    luck_boost: bool,
    /// Consecutive S packs drawn without an SSR, supplied by the caller.
    /// When this reaches 9, the 10th pack is guaranteed at least one SSR.
    #[serde(default)]
    ssr_streak: u32,
}

#[derive(Debug, Serialize)]
struct GachaResponse {
    pack_type: String,
    seed: String,
    cards: Vec<String>,
    ssr_streak: u32,
}

#[derive(Debug, Deserialize)]
struct CheckinRequest {
    /// Kept for API traceability; the service validates by fence/stay fields.
    #[allow(dead_code)]
    #[serde(alias = "poiId")]
    poi_id: String,
    /// POI level: S / A / B. Informational; explicit stay/fence fields win.
    #[serde(default)]
    #[allow(dead_code)]
    #[serde(alias = "level")]
    level: Option<String>,
    #[serde(alias = "radiusM")]
    fence_radius_m: f64,
    #[serde(alias = "staySec")]
    stay_sec: u32,
    /// Fence centre in GCJ-02. Optional; falls back to the first sample.
    #[serde(default)]
    fence_center: Option<LatLng>,
    samples: Vec<Sample>,
}

#[derive(Debug, Deserialize)]
struct Sample {
    lat: f64,
    lng: f64,
    #[serde(alias = "accuracyM")]
    accuracy_m: f64,
    /// Client-reported speed, retained for protocol compatibility; the server
    /// recomputes speed from positions/timestamps.
    #[allow(dead_code)]
    #[serde(alias = "speedKmh")]
    speed_kmh: f64,
    #[serde(alias = "tMs")]
    t_ms: i64,
}

#[derive(Debug, Serialize)]
struct CheckinResponse {
    valid: bool,
    reason: String,
    accumulated_sec: u32,
}

#[derive(Debug, Deserialize)]
struct DecomposeRequest {
    rarity: String,
    is_duplicate: bool,
    earned_today: u32,
}

#[derive(Debug, Serialize)]
struct DecomposeResponse {
    dust: u32,
    earned_today: u32,
}

#[derive(Debug, Deserialize)]
struct ExchangeRequest {
    dust: u32,
    #[serde(default)]
    owned_ids: Vec<String>,
    target_id: String,
    #[serde(default)]
    exchanges_this_month: u32,
}

#[derive(Debug, Serialize)]
struct ExchangeResponse {
    ok: bool,
    remaining_dust: u32,
    reason: String,
}

#[derive(Debug, Deserialize)]
struct BattleStakeRequest {
    rarity: String,
}

#[derive(Debug, Deserialize)]
struct BattleRewardRequest {
    stake_rarity: String,
    score_gap: u32,
}

#[derive(Debug, Deserialize)]
struct PosterRequest {
    card_name: String,
    rarity: String,
    poi_name: String,
    date: String,
}

#[tokio::main]
async fn main() -> Result<()> {
    let app = Router::new()
        .route("/healthz", get(health))
        .route("/gacha", post(gacha))
        .route("/checkin/validate", post(checkin_validate))
        .route("/economy/decompose", post(decompose))
        .route("/economy/exchange", post(exchange))
        .route("/battle/config", get(battle_config))
        .route("/battle/stake", post(battle_stake))
        .route("/battle/reward", post(battle_reward))
        .route("/share/poster", post(poster))
        .layer(CorsLayer::very_permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(App);

    let addr: SocketAddr = std::env::var("FZ_ENGINE_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8090".to_string())
        .parse()
        .unwrap_or_else(|_| SocketAddr::from(([127, 0, 0, 1], 8090)));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    println!("fz-engine listening on {}", addr);
    axum::serve(listener, app).await?;
    Ok(())
}

async fn health() -> &'static str {
    "ok"
}

async fn gacha(
    State(_): State<App>,
    Json(req): Json<GachaRequest>,
) -> Result<Json<GachaResponse>, (StatusCode, String)> {
    let pack_type = match req.pack_type.as_str() {
        "S" => PackType::S,
        "A" => PackType::A,
        "B" => PackType::B,
        _ => return Err((StatusCode::BAD_REQUEST, "invalid pack type".into())),
    };

    let seed = match hex_decode(&req.seed_hex) {
        Ok(s) => s,
        Err(e) => return Err((StatusCode::BAD_REQUEST, e.to_string())),
    };

    let mut outcome = draw_pack_with_luck(&seed, pack_type, req.ur_unlocked, req.luck_boost)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    // S pity: 9 consecutive S packs without SSR means this (10th) pack has one.
    let mut streak = req.ssr_streak;
    if pack_type == PackType::S {
        streak = apply_pity(&mut outcome, streak);
    }

    Ok(Json(GachaResponse {
        pack_type: pack_type.as_str().to_string(),
        seed: outcome.seed,
        cards: outcome
            .cards
            .iter()
            .map(|r| r.as_str().to_string())
            .collect(),
        ssr_streak: streak,
    }))
}

/// Enforce the 10-pack SSR pity on an already drawn S pack.
/// Returns the updated streak: reset to 0 when an SSR was drawn or forced,
/// otherwise incremented. The caller must pass the streak accumulated before
/// this pack, so a value of 9 marks this pack as the guaranteed one.
fn apply_pity(outcome: &mut DrawOutcome, streak_before: u32) -> u32 {
    if streak_before >= 9 && !outcome.cards.contains(&Rarity::Ssr) {
        // Force the lowest card up to SSR.
        let upgrade = [Rarity::N, Rarity::Sr];
        for rarity in upgrade {
            if let Some(pos) = outcome.cards.iter().position(|r| *r == rarity) {
                outcome.cards[pos] = Rarity::Ssr;
                break;
            }
        }
    }
    if outcome.cards.contains(&Rarity::Ssr) {
        0
    } else {
        streak_before + 1
    }
}

async fn battle_config() -> Json<fz_core::battle::BattleConfig> {
    Json(battle::config())
}

async fn battle_stake(
    Json(req): Json<BattleStakeRequest>,
) -> Result<Json<fz_core::battle::StakeRule>, (StatusCode, String)> {
    battle::stake_rule(&req.rarity).map(Json).map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            format!("invalid battle stake: {e}"),
        )
    })
}

async fn battle_reward(
    Json(req): Json<BattleRewardRequest>,
) -> Result<Json<fz_core::battle::BattleReward>, (StatusCode, String)> {
    battle::reward_for(&req.stake_rarity, req.score_gap)
        .map(Json)
        .map_err(|e| {
            (
                StatusCode::BAD_REQUEST,
                format!("invalid battle reward: {e}"),
            )
        })
}

async fn checkin_validate(
    State(_): State<App>,
    Json(req): Json<CheckinRequest>,
) -> Result<Json<CheckinResponse>, (StatusCode, String)> {
    if req.samples.is_empty() {
        return Err((StatusCode::BAD_REQUEST, "samples must not be empty".into()));
    }

    // Samples arrive in GCJ-02 (Amap / Chinese GPS); fence_center is also GCJ-02.
    // Convert both to WGS-84 before comparing so the fence test is consistent.
    let center = req
        .fence_center
        .map(|c| {
            let (lat, lng) = gcj02_to_wgs84(c.lat, c.lng);
            LatLng { lat, lng }
        })
        .unwrap_or_else(|| {
            let first = &req.samples[0];
            let (lat, lng) = gcj02_to_wgs84(first.lat, first.lng);
            LatLng { lat, lng }
        });

    let mut samples = req.samples;
    samples.sort_by_key(|s| s.t_ms);

    let mut accumulated: u32 = 0;
    let mut last_t: Option<i64> = None;
    let mut last_pos: Option<LatLng> = None;
    let mut low_accuracy = false;
    let mut overspeed = false;

    for sample in &samples {
        let (wlat, wlng) = gcj02_to_wgs84(sample.lat, sample.lng);
        let pos = LatLng {
            lat: wlat,
            lng: wlng,
        };

        // Accuracy > 65m does not count toward stay time.
        if sample.accuracy_m > 65.0 {
            low_accuracy = true;
            continue;
        }

        let inside = in_fence(pos, center, req.fence_radius_m);

        // Speed between consecutive valid samples; the first sample has none.
        let gap_sec = last_t
            .map(|t| (sample.t_ms - t) as f64 / 1000.0)
            .unwrap_or(0.0);
        let speed = match last_pos {
            Some(prev) => speed_kmh(prev, pos, gap_sec),
            None => 0.0,
        };
        if speed > 15.0 {
            overspeed = true;
        }

        // stay_state treats timestamps as seconds; convert ms -> s.
        let now_sec = sample.t_ms / 1000;
        let last_sec = last_t.map(|t| t / 1000);
        let update = stay_state(StayInput {
            required_sec: req.stay_sec,
            accumulated_sec: accumulated,
            in_fence: inside,
            accuracy_m: sample.accuracy_m,
            speed_kmh: speed,
            seconds_since_last_sample: gap_sec,
            last_sample_at: last_sec,
            now: now_sec,
            resume_window_sec: 300,
        });
        accumulated = update.accumulated_sec;

        last_t = Some(sample.t_ms);
        last_pos = Some(pos);
    }

    let valid = accumulated >= req.stay_sec;
    let mut reason = if !valid {
        "insufficient stay time".to_string()
    } else {
        // Stay-time achieved; the flags are informational only.
        "ok".to_string()
    };
    if low_accuracy {
        reason = format!("low_accuracy;{}", reason);
    }
    if overspeed {
        reason = format!("overspeed;{}", reason);
    }

    Ok(Json(CheckinResponse {
        valid,
        reason,
        accumulated_sec: accumulated,
    }))
}

async fn decompose(
    State(_): State<App>,
    Json(req): Json<DecomposeRequest>,
) -> Result<Json<DecomposeResponse>, (StatusCode, String)> {
    let rarity = parse_rarity(&req.rarity)
        .ok_or_else(|| (StatusCode::BAD_REQUEST, "invalid rarity".into()))?;
    let dust = dust_reward(rarity, req.is_duplicate, req.earned_today)
        .map_err(|e| (StatusCode::UNPROCESSABLE_ENTITY, e.to_string()))?;
    Ok(Json(DecomposeResponse {
        dust,
        earned_today: req.earned_today + dust,
    }))
}

async fn exchange(
    State(_): State<App>,
    Json(req): Json<ExchangeRequest>,
) -> Result<Json<ExchangeResponse>, (StatusCode, String)> {
    match can_exchange(
        req.dust,
        &req.owned_ids,
        &req.target_id,
        req.exchanges_this_month,
    ) {
        Ok(()) => Ok(Json(ExchangeResponse {
            ok: true,
            remaining_dust: req.dust - fz_core::EXCHANGE_COST,
            reason: "ok".into(),
        })),
        Err(e) => Ok(Json(ExchangeResponse {
            ok: false,
            remaining_dust: req.dust,
            reason: e.to_string(),
        })),
    }
}

async fn poster(
    State(_): State<App>,
    Json(req): Json<PosterRequest>,
) -> Result<Response, (StatusCode, String)> {
    let rarity = parse_rarity(&req.rarity)
        .map(|r| r.as_str().to_string())
        .unwrap_or_else(|| req.rarity.clone());
    let svg = render_poster(&req.card_name, &rarity, &req.poi_name, &req.date);
    Ok((
        StatusCode::OK,
        [(
            axum::http::HeaderName::from_static("content-type"),
            axum::http::HeaderValue::from_static("image/svg+xml"),
        )],
        svg,
    )
        .into_response())
}

fn render_poster(card_name: &str, rarity: &str, poi_name: &str, date: &str) -> String {
    let (accent, badge) = rarity_style(rarity);
    let mut svg = String::new();
    svg.push_str("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"420\" height=\"640\" viewBox=\"0 0 420 640\">\n");
    svg.push_str("  <rect width=\"420\" height=\"640\" rx=\"24\" fill=\"#F6F6F7\"/>\n");
    svg.push_str("  <rect x=\"24\" y=\"24\" width=\"372\" height=\"592\" rx=\"16\" fill=\"#FFFFFF\" stroke=\"#E5E5EA\"/>\n");
    svg.push_str(&format!(
        "  <rect x=\"24\" y=\"24\" width=\"372\" height=\"8\" rx=\"4\" fill=\"{}\"/>\n",
        accent
    ));
    svg.push_str(&format!(
        "  <rect x=\"60\" y=\"96\" width=\"120\" height=\"40\" rx=\"20\" fill=\"{}\"/>\n",
        accent
    ));
    svg.push_str(&format!(
        "  <text x=\"120\" y=\"122\" font-family=\"Noto Sans SC, Microsoft YaHei, sans-serif\" font-size=\"20\" font-weight=\"700\" fill=\"#FFFFFF\" text-anchor=\"middle\">{}</text>\n",
        badge
    ));
    svg.push_str(&format!(
        "  <text x=\"210\" y=\"300\" font-family=\"Noto Sans SC, Microsoft YaHei, sans-serif\" font-size=\"34\" font-weight=\"700\" fill=\"#0A0A0B\" text-anchor=\"middle\">{}</text>\n",
        escape(card_name)
    ));
    svg.push_str(&format!(
        "  <text x=\"210\" y=\"360\" font-family=\"Noto Sans SC, Microsoft YaHei, sans-serif\" font-size=\"22\" fill=\"#6B6B70\" text-anchor=\"middle\">{}</text>\n",
        escape(poi_name)
    ));
    svg.push_str(&format!(
        "  <text x=\"210\" y=\"560\" font-family=\"Noto Sans SC, Microsoft YaHei, sans-serif\" font-size=\"18\" fill=\"#9A9AA0\" text-anchor=\"middle\">{}</text>\n",
        escape(date)
    ));
    svg.push_str("  <text x=\"210\" y=\"592\" font-family=\"Noto Sans SC, Microsoft YaHei, sans-serif\" font-size=\"16\" fill=\"#C7C7CC\" text-anchor=\"middle\">FZ Poket! · 走到榕城处，拆开有福卡</text>\n");
    svg.push_str("</svg>");
    svg
}

fn rarity_style(rarity: &str) -> (&'static str, &'static str) {
    match rarity {
        "SSR" => ("#FFD60A", "SSR"),
        "UR" => ("#FF375F", "UR"),
        "SR" => ("#30D158", "SR"),
        "R" => ("#0A84FF", "R"),
        _ => ("#8E8E93", "N"),
    }
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn parse_rarity(s: &str) -> Option<Rarity> {
    match s {
        "N" => Some(Rarity::N),
        "R" => Some(Rarity::R),
        "SR" => Some(Rarity::Sr),
        "SSR" => Some(Rarity::Ssr),
        "UR" => Some(Rarity::Ur),
        _ => None,
    }
}

fn hex_decode(s: &str) -> Result<[u8; 32], String> {
    let mut out = [0u8; 32];
    if s.len() != 64 {
        return Err("seed must be 64 hex chars".into());
    }
    for i in 0..32 {
        out[i] =
            u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).map_err(|_| "invalid hex".to_string())?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use fz_core::{draw_pack, meters_between};

    fn seed_from_str(s: &str) -> [u8; 32] {
        let mut out = [0u8; 32];
        for (i, b) in s.as_bytes().iter().enumerate() {
            out[i % 32] ^= *b;
        }
        out
    }

    fn hex_of(seed: &[u8; 32]) -> String {
        seed.iter().map(|b| format!("{:02x}", b)).collect()
    }

    #[test]
    fn pity_forces_ssr_on_tenth_pack() {
        // Find a seed that draws no SSR naturally, then verify pity forces one.
        let mut seed = seed_from_str("pity-search");
        let mut outcome = draw_pack(&seed, PackType::S, false).unwrap();
        while outcome.cards.contains(&Rarity::Ssr) {
            seed[0] = seed[0].wrapping_add(1);
            outcome = draw_pack(&seed, PackType::S, false).unwrap();
        }
        // Now outcome has no SSR; apply pity at streak 9.
        let streak = apply_pity(&mut outcome, 9);
        assert!(outcome.cards.contains(&Rarity::Ssr));
        assert_eq!(streak, 0);
    }

    #[test]
    fn pity_resets_streak_when_ssr_drawn() {
        let seed = seed_from_str("pity-with-ssr");
        let mut outcome = draw_pack(&seed, PackType::S, false).unwrap();
        // Find a seed that naturally draws an SSR; if not, force one via pity.
        if !outcome.cards.contains(&Rarity::Ssr) {
            apply_pity(&mut outcome, 9);
        }
        assert!(outcome.cards.contains(&Rarity::Ssr));
        assert_eq!(apply_pity(&mut outcome, 3), 0);
    }

    #[test]
    fn pity_increments_streak_without_ssr() {
        let seed = seed_from_str("pity-plain");
        let mut outcome = draw_pack(&seed, PackType::S, false).unwrap();
        if outcome.cards.contains(&Rarity::Ssr) {
            return;
        }
        assert_eq!(apply_pity(&mut outcome, 4), 5);
    }

    #[tokio::test]
    async fn checkin_valid_when_stay_time_achieved_inside_fence() {
        // fence_center and samples are both GCJ-02; the service converts them
        // consistently to WGS-84 before comparing, so the sample stays inside.
        let center = LatLng {
            lat: 26.0853,
            lng: 119.2964,
        };
        let mut samples = Vec::new();
        for i in 0..50 {
            samples.push(Sample {
                lat: 26.0853,
                lng: 119.2964,
                accuracy_m: 8.0,
                speed_kmh: 0.0,
                t_ms: 1_000 + i * 2_000,
            });
        }
        let req = CheckinRequest {
            poi_id: "poi-001".into(),
            level: Some("S".into()),
            fence_radius_m: 150.0,
            stay_sec: 90,
            fence_center: Some(center),
            samples,
        };
        let resp = checkin_validate(State(App), Json(req)).await.unwrap();
        assert!(resp.valid);
        assert!(resp.accumulated_sec >= 90);
    }

    #[tokio::test]
    async fn checkin_rejects_low_accuracy_samples() {
        let center = LatLng {
            lat: 26.0853,
            lng: 119.2964,
        };
        let req = CheckinRequest {
            poi_id: "poi-001".into(),
            level: None,
            fence_radius_m: 150.0,
            stay_sec: 90,
            fence_center: Some(center),
            samples: vec![Sample {
                lat: 26.0853,
                lng: 119.2964,
                accuracy_m: 80.0,
                speed_kmh: 0.0,
                t_ms: 1_000,
            }],
        };
        let resp = checkin_validate(State(App), Json(req)).await.unwrap();
        assert!(!resp.valid);
        assert!(resp.reason.contains("low_accuracy"));
    }

    #[tokio::test]
    async fn checkin_rejects_when_outside_fence() {
        let center = LatLng {
            lat: 26.0853,
            lng: 119.2964,
        };
        let req = CheckinRequest {
            poi_id: "poi-001".into(),
            level: None,
            fence_radius_m: 150.0,
            stay_sec: 90,
            fence_center: Some(center),
            samples: vec![Sample {
                lat: 26.1,
                lng: 119.4,
                accuracy_m: 8.0,
                speed_kmh: 0.0,
                t_ms: 1_000,
            }],
        };
        let resp = checkin_validate(State(App), Json(req)).await.unwrap();
        assert!(!resp.valid);
    }

    #[tokio::test]
    async fn checkin_requires_non_empty_samples() {
        let resp = checkin_validate(
            State(App),
            Json(CheckinRequest {
                poi_id: "poi-001".into(),
                level: None,
                fence_radius_m: 150.0,
                stay_sec: 90,
                fence_center: None,
                samples: Vec::new(),
            }),
        )
        .await;
        assert!(resp.is_err());
    }

    #[tokio::test]
    async fn decompose_returns_dust_for_duplicate_sr() {
        let resp = decompose(
            State(App),
            Json(DecomposeRequest {
                rarity: "SR".into(),
                is_duplicate: true,
                earned_today: 0,
            }),
        )
        .await
        .unwrap();
        assert_eq!(resp.dust, 20);
        assert_eq!(resp.earned_today, 20);
    }

    #[tokio::test]
    async fn decompose_rejects_over_daily_limit() {
        let resp = decompose(
            State(App),
            Json(DecomposeRequest {
                rarity: "SR".into(),
                is_duplicate: true,
                earned_today: 300,
            }),
        )
        .await;
        assert!(resp.is_err());
    }

    #[tokio::test]
    async fn exchange_succeeds_with_enough_dust() {
        let resp = exchange(
            State(App),
            Json(ExchangeRequest {
                dust: 120,
                owned_ids: Vec::new(),
                target_id: "card-sr-01".into(),
                exchanges_this_month: 0,
            }),
        )
        .await
        .unwrap();
        assert!(resp.ok);
        assert_eq!(resp.remaining_dust, 0);
    }

    #[tokio::test]
    async fn exchange_rejects_owned_and_monthly_cap() {
        let owned = exchange(
            State(App),
            Json(ExchangeRequest {
                dust: 120,
                owned_ids: vec!["card-sr-01".into()],
                target_id: "card-sr-01".into(),
                exchanges_this_month: 0,
            }),
        )
        .await
        .unwrap();
        assert!(!owned.ok);

        let capped = exchange(
            State(App),
            Json(ExchangeRequest {
                dust: 240,
                owned_ids: Vec::new(),
                target_id: "card-sr-02".into(),
                exchanges_this_month: 2,
            }),
        )
        .await
        .unwrap();
        assert!(!capped.ok);
    }

    #[tokio::test]
    async fn poster_returns_svg() {
        let resp = poster(
            State(App),
            Json(PosterRequest {
                card_name: "三坊七巷".into(),
                rarity: "SSR".into(),
                poi_name: "坊巷珍匣".into(),
                date: "2026-12-03".into(),
            }),
        )
        .await
        .unwrap();
        let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap();
        let text = String::from_utf8(body.to_vec()).unwrap();
        assert!(text.contains("<svg"));
        assert!(text.contains("三坊七巷"));
        assert!(text.contains("SSR"));
    }

    #[tokio::test]
    async fn gacha_endpoint_applies_pity_when_streak_nine() {
        let req = GachaRequest {
            seed_hex: hex_of(&seed_from_str("pity-10")),
            pack_type: "S".into(),
            ur_unlocked: false,
            luck_boost: false,
            ssr_streak: 9,
        };
        let resp = gacha(State(App), Json(req)).await.unwrap();
        assert!(resp.cards.iter().any(|c| c == "SSR"));
        assert_eq!(resp.ssr_streak, 0);
    }

    #[tokio::test]
    async fn gacha_endpoint_rejects_bad_seed() {
        let resp = gacha(
            State(App),
            Json(GachaRequest {
                seed_hex: "short".into(),
                pack_type: "S".into(),
                ur_unlocked: false,
                luck_boost: false,
                ssr_streak: 0,
            }),
        )
        .await;
        assert!(resp.is_err());
    }

    // Keep imports used in tests honest.
    #[test]
    fn meters_between_is_importable() {
        let a = LatLng {
            lat: 26.0853,
            lng: 119.2964,
        };
        let b = LatLng {
            lat: 26.0854,
            lng: 119.2965,
        };
        assert!(meters_between(a, b).is_ok());
    }
}

#[cfg(test)]
mod debug_tests {
    use super::*;

    #[test]
    fn debug_sample_speeds() {
        let mut last: Option<LatLng> = None;
        let mut last_t: Option<i64> = None;
        for i in 0..50 {
            let lat = 26.0853 + (i as f64 * 12.9898).sin() * 0.00003;
            let lng = 119.2964 + (i as f64 * 78.233).cos() * 0.00003;
            let (wlat, wlng) = gcj02_to_wgs84(lat, lng);
            let pos = LatLng {
                lat: wlat,
                lng: wlng,
            };
            let t = 1_000_000 + i * 2000;
            if let (Some(prev), Some(pt)) = (last, last_t) {
                let gap = (t - pt) as f64 / 1000.0;
                let sp = speed_kmh(prev, pos, gap);
                if sp > 15.0 {
                    println!("i={} speed={:.2} km/h", i, sp);
                }
            }
            last = Some(pos);
            last_t = Some(t);
        }
    }
}
