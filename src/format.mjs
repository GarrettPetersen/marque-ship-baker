export const FRAME_SIZE = 47;
export const HEADINGS = 32;
export const COLUMNS = 8;
export const SHEET_WIDTH = FRAME_SIZE * COLUMNS;
export const SHEET_HEIGHT = FRAME_SIZE * (HEADINGS / COLUMNS);
export const LUFFING_PHASES = 6;
export const STATES = ["full", "reefed", "furled",
  ...Array.from({ length: LUFFING_PHASES }, (_, i) => `luffing-${i}`)];
export const ATLAS_HEIGHT = SHEET_HEIGHT * STATES.length;
export const DOCK_WIDTH = 960;
export const DOCK_HEIGHT = 480;
export const WATERLINE_DEPTH_BYTE = 128;
export const MAX_ATLAS_BYTES = 4 * 1024 * 1024;

export function requireRecord(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) throw new Error(`Unexpected fields in ${label}`);
}

export function shipBakeDefinition(config) {
  return {
    version: config.oars ? 2 : 1,
    id: `${config.packId}:ship`,
    baseShipSlug: config.baseShipSlug,
    image: "ships/color.png",
    sinkDepth: "ships/sink-depth.png",
    ...(config.oars ? { rowing: { stationCount: config.oars.stations.length, patches: "ships/oars.bin" } } : {})
  };
}
