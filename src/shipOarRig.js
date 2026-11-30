export const SHIP_ROWING_FRAME_COUNT = 6;
export const SHIP_ROWING_MODE_IDLE = "idle";
export const SHIP_ROWING_MODE_AHEAD = "ahead";
export const SHIP_ROWING_MODE_ASTERN = "astern";
export const SHIP_ROWING_MODE_PIVOT_PORT = "pivot-port";
export const SHIP_ROWING_MODE_PIVOT_STARBOARD = "pivot-starboard";

export const SHIP_ROWING_MODES = Object.freeze([
  SHIP_ROWING_MODE_IDLE,
  SHIP_ROWING_MODE_AHEAD,
  SHIP_ROWING_MODE_ASTERN,
  SHIP_ROWING_MODE_PIVOT_PORT,
  SHIP_ROWING_MODE_PIVOT_STARBOARD
]);

const ROWING_PHASES = Object.freeze([
  Object.freeze({ sweep: 1, lift: 1 }),
  Object.freeze({ sweep: 0.74, lift: 0.12 }),
  Object.freeze({ sweep: 0.18, lift: -0.9 }),
  Object.freeze({ sweep: -0.56, lift: -1 }),
  Object.freeze({ sweep: -1, lift: 0 }),
  Object.freeze({ sweep: -0.28, lift: 1 })
]);

export function rowingOarPose(frameIndex, options = {}) {
  if (!Number.isInteger(frameIndex)) throw new Error(`Rowing frame must be an integer: ${frameIndex}`);
  const sweepScale = options.sweepScale ?? 0.46;
  const liftScale = options.liftScale ?? 0.1;
  const strokeDirection = options.strokeDirection ?? 1;
  if (!Number.isFinite(sweepScale) || sweepScale <= 0) {
    throw new Error(`Rowing sweep scale must be positive: ${sweepScale}`);
  }
  if (!Number.isFinite(liftScale) || liftScale <= 0) {
    throw new Error(`Rowing lift scale must be positive: ${liftScale}`);
  }
  if (strokeDirection !== 1 && strokeDirection !== -1) {
    throw new Error(`Rowing stroke direction must be 1 or -1: ${strokeDirection}`);
  }
  const phase = ((frameIndex % SHIP_ROWING_FRAME_COUNT) + SHIP_ROWING_FRAME_COUNT) % SHIP_ROWING_FRAME_COUNT;
  return Object.freeze({
    sweep: ROWING_PHASES[phase].sweep * sweepScale * strokeDirection,
    lift: ROWING_PHASES[phase].lift * liftScale
  });
}

export function normalizeShipRowingMode(value) {
  if (!SHIP_ROWING_MODES.includes(value)) {
    throw new Error(`Unknown ship rowing mode: ${value}`);
  }
  return value;
}

export function rowingBankStrokeDirection(mode, side) {
  if (side !== -1 && side !== 1) throw new Error(`Ship oar-bank side must be -1 or 1: ${side}`);
  const normalized = normalizeShipRowingMode(mode);
  if (normalized === SHIP_ROWING_MODE_AHEAD) return 1;
  if (normalized === SHIP_ROWING_MODE_PIVOT_STARBOARD) return side < 0 ? 1 : -1;
  if (normalized === SHIP_ROWING_MODE_PIVOT_PORT) return side < 0 ? -1 : 1;
  throw new Error(`Ship oar banks cannot stroke in rowing mode: ${normalized}`);
}

// Logical art stations represent banks, not literal people. Select a nested,
// evenly distributed set so a casualty never reshuffles every surviving oar.
export function staffedOarStations(stationCount, staffedCount) {
  if (!Number.isInteger(stationCount) || stationCount < 1 ||
      !Number.isInteger(staffedCount) || staffedCount < 0 || staffedCount > stationCount) {
    throw new Error("Invalid staffed oar station count");
  }
  const remaining = new Set(Array.from({ length: stationCount }, (_, index) => index));
  const chosen = [];
  while (chosen.length < staffedCount) {
    let best = -1, distance = -1;
    for (const index of remaining) {
      const score = chosen.length === 0 ? -Math.abs(index - (stationCount - 1) / 2) :
        Math.min(...chosen.map(other => Math.abs(index - other)));
      if (score > distance || best === -1) { best = index; distance = score; }
    }
    chosen.push(best); remaining.delete(best);
  }
  return chosen;
}

// Geometry in the shared production oar bake. The supplied vector is a
// Three.js Vector3; use its own constructor for the same arithmetic everywhere.
export function makeOarStationTriangles({ pivot, side, bankIndex }, config, frameIndex, rowingMode, poseOptions = {}) {
  const Vector3 = pivot.constructor;
  const { sweep, lift } = rowingOarPose(frameIndex, {
    ...poseOptions, strokeDirection: rowingBankStrokeDirection(rowingMode, side)
  });
  const inboardLength = config.inboardLength ?? 0;
  const shaftStart = inboardLength === 0 ? pivot : new Vector3(
    pivot.x - side * inboardLength * Math.cos(sweep),
    pivot.y,
    pivot.z - inboardLength * Math.sin(sweep)
  );
  const shaftEnd = new Vector3(
    pivot.x + side * config.shaftLength * Math.cos(sweep),
    pivot.y + lift,
    pivot.z + config.shaftLength * Math.sin(sweep)
  );
  const bladeEnd = shaftEnd.clone().add(new Vector3(
    side * config.bladeLength * Math.cos(sweep),
    lift * 0.35,
    config.bladeLength * Math.sin(sweep)
  ));
  const feature = `oar:${side}:${bankIndex}`;
  return [
    ...makePrismTriangles(shaftStart, shaftEnd, config.shaftRadius, { r: 140, g: 86, b: 48 }, 5, feature),
    ...makePrismTriangles(shaftEnd, bladeEnd, config.bladeRadius, { r: 111, g: 68, b: 44 }, 5, feature)
  ];
}

export function makePrismTriangles(start, end, radius, color, sides, rasterFeature = null) {
  const Vector3 = start.constructor;
  const axis = end.clone().sub(start).normalize();
  const reference = Math.abs(axis.y) < 0.9
    ? new Vector3(0, 1, 0)
    : new Vector3(0, 0, 1);
  const u = new Vector3().crossVectors(axis, reference).normalize().multiplyScalar(radius);
  const v = new Vector3().crossVectors(axis, u).normalize().multiplyScalar(radius);
  const rings = [start, end].map((center) => Array.from({ length: sides }, (_, index) => {
    const angle = index / sides * Math.PI * 2;
    return center.clone()
      .addScaledVector(u, Math.cos(angle))
      .addScaledVector(v, Math.sin(angle));
  }));
  const triangles = [];
  const addTriangle = (a, b, c) => triangles.push({
    points: [a.clone(), b.clone(), c.clone()],
    uvs: null,
    color,
    textureSampler: null,
    rasterFeature
  });
  for (let index = 0; index < sides; index++) {
    const next = (index + 1) % sides;
    addTriangle(rings[0][index], rings[1][index], rings[1][next]);
    addTriangle(rings[0][index], rings[1][next], rings[0][next]);
    addTriangle(start, rings[0][next], rings[0][index]);
    addTriangle(end, rings[1][index], rings[1][next]);
  }
  return triangles;
}
