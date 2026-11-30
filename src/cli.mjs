import { lstat, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { loadShipModel } from "./model.mjs";
import { bakeDockside, bakeSailing, createRaster, putRaster } from "./raster.mjs";
import { createSeaTrial, TRIAL_PATH } from "./trial.mjs";
import { ATLAS_HEIGHT, COLUMNS, DOCK_HEIGHT, DOCK_WIDTH, FRAME_SIZE, HEADINGS,
  MAX_ATLAS_BYTES, requireRecord, SHEET_HEIGHT, SHEET_WIDTH, shipBakeDefinition, STATES } from "./format.mjs";

import { MAX_OAR_PATCH_BYTES, MAX_OAR_PATCH_STATIONS, readOarPatches } from "./oar-patches.mjs";

const usage = "Usage: npm run bake -- config.json output-directory\n       npm run check -- output-directory/pack";
export async function runShipBaker([command, ...args]) {
  if (command === "bake" && args.length === 2) {
    await bake(resolve(args[0]), resolve(args[1]));
    process.stdout.write(`Install ${join(resolve(args[1]), "pack")} through the game's Mods folder.\n`);
  } else if (command === "check" && args.length === 1) {
    await checkPack(resolve(args[0]));
    process.stdout.write("Ship bake entry and all sprite frames passed validation.\n");
  } else if (command === "--help" || command === undefined) process.stdout.write(`${usage}\n`);
  else throw new Error(usage);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await runShipBaker(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

async function bake(configPath, output) {
  const config = validateConfig(await json(configPath));
  const root = dirname(configPath);
  const model = await loadShipModel(resolve(root, config.model), config.sails);
  const { color, sinkDepth, oarPatches } = bakeSailing(model, config);
  validateAtlases(color, sinkDepth);
  const dockside = bakeDockside(model, config);
  const painted = config.paintover ? await readPng(resolve(root, config.paintover), DOCK_WIDTH, DOCK_HEIGHT) : null;
  if (painted) validatePaintover(painted, dockside);
  const parent = dirname(output);
  await mkdir(parent, { recursive: true });
  if (await exists(output)) throw new Error(`Output already exists: ${output}`);
  const stage = await mkdtemp(join(parent, ".ship-bake-"));
  try {
    const pack = join(stage, "pack"), review = join(stage, "review");
    await Promise.all([mkdir(join(pack, "ships"), { recursive: true }),
      mkdir(dirname(join(pack, TRIAL_PATH)), { recursive: true }), mkdir(review)]);
    const definition = shipBakeDefinition(config);
    const trial = createSeaTrial(config);
    const nameKey = `${config.packId}:name`;
    await Promise.all([
      writeJson(join(pack, "pack.json"), {
        schemaVersion: 2, contentApiVersion: 1, id: config.packId, version: config.version, nameKey,
        dependencies: [], files: { entries: { "ship-bake": ["ship.json"], "historical-battle": [TRIAL_PATH] },
          locales: { en: "en.json" }, resources: [definition.image, definition.sinkDepth,
            ...(definition.rowing ? [definition.rowing.patches] : [])] }
      }),
      writeJson(join(pack, "ship.json"), definition),
      writeJson(join(pack, TRIAL_PATH), trial.scenario),
      writeJson(join(pack, "en.json"), { [nameKey]: config.name, ...trial.texts }),
      writePng(join(pack, definition.image), color),
      writePng(join(pack, definition.sinkDepth), sinkDepth),
      writePng(join(review, "contact-sheet.png"), color),
      ...(definition.rowing ? [
        writeFile(join(pack, definition.rowing.patches), oarPatches),
        writePng(join(review, "rowing-contact-sheet.png"), rowingContactSheet(color, sinkDepth, config, oarPatches))
      ] : []),
      writePng(join(review, "dockside-geometry.png"), dockside),
      writeJson(join(review, "dockside-registration.json"), {
        width: dockside.width, height: dockside.height, waterlinePx: dockside.waterlinePx
      }),
      ...(painted ? [writePng(join(review, "dockside-painted.png"), painted),
        writePng(join(review, "dockside-comparison.png"), comparePaintover(dockside, painted))] : [])
    ]);
    await checkPack(pack);
    if (await exists(output)) throw new Error(`Output appeared while baking: ${output}`);
    await rename(stage, output);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

function validateConfig(config) {
  requireRecord(config, ["packId", "name", "version", "baseShipSlug", "model", "sails", "waterlineY",
    "spriteSizePx", "paintover", "oars", "cannons"], "ship config");
  identity(config.packId, config.version, config.baseShipSlug);
  if (typeof config.name !== "string" || !config.name.trim() || [...config.name].length > 48 ||
      /[{}\p{Cc}]/u.test(config.name)) throw new Error("Provide a plain ship name of up to 48 characters");
  if (typeof config.model !== "string" || !config.model ||
      config.paintover !== undefined && (typeof config.paintover !== "string" || !config.paintover)) {
    throw new Error("Provide a model path and an optional paintover PNG path");
  }
  if (!Array.isArray(config.sails) || (!config.oars && !config.sails.length) || config.sails.length > 16 ||
      new Set(config.sails).size !== config.sails.length ||
      config.sails.some(name => typeof name !== "string" || !name.trim()) ||
      !Number.isFinite(config.waterlineY) ||
      !Number.isInteger(config.spriteSizePx) || config.spriteSizePx < 16 || config.spriteSizePx > FRAME_SIZE - 4) {
    throw new Error("Use up to 16 unique sail mesh names, sails or an oar rig, a finite waterlineY, and spriteSizePx between 16 and 43");
  }
  if (config.cannons !== undefined && (!Number.isSafeInteger(config.cannons) || config.cannons < 0)) {
    throw new Error("Sea trial cannon count must be a nonnegative integer");
  }
  return { ...config, oars: config.oars === undefined ? undefined : validateOarRig(config.oars) };
}

function validateOarRig(rig) {
  const dimensions = ["shaftLength", "bladeLength", "shaftRadius", "bladeRadius"];
  requireRecord(rig, ["stations", "sweepScale", "liftScale", "inboardLength", ...dimensions], "oar rig");
  if (!Array.isArray(rig.stations) || rig.stations.length < 1 || rig.stations.length > MAX_OAR_PATCH_STATIONS ||
      dimensions.some(key => !Number.isFinite(rig[key]) || rig[key] <= 0) ||
      rig.inboardLength !== undefined && (!Number.isFinite(rig.inboardLength) || rig.inboardLength < 0) ||
      !optionalPositive(rig.sweepScale, Math.PI / 3) || !optionalPositive(rig.liftScale)) {
    throw new Error("Provide 1–12 oar stations and positive shaft/blade lengths and radii");
  }
  const used = new Set();
  for (const station of rig.stations) {
    if (!Array.isArray(station) || !station.length) throw new Error("Each oar station needs one or more pivots");
    for (const pivot of station) {
      if (!Array.isArray(pivot) || pivot.length !== 3 || !pivot.every(Number.isFinite) || used.has(pivot.join(","))) {
        throw new Error("Each oar pivot must be a unique [x, y, z] position in the model");
      }
      used.add(pivot.join(","));
    }
  }
  if (used.size > 128) throw new Error("Use at most 128 oar pivots");
  return rig;
}

function optionalPositive(value, max = Infinity) {
  return value === undefined || Number.isFinite(value) && value > 0 && value <= max;
}

function identity(packId, version, baseShipSlug) {
  if (typeof packId !== "string" || packId.length > 96 ||
      !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(packId) || packId.startsWith("marque.") ||
      typeof version !== "string" || version.length > 32 ||
      !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
      typeof baseShipSlug !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(baseShipSlug)) {
    throw new Error("Use a dotted packId, an exact version such as 1.0.0, and a compatible stock ship slug");
  }
}

async function checkPack(directory) {
  const manifest = await json(join(directory, "pack.json"));
  const paths = manifest?.files?.entries?.["ship-bake"];
  if (manifest.schemaVersion !== 2 || manifest.contentApiVersion !== 1 || !Array.isArray(paths) || paths.length !== 1) {
    throw new Error("Expected a schema-2 mod pack with one ship-bake entry");
  }
  const def = await json(join(directory, safeResourcePath(paths[0], ".json")));
  requireRecord(def, ["version", "id", "baseShipSlug", "image", "sinkDepth", "rowing"], "ship-bake entry");
  identity(manifest.id, manifest.version, def.baseShipSlug);
  if (![1, 2].includes(def.version) || (def.version === 2) !== (def.rowing !== undefined) || typeof def.id !== "string" || !def.id.startsWith(`${manifest.id}:`) ||
      def.image === def.sinkDepth ||
      ![def.image, def.sinkDepth].every(path => manifest.files.resources?.includes(path))) {
    throw new Error("Ship-bake entry needs a unique pack-owned ID and two declared PNG resources");
  }
  const scenarios = manifest.files.entries["historical-battle"];
  if (!Array.isArray(scenarios) || !scenarios.length) throw new Error("Add a historical scenario to the same mod");
  const definitions = await Promise.all(scenarios.map(path => json(join(directory, safeResourcePath(path, ".json")))));
  if (!definitions.some(scenario => scenario.sides?.some(side => side.squadrons?.some(squadron =>
    squadron.shipGroups?.some(group => group.shipSlug === def.baseShipSlug))))) {
    throw new Error("A scenario must use the baked ship's baseShipSlug");
  }
  const assets = await Promise.all([def.image, def.sinkDepth].map(path =>
    readPng(join(directory, safeResourcePath(path, ".png")), SHEET_WIDTH, ATLAS_HEIGHT)));
  validateAtlases(...assets);
  if (def.rowing) {
    requireRecord(def.rowing, ["stationCount", "patches"], "ship-bake rowing rig");
    const path = safeResourcePath(def.rowing.patches, ".bin");
    if (!path.startsWith("ships/") || !manifest.files.resources?.includes(path)) {
      throw new Error("Declare the rowing patch file in the pack resources");
    }
    const fullPath = join(directory, path);
    const info = await stat(fullPath);
    if (!info.isFile() || info.size > MAX_OAR_PATCH_BYTES) throw new Error("Invalid oar patch file size");
    const bytes = await readFile(fullPath);
    if (bytes[5] !== 0 && bytes[5] !== 1) throw new Error("Invalid oar patch sail flag");
    readOarPatches(bytes, { stationCount: def.rowing.stationCount, hasSails: bytes[5] === 1 });
  }
}

function safeResourcePath(path, extension) {
  if (typeof path !== "string" || path.length > 240 || !path.endsWith(extension) ||
      !/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:json|png|bin)$/.test(path)) {
    throw new Error(`Invalid pack resource path: ${String(path).slice(0, 100)}`);
  }
  return path;
}

function rowingContactSheet(color, depth, config, bytes) {
  const stationCount = config.oars.stations.length;
  const patches = readOarPatches(bytes, { stationCount, hasSails: config.sails.length > 0 });
  const review = createRaster(FRAME_SIZE * 6, FRAME_SIZE * 12);
  const reviewDepth = createRaster(review.width, review.height);
  for (let viewing = 0; viewing < 2; viewing++) for (let mode = 0; mode < 3; mode++) {
    for (let staffing = 0; staffing < 2; staffing++) for (let phase = 0; phase < 6; phase++) {
      const heading = viewing * 24;
      const x = phase * FRAME_SIZE;
      const y = (viewing * 6 + mode * 2 + staffing) * FRAME_SIZE;
      const srcY = Math.floor(heading / COLUMNS) * FRAME_SIZE;
      putRaster(review, color, x, y, 0, srcY, FRAME_SIZE, FRAME_SIZE);
      putRaster(reviewDepth, depth, x, y, 0, srcY, FRAME_SIZE, FRAME_SIZE);
      patches.apply(review.data, reviewDepth.data, (mode * 6 + phase) * HEADINGS + heading,
        staffing ? stationCount : 1, review.width, x, y);
    }
  }
  return review;
}

function validateAtlases(color, depth) {
  for (const [index, state] of STATES.entries()) for (let heading = 0; heading < HEADINGS; heading++) {
    const startX = heading % COLUMNS * FRAME_SIZE;
    const startY = index * SHEET_HEIGHT + Math.floor(heading / COLUMNS) * FRAME_SIZE;
    let visible = 0, submerged = 0;
    for (let y = 0; y < FRAME_SIZE; y++) for (let x = 0; x < FRAME_SIZE; x++) {
      const i = ((startY + y) * color.width + startX + x) * 4;
      const alpha = color.data[i + 3], depthAlpha = depth.data[i + 3];
      if ((alpha !== 0 && alpha !== 255) || alpha !== depthAlpha ||
          (alpha && (depth.data[i] !== depth.data[i + 1] || depth.data[i] !== depth.data[i + 2]))) {
        throw new Error(`Color and depth mismatch in ${state}, heading ${heading}`);
      }
      if (!alpha) continue;
      if (x === 0 || y === 0 || x === FRAME_SIZE - 1 || y === FRAME_SIZE - 1) {
        throw new Error(`Clipped sprite in ${state}, heading ${heading}`);
      }
      visible++;
      if (depth.data[i] < 128) submerged++;
    }
    if (!submerged || submerged === visible) {
      throw new Error(`Waterline must cross visible pixels in ${state}, heading ${heading}; check waterlineY or sprite size`);
    }
  }
}

function validatePaintover(painted, geometry) {
  for (let offset = 3; offset < painted.data.length; offset += 4) {
    if (painted.data[offset] !== geometry.data[offset]) {
      throw new Error("Paint-over must use the guide's native dimensions and preserve its silhouette and transparency");
    }
    if (!painted.data[offset]) painted.data.fill(0, offset - 3, offset);
  }
}

function comparePaintover(geometry, painted) {
  const review = createRaster(DOCK_WIDTH, DOCK_HEIGHT * 2);
  putRaster(review, geometry, 0, 0);
  putRaster(review, painted, 0, DOCK_HEIGHT);
  return review;
}

async function readPng(path, width, height) {
  const info = await stat(path);
  if (!info.isFile() || info.size < 33 || info.size > MAX_ATLAS_BYTES) {
    throw new Error(`PNG must be a regular file under 4 MiB: ${basename(path)}`);
  }
  const bytes = await readFile(path);
  if (bytes.readUInt32BE(16) !== width || bytes.readUInt32BE(20) !== height) {
    throw new Error(`${basename(path)} must be ${width} × ${height} pixels`);
  }
  return PNG.sync.read(bytes);
}

async function json(path) {
  if ((await stat(path)).size > 1024 * 1024) throw new Error(`JSON file exceeds 1 MiB: ${basename(path)}`);
  return JSON.parse(await readFile(path, "utf8"));
}
function writeJson(path, value) { return writeFile(path, `${JSON.stringify(value, null, 2)}\n`); }
function writePng(path, raster) { return writeFile(path, PNG.sync.write(raster)); }
async function exists(path) {
  try { await lstat(path); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}
