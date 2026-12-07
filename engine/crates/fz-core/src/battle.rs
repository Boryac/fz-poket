//! 答题对战的纯规则：角色题库偏向、赌注换算、分差概率抽卡奖励。
use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha20Rng;
use serde::{Deserialize, Serialize};

use crate::{Rarity, gacha::apply_sr_plus_bonus};

pub const BATTLE_CONFIG_VERSION: &str = "2026-12-07.1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattleCharacter {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub category_label: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StakeRule {
    pub rarity: &'static str,
    pub copies: u32,
    pub draws: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GapTier {
    pub min_gap: u32,
    pub max_gap: u32,
    pub rarity: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattleConfig {
    pub config_version: &'static str,
    pub characters: Vec<BattleCharacter>,
    pub stake_rules: Vec<StakeRule>,
    pub gap_tiers: Vec<GapTier>,
    pub question_seconds: u32,
    pub questions_per_player: u32,
    pub max_rounds: u32,
    pub preferred_percent: u32,
    pub reveal_ms: u32,
    pub round_break_ms: u32,
    pub match_start_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattleReward {
    pub rarity: String,
    pub draws: u32,
    pub rarities: Vec<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum BattleError {
    #[error("invalid battle rarity")]
    InvalidRarity,
    #[error("score gap must be positive")]
    InvalidGap,
}

pub fn characters() -> Vec<BattleCharacter> {
    vec![
        BattleCharacter { id: "rongrong", name: "榕榕", category: "history", category_label: "历史" },
        BattleCharacter { id: "xiaofang", name: "小坊", category: "figures", category_label: "人物" },
        BattleCharacter { id: "xiangxiang", name: "巷巷", category: "landmarks", category_label: "地标" },
        BattleCharacter { id: "qiqi", name: "漆漆", category: "heritage", category_label: "非遗" },
        BattleCharacter { id: "yuwan", name: "鱼丸", category: "food", category_label: "美食" },
        BattleCharacter { id: "fufu", name: "福福", category: "folk", category_label: "民俗" },
    ]
}

pub fn stake_rules() -> Vec<StakeRule> {
    vec![
        StakeRule { rarity: "N", copies: 10, draws: 1 },
        StakeRule { rarity: "R", copies: 5, draws: 1 },
        StakeRule { rarity: "SR", copies: 1, draws: 1 },
        StakeRule { rarity: "SSR", copies: 1, draws: 2 },
    ]
}

pub fn gap_tiers() -> Vec<GapTier> {
    vec![
        GapTier { min_gap: 1, max_gap: 3, rarity: "N50% / R40% / SR9.5% / SSR0.5%" },
        GapTier { min_gap: 4, max_gap: 6, rarity: "N20% / R55% / SR22% / SSR2.8% / UR0.2%" },
        GapTier { min_gap: 7, max_gap: 8, rarity: "R40% / SR50% / SSR9% / UR1%" },
        GapTier { min_gap: 9, max_gap: 10, rarity: "R15% / SR60% / SSR20% / UR5%" },
    ]
}

pub fn config() -> BattleConfig {
    BattleConfig {
        config_version: BATTLE_CONFIG_VERSION,
        characters: characters(),
        stake_rules: stake_rules(),
        gap_tiers: gap_tiers(),
        question_seconds: 15,
        questions_per_player: 10,
        max_rounds: 3,
        preferred_percent: 60,
        reveal_ms: 1500,
        round_break_ms: 4000,
        match_start_ms: 3000,
    }
}

pub fn stake_rule(rarity: &str) -> Result<StakeRule, BattleError> {
    stake_rules()
        .into_iter()
        .find(|rule| rule.rarity.eq_ignore_ascii_case(rarity))
        .ok_or(BattleError::InvalidRarity)
}

pub fn gap_weights(score_gap: u32, sr_plus_bonus: f64) -> Vec<(Rarity, f64)> {
    let mut table = match score_gap {
        1..=3 => vec![
            (Rarity::N, 0.50),
            (Rarity::R, 0.40),
            (Rarity::Sr, 0.095),
            (Rarity::Ssr, 0.005),
        ],
        4..=6 => vec![
            (Rarity::N, 0.20),
            (Rarity::R, 0.55),
            (Rarity::Sr, 0.22),
            (Rarity::Ssr, 0.028),
            (Rarity::Ur, 0.002),
        ],
        7..=8 => vec![
            (Rarity::R, 0.40),
            (Rarity::Sr, 0.50),
            (Rarity::Ssr, 0.09),
            (Rarity::Ur, 0.01),
        ],
        _ => vec![
            (Rarity::R, 0.15),
            (Rarity::Sr, 0.60),
            (Rarity::Ssr, 0.20),
            (Rarity::Ur, 0.05),
        ],
    };
    if sr_plus_bonus > 0.0 {
        apply_sr_plus_bonus(&mut table, sr_plus_bonus);
    }
    table
}

/// 按分差概率表 + 32 字节种子抽取对战奖励卡稀有度（支持连续 3 日圣杯 SR+ +10% 祝福）。
pub fn roll_rewards(
    seed: &[u8; 32],
    stake_rarity: &str,
    score_gap: u32,
    sr_plus_bonus: f64,
) -> Result<BattleReward, BattleError> {
    if score_gap == 0 {
        return Err(BattleError::InvalidGap);
    }
    let stake = stake_rule(stake_rarity)?;
    let table = gap_weights(score_gap, sr_plus_bonus);
    let total: f64 = table.iter().map(|(_, w)| *w).sum();
    let mut rng = ChaCha20Rng::from_seed(*seed);
    let mut rarities = Vec::with_capacity(stake.draws as usize);
    for _ in 0..stake.draws {
        let mut x = rng.random::<f64>() * total;
        let mut picked = table.last().map(|(r, _)| *r).unwrap_or(Rarity::R);
        for (r, w) in &table {
            if x < *w {
                picked = *r;
                break;
            }
            x -= *w;
        }
        rarities.push(picked.as_str().to_string());
    }
    let top = rarities.first().cloned().unwrap_or_else(|| "R".to_string());
    Ok(BattleReward {
        rarity: top,
        draws: stake.draws,
        rarities,
    })
}

pub fn reward_for(stake_rarity: &str, score_gap: u32) -> Result<BattleReward, BattleError> {
    let seed = [0x5au8; 32];
    roll_rewards(&seed, stake_rarity, score_gap, 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stake_table_matches_confirmed_rules() {
        assert_eq!(stake_rule("N").unwrap().copies, 10);
        assert_eq!(stake_rule("R").unwrap().copies, 5);
        assert_eq!(stake_rule("SR").unwrap().copies, 1);
        assert_eq!(stake_rule("SSR").unwrap().copies, 1);
        assert_eq!(stake_rule("SSR").unwrap().draws, 2);
        assert!(stake_rule("UR").is_err());
    }

    #[test]
    fn gap_weights_sum_to_one_and_boost_shifts_sr_plus() {
        for gap in [1, 4, 7, 9] {
            let base = gap_weights(gap, 0.0);
            let sum: f64 = base.iter().map(|(_, w)| *w).sum();
            assert!((sum - 1.0).abs() < 1e-9);

            let boosted = gap_weights(gap, 0.10);
            let b_sr: f64 = base.iter().filter(|(r, _)| *r >= Rarity::Sr).map(|(_, w)| *w).sum();
            let p_sr: f64 = boosted.iter().filter(|(r, _)| *r >= Rarity::Sr).map(|(_, w)| *w).sum();
            assert!(((p_sr - b_sr) - 0.10).abs() < 1e-9);
        }
    }

    #[test]
    fn ssr_stake_rolls_two_rewards_and_zero_gap_rejected() {
        let r = roll_rewards(&[7u8; 32], "SSR", 5, 0.0).unwrap();
        assert_eq!(r.draws, 2);
        assert_eq!(r.rarities.len(), 2);
        assert!(reward_for("SR", 0).is_err());
    }
}
