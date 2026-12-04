pub mod economy;
pub mod gacha;
pub mod geo;
pub mod stay;

pub use economy::{DAILY_DECOMPOSE_LIMIT, EXCHANGE_COST, ExchangeError, can_exchange, dust_reward};
pub use gacha::{DrawOutcome, GachaError, draw_pack, draw_pack_with_luck};
pub use geo::{
    HaversineError, LatLng, gcj02_to_wgs84, in_fence, meters_between, speed_kmh, wgs84_to_gcj02,
};
pub use stay::{StayError, StayInput, StayStatus, stay_state};

pub const CONFIG_VERSION: &str = "2026-12-04.1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Rarity {
    N,
    R,
    Sr,
    Ssr,
    Ur,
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
    pub fn weights(&self) -> &'static [(Rarity, f64)] {
        match self {
            PackType::S => &[
                (Rarity::N, 0.72),
                (Rarity::R, 0.10),
                (Rarity::Sr, 0.12),
                (Rarity::Ssr, 0.05),
                (Rarity::Ur, 0.01),
            ],
            PackType::A => &[
                (Rarity::N, 0.78),
                (Rarity::R, 0.10),
                (Rarity::Sr, 0.09),
                (Rarity::Ssr, 0.03),
            ],
            PackType::B => &[
                (Rarity::N, 0.90),
                (Rarity::R, 0.06),
                (Rarity::Sr, 0.04),
            ],
        }
    }
    pub fn guaranteed_r_plus(&self) -> bool {
        matches!(self, PackType::S | PackType::A)
    }
    pub fn pity_10_ssr(&self) -> bool {
        matches!(self, PackType::S)
    }
}
