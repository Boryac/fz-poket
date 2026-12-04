use serde::{Deserialize, Serialize};

use crate::Rarity;

pub const DAILY_DECOMPOSE_LIMIT: u32 = 300;
pub const EXCHANGE_COST: u32 = 120;

#[derive(Debug, thiserror::Error)]
pub enum ExchangeError {
    #[error("not enough dust")]
    NotEnoughDust,
    #[error("already owned this card")]
    AlreadyOwned,
    #[error("daily decompose limit reached")]
    DecomposeLimit,
    #[error("monthly exchange limit reached")]
    MonthlyLimit,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DustLedger {
    pub poi_id: String,
    pub amount: u32,
}

/// Dust awarded for decomposing a duplicate card.
/// SSR duplicates do not yield dust; they contribute set progress instead.
pub fn dust_reward(
    rarity: Rarity,
    is_duplicate: bool,
    earned_today: u32,
) -> Result<u32, ExchangeError> {
    if !is_duplicate {
        return Ok(0);
    }
    let reward = match rarity {
        Rarity::N | Rarity::R => 2,
        Rarity::Sr => 20,
        Rarity::Ssr => 0, // set progress, not dust
        Rarity::Ur => 0,  // never decomposable
    };
    let new_total = earned_today.saturating_add(reward);
    if new_total > DAILY_DECOMPOSE_LIMIT {
        return Err(ExchangeError::DecomposeLimit);
    }
    Ok(reward)
}

/// Validate an exchange: enough dust, not already owned, monthly cap.
pub fn can_exchange(
    dust: u32,
    owned_ids: &[String],
    target_id: &str,
    exchanges_this_month: u32,
) -> Result<(), ExchangeError> {
    if dust < EXCHANGE_COST {
        return Err(ExchangeError::NotEnoughDust);
    }
    if owned_ids.iter().any(|id| id.as_str() == target_id) {
        return Err(ExchangeError::AlreadyOwned);
    }
    if exchanges_this_month >= 2 {
        return Err(ExchangeError::MonthlyLimit);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_n_yields_two_dust() {
        assert_eq!(dust_reward(Rarity::N, true, 0).unwrap(), 2);
    }

    #[test]
    fn duplicate_sr_yields_twenty_dust() {
        assert_eq!(dust_reward(Rarity::Sr, true, 0).unwrap(), 20);
    }

    #[test]
    fn duplicate_ssr_yields_no_dust() {
        assert_eq!(dust_reward(Rarity::Ssr, true, 0).unwrap(), 0);
    }

    #[test]
    fn duplicate_ur_yields_no_dust() {
        assert_eq!(dust_reward(Rarity::Ur, true, 0).unwrap(), 0);
    }

    #[test]
    fn daily_decompose_limit_blocks() {
        let err = dust_reward(Rarity::Sr, true, DAILY_DECOMPOSE_LIMIT - 10).unwrap_err();
        assert!(matches!(err, ExchangeError::DecomposeLimit));
    }

    #[test]
    fn exchange_requires_120_dust() {
        assert!(matches!(
            can_exchange(119, &[], "card-sr-01", 0),
            Err(ExchangeError::NotEnoughDust)
        ));
        assert!(can_exchange(120, &[], "card-sr-01", 0).is_ok());
    }

    #[test]
    fn exchange_rejects_owned_card() {
        assert!(matches!(
            can_exchange(120, &["card-sr-01".to_string()], "card-sr-01", 0),
            Err(ExchangeError::AlreadyOwned)
        ));
    }

    #[test]
    fn exchange_monthly_cap_is_two() {
        assert!(matches!(
            can_exchange(120, &[], "card-sr-01", 2),
            Err(ExchangeError::MonthlyLimit)
        ));
    }
}
