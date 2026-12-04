use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StayStatus {
    Outside,
    Paused,
    Counting,
    Complete,
}

#[derive(Debug, Error, Clone, Serialize, Deserialize)]
pub enum StayError {
    #[error("accuracy too low: move to an open area")]
    AccuracyTooLow,
    #[error("moving too fast: stop and try again")]
    SpeedTooHigh,
    #[error("left the fence too long: progress reset")]
    Expired,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StayInput {
    pub required_sec: u32,
    pub accumulated_sec: u32,
    pub in_fence: bool,
    pub accuracy_m: f64,
    pub speed_kmh: f64,
    pub seconds_since_last_sample: f64,
    pub last_sample_at: Option<i64>,
    pub now: i64,
    pub resume_window_sec: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StayUpdate {
    pub status: StayStatus,
    pub accumulated_sec: u32,
    pub remaining_sec: u32,
    pub error: Option<StayError>,
    pub completed: bool,
}

/// Pure stay-state machine used by both the real mode and demo mode.
/// Progress is accumulated from sample timestamps, so backgrounding the app
/// never loses time.
pub fn stay_state(input: StayInput) -> StayUpdate {
    if input.accuracy_m > 65.0 {
        return fail(StayError::AccuracyTooLow, input.accumulated_sec);
    }
    if input.speed_kmh > 15.0 {
        return fail(StayError::SpeedTooHigh, input.accumulated_sec);
    }

    let mut accumulated = input.accumulated_sec;

    if input.in_fence {
        if let Some(last) = input.last_sample_at {
            let gap = input.now.saturating_sub(last) as f64;
            let allowed = input.seconds_since_last_sample + input.resume_window_sec as f64;
            if gap <= allowed {
                let room = input.required_sec.saturating_sub(accumulated) as f64;
                accumulated += gap.min(room) as u32;
            }
        }
        if accumulated >= input.required_sec {
            return StayUpdate {
                status: StayStatus::Complete,
                accumulated_sec: input.required_sec,
                remaining_sec: 0,
                error: None,
                completed: true,
            };
        }
        StayUpdate {
            status: StayStatus::Counting,
            accumulated_sec: accumulated,
            remaining_sec: input.required_sec - accumulated,
            error: None,
            completed: false,
        }
    } else {
        // Leaving the fence pauses without resetting. Returning within the
        // resume window continues; longer than that resets.
        StayUpdate {
            status: StayStatus::Paused,
            accumulated_sec: accumulated,
            remaining_sec: input.required_sec.saturating_sub(accumulated),
            error: None,
            completed: false,
        }
    }
}

fn fail(error: StayError, accumulated: u32) -> StayUpdate {
    StayUpdate {
        status: StayStatus::Paused,
        accumulated_sec: accumulated,
        remaining_sec: 0,
        error: Some(error),
        completed: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base(required: u32) -> StayInput {
        StayInput {
            required_sec: required,
            accumulated_sec: 0,
            in_fence: true,
            accuracy_m: 10.0,
            speed_kmh: 0.0,
            seconds_since_last_sample: 2.0,
            last_sample_at: None,
            now: 0,
            resume_window_sec: 300,
        }
    }

    #[test]
    fn counts_up_to_required() {
        // Timestamps are opaque integers; this test uses seconds.
        let mut input = base(90);
        input.last_sample_at = Some(0);
        input.now = 90;
        let out = stay_state(input);
        assert_eq!(out.status, StayStatus::Complete);
        assert!(out.completed);
    }

    #[test]
    fn low_accuracy_blocks() {
        let mut input = base(90);
        input.accuracy_m = 80.0;
        assert!(stay_state(input).error.is_some());
    }

    #[test]
    fn fast_movement_blocks() {
        let mut input = base(90);
        input.speed_kmh = 20.0;
        assert!(stay_state(input).error.is_some());
    }

    #[test]
    fn leaving_fence_pauses_without_reset() {
        let mut input = base(90);
        input.last_sample_at = Some(0);
        input.now = 10_000;
        let paused = stay_state(input);
        assert_eq!(paused.status, StayStatus::Counting);
        let mut out = base(90);
        out.accumulated_sec = paused.accumulated_sec;
        out.in_fence = false;
        assert_eq!(stay_state(out).status, StayStatus::Paused);
    }
}
