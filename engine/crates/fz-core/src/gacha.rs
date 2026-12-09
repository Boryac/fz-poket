use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha20Rng;
use serde::{Deserialize, Serialize};

use crate::{PackType, Rarity};

#[derive(Debug, thiserror::Error)]
pub enum GachaError {
    #[error("seed must be 32 bytes")]
    InvalidSeed,
    #[error("empty card pool")]
    EmptyPool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PityState {
    pub r_count: u32,
    pub sr_count: u32,
    pub ssr_count: u32,
    pub ur_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrawOutcome {
    pub pack_type: PackType,
    pub seed: String,
    pub cards: Vec<Rarity>,
    pub pity_after: PityState,
    pub triggered_pity: Option<Rarity>,
}

/// Draw a pack deterministically from a 32-byte seed without prior pity.
pub fn draw_pack(
    seed: &[u8; 32],
    pack_type: PackType,
    _ur_unlocked: bool,
) -> Result<DrawOutcome, GachaError> {
    draw_pack_with_pity(seed, pack_type, PityState::default(), false, 0.0)
}

/// Draw a pack with the shop lucky-charm modifier without prior pity.
pub fn draw_pack_with_luck(
    seed: &[u8; 32],
    pack_type: PackType,
    _ur_unlocked: bool,
    luck_boost: bool,
) -> Result<DrawOutcome, GachaError> {
    draw_pack_with_pity(seed, pack_type, PityState::default(), luck_boost, 0.0)
}

/// Draw a pack with full 4-dimensional independent pity, shop luck boost,
/// and optional SR+ blessing (+0.10 from daily 圣杯).
pub fn draw_pack_with_pity(
    seed: &[u8; 32],
    pack_type: PackType,
    pity_before: PityState,
    luck_boost: bool,
    sr_plus_bonus: f64,
) -> Result<DrawOutcome, GachaError> {
    draw_pack_with_custom_weights(seed, pack_type, pity_before, luck_boost, sr_plus_bonus, None)
}

/// Draw a pack using optional custom rarity weights (e.g. LiveOps hotfix override).
/// When `custom_weights` is `None`, falls back to `pack_type.weights()`.
pub fn draw_pack_with_custom_weights(
    seed: &[u8; 32],
    pack_type: PackType,
    pity_before: PityState,
    luck_boost: bool,
    sr_plus_bonus: f64,
    custom_weights: Option<&[(Rarity, f64)]>,
) -> Result<DrawOutcome, GachaError> {
    let mut rng = ChaCha20Rng::from_seed(*seed);
    let (count_min, count_max) = pack_type.count_range();
    let count = rng.random_range(count_min..=count_max) as usize;

    // 1. Pre-draw pity trigger: forcedMin = max(all triggered rarity floors).
    let thresholds = pack_type.pity_thresholds();
    let mut forced_min: Option<Rarity> = None;
    let mut bump = |r: Rarity| {
        forced_min = Some(match forced_min {
            Some(cur) if cur >= r => cur,
            _ => r,
        });
    };
    if let Some(t) = thresholds.r
        && pity_before.r_count >= t
    {
        bump(Rarity::R);
    }
    if let Some(t) = thresholds.sr
        && pity_before.sr_count >= t
    {
        bump(Rarity::Sr);
    }
    if let Some(t) = thresholds.ssr
        && pity_before.ssr_count >= t
    {
        bump(Rarity::Ssr);
    }
    if let Some(t) = thresholds.ur
        && pity_before.ur_count >= t
    {
        bump(Rarity::Ur);
    }

    let table = build_pack_weights_from(
        pack_type,
        custom_weights.unwrap_or_else(|| pack_type.weights()),
        luck_boost,
        sr_plus_bonus,
    );
    let mut cards = Vec::with_capacity(count);
    for idx in 0..count {
        let min_r = if idx == 0 { forced_min } else { None };
        let rarity = roll_from_table(&mut rng, &table, min_r);
        cards.push(rarity);
    }

    // 2. Post-draw counter update based on highest rarity obtained in this pack.
    let top = highest_rarity(&cards);
    let pity_after = PityState {
        r_count: if top >= Rarity::R { 0 } else { pity_before.r_count + 1 },
        sr_count: if top >= Rarity::Sr { 0 } else { pity_before.sr_count + 1 },
        ssr_count: if top >= Rarity::Ssr { 0 } else { pity_before.ssr_count + 1 },
        ur_count: if top >= Rarity::Ur { 0 } else { pity_before.ur_count + 1 },
    };

    Ok(DrawOutcome {
        pack_type,
        seed: hex(seed),
        cards,
        pity_after,
        triggered_pity: forced_min,
    })
}

pub fn build_pack_weights(
    pack_type: PackType,
    luck_boost: bool,
    sr_plus_bonus: f64,
) -> Vec<(Rarity, f64)> {
    build_pack_weights_from(pack_type, pack_type.weights(), luck_boost, sr_plus_bonus)
}

pub fn build_pack_weights_from(
    pack_type: PackType,
    base_weights: &[(Rarity, f64)],
    luck_boost: bool,
    sr_plus_bonus: f64,
) -> Vec<(Rarity, f64)> {
    let max_r = pack_type.max_rarity();
    let mut weighted: Vec<(Rarity, f64)> = base_weights
        .iter()
        .copied()
        .filter(|(r, w)| *r <= max_r && *w > 0.0)
        .collect();

    if luck_boost {
        for (r, w) in &mut weighted {
            if *r >= Rarity::Sr {
                *w *= 1.3;
            }
        }
        let sum: f64 = weighted.iter().map(|(_, w)| *w).sum();
        if sum > 0.0 {
            for (_, w) in &mut weighted {
                *w /= sum;
            }
        }
    }

    if sr_plus_bonus > 0.0 {
        apply_sr_plus_bonus(&mut weighted, sr_plus_bonus);
    }

    weighted
}

/// Shift combined non-zero SR+ probability upward by `bonus` (e.g. +0.10),
/// distributing proportionally across existing non-zero SR/SSR/UR tiers and
/// scaling N/R down proportionally. Never promotes 0% tiers.
pub fn apply_sr_plus_bonus(weighted: &mut [(Rarity, f64)], bonus: f64) {
    if bonus <= 0.0 {
        return;
    }
    let sr_sum: f64 = weighted
        .iter()
        .filter(|(r, w)| *r >= Rarity::Sr && *w > 0.0)
        .map(|(_, w)| *w)
        .sum();
    let low_sum: f64 = weighted
        .iter()
        .filter(|(r, w)| *r < Rarity::Sr && *w > 0.0)
        .map(|(_, w)| *w)
        .sum();
    if sr_sum <= 0.0 || low_sum <= 0.0 {
        return;
    }
    let target_sr = (sr_sum + bonus).min(1.0);
    let sr_scale = target_sr / sr_sum;
    let low_scale = (1.0 - target_sr) / low_sum;
    for (r, w) in weighted.iter_mut() {
        if *r >= Rarity::Sr {
            *w *= sr_scale;
        } else {
            *w *= low_scale;
        }
    }
}

fn roll_from_table(
    rng: &mut ChaCha20Rng,
    table: &[(Rarity, f64)],
    forced_min: Option<Rarity>,
) -> Rarity {
    let min_r = forced_min.unwrap_or(Rarity::N);
    let eligible: Vec<(Rarity, f64)> = table
        .iter()
        .copied()
        .filter(|(r, w)| *r >= min_r && *w > 0.0)
        .collect();
    if eligible.is_empty() {
        return table.last().map(|(r, _)| *r).unwrap_or(Rarity::N);
    }
    let total: f64 = eligible.iter().map(|(_, w)| *w).sum();
    let mut x = rng.random::<f64>() * total;
    for (rarity, weight) in &eligible {
        if x < *weight {
            return *rarity;
        }
        x -= *weight;
    }
    eligible.last().map(|(r, _)| *r).unwrap_or(Rarity::N)
}

fn hex(bytes: &[u8; 32]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

/// Highest rarity in a pack.
pub fn highest_rarity(cards: &[Rarity]) -> Rarity {
    cards
        .iter()
        .copied()
        .max_by_key(|r| *r as u8)
        .unwrap_or(Rarity::N)
}

/// Validate custom weights for a pack type: non-empty, finite >= 0,
/// no rarity exceeding `pack_type.max_rarity()`, and sum within 1.0 ± 1e-6.
pub fn validate_weights(pack_type: PackType, weights: &[(Rarity, f64)]) -> Result<(), String> {
    if weights.is_empty() {
        return Err("weights must not be empty".into());
    }
    let max_r = pack_type.max_rarity();
    let mut sum = 0.0f64;
    for &(r, w) in weights {
        if !w.is_finite() || w < 0.0 {
            return Err(format!("invalid weight for {:?}: {w}", r));
        }
        if r > max_r && w > 0.0 {
            return Err(format!("{:?} exceeds max rarity {:?} for pack {:?}", r, max_r, pack_type));
        }
        sum += w;
    }
    if (sum - 1.0).abs() > 1e-6 {
        return Err(format!("weights for {:?} sum to {sum:.6}, expected 1.0", pack_type));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seed_from_str(s: &str) -> [u8; 32] {
        let mut out = [0u8; 32];
        for (i, b) in s.as_bytes().iter().enumerate() {
            out[i % 32] ^= *b;
        }
        out
    }

    #[test]
    fn all_pack_weights_sum_to_one() {
        for pt in [PackType::B, PackType::A, PackType::S] {
            let sum: f64 = pt.weights().iter().map(|(_, w)| *w).sum();
            assert!((sum - 1.0).abs() < 1e-9, "{pt:?} sum = {sum}");
        }
    }

    #[test]
    fn draw_is_deterministic() {
        let seed = seed_from_str("fz-poket-demo");
        let a = draw_pack(&seed, PackType::S, true).unwrap();
        let b = draw_pack(&seed, PackType::S, true).unwrap();
        assert_eq!(a.cards, b.cards);
        assert!(a.cards.len() >= 3 && a.cards.len() <= 5);
    }

    #[test]
    fn b_and_a_packs_respect_rarity_caps_strictly() {
        for i in 0..3000 {
            let seed = seed_from_str(&format!("cap-b-{i}"));
            let out_b = draw_pack_with_pity(&seed, PackType::B, PityState::default(), false, 0.10).unwrap();
            assert!(out_b.cards.iter().all(|r| *r <= Rarity::Sr));

            let out_a = draw_pack_with_pity(&seed, PackType::A, PityState::default(), false, 0.10).unwrap();
            assert!(out_a.cards.iter().all(|r| *r <= Rarity::Ssr));
        }
    }

    #[test]
    fn r_pity_triggers_at_10_for_all_packs() {
        for pt in [PackType::B, PackType::A, PackType::S] {
            for i in 0..50 {
                let seed = seed_from_str(&format!("r-pity-{pt:?}-{i}"));
                let out = draw_pack_with_pity(
                    &seed,
                    pt,
                    PityState { r_count: 10, sr_count: 10, ssr_count: 10, ur_count: 10 },
                    false,
                    0.0,
                ).unwrap();
                assert!(highest_rarity(&out.cards) >= Rarity::R);
                assert_eq!(out.triggered_pity, Some(Rarity::R));
                assert_eq!(out.pity_after.r_count, 0);
            }
        }
    }

    #[test]
    fn b_pack_sr_pity_at_50_guarantees_sr_and_no_ssr_ur() {
        let seed = seed_from_str("b-50");
        let out = draw_pack_with_pity(
            &seed,
            PackType::B,
            PityState { r_count: 2, sr_count: 50, ssr_count: 50, ur_count: 50 },
            false,
            0.0,
        ).unwrap();
        assert_eq!(out.triggered_pity, Some(Rarity::Sr));
        assert!(out.cards.iter().any(|r| *r == Rarity::Sr));
        assert!(out.cards.iter().all(|r| *r <= Rarity::Sr));
        assert_eq!(out.pity_after.r_count, 0);
        assert_eq!(out.pity_after.sr_count, 0);
    }

    #[test]
    fn a_pack_ssr_pity_at_200_guarantees_ssr_and_no_ur() {
        let seed = seed_from_str("a-200");
        let out = draw_pack_with_pity(
            &seed,
            PackType::A,
            PityState { r_count: 0, sr_count: 200, ssr_count: 200, ur_count: 200 },
            false,
            0.0,
        ).unwrap();
        assert_eq!(out.triggered_pity, Some(Rarity::Ssr));
        assert!(out.cards.iter().any(|r| *r == Rarity::Ssr));
        assert!(out.cards.iter().all(|r| *r <= Rarity::Ssr));
        assert_eq!(out.pity_after.ssr_count, 0);
    }

    #[test]
    fn s_pack_100_sr_plus_and_500_ur_pity() {
        let seed = seed_from_str("s-100");
        let out100 = draw_pack_with_pity(
            &seed,
            PackType::S,
            PityState { r_count: 3, sr_count: 100, ssr_count: 100, ur_count: 100 },
            false,
            0.0,
        ).unwrap();
        assert_eq!(out100.triggered_pity, Some(Rarity::Sr));
        assert!(highest_rarity(&out100.cards) >= Rarity::Sr);

        let out500 = draw_pack_with_pity(
            &seed,
            PackType::S,
            PityState { r_count: 10, sr_count: 100, ssr_count: 300, ur_count: 500 },
            false,
            0.0,
        ).unwrap();
        assert_eq!(out500.triggered_pity, Some(Rarity::Ur));
        assert!(out500.cards.contains(&Rarity::Ur));
        assert_eq!(out500.pity_after, PityState { r_count: 0, sr_count: 0, ssr_count: 0, ur_count: 0 });
    }

    #[test]
    fn sr_plus_bonus_adds_10_percent_and_keeps_sum_one() {
        let base = build_pack_weights(PackType::S, false, 0.0);
        let boosted = build_pack_weights(PackType::S, false, 0.10);
        let base_sr_plus: f64 = base.iter().filter(|(r, _)| *r >= Rarity::Sr).map(|(_, w)| *w).sum();
        let boost_sr_plus: f64 = boosted.iter().filter(|(r, _)| *r >= Rarity::Sr).map(|(_, w)| *w).sum();
        let total: f64 = boosted.iter().map(|(_, w)| *w).sum();
        assert!((total - 1.0).abs() < 1e-9);
        assert!(((boost_sr_plus - base_sr_plus) - 0.10).abs() < 1e-9);
    }
}
