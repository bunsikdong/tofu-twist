const radians = (angle) => angle * Math.PI / 180;
export const TAU = Math.PI * 2;
export const PATH_RADIUS = 2.52;
export const SPACING = 1.86;
export const RING_SCALE = 7.55;
export const THICKNESS_SCALE = 1.66;
export const ROTATION_SPEED = 3.20;
export const DRAG_SPEED = 0.0105;
export const GAP_MARGIN = radians(8);
export const HAZARD_MARGIN = radians(4);
export const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const near = (left, right, margin) => Math.abs(wrap(left - right)) <= margin;
export const FLOORS = [
  [76, -59, 1, 'a6d184'], [-63, 50, -144, '90cbb0'], [171, 70, -52, 'b4cf83'],
  [31, -128, 128, '80bfb3'], [-132, -28, 93, 'a0c881'], [108, 4, -92, '9ac9b5'], [-17, -148, 145, 'b2ce89'],
].map(([gap, hazard, coin, color], index, all) => ({
  gap: radians(gap), hazard: radians(hazard), coin: radians(coin), color: '#' + color,
  halfHazard: radians(index % 2 ? 12 : 11), height: (all.length - index) * SPACING,
}));

export function detectSupport(profile, angle) {
  const count = profile.length;
  const index = (phase) => Math.round((wrap(phase) + TAU) / TAU * count) % count;
  const middle = profile[index(angle)];
  const samples = [middle, profile[index(angle - GAP_MARGIN)], profile[index(angle + GAP_MARGIN)]].filter(Number.isFinite);
  return samples.length ? Math.max(...samples) * THICKNESS_SCALE : null;
}

export function detectHazard(floor, angle) {
  return near(angle, floor.hazard, floor.halfHazard + HAZARD_MARGIN);
}

export function recoverRun(storage) {
  if (!storage || storage.version !== 1 || !Number.isInteger(storage.floor) || storage.floor < 0 || storage.floor > FLOORS.length ||
      !Number.isFinite(storage.rotation) || !Array.isArray(storage.coins)) return null;
  const coins = [...new Set(storage.coins)].filter((index) => Number.isInteger(index) && index >= 0 && index < FLOORS.length);
  return {version: 1, floor: storage.floor, rotation: wrap(storage.rotation), coins};
}
