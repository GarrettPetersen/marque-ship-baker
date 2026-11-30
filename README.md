# Marque & Reprisal Ship Baker

Turn a 3D ship into pixel-art sailing sprites and a [Marque & Reprisal](https://store.steampowered.com/app/4516500/) mod with a playable sea trial. The baker runs locally and needs no Blender installation after you have exported a model.

## Try the Packet Boat

Install [Node.js 22 or later](https://nodejs.org/en/download). From this repository, run:

```sh
npm ci
npm run sample
npm run bake -- examples/packet/ship.json out/packet
npm run check -- out/packet/pack
```

Open **Mods → Open Mods Folder** in the full Steam game. Copy `out/packet/pack` there as a folder named `example.packet`, enable **Packet Boat** in Mods, then choose **Packet Boat Sea Trial** in **Historical Battles** with the game set to English. Bakes require a game build supporting `ship-bake` version 1. You can generate and inspect the art on its own with any game version.

- `pack/` contains everything the game needs. Upload that folder to [Steam Workshop](https://steamcommunity.com/app/4516500/workshop/) when you're ready to share.
- `review/` contains the sailing contact sheet and a separate dockside paint-over guide. Keep it with your source project.

## Bake your own ship

1. Model with **+Y up**, **+Z toward the bow**, and the hull centered at the origin in X and Z. Apply object transforms and export a static binary glTF (`.glb`) with embedded materials and images. Use triangle meshes, PNG or JPEG textures, and either solid cutout or opaque materials. Blender’s glTF exporter converts its Z-up coordinates to glTF’s Y-up.
2. Give each sail a uniquely named mesh node. Name the canvas only. Keep masts, yards, rigging, and pennants in their own meshes so only the sail cloth moves. The baker keeps the top edge attached while gathering or deforming the sail.
3. Copy [the example config](examples/packet/ship.json). Use a unique `packId` such as `your-name.packet` and list the sail mesh names in `sails`. `waterlineY` is the water surface in glTF model units. Adjust it until the waterline crosses the hull in every heading. `spriteSizePx` controls the largest extent of the sailing sprite in logical pixels. Match it to the stock hull profile for the best collision fit.
4. Choose a built-in `baseShipSlug` with comparable handling and propulsion. Use `brigantine` for a sail-only rig, or see the oar examples below. The sea trial uses that profile for handling, collisions, wake, and combat. In a custom scenario owned by this mod, every occurrence of that slug uses the bake. Choose different base profiles for different bakes in the same mod.
5. Run `npm run bake -- path/to/ship.json out/my-ship`. Check the contact sheet at 100% or an integer zoom and sail the trial. For a new bake, choose a fresh output directory.

Bakes apply in historical battles owned by the mod. The sea trial uses the stock profile you select for handling, collisions, crew complement, wake, and combat. Dockside art is a paint-over output. Custom voyage roster entries require a full conversion.

## Set up oars or paddles

Run `npm run sample:rowing` to generate the original Trial Galley and Trial
Canoe models. Bake and check them just like the Packet Boat.

```sh
npm run bake -- examples/rowing/galley.json out/galley
npm run check -- out/galley/pack
npm run bake -- examples/rowing/canoe.json out/canoe
npm run check -- out/canoe/pack
```

Export the hull and any sail meshes with the oars removed. The baker generates
the shafts, blades and strokes from these settings in your ship config:

```json
"oars": {
  "shaftLength": 0.75,
  "bladeLength": 0.32,
  "shaftRadius": 0.084,
  "bladeRadius": 0.14,
  "inboardLength": 0.15,
  "stations": [
    [[-0.61, 0.04, -0.8], [0.61, 0.04, -0.8]],
    [[-0.61, 0.04, -0.27], [0.61, 0.04, -0.27]]
  ]
}
```

- Each station lists one or more oar pivots. Put stations in order along the
  hull, stern to bow. Each pivot is `[x, y, z]` in exported GLB world units.
  Place it at the oarlock or paddle grip, off the centerline and just above the
  waterline. A pair has one pivot on each side. One-sided and staggered paddle
  stations work too.
- The lengths and radii use the same model units. Optional `sweepScale`
  sets the sweep in radians (default 0.46). Optional `liftScale` sets the
  lift in model units (default 0.10). The blade tip must cross the waterline
  during the stroke. Give shafts enough width to stay visible at game scale.
- Use up to twelve stations and up to 128 oars. Group adjacent oars in one
  station to represent larger banks. The game uses the selected hull's rowing
  complement to decide how many stations appear.
- Use an oar-and-sail profile such as `fusta`, `mediterranean-galley` or
  `galleass` with named sail meshes. Use a paddle-only profile such as
  `mesoamerican-dugout-canoe` with `"sails": []`. The game validates the
  profile and rig together. Set `"cannons": 0` for an unarmed trial ship.

[Production oar profiles](examples/rowing/production-profiles.json) lists the
size and pivot settings used by every stock rowing vessel. The pivots are
relative to a centered hull with the waterline at Y=0. Copy a profile as `oars`
for a hull prepared at that scale, or adjust its positions and dimensions to
your model.

The review sheet shows six phases per row. In each heading, rows show one
staffed station and all stations for ahead, port pivot, and starboard pivot.
The game plays ahead backward when rowing astern. The bake uses the production
oar geometry, depth test and staffing order to keep far-side oars behind the
hull. Sail changes and oars share the same registration across headings.

Install the generated `pack/` using **Mods → Open Mods Folder**, enable the
new pack and run its sea trial. Row ahead and astern, pivot both ways, and
cycle the sails on a mixed rig. Rowing packs need a game build with
`ship-bake` version 2 support.

## Paint over the dockside view

Open `review/dockside-geometry.png` in your pixel editor and create a paint layer clipped to the guide’s silhouette. Keep the image at 960 × 480. Use the waterline in `review/dockside-registration.json` to line up the hull, then paint planks, trim, windows, and canvas over the guide. Use a hard-edged pencil or nearest-neighbour transforms to keep pixels sharp. Retain the original alpha mask.

Export the RGBA PNG beside your ship config and add `"paintover": "my-paintover.png"`. Bake again into a fresh directory. The baker checks that the painted view still matches the guide’s silhouette and writes `dockside-painted.png` and `dockside-comparison.png`. The comparison shows the guide above your paint-over.

The Packet Boat example adds a painted sheer stripe, planking, and stern windows over its guide.

![Packet Boat dockside paint-over](examples/packet/dockside-painted.png)

## Format

The output is an ordinary directory mod. Its existing schema-2 `pack.json` declares a `ship-bake` JSON entry and its declared resources. No separate installer or file extension is needed. A bake ID is owned by the pack. The matching historical scenario and its localization live in the same pack. See [the format reference](FORMAT.md) for atlas layout, coordinates, and depth encoding.

## License

The baker and its original Packet Boat example are [MIT licensed](LICENSE), including commercial use. The example uses no shipped game art or models. The game and its assets retain their own licenses. Dependencies keep their own licenses, and you choose the license for the models and artwork you contribute.
