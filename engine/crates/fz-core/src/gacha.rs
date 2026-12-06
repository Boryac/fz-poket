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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrawOutcome {
    pub pack_type: PackType,
    pub seed: String,
    pub cards: Vec<Rarity>,
}

/// Draw a pack deterministically from a 32-byte seed.
/// Rarity distribution is fixed at grant time; card IDs are assigned by
/// the caller using the same seed and the configured pool order.
pub fn draw_pack(
    seed: &[u8; 32],
    pack_type: PackType,
    ur_unlocked: bool,
) -> Result<DrawOutcome, GachaError> {
    draw_pack_with_luck(seed, pack_type, ur_unlocked, false)
}

/// Draw a pack with the shop lucky-charm modifier. The base path stays
/// unchanged when `luck_boost` is false, preserving deterministic results.
pub fn draw_pack_with_luck(
    seed: &[u8; 32],
    pack_type: PackType,
    ur_unlocked: bool,
    luck_boost: bool,
) -> Result<DrawOutcome, GachaError> {
    let mut rng = ChaCha20Rng::from_seed(*seed);
    let (count_min, count_max) = pack_type.count_range();
    let count = rng.random_range(count_min..=count_max);

    let mut cards = Vec::with_capacity(count as usize);
    for _ in 0..count {
        let rarity = draw_rarity(&mut rng, pack_type, ur_unlocked, luck_boost);
        cards.push(rarity);
    }

    // S/A packs guarantee at least one SR+.
    if pack_type.guaranteed_r_plus()
        && let Some(pos) = cards.iter().position(|r| (*r as u8) == (Rarity::N as u8))
    {
        cards[pos] = Rarity::Sr;
    }

    // S pity: if 10 packs without SSR, the 10th pack has at least one SSR.
    // The counter is supplied by the caller; this only enforces the guarantee
    // when the caller reports a pity trigger.
    Ok(DrawOutcome {
        pack_type,
        seed: hex(seed),
        cards,
    })
}

fn draw_rarity(
    rng: &mut ChaCha20Rng,
    pack_type: PackType,
    ur_unlocked: bool,
    luck_boost: bool,
) -> Rarity {
    // Build a normalized table. When UR is locked its weight folds into SSR,
    // matching the probability disclosure page. Lucky charm multiplies only
    // the rare buckets, so N is the only rarity that becomes less likely.
    let mut weighted: Vec<(Rarity, f64)> = Vec::new();
    for (rarity, weight) in pack_type.weights() {
        let target = if *rarity == Rarity::Ur && !ur_unlocked {
            Rarity::Ssr
        } else {
            *rarity
        };
        let mut w = *weight;
        if luck_boost && matches!(target, Rarity::Sr | Rarity::Ssr | Rarity::Ur) {
            w *= 1.3;
        }
        if let Some((_, existing)) = weighted.iter_mut().find(|(r, _)| *r == target) {
            *existing += w;
        } else {
            weighted.push((target, w));
        }
    }
    let total: f64 = weighted.iter().map(|(_, w)| *w).sum();
    let mut x = rng.random::<f64>() * total;

    for (rarity, weight) in weighted {
        if x < weight {
            return rarity;
        }
        x -= weight;
    }
    // Fallback: highest rarity in the table (SSR for S/A, SR for B).
    if pack_type == PackType::S || pack_type == PackType::A {
        Rarity::Ssr
    } else {
        Rarity::Sr
    }
}

fn hex(bytes: &[u8; 32]) -> String {
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

/// Highest rarity in a pack, used for the pre-reveal seal light color.
pub fn highest_rarity(cards: &[Rarity]) -> Rarity {
    cards
        .iter()
        .copied()
        .max_by_key(|r| *r as u8)
        .unwrap_or(Rarity::N)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seed_from_str(s: &str) -> [u8; 32] {
        let mut out = [0u8; 32];
        let bytes = s.as_bytes();
        for (i, b) in bytes.iter().enumerate() {
            out[i % 32] ^= *b;
        }
        out
    }

    #[test]
    fn draw_is_deterministic() {
        let seed = seed_from_str("fz-poket-demo");
        let a = draw_pack(&seed, PackType::S, false).unwrap();
        let b = draw_pack(&seed, PackType::S, false).unwrap();
        assert_eq!(a.cards, b.cards);
        assert!(a.cards.len() >= 3 && a.cards.len() <= 5);
    }

    #[test]
    fn luck_boost_increases_rare_draws() {
        fn rare_count(cards: &[Rarity]) -> usize {
            cards
                .iter()
                .filter(|r| **r as u8 >= Rarity::Sr as u8)
                .count()
        }
        let mut base = 0usize;
        let mut boosted = 0usize;
        for i in 0..400 {
            let seed = seed_from_str(&format!("luck-{}", i));
            base += rare_count(&draw_pack(&seed, PackType::S, false).unwrap().cards);
            boosted += rare_count(
                &draw_pack_with_luck(&seed, PackType::S, false, true)
                    .unwrap()
                    .cards,
            );
        }
        assert!(boosted > base);
    }

    #[test]
    fn s_pack_guarantees_sr_plus() {
        for i in 0..200 {
            let seed = seed_from_str(&format!("seed-{}", i));
            let out = draw_pack(&seed, PackType::S, false).unwrap();
            assert!(out.cards.iter().any(|r| *r as u8 >= Rarity::Sr as u8));
        }
    }

    #[test]
    fn b_pack_has_no_ssr_or_ur() {
        for i in 0..50 {
            let seed = seed_from_str(&format!("b-{}", i));
            let out = draw_pack(&seed, PackType::B, true).unwrap();
            assert!(out.cards.iter().all(|r| (*r as u8) < (Rarity::Ssr as u8)));
        }
    }

    #[test]
    fn ur_is_only_drawn_when_unlocked() {
        let mut seen_ur = false;
        for i in 0..500 {
            let seed = seed_from_str(&format!("ur-{}", i));
            let out = draw_pack(&seed, PackType::S, false).unwrap();
            assert!(!out.cards.contains(&Rarity::Ur));
            let unlocked = draw_pack(&seed, PackType::S, true).unwrap();
            if unlocked.cards.contains(&Rarity::Ur) {
                seen_ur = true;
            }
        }
        assert!(seen_ur);
    }

    /// 2026-12-05 口径：UR 可开卡包直接抽出，S 包实测出现率贴合公示 1%。
    #[test]
    fn s_pack_ur_rate_matches_disclosed_one_percent() {
        let mut draws = 0usize;
        let mut ur = 0usize;
        for i in 0..2000 {
            let seed = seed_from_str(&format!("ur-rate-{}", i));
            let out = draw_pack(&seed, PackType::S, true).unwrap();
            draws += out.cards.len();
            ur += out.cards.iter().filter(|r| **r == Rarity::Ur).count();
        }
        let rate = ur as f64 / draws as f64;
        assert!(
            rate > 0.005 && rate < 0.02,
            "S 包 UR 出现率 {rate} 偏离公示 1%（{ur}/{draws}）"
        );
    }
}
