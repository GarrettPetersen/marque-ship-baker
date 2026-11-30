import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PNG } from "pngjs";
import { FRAME_SIZE } from "../src/format.mjs";
import { oarPatchFrameIndex, readOarPatches } from "../src/oar-patches.mjs";
import { Vector3 } from "three";
import { makeOarStationTriangles } from "../src/shipOarRig.js";

const run = promisify(execFile);
const generator = fileURLToPath(new URL("../examples/packet/make-model.mjs", import.meta.url));
const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));
const execute = (...args) => run(process.execPath, args);

test("the production station rig reverses each bank independently", () => {
  const pivot = new Vector3(-2, 0.04, 0);
  const entry = { pivot, side: -1, bankIndex: 0 };
  const config = { shaftLength: 0.8, bladeLength: 0.4, shaftRadius: 0.05, bladeRadius: 0.11 };
  const posed = mode => makeOarStationTriangles(entry, config, 0, mode);
  assert.deepEqual(posed("ahead"), posed("pivot-starboard"));
  assert.notDeepEqual(posed("ahead"), posed("pivot-port"));
  assert.deepEqual(pivot.toArray(), [-2, 0.04, 0]);
});

for (const [name, option] of [["galley", "--rowing"], ["canoe", "--oar-only"]]) {
  test(`the ${name} bakes full and short crews and every stroke direction`, async t => {
    const dir = await mkdtemp(join(tmpdir(), "marque-oar-bake-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const config = JSON.parse(await readFile(new URL(`../examples/rowing/${name}.json`, import.meta.url)));
    const configPath = join(dir, "ship.json");
    const output = join(dir, "result");
    const pack = join(output, "pack");
    await writeFile(configPath, JSON.stringify(config));
    await execute(generator, join(dir, config.model), option);
    await execute(cli, "bake", configPath, output);
    await execute(cli, "check", pack);
    const definition = JSON.parse(await readFile(join(pack, "ship.json")));
    const bytes = await readFile(join(pack, definition.rowing.patches));
    const color = PNG.sync.read(await readFile(join(pack, definition.image)));
    const depth = PNG.sync.read(await readFile(join(pack, definition.sinkDepth)));
    const stationCount = config.oars.stations.length;
    assert.equal(definition.version, 2);
    assert.equal(definition.rowing.stationCount, stationCount);
    const hasSails = config.sails.length > 0;
    const oars = readOarPatches(bytes, { stationCount, hasSails });
    const pose = (mode, phase, count, sail = 0) => {
      const rgba = Buffer.from(color.data);
      const height = Buffer.from(depth.data);
      oars.apply(rgba, height, oarPatchFrameIndex(sail, mode, phase, 0), count, color.width, 0, 0);
      const changed = rgba.reduce((sum, value, i) => sum + Number(value !== color.data[i]), 0);
      const ink = [];
      for (let y = 0; y < FRAME_SIZE; y++) for (let x = 0; x < FRAME_SIZE; x++) {
        const i = (y * color.width + x) * 4;
        assert.equal(rgba[i + 3], height[i + 3]);
        assert.equal(height[i], height[i + 1]);
        assert.equal(height[i], height[i + 2]);
        if (rgba[i + 3]) ink.push(height[i]);
      }
      assert.ok(ink.some(value => value < 128) && ink.some(value => value >= 128));
      return { rgba, changed };
    };
    assert.equal(pose(0, 0, 0).changed, 0);
    const shortCrew = pose(0, 0, 1);
    const fullCrew = pose(0, 0, stationCount);
    assert.ok(shortCrew.changed > 0 && fullCrew.changed > shortCrew.changed);
    assert.notDeepEqual(fullCrew.rgba, pose(0, 3, stationCount).rgba);
    assert.notDeepEqual(fullCrew.rgba, pose(1, 0, stationCount).rgba);
    assert.notDeepEqual(pose(1, 0, stationCount).rgba, pose(2, 0, stationCount).rgba);
    if (hasSails) {
      for (const setting of [1, 2, 3]) assert.ok(pose(0, 1, stationCount, setting).changed > 0);
    }
    await writeFile(join(pack, definition.rowing.patches), bytes.subarray(0, -1));
    await assert.rejects(execute(cli, "check", pack), /Truncated ship-bake oar/);

    config.oars.stations[0][0][0] = 0;
    config.oars.stations[0][0][1] = 1;
    await writeFile(configPath, JSON.stringify(config));
    await assert.rejects(execute(cli, "bake", configPath, join(dir, "bad")), /let the blade cross the waterline/);
  });
}
