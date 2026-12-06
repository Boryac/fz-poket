//! 答题对战的纯规则：角色题库偏向、赌注换算、分差奖励档位。
//!
//! 这些常量是服务端权威规则的唯一来源；edge 通过 fz-service 的
//! `/battle/config`、`/battle/stake`、`/battle/reward` 读取，前端只做展示。

use serde::{Deserialize, Serialize};

pub const BATTLE_CONFIG_VERSION: &str = "2026-12-05.1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattleCharacter {
    pub id: &'static str,
    pub name: &'static str,
    /// 题库分类 key，与 edge 导入的 questions.json 一致。
    pub category: &'static str,
    pub category_label: &'static str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StakeRule {
    pub rarity: &'static str,
    /// 需要消耗的副本数。
    pub copies: u32,
    /// 获胜时基础抽取张数。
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
    /// 轮到玩家答题时，其偏好题库被抽中的百分比。
    pub preferred_percent: u32,
    pub reveal_ms: u32,
    pub round_break_ms: u32,
    pub match_start_ms: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattleReward {
    pub rarity: &'static str,
    pub draws: u32,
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
        BattleCharacter {
            id: "rongrong",
            name: "榕榕",
            category: "history",
            category_label: "历史",
        },
        BattleCharacter {
            id: "xiaofang",
            name: "小坊",
            category: "figures",
            category_label: "人物",
        },
        BattleCharacter {
            id: "xiangxiang",
            name: "巷巷",
            category: "landmarks",
            category_label: "地标",
        },
        BattleCharacter {
            id: "qiqi",
            name: "漆漆",
            category: "heritage",
            category_label: "非遗",
        },
        BattleCharacter {
            id: "yuwan",
            name: "鱼丸",
            category: "food",
            category_label: "美食",
        },
        BattleCharacter {
            id: "fufu",
            name: "福福",
            category: "folk",
            category_label: "民俗",
        },
    ]
}

pub fn stake_rules() -> Vec<StakeRule> {
    vec![
        StakeRule {
            rarity: "N",
            copies: 10,
            draws: 1,
        },
        StakeRule {
            rarity: "R",
            copies: 5,
            draws: 1,
        },
        StakeRule {
            rarity: "SR",
            copies: 1,
            draws: 1,
        },
        StakeRule {
            rarity: "SSR",
            copies: 1,
            draws: 2,
        },
    ]
}

pub fn gap_tiers() -> Vec<GapTier> {
    vec![
        GapTier {
            min_gap: 1,
            max_gap: 3,
            rarity: "R",
        },
        GapTier {
            min_gap: 4,
            max_gap: 6,
            rarity: "SR",
        },
        GapTier {
            min_gap: 7,
            max_gap: 8,
            rarity: "SSR",
        },
        GapTier {
            min_gap: 9,
            max_gap: 10,
            rarity: "UR",
        },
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

/// 按稀有度返回赌注规则。UR 明确禁止下注。
pub fn stake_rule(rarity: &str) -> Result<StakeRule, BattleError> {
    stake_rules()
        .into_iter()
        .find(|rule| rule.rarity.eq_ignore_ascii_case(rarity))
        .ok_or(BattleError::InvalidRarity)
}

/// 由「分差 + 胜者自己的赌注」求奖励。抽取数量只看赌注，稀有度只看分差。
pub fn reward_for(stake_rarity: &str, score_gap: u32) -> Result<BattleReward, BattleError> {
    if score_gap == 0 {
        return Err(BattleError::InvalidGap);
    }
    let stake = stake_rule(stake_rarity)?;
    let tier = gap_tiers()
        .into_iter()
        .find(|tier| score_gap >= tier.min_gap && score_gap <= tier.max_gap)
        .unwrap_or(GapTier {
            min_gap: 9,
            max_gap: 10,
            rarity: "UR",
        });
    Ok(BattleReward {
        rarity: tier.rarity,
        draws: stake.draws,
    })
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
        assert!(stake_rule("invalid").is_err());
    }

    #[test]
    fn gap_tiers_cover_one_to_ten() {
        for gap in 1..=10 {
            assert!(reward_for("SR", gap).is_ok(), "gap {gap} must resolve");
        }
        assert_eq!(reward_for("SR", 1).unwrap().rarity, "R");
        assert_eq!(reward_for("SR", 3).unwrap().rarity, "R");
        assert_eq!(reward_for("SR", 4).unwrap().rarity, "SR");
        assert_eq!(reward_for("SR", 6).unwrap().rarity, "SR");
        assert_eq!(reward_for("SR", 7).unwrap().rarity, "SSR");
        assert_eq!(reward_for("SR", 8).unwrap().rarity, "SSR");
        assert_eq!(reward_for("SR", 9).unwrap().rarity, "UR");
        assert_eq!(reward_for("SR", 10).unwrap().rarity, "UR");
    }

    #[test]
    fn ssr_stake_doubles_draw_count_but_not_rarity() {
        let reward = reward_for("SSR", 5).unwrap();
        assert_eq!(reward.rarity, "SR");
        assert_eq!(reward.draws, 2);
        assert_eq!(reward_for("SR", 5).unwrap().draws, 1);
    }

    #[test]
    fn zero_gap_is_rejected() {
        assert!(reward_for("SR", 0).is_err());
    }
}
