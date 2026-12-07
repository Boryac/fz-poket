//! 陀螺仪掷圣杯纯规则：复用 ChaCha20Rng，默认 50% 圣杯 / 35% 笑杯 / 15% 阴杯。
use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha20Rng;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DivinationResult {
    Shengbei,
    Xiaobei,
    Yinbei,
}

impl DivinationResult {
    pub fn as_str(&self) -> &'static str {
        match self {
            DivinationResult::Shengbei => "shengbei",
            DivinationResult::Xiaobei => "xiaobei",
            DivinationResult::Yinbei => "yinbei",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct DivinationWeights {
    pub shengbei: f64,
    pub xiaobei: f64,
    pub yinbei: f64,
}

impl Default for DivinationWeights {
    fn default() -> Self {
        Self {
            shengbei: 0.50,
            xiaobei: 0.35,
            yinbei: 0.15,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DivinationOutcome {
    pub result: DivinationResult,
    pub roll: f64,
    pub seed: String,
}

pub fn roll_divination(seed: &[u8; 32], weights: DivinationWeights) -> DivinationOutcome {
    let mut rng = ChaCha20Rng::from_seed(*seed);
    let s = weights.shengbei.max(0.0);
    let x = weights.xiaobei.max(0.0);
    let y = weights.yinbei.max(0.0);
    let total = s + x + y;
    let roll = rng.random::<f64>();
    let result = if total <= 0.0 {
        DivinationResult::Shengbei
    } else {
        let p = roll * total;
        if p < s {
            DivinationResult::Shengbei
        } else if p < s + x {
            DivinationResult::Xiaobei
        } else {
            DivinationResult::Yinbei
        }
    };
    DivinationOutcome {
        result,
        roll,
        seed: seed.iter().map(|b| format!("{:02x}", b)).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seed_from_u64(n: u64) -> [u8; 32] {
        let mut out = [0u8; 32];
        out[..8].copy_from_slice(&n.to_le_bytes());
        out
    }

    #[test]
    fn divination_is_deterministic_and_matches_weights() {
        let s = seed_from_u64(42);
        let a = roll_divination(&s, DivinationWeights::default());
        let b = roll_divination(&s, DivinationWeights::default());
        assert_eq!(a.result, b.result);
        assert_eq!(a.roll, b.roll);

        let mut counts = [0usize; 3];
        for i in 0..3000 {
            let r = roll_divination(&seed_from_u64(i), DivinationWeights::default());
            match r.result {
                DivinationResult::Shengbei => counts[0] += 1,
                DivinationResult::Xiaobei => counts[1] += 1,
                DivinationResult::Yinbei => counts[2] += 1,
            }
        }
        let p0 = counts[0] as f64 / 3000.0;
        let p1 = counts[1] as f64 / 3000.0;
        let p2 = counts[2] as f64 / 3000.0;
        assert!((p0 - 0.50).abs() < 0.04, "shengbei={p0}");
        assert!((p1 - 0.35).abs() < 0.04, "xiaobei={p1}");
        assert!((p2 - 0.15).abs() < 0.04, "yinbei={p2}");
    }
}
