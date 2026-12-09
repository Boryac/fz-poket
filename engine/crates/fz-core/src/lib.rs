pub mod battle;
pub mod divination;
pub mod economy;
pub mod gacha;
pub mod geo;
pub mod stay;

pub use divination::{DivinationOutcome, DivinationResult, DivinationWeights, roll_divination};
pub use economy::{DAILY_DECOMPOSE_LIMIT, EXCHANGE_COST, ExchangeError, can_exchange, dust_reward};
pub use gacha::{
    DrawOutcome, GachaError, PityState, draw_pack, draw_pack_with_custom_weights,
    draw_pack_with_luck, draw_pack_with_pity, highest_rarity, validate_weights,
};
pub use geo::{
    HaversineError, LatLng, gcj02_to_wgs84, in_fence, meters_between, speed_kmh, wgs84_to_gcj02,
};
pub use stay::{StayError, StayInput, StayStatus, stay_state};

pub const CONFIG_VERSION: &str = "2026-12-07.1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Rarity {
    N = 0,
    R = 1,
    Sr = 2,
    Ssr = 3,
    Ur = 4,
}

impl Rarity {
    pub fn as_str(&self) -> &'static str {
        match self {
            Rarity::N => "N",
            Rarity::R => "R",
            Rarity::Sr => "SR",
            Rarity::Ssr => "SSR",
            Rarity::Ur => "UR",
        }
    }
    pub fn weight(&self) -> u32 {
        match self {
            Rarity::N => 100,
            Rarity::R => 100,
            Rarity::Sr => 100,
            Rarity::Ssr => 100,
            Rarity::Ur => 100,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PackType {
    S,
    A,
    B,
}

#[derive(Debug, Clone, Copy)]
pub struct PityThresholds {
    pub r: Option<u32>,
    pub sr: Option<u32>,
    pub ssr: Option<u32>,
    pub ur: Option<u32>,
}

impl PackType {
    pub fn as_str(&self) -> &'static str {
        match self {
            PackType::S => "S",
            PackType::A => "A",
            PackType::B => "B",
        }
    }
    pub fn count_range(&self) -> (u32, u32) {
        match self {
            PackType::S => (3, 5),
            PackType::A => (2, 3),
            PackType::B => (1, 2),
        }
    }
    pub fn max_rarity(&self) -> Rarity {
        match self {
            PackType::B => Rarity::Sr,
            PackType::A => Rarity::Ssr,
            PackType::S => Rarity::Ur,
        }
    }
    pub fn weights(&self) -> &'static [(Rarity, f64)] {
        match self {
            // 榕城囊（B级）：N 91.8% / R 6.0% / SR 2.2%（最高 SR）
            PackType::B => &[
                (Rarity::N, 0.918),
                (Rarity::R, 0.060),
                (Rarity::Sr, 0.022),
            ],
            // 闽都匣（A级）：N 89.1% / R 8.0% / SR 2.7% / SSR 0.2%（绝对不出 UR）
            PackType::A => &[
                (Rarity::N, 0.891),
                (Rarity::R, 0.080),
                (Rarity::Sr, 0.027),
                (Rarity::Ssr, 0.002),
            ],
            // 坊巷珍匣（S级）：N 84.2% / R 10.0% / SR 5.5% / SSR 0.2% / UR 0.1%
            PackType::S => &[
                (Rarity::N, 0.842),
                (Rarity::R, 0.100),
                (Rarity::Sr, 0.055),
                (Rarity::Ssr, 0.002),
                (Rarity::Ur, 0.001),
            ],
        }
    }
    pub fn pity_thresholds(&self) -> PityThresholds {
        match self {
            PackType::B => PityThresholds {
                r: Some(10),
                sr: Some(50),
                ssr: None,
                ur: None,
            },
            PackType::A => PityThresholds {
                r: Some(10),
                sr: None,
                ssr: Some(200),
                ur: None,
            },
            PackType::S => PityThresholds {
                r: Some(10),
                sr: Some(100),
                ssr: None,
                ur: Some(500),
            },
        }
    }
    pub fn guaranteed_r_plus(&self) -> bool {
        false
    }
    pub fn pity_10_ssr(&self) -> bool {
        false
    }
}
