import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { PNG } from "pngjs";
import { ATLAS_HEIGHT, DOCK_HEIGHT, DOCK_WIDTH, SHEET_HEIGHT, SHEET_WIDTH } from "../src/format.mjs";

const run = promisify(execFile);
const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
const generator = fileURLToPath(new URL("../examples/packet/make-model.mjs", import.meta.url));
const sample = new URL("../examples/packet/ship.json", import.meta.url);
const samplePaint = new URL("../examples/packet/dockside-painted.png", import.meta.url);
const node = (...args) => run(process.execPath, args);
const json = async path => JSON.parse(await readFile(path, "utf8"));
const png = async path => PNG.sync.read(await readFile(path));

test("the example bakes every pose, makes a scoped trial, and validates painted dockside art", async () => {
  const temp = await mkdtemp(join(tmpdir(), "marque-ship-bake-"));
  try {
    const configPath = join(temp, "ship.json"), output = join(temp, "sample");
    await cp(sample, configPath);
    await cp(samplePaint, join(temp, "dockside-painted.png"));
    await node(generator, join(temp, "packet.glb"));
    await node(cli, "bake", configPath, output);
    await node(cli, "check", join(output, "pack"));
    const manifest = await json(join(output, "pack", "pack.json"));
    const trial = await json(join(output, "pack", manifest.files.entries["historical-battle"][0]));
    const definition = await json(join(output, "pack", "ship.json"));
    assert.equal(trial.selection.commanders[0].shipSlug, definition.baseShipSlug);
    assert.ok(trial.id.startsWith(`${manifest.id}:`));
    const atlas = await png(join(output, "pack", definition.image));
    assert.deepEqual([atlas.width, atlas.height], [SHEET_WIDTH, ATLAS_HEIGHT]);
    const poses = Array.from({ length: 9 }, (_, i) =>
      atlas.data.subarray(i * atlas.width * SHEET_HEIGHT * 4, (i + 1) * atlas.width * SHEET_HEIGHT * 4));
    assert.notDeepEqual(poses[0], poses[1]);
    assert.notDeepEqual(poses[1], poses[2]);
    assert.notDeepEqual(poses[3], poses[4]);
    assert.notDeepEqual(poses[4], poses[6]);
    const guide = await png(join(output, "review", "dockside-geometry.png"));
    assert.deepEqual([guide.width, guide.height], [DOCK_WIDTH, DOCK_HEIGHT]);
    const firstOpaque = guide.data.findIndex((value, index) => index % 4 === 3 && value === 255);
    guide.data[firstOpaque - 3] ^= 0xff;
    const paint = join(temp, "paint.png");
    await writeFile(paint, PNG.sync.write(guide));
    const config = { ...await json(configPath), paintover: "paint.png" };
    await writeFile(configPath, JSON.stringify(config));
    const painted = join(temp, "painted");
    await node(cli, "bake", configPath, painted);
    assert.deepEqual((await png(join(painted, "review", "dockside-painted.png"))).data, guide.data);
    assert.deepEqual(await readFile(join(painted, "pack", definition.image)),
      await readFile(join(output, "pack", definition.image)));
    await assert.rejects(node(cli, "bake", configPath, output), /already exists/);

    guide.data[firstOpaque] = 0;
    await writeFile(paint, PNG.sync.write(guide));
    await assert.rejects(node(cli, "bake", configPath, join(temp, "bad")), /preserve its silhouette/);
    await writeFile(join(output, "pack", definition.sinkDepth), PNG.sync.write(guide));
    await assert.rejects(node(cli, "check", join(output, "pack")), /must be 376 × 1692/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
