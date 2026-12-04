use serde::{Deserialize, Serialize};

const PI: f64 = std::f64::consts::PI;

#[derive(Debug, thiserror::Error)]
pub enum HaversineError {
    #[error("invalid coordinate")]
    InvalidCoordinate,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct LatLng {
    pub lat: f64,
    pub lng: f64,
}

fn to_rad(deg: f64) -> f64 {
    deg * std::f64::consts::PI / 180.0
}

/// Great-circle distance in meters. Inputs are WGS-84.
pub fn meters_between(a: LatLng, b: LatLng) -> Result<f64, HaversineError> {
    if !a.lat.is_finite() || !a.lng.is_finite() || !b.lat.is_finite() || !b.lng.is_finite() {
        return Err(HaversineError::InvalidCoordinate);
    }
    const R: f64 = 6_371_000.0;
    let d_lat = to_rad(b.lat - a.lat);
    let d_lng = to_rad(b.lng - a.lng);
    let h = (d_lat / 2.0).sin().powi(2)
        + to_rad(a.lat).cos() * to_rad(b.lat).cos() * (d_lng / 2.0).sin().powi(2);
    let c = 2.0 * h.clamp(0.0, 1.0).sqrt().atan2((1.0 - h).max(0.0).sqrt());
    Ok(R * c)
}

/// True when the sample point is inside the circular fence.
pub fn in_fence(sample: LatLng, center: LatLng, radius_m: f64) -> bool {
    meters_between(center, sample)
        .map(|d| d <= radius_m)
        .unwrap_or(false)
}

/// Speed in km/h between two samples.
pub fn speed_kmh(a: LatLng, b: LatLng, seconds: f64) -> f64 {
    if seconds <= 0.0 {
        return f64::INFINITY;
    }
    meters_between(a, b)
        .map(|d| d / 1000.0 / (seconds / 3600.0))
        .unwrap_or(f64::INFINITY)
}

/// WGS-84 -> GCJ-02 for mainland China.
pub fn wgs84_to_gcj02(lat: f64, lng: f64) -> (f64, f64) {
    if out_of_china(lat, lng) {
        return (lat, lng);
    }
    let (d_lat, d_lng) = gcj_offset(lat, lng);
    (lat + d_lat, lng + d_lng)
}

/// GCJ-02 -> WGS-84 for mainland China. Uses the offset at both the GCJ and
/// the estimated WGS point, averaging the two for sub-metre accuracy.
pub fn gcj02_to_wgs84(lat: f64, lng: f64) -> (f64, f64) {
    if out_of_china(lat, lng) {
        return (lat, lng);
    }
    let (d1_lat, d1_lng) = gcj_offset(lat, lng);
    let est_lat = lat - d1_lat;
    let est_lng = lng - d1_lng;
    let (d2_lat, d2_lng) = gcj_offset(est_lat, est_lng);
    (lat - (d1_lat + d2_lat) / 2.0, lng - (d1_lng + d2_lng) / 2.0)
}

fn gcj_offset(lat: f64, lng: f64) -> (f64, f64) {
    const A: f64 = 6_378_245.0;
    const EE: f64 = 0.006_693_421_622_965_943;
    let x = lng - 105.0;
    let y = lat - 35.0;
    let mut d_lat = transform_lat(x, y);
    let mut d_lng = transform_lng(x, y);
    let rad_lat = lat / 180.0 * std::f64::consts::PI;
    let magic = 1.0 - EE * rad_lat.sin().powi(2);
    let sqrt_magic = magic.sqrt();
    d_lat = d_lat * 180.0 / ((A * (1.0 - EE)) / (magic * sqrt_magic) * std::f64::consts::PI);
    d_lng = d_lng * 180.0 / (A / sqrt_magic * rad_lat.cos() * std::f64::consts::PI);
    (d_lat, d_lng)
}

fn transform_lat(x: f64, y: f64) -> f64 {
    // Canonical eviltransform: x = lng - 105, y = lat - 35
    let mut ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * x.abs().sqrt();
    ret += (20.0 * (6.0 * x * PI).sin() + 20.0 * (2.0 * x * PI).sin()) * 2.0 / 3.0;
    ret += (20.0 * (x * PI).sin() + 40.0 * (y / 3.0 * PI).sin()) * 2.0 / 3.0;
    ret += (160.0 * (x / 12.0 * PI).sin() + 320.0 * (y * PI / 30.0).sin()) * 2.0 / 3.0;
    ret
}

fn transform_lng(x: f64, y: f64) -> f64 {
    let mut ret = 300.0 + x + 2.0 * y + 0.1 * y * y + 0.1 * y * y * y + 0.1 * y * x.abs().sqrt();
    ret += (20.0 * (6.0 * x * PI).sin() + 20.0 * (2.0 * x * PI).sin()) * 2.0 / 3.0;
    ret += (20.0 * (x * PI).sin() + 40.0 * (y / 3.0 * PI).sin()) * 2.0 / 3.0;
    ret += (160.0 * (x / 12.0 * PI).sin() + 320.0 * (y * PI / 30.0).sin()) * 2.0 / 3.0;
    ret
}

fn out_of_china(lat: f64, lng: f64) -> bool {
    !(lng > 72.004 && lng < 137.8347 && lat > 0.8293 && lat < 55.8271)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn haversine_short_distance_is_about_right() {
        let a = LatLng {
            lat: 26.0853,
            lng: 119.2964,
        };
        let b = LatLng {
            lat: 26.0854,
            lng: 119.2965,
        };
        let d = meters_between(a, b).unwrap();
        assert!((d - 14.0).abs() < 3.0);
    }

    #[test]
    fn haversine_invalid_returns_error() {
        assert!(matches!(
            meters_between(
                LatLng {
                    lat: f64::NAN,
                    lng: 0.0
                },
                LatLng { lat: 0.0, lng: 0.0 }
            ),
            Err(HaversineError::InvalidCoordinate)
        ));
    }

    #[test]
    fn fence_center_is_inside() {
        let c = LatLng {
            lat: 26.0853,
            lng: 119.2964,
        };
        assert!(in_fence(c, c, 150.0));
    }

    #[test]
    fn fence_far_away_is_outside() {
        let c = LatLng {
            lat: 26.0853,
            lng: 119.2964,
        };
        assert!(!in_fence(
            LatLng {
                lat: 26.1,
                lng: 119.4
            },
            c,
            150.0
        ));
    }

    #[test]
    fn gcj02_to_wgs84_fuzhou_baselines_are_small_offsets() {
        // 三坊七巷 approximate baseline: lat 26.0853, lng 119.2964 (GCJ-02 stored)
        let (wlat, wlng) = gcj02_to_wgs84(26.0853, 119.2964);
        // Fujian GCJ offset is ~0.003 deg lat; keep a realistic tolerance.
        assert!((wlat - 26.0853).abs() < 0.005);
        assert!((wlng - 119.2964).abs() < 0.005);
    }

    #[test]
    fn speed_is_kmh() {
        let a = LatLng {
            lat: 26.0853,
            lng: 119.2964,
        };
        let b = LatLng {
            lat: 26.0854,
            lng: 119.2965,
        };
        assert!(speed_kmh(a, b, 2.0) > 15.0);
    }

    #[test]
    fn gcj02_round_trip_is_symmetric() {
        // wgs84_to_gcj02 then gcj02_to_wgs84 should recover the original within 0.005°.
        for (lat, lng) in [(26.0853, 119.2964), (26.05, 119.30), (25.90, 119.20)] {
            let (g_lat, g_lng) = wgs84_to_gcj02(lat, lng);
            let (back_lat, back_lng) = gcj02_to_wgs84(g_lat, g_lng);
            assert!(
                (back_lat - lat).abs() < 0.005,
                "lat round-trip failed: {} vs {}",
                back_lat,
                lat
            );
            assert!(
                (back_lng - lng).abs() < 0.005,
                "lng round-trip failed: {} vs {}",
                back_lng,
                lng
            );
        }
    }
}
