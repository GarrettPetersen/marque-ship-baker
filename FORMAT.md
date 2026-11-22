# Ship bake version 1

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

Version 1 contains pre-baked poses. It does not require a 3D runtime or a model download when playing the mod.
