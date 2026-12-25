// Deterministic 350-500m (70-100 world units) spatial-hash AOI tier classifier.
// Near tier: 60Hz full updates | Mid tier: 20Hz | Far tier (<=500m): 10Hz.

use sim_core::MAX_SEATS;
use std::collections::BTreeMap;

pub const AOI_CELL_UNITS: f32 = 20.0; // 100m cell (1 unit = 5m)
pub const AOI_NEAR_UNITS: f32 = 70.0; // 350m
pub const AOI_MID_UNITS: f32 = 85.0; // 425m
pub const AOI_FAR_UNITS: f32 = 100.0; // 500m

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AoiTier {
    Near60Hz = 1,
    Mid20Hz = 3,
    Far10Hz = 6,
    Cull = 0,
}

pub struct SpatialAoi {
    cells: BTreeMap<(i32, i32), Vec<usize>>,
}

impl Default for SpatialAoi {
    fn default() -> Self {
        Self::new()
    }
}

impl SpatialAoi {
    pub fn new() -> Self {
        Self {
            cells: BTreeMap::new(),
        }
    }

    pub fn rebuild(&mut self, occupied: &[u8; MAX_SEATS], x: &[f32; MAX_SEATS], z: &[f32; MAX_SEATS]) {
        self.cells.clear();
        for (id, &occ) in occupied.iter().enumerate() {
            if occ == 0 {
                continue;
            }
            let cx = (x[id] / AOI_CELL_UNITS).floor() as i32;
            let cz = (z[id] / AOI_CELL_UNITS).floor() as i32;
            self.cells.entry((cx, cz)).or_default().push(id);
        }
    }

    pub fn tier_for(dx: f32, dz: f32) -> AoiTier {
        let d2 = dx * dx + dz * dz;
        if d2 <= AOI_NEAR_UNITS * AOI_NEAR_UNITS {
            AoiTier::Near60Hz
        } else if d2 <= AOI_MID_UNITS * AOI_MID_UNITS {
            AoiTier::Mid20Hz
        } else if d2 <= AOI_FAR_UNITS * AOI_FAR_UNITS {
            AoiTier::Far10Hz
        } else {
            AoiTier::Cull
        }
    }

    pub fn should_send(&self, tick: u32, seat: usize, ox: f32, oz: f32, tx: f32, tz: f32) -> bool {
        match Self::tier_for(tx - ox, tz - oz) {
            AoiTier::Near60Hz => true,
            AoiTier::Mid20Hz => (tick as usize + seat).is_multiple_of(3),
            AoiTier::Far10Hz => (tick as usize + seat).is_multiple_of(6),
            AoiTier::Cull => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aoi_tiers_match_350m_to_500m_spec() {
        assert_eq!(SpatialAoi::tier_for(0.0, 50.0), AoiTier::Near60Hz);
        assert_eq!(SpatialAoi::tier_for(0.0, 70.0), AoiTier::Near60Hz);
        assert_eq!(SpatialAoi::tier_for(0.0, 80.0), AoiTier::Mid20Hz);
        assert_eq!(SpatialAoi::tier_for(0.0, 95.0), AoiTier::Far10Hz);
        assert_eq!(SpatialAoi::tier_for(0.0, 120.0), AoiTier::Cull);
    }
}
