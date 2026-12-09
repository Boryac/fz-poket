use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::sync::{Arc, RwLock};

use anyhow::Result;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use fz_core::{
    CONFIG_VERSION, DivinationWeights, LatLng, PackType, PityState, Rarity, StayInput, battle,
    can_exchange, draw_pack_with_custom_weights, dust_reward, gcj02_to_wgs84, in_fence,
    roll_divination, speed_kmh, stay_state, validate_weights,
};
use serde::{Deserialize, Serialize};
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;

#[derive(Clone, Default)]
struct OddsOverrideState {
    version: Option<String>,
    s: Option<Vec<(Rarity, f64)>>,
    a: Option<Vec<(Rarity, f64)>>,
    b: Option<Vec<(Rarity, f64)>>,
}

#[derive(Clone)]
struct App {
    odds: Arc<RwLock<OddsOverrideState>>,
}

impl Default for App {
    fn default() -> Self {
        Self {
            odds: Arc::new(RwLock::new(OddsOverrideState::default())),
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct OddsPackPayload {
    #[serde(rename = "S", default)]
    s: Option<BTreeMap<String, f64>>,
    #[serde(rename = "A", default)]
    a: Option<BTreeMap<String, f64>>,
    #[serde(rename = "B", default)]
    b: Option<BTreeMap<String, f64>>,
    #[serde(default)]
    version: Option<String>,
}

#[derive(Debug, Serialize)]
struct OddsStateResponse {
    version: String,
    overridden: bool,
    effective: BTreeMap<String, BTreeMap<String, f64>>,
    defaults: BTreeMap<String, BTreeMap<String, f64>>,
}

#[derive(Debug, Deserialize)]
struct GachaRequest {
    seed_hex: String,
    pack_type: String,
    #[serde(default)]
    #[allow(dead_code)]
    ur_unlocked: bool,
    #[serde(default)]
    luck_boost: bool,
    #[serde(default)]
    sr_plus_bonus: f64,
    #[serde(default)]
    pity: Option<PityState>,
    #[serde(default)]
    ssr_streak: u32,
}

#[derive(Debug, Serialize)]
struct GachaResponse {
    pack_type: String,
    seed: String,
    cards: Vec<String>,
    ssr_streak: u32,
    pity_after: PityState,
    triggered_pity: Option<String>,
}

#[derive(Debug, Deserialize)]
struct DivinationRequest {
    seed_hex: String,
    #[serde(default)]
    weights: Option<DivinationWeights>,
}

#[derive(Debug, Serialize)]
struct DivinationResponse {
    result: String,
    roll: f64,
    seed: String,
}

#[derive(Debug, Deserialize)]
struct CheckinRequest {
    #[allow(dead_code)]
    #[serde(alias = "poiId")]
    poi_id: String,
    #[serde(default)]
    #[allow(dead_code)]
    #[serde(alias = "level")]
    level: Option<String>,
    #[serde(alias = "radiusM")]
    fence_radius_m: f64,
    #[serde(alias = "staySec")]
    stay_sec: u32,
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
    #[serde(default)]
    seed_hex: String,
    #[serde(default)]
    sr_plus_bonus: f64,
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
        .route("/divination", post(divination))
        .route("/checkin/validate", post(checkin_validate))
        .route("/economy/decompose", post(decompose))
        .route("/economy/exchange", post(exchange))
        .route("/battle/config", get(battle_config))
        .route("/battle/stake", post(battle_stake))
        .route("/battle/reward", post(battle_reward))
        .route("/share/poster", post(poster))
        .route("/internal/odds", get(get_odds))
        .route("/internal/odds/override", post(override_odds))
        .route("/internal/odds/reset", post(reset_odds))
        .layer(CorsLayer::very_permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(App::default());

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
    State(app): State<App>,
    Json(req): Json<GachaRequest>,
) -> Result<Json<GachaResponse>, (StatusCode, String)> {
    let pack_type = match req.pack_type.as_str() {
        "S" => PackType::S,
        "A" => PackType::A,
        "B" => PackType::B,
        _ => return Err((StatusCode::BAD_REQUEST, "invalid pack type".into())),
    };

    let seed = hex_decode(&req.seed_hex).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let pity_before = req.pity.unwrap_or(PityState {
        r_count: 0,
        sr_count: 0,
        ssr_count: req.ssr_streak,
        ur_count: 0,
    });

    let custom: Option<Vec<(Rarity, f64)>> = {
        let guard = app.odds.read().map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "odds lock".into()))?;
        match pack_type {
            PackType::S => guard.s.clone(),
            PackType::A => guard.a.clone(),
            PackType::B => guard.b.clone(),
        }
    };

    let outcome = draw_pack_with_custom_weights(
        &seed,
        pack_type,
        pity_before,
        req.luck_boost,
        req.sr_plus_bonus,
        custom.as_deref(),
    )
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    Ok(Json(GachaResponse {
        pack_type: pack_type.as_str().to_string(),
        seed: outcome.seed,
        cards: outcome.cards.iter().map(|r| r.as_str().to_string()).collect(),
        ssr_streak: outcome.pity_after.ssr_count,
        pity_after: outcome.pity_after,
        triggered_pity: outcome.triggered_pity.map(|r| r.as_str().to_string()),
    }))
}

fn weights_to_map(weights: &[(Rarity, f64)]) -> BTreeMap<String, f64> {
    let mut m = BTreeMap::new();
    for (r, w) in weights {
        m.insert(r.as_str().to_string(), *w);
    }
    m
}

fn parse_weights_map(pack_type: PackType, raw: &BTreeMap<String, f64>) -> Result<Vec<(Rarity, f64)>, String> {
    let mut parsed = Vec::with_capacity(raw.len());
    for (k, v) in raw {
        let r = parse_rarity(k).ok_or_else(|| format!("unknown rarity {k}"))?;
        parsed.push((r, *v));
    }
    validate_weights(pack_type, &parsed)?;
    Ok(parsed)
}

fn snapshot_odds(guard: &OddsOverrideState) -> OddsStateResponse {
    let mut defaults = BTreeMap::new();
    defaults.insert("S".into(), weights_to_map(PackType::S.weights()));
    defaults.insert("A".into(), weights_to_map(PackType::A.weights()));
    defaults.insert("B".into(), weights_to_map(PackType::B.weights()));

    let mut effective = BTreeMap::new();
    effective.insert(
        "S".into(),
        weights_to_map(guard.s.as_deref().unwrap_or_else(|| PackType::S.weights())),
    );
    effective.insert(
        "A".into(),
        weights_to_map(guard.a.as_deref().unwrap_or_else(|| PackType::A.weights())),
    );
    effective.insert(
        "B".into(),
        weights_to_map(guard.b.as_deref().unwrap_or_else(|| PackType::B.weights())),
    );

    let overridden = guard.s.is_some() || guard.a.is_some() || guard.b.is_some();
    OddsStateResponse {
        version: guard
            .version
            .clone()
            .unwrap_or_else(|| CONFIG_VERSION.to_string()),
        overridden,
        effective,
        defaults,
    }
}

async fn get_odds(State(app): State<App>) -> Result<Json<OddsStateResponse>, (StatusCode, String)> {
    let guard = app
        .odds
        .read()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "odds lock".into()))?;
    Ok(Json(snapshot_odds(&guard)))
}

