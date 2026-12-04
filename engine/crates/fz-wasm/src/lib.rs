use fz_core::{
    LatLng, PackType, Rarity, StayInput, can_exchange, draw_pack, dust_reward, gcj02_to_wgs84,
    in_fence, speed_kmh, stay_state,
};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn draw_pack_wasm(
    seed_hex: &str,
    pack_type: &str,
    ur_unlocked: bool,
) -> Result<String, String> {
    let seed = decode_seed(seed_hex)?;
    let pt = match pack_type {
        "S" => PackType::S,
        "A" => PackType::A,
        "B" => PackType::B,
        _ => return Err("invalid pack type".into()),
    };
    let outcome = draw_pack(&seed, pt, ur_unlocked).map_err(|e| e.to_string())?;
    Ok(serde_json::to_string(&outcome).unwrap_or_default())
}

#[wasm_bindgen]
pub fn checkin_validate_wasm(
    fence_center_lat: f64,
    fence_center_lng: f64,
    fence_radius_m: f64,
    stay_sec: u32,
    samples_json: &str,
) -> Result<String, String> {
    #[derive(serde::Deserialize)]
    struct Sample {
        lat: f64,
        lng: f64,
        accuracy_m: f64,
        speed_kmh: f64,
        t_ms: i64,
    }

    let samples: Vec<Sample> =
        serde_json::from_str(samples_json).map_err(|e| format!("invalid samples: {}", e))?;

    if samples.is_empty() {
        return Err("samples must not be empty".into());
    }

    // fence_center and samples are both GCJ-02; convert both to WGS-84.
    let (clat, clng) = gcj02_to_wgs84(fence_center_lat, fence_center_lng);
    let center = LatLng {
        lat: clat,
        lng: clng,
    };

    let mut samples = samples;
    samples.sort_by_key(|s| s.t_ms);

    let mut accumulated: u32 = 0;
    let mut last_t: Option<i64> = None;
    let mut last_pos: Option<LatLng> = None;

    for sample in &samples {
        let (wlat, wlng) = gcj02_to_wgs84(sample.lat, sample.lng);
        let pos = LatLng {
            lat: wlat,
            lng: wlng,
        };

        if sample.accuracy_m > 65.0 {
            continue;
        }

        let inside = in_fence(pos, center, fence_radius_m);

        let gap_sec = last_t
            .map(|t| (sample.t_ms - t) as f64 / 1000.0)
            .unwrap_or(0.0);
        let speed = match last_pos {
            Some(prev) => speed_kmh(prev, pos, gap_sec),
            None => 0.0,
        };

        let now_sec = sample.t_ms / 1000;
        let last_sec = last_t.map(|t| t / 1000);
        let update = stay_state(StayInput {
            required_sec: stay_sec,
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

    let valid = accumulated >= stay_sec;
    Ok(serde_json::json!({
        "valid": valid,
        "accumulated_sec": accumulated,
    })
    .to_string())
}

#[wasm_bindgen]
pub fn decompose_wasm(
    rarity: &str,
    is_duplicate: bool,
    earned_today: u32,
) -> Result<String, String> {
    let rarity = match rarity {
        "N" => Rarity::N,
        "R" => Rarity::R,
        "SR" => Rarity::Sr,
        "SSR" => Rarity::Ssr,
        "UR" => Rarity::Ur,
        _ => return Err("invalid rarity".into()),
    };
    let dust = dust_reward(rarity, is_duplicate, earned_today).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "dust": dust,
        "earned_today": earned_today + dust,
    })
    .to_string())
}

#[wasm_bindgen]
pub fn exchange_wasm(
    dust: u32,
    owned_ids_json: &str,
    target_id: &str,
    exchanges_this_month: u32,
) -> Result<String, String> {
    let owned_ids: Vec<String> =
        serde_json::from_str(owned_ids_json).map_err(|e| format!("invalid owned_ids: {}", e))?;
    match can_exchange(dust, &owned_ids, target_id, exchanges_this_month) {
        Ok(()) => Ok(serde_json::json!({
            "ok": true,
            "remaining_dust": dust - fz_core::EXCHANGE_COST,
        })
        .to_string()),
        Err(e) => Ok(serde_json::json!({
            "ok": false,
            "remaining_dust": dust,
            "reason": e.to_string(),
        })
        .to_string()),
    }
}

fn decode_seed(s: &str) -> Result<[u8; 32], String> {
    if s.len() != 64 {
        return Err("seed must be 64 hex chars".into());
    }
    let mut out = [0u8; 32];
    for i in 0..32 {
        out[i] =
            u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).map_err(|_| "invalid hex".to_string())?;
    }
    Ok(out)
}
