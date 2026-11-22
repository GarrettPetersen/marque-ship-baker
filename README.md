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
4. Choose a built-in sail-only `baseShipSlug` with a comparable hull, such as `brigantine`. The sea trial uses that profile for handling, collisions, wake, and combat. In a custom scenario owned by this mod, every occurrence of that slug uses the bake. Choose different base profiles for different bakes in the same mod.
5. Run `npm run bake -- path/to/ship.json out/my-ship`. Check the contact sheet at 100% or an integer zoom and sail the trial. For a new bake, choose a fresh output directory.

This first version imports sail-only art in historical battles that belong to the mod. Dockside outputs are for preview and paint-over. The sailing renderer uses stock hull profiles and does not create new ship catalogue entries.

## Paint over the dockside view

Open `review/dockside-geometry.png` in your pixel editor and create a paint layer clipped to the guide’s silhouette. Keep the image at 960 × 480. Use the waterline in `review/dockside-registration.json` to line up the hull, then paint planks, trim, windows, and canvas over the guide. Use a hard-edged pencil or nearest-neighbour transforms to keep pixels sharp. Retain the original alpha mask.

Export the RGBA PNG beside your ship config and add `"paintover": "my-paintover.png"`. Bake again into a fresh directory. The baker checks that the painted view still matches the guide’s silhouette and writes `dockside-painted.png` and `dockside-comparison.png`. The comparison shows the guide above your paint-over.

The Packet Boat example adds a painted sheer stripe, planking, and stern windows over its guide.

![Packet Boat dockside paint-over](examples/packet/dockside-painted.png)

## Format

The output is an ordinary directory mod. Its existing schema-2 `pack.json` declares a version-1 `ship-bake` JSON entry plus two PNG resources. No separate installer or file extension is needed. A bake ID is owned by the pack. The matching historical scenario and its localization live in the same pack. See [the format reference](FORMAT.md) for atlas layout, coordinates, and depth encoding.

## License

The baker and its original Packet Boat example are [MIT licensed](LICENSE), including commercial use. The example uses no shipped game art or models. The game and its assets retain their own licenses. Dependencies keep their own licenses, and you choose the license for the models and artwork you contribute.
