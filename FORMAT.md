# Ship bake format

See [the guide](README.md) for installation and asset preparation.

In an existing schema-2 mod with content API version 1, declare an entry as follows:

```json
{
  "entries": {
    "ship-bake": ["ship.json"],
    "historical-battle": ["scenarios/sea-trial.json"]
  },
  "locales": { "en": "en.json" },
  "resources": ["ships/color.png", "ships/sink-depth.png"]
}
```

This snippet goes under `files` in `pack.json`. The declared `ship.json` contains:

```json
{
  "version": 1,
  "id": "example.packet:ship",
  "baseShipSlug": "brigantine",
  "image": "ships/color.png",
  "sinkDepth": "ships/sink-depth.png"
}
```

The ID begins with the owning pack's ID followed by a colon. A mod supports up to two bakes, each with a distinct sail-only stock hull profile. Bakes are scoped to the historical battles declared by that pack. Scenario ship groups keep using their stock ship slug.

Both PNGs are static 376 × 1692 pixels. The nine pose blocks, from top to bottom, are full sail, reefed, furled, and luffing phases 0 through 5. Each 376 × 188 block contains 32 frames in row-major order, each 47 × 47 pixels, with eight columns. Heading zero faces right, heading eight faces down, heading sixteen faces left, and heading twenty-four faces up. Camera elevation is 45 degrees. Center each frame around the hull’s waterline origin at the center of the cell and leave the outer edge transparent.

Color and depth agree pixel for pixel on binary alpha. Opaque depth pixels use equal R, G, and B values with 128 at water level. Values below 128 are submerged and values above 128 are above the surface. Every frame must contain opaque pixels on both sides of the waterline. The shared game renderer uses depth for the waterline and sinking.

Both versions contain pre-baked poses. It does not require a 3D runtime or a model download when playing the mod.


## Version 2 rowing bakes

Version 2 keeps the same base color/depth atlases. Idle frames omit oars.
Headings follow the game renderer's counterclockwise order, so heading eight
faces up and heading twenty-four faces down. A version-2 definition adds:

```json
"rowing": { "stationCount": 4, "patches": "ships/oars.bin" }
```

Declare that file in `files.resources` along with both PNGs. A version-2
entry needs an oar-capable stock profile whose sail capability matches the rig.

The binary is at most 4 MiB. It starts with ASCII `MRO2`, the station count
as a byte (1–12), then one byte for whether the ship has sails (0 or 1).
The nested order is sail state, stroke mode, phase, heading, then staffed
station in the game's nested assignment order:

- Sail state is full, luffing, reefed, furled. Oar-only rigs have only full.
  Luffing uses the matching base sail phase.
- Stroke mode is ahead, pivot-port, pivot-starboard. Astern reverses ahead.
- There are six phases, 32 headings and one record list per station.
- Each list starts with its little-endian uint16 record count. Each record is
  a strictly increasing little-endian uint16 pixel offset in the 47 × 47 frame,
  followed by one byte each for red, green, blue and sink depth. It writes
  an opaque pixel to both rasters. Edge pixels are excluded. Empty lists are
  permitted where the station is occluded.

Apply only the first *n* station lists for an *n*-station crew. Each list
contains newly visible depth-tested oar pixels after the previous stations
have been applied. The renderer reconstructs bounded pose sheets and uses
the normal waterline and sinking paths.
