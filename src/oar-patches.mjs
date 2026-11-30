// Ship-bake v2 wire format. Keep in sync with marque-ship-baker's MIT-licensed codec.
export const OAR_PATCH_FRAME_SIZE = 47;
export const OAR_PATCH_HEADINGS = 32;
export const OAR_PATCH_PHASES = 6;
export const OAR_PATCH_MODES = Object.freeze(["ahead", "pivot-port", "pivot-starboard"]);
export const OAR_PATCH_SAIL_STATES = Object.freeze(["full", "luffing", "reefed", "furled"]);
export const MAX_OAR_PATCH_STATIONS = 12;
export const MAX_OAR_PATCH_BYTES = 4 * 1024 * 1024;
const SIGNATURE = [77, 82, 79, 50]; // MRO2
const HEADER_BYTES = 6;
const RECORD_BYTES = 6; // uint16 frame pixel, RGB, sink depth
const FRAME_PIXELS = OAR_PATCH_FRAME_SIZE ** 2;

export function oarPatchFrameCount(hasSails) {
  return (hasSails ? OAR_PATCH_SAIL_STATES.length : 1) *
    OAR_PATCH_MODES.length * OAR_PATCH_PHASES * OAR_PATCH_HEADINGS;
}

export function oarPatchFrameIndex(sail, mode, phase, heading) {
  return ((sail * OAR_PATCH_MODES.length + mode) * OAR_PATCH_PHASES + phase) * OAR_PATCH_HEADINGS + heading;
}

// Index all station prefixes once. No game frame parses untrusted bytes.
export function readOarPatches(bytes, { stationCount, hasSails }) {
  if (!(bytes instanceof Uint8Array) || bytes.length < HEADER_BYTES || bytes.length > MAX_OAR_PATCH_BYTES ||
      !SIGNATURE.every((value, index) => value === bytes[index]) ||
      !Number.isInteger(stationCount) || stationCount < 1 || stationCount > MAX_OAR_PATCH_STATIONS ||
      typeof hasSails !== "boolean" || bytes[4] !== stationCount || bytes[5] !== Number(hasSails)) {
    throw new Error("Invalid ship-bake oar patch header");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const slots = oarPatchFrameCount(hasSails) * stationCount;
  const offsets = new Uint32Array(slots + 1);
  const visibleStations = new Set();
  let offset = HEADER_BYTES;
  for (let slot = 0; slot < slots; slot++) {
    offsets[slot] = offset;
    if (offset + 2 > bytes.length) throw new Error("Truncated ship-bake oar patch count");
    const count = view.getUint16(offset, true);
    offset += 2;
    const end = offset + count * RECORD_BYTES;
    if (count > FRAME_PIXELS || end > bytes.length) throw new Error("Truncated ship-bake oar patches");
    if (count > 0) visibleStations.add(slot % stationCount);
    let previous = -1;
    for (; offset < end; offset += RECORD_BYTES) {
      const pixel = view.getUint16(offset, true);
      const x = pixel % OAR_PATCH_FRAME_SIZE, y = Math.floor(pixel / OAR_PATCH_FRAME_SIZE);
      if (pixel <= previous || x < 1 || x >= OAR_PATCH_FRAME_SIZE - 1 || y < 1 || y >= OAR_PATCH_FRAME_SIZE - 1) {
        throw new Error("Duplicate, unordered or clipped ship-bake oar pixel");
      }
      previous = pixel;
    }
  }
  if (offset !== bytes.length) throw new Error("Trailing ship-bake oar patch data");
  if (visibleStations.size !== stationCount) throw new Error("Ship-bake oar station never appears");
  offsets[slots] = offset;
  return {
    apply(color, depth, frameIndex, staffedCount, width, originX, originY) {
      const first = frameIndex * stationCount;
      for (let slot = first; slot < first + staffedCount; slot++) {
        for (let record = offsets[slot] + 2; record < offsets[slot + 1]; record += RECORD_BYTES) {
          const pixel = view.getUint16(record, true);
          const x = pixel % OAR_PATCH_FRAME_SIZE;
          const y = Math.floor(pixel / OAR_PATCH_FRAME_SIZE);
          const dest = ((originY + y) * width + originX + x) * 4;
          color[dest] = bytes[record + 2];
          color[dest + 1] = bytes[record + 3];
          color[dest + 2] = bytes[record + 4];
          color[dest + 3] = 255;
          const height = bytes[record + 5];
          depth[dest] = height;
          depth[dest + 1] = height;
          depth[dest + 2] = height;
          depth[dest + 3] = 255;
        }
      }
    }
  };
}
