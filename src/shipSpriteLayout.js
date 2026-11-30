export const SHIP_SPRITE_FRAME_SIZE = 47;
export const SHIP_SPRITE_RENDER_SIZE = SHIP_SPRITE_FRAME_SIZE * 2;
export const SHIP_SPRITE_CAMERA_EXTENT = 1.62;
export const SHIP_SPRITE_CAMERA_Y = 4.2;
export const SHIP_SPRITE_CAMERA_Z = 4.2;
export const SHIP_SHADOW_FRAME_SIZE = SHIP_SPRITE_FRAME_SIZE * 2 + 1;
export const SHIP_SPRITE_SHEET_COLS = 8;
export const SHIP_SPRITE_HEADINGS = 32;
export const SHIP_SPRITE_HEADING_SUFFIX = `${SHIP_SPRITE_HEADINGS}-headings`;
export const SHIP_SPRITE_SHEET_ROWS = Math.ceil(SHIP_SPRITE_HEADINGS / SHIP_SPRITE_SHEET_COLS);
export const SHIP_SPRITE_SHEET_WIDTH = SHIP_SPRITE_FRAME_SIZE * SHIP_SPRITE_SHEET_COLS;
export const SHIP_SPRITE_SHEET_HEIGHT = SHIP_SPRITE_FRAME_SIZE * SHIP_SPRITE_SHEET_ROWS;

// Baked sheets turn counterclockwise; screen coordinates have positive Y
// down. Drawing and projectile silhouettes select the same frame; physical
// hulls project their stable body model continuously through this camera.
export function shipHeadingFrameForScreenDirection(heading, headingCount = SHIP_SPRITE_HEADINGS) {
  if (!heading || !Number.isFinite(heading.x) || !Number.isFinite(heading.y)) {
    throw new Error("Ship sprite heading requires finite screen coordinates");
  }
  if (!Number.isInteger(headingCount) || headingCount <= 0) {
    throw new Error(`Invalid ship sprite heading count: ${headingCount}`);
  }
  const angle = Math.atan2(-heading.y, heading.x);
  const raw = Math.round(angle / (Math.PI * 2) * headingCount);
  return ((raw % headingCount) + headingCount) % headingCount;
}
