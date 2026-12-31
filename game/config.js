// Port of starfury/config.py (the numbers the game rules use).
export const W = 1280, H = 720;
export const FAR = 420.0, NEAR = 1.0;
export const PLAY_X = 15.0, PLAY_Y = 8.0, SPAWN_Z = 120.0, DESPAWN_Z = -14.0;
export const BOSS_LEVEL_EVERY = 10, WAVES_PER_STAGE = 2;
export const STAGES = [["Earth Orbit", "earth"], ["Lunar Surface", "moon"], ["Gas Giant", "gas"], ["Red Planet", "mars"], ["Nebula", "nebula"], ["Deep Field", "deepfield"]];
export const STAGE_NAMES = STAGES.map((s) => s[0]);
export const stageForWave = (wave) => Math.floor((Math.max(1, wave) - 1) / WAVES_PER_STAGE) % STAGES.length;
export const levelStrength = (level) => Math.trunc(Math.min(40, 1 + (level - 1) * 0.35));
export const QUALITY = {
  Low: { bloom: false, particles: 0.35, cap: 450, stars: 90, smooth: false, fg: 0, shadow: false },
  Medium: { bloom: false, particles: 0.8, cap: 1000, stars: 200, smooth: true, fg: 2, shadow: false },
  High: { bloom: true, particles: 1.6, cap: 3000, stars: 520, smooth: true, fg: 5, shadow: false },
};
export function ramp(wave) {
  const k = Math.max(0, wave - 1);
  return { hp: Math.min(3.2, 0.85 + 0.07 * k), count: Math.min(2.3, 0.80 + 0.07 * k), fire: Math.min(2.2, 0.75 + 0.06 * k), dmg: Math.min(1.7, 0.85 + 0.04 * k), speed: Math.min(1.5, 1.0 + 0.03 * k) };
}
export const LEVEL_COUNT = 600;
export const levelRamp = (level) => ramp(1 + Math.trunc((level - 1) * 0.12));
// neon palette
export const CYAN = [0, 240, 255], PINK = [255, 40, 170], PURPLE = [150, 70, 255], YELLOW = [255, 225, 90], GREEN = [90, 255, 150],
  RED = [255, 70, 80], ORANGE = [255, 140, 40], WHITE = [235, 235, 255], GREY = [168, 168, 205];