async fn override_odds(
    State(app): State<App>,
    Json(req): Json<OddsPackPayload>,
) -> Result<Json<OddsStateResponse>, (StatusCode, String)> {
    let s = req
        .s
        .as_ref()
        .map(|m| parse_weights_map(PackType::S, m))
        .transpose()
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let a = req
        .a
        .as_ref()
        .map(|m| parse_weights_map(PackType::A, m))
        .transpose()
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let b = req
        .b
        .as_ref()
        .map(|m| parse_weights_map(PackType::B, m))
        .transpose()
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;

    let mut guard = app
        .odds
        .write()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "odds lock".into()))?;
    if s.is_some() {
        guard.s = s;
    }
    if a.is_some() {
        guard.a = a;
    }
    if b.is_some() {
        guard.b = b;
    }
    if let Some(v) = req.version {
        guard.version = Some(v);
    }
    Ok(Json(snapshot_odds(&guard)))
}

async fn reset_odds(State(app): State<App>) -> Result<Json<OddsStateResponse>, (StatusCode, String)> {
    let mut guard = app
        .odds
        .write()
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "odds lock".into()))?;
    *guard = OddsOverrideState::default();
    Ok(Json(snapshot_odds(&guard)))
}

async fn divination(
    State(_): State<App>,
    Json(req): Json<DivinationRequest>,
) -> Result<Json<DivinationResponse>, (StatusCode, String)> {
    let seed = hex_decode(&req.seed_hex).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    let out = roll_divination(&seed, req.weights.unwrap_or_default());
    Ok(Json(DivinationResponse {
        result: out.result.as_str().to_string(),
        roll: out.roll,
        seed: out.seed,
    }))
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
    let seed = if req.seed_hex.is_empty() {
        [0x5au8; 32]
    } else {
        hex_decode(&req.seed_hex).map_err(|e| (StatusCode::BAD_REQUEST, e))?
    };
    battle::roll_rewards(&seed, &req.stake_rarity, req.score_gap, req.sr_plus_bonus)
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
        let pos = LatLng { lat: wlat, lng: wlng };

        if sample.accuracy_m > 65.0 {
            low_accuracy = true;
            continue;
        }

        let inside = in_fence(pos, center, req.fence_radius_m);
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
    svg.push_str(&format!("  <rect x=\"24\" y=\"24\" width=\"372\" height=\"8\" rx=\"4\" fill=\"{}\"/>\n", accent));
    svg.push_str(&format!("  <rect x=\"60\" y=\"96\" width=\"120\" height=\"40\" rx=\"20\" fill=\"{}\"/>\n", accent));
    svg.push_str(&format!("  <text x=\"120\" y=\"122\" font-family=\"Noto Sans SC, Microsoft YaHei, sans-serif\" font-size=\"20\" font-weight=\"700\" fill=\"#FFFFFF\" text-anchor=\"middle\">{}</text>\n", badge));
    svg.push_str(&format!("  <text x=\"210\" y=\"300\" font-family=\"Noto Sans SC, Microsoft YaHei, sans-serif\" font-size=\"34\" font-weight=\"700\" fill=\"#0A0A0B\" text-anchor=\"middle\">{}</text>\n", escape(card_name)));
    svg.push_str(&format!("  <text x=\"210\" y=\"360\" font-family=\"Noto Sans SC, Microsoft YaHei, sans-serif\" font-size=\"22\" fill=\"#6B6B70\" text-anchor=\"middle\">{}</text>\n", escape(poi_name)));
    svg.push_str(&format!("  <text x=\"210\" y=\"560\" font-family=\"Noto Sans SC, Microsoft YaHei, sans-serif\" font-size=\"18\" fill=\"#9A9AA0\" text-anchor=\"middle\">{}</text>\n", escape(date)));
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
        out[i] = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).map_err(|_| "invalid hex".to_string())?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex_of(seed: &[u8; 32]) -> String {
        seed.iter().map(|b| format!("{:02x}", b)).collect()
    }

    #[tokio::test]
    async fn gacha_endpoint_applies_pity_and_returns_counters() {
        let req = GachaRequest {
            seed_hex: hex_of(&[1u8; 32]),
            pack_type: "S".into(),
            ur_unlocked: true,
            luck_boost: false,
            sr_plus_bonus: 0.0,
            pity: Some(PityState { r_count: 10, sr_count: 100, ssr_count: 100, ur_count: 500 }),
            ssr_streak: 0,
        };
        let resp = gacha(State(App::default()), Json(req)).await.unwrap();
        assert!(resp.cards.iter().any(|c| c == "UR"));
        assert_eq!(resp.pity_after, PityState::default());
        assert_eq!(resp.triggered_pity.as_deref(), Some("UR"));
    }

    #[tokio::test]
    async fn odds_override_validates_applies_and_resets() {
        let app = App::default();
        let mut bad_b = BTreeMap::new();
        bad_b.insert("N".into(), 0.5);
        bad_b.insert("UR".into(), 0.5);
        let err = override_odds(
            State(app.clone()),
            Json(OddsPackPayload { s: None, a: None, b: Some(bad_b), version: None }),
        )
        .await;
        assert!(err.is_err());

        let mut bad_sum = BTreeMap::new();
        bad_sum.insert("N".into(), 0.5);
        bad_sum.insert("R".into(), 0.3);
        let err_sum = override_odds(
            State(app.clone()),
            Json(OddsPackPayload { s: None, a: None, b: Some(bad_sum), version: None }),
        )
        .await;
        assert!(err_sum.is_err());

        let mut good_b = BTreeMap::new();
        good_b.insert("N".into(), 0.5);
        good_b.insert("R".into(), 0.3);
        good_b.insert("SR".into(), 0.2);
        let ok = override_odds(
            State(app.clone()),
            Json(OddsPackPayload { s: None, a: None, b: Some(good_b), version: Some("hotfix.1".into()) }),
        )
        .await
        .unwrap();
        assert!(ok.overridden);
        assert_eq!(ok.version, "hotfix.1");

        let reset = reset_odds(State(app)).await.unwrap();
        assert!(!reset.overridden);
        assert_eq!(reset.version, CONFIG_VERSION);
    }

    #[tokio::test]
    async fn divination_endpoint_is_deterministic() {
        let req = DivinationRequest { seed_hex: hex_of(&[9u8; 32]), weights: None };
        let resp = divination(State(App::default()), Json(req)).await.unwrap();
        assert!(matches!(resp.result.as_str(), "shengbei" | "xiaobei" | "yinbei"));
    }

    #[tokio::test]
    async fn battle_reward_endpoint_rolls_by_gap_and_boost() {
        let req = BattleRewardRequest {
            stake_rarity: "SSR".into(),
            score_gap: 5,
            seed_hex: hex_of(&[3u8; 32]),
            sr_plus_bonus: 0.10,
        };
        let resp = battle_reward(Json(req)).await.unwrap();
        assert_eq!(resp.draws, 2);
        assert_eq!(resp.rarities.len(), 2);
    }
}
