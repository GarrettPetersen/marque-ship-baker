import * as THREE from "three";
import { makeShipBakeCamera, projectShipBakePoint, shipBakeScreenHeading, shipBakeYawForScreenDirection } from "../tools/ship-bake-camera.mjs";
import { rasterizeDepthTriangle } from "../tools/ship-bake-depth-raster.mjs";
import { shipBakeLightScale } from "./shipBakeLighting.js";
import { makeOarStationTriangles, rowingOarPose, staffedOarStations } from "./shipOarRig.js";
import { ATLAS_HEIGHT, COLUMNS, DOCK_HEIGHT, DOCK_WIDTH, FRAME_SIZE, HEADINGS, LUFFING_PHASES,
  SHEET_HEIGHT, SHEET_WIDTH, STATES, WATERLINE_DEPTH_BYTE } from "./format.mjs";
import { MAX_OAR_PATCH_BYTES, OAR_PATCH_MODES, OAR_PATCH_PHASES, OAR_PATCH_SAIL_STATES } from "./oar-patches.mjs";

const ELEVATION_COSINE = Math.SQRT1_2;

export function bakeSailing({ triangles, bounds }, config) {
  const centered = centerAtWaterline(triangles, bounds, config.waterlineY);
  const states = STATES.map(state => prepareSails(centered, state));
  const rowing = config.oars && prepareOars(config, bounds);
  const geometry = rowing ? [...states, ...rowing.flat()] : states;
  const projections = Array.from({ length: HEADINGS }, (_, heading) =>
    rowing ? productionProjection(heading) : legacyProjection(heading));
  let maxRadius = 0, minHeight = 0, maxHeight = 0;
  for (const state of geometry) for (const { vertices } of state) for (const { point } of vertices) {
    minHeight = Math.min(minHeight, point[1]);
    maxHeight = Math.max(maxHeight, point[1]);
    for (const project of projections) {
      const { x, y } = project(point);
      maxRadius = Math.max(maxRadius, Math.abs(x), Math.abs(y));
    }
  }
  if (!(minHeight < 0 && maxHeight > 0 && maxRadius > 0)) {
    throw new Error("Waterline needs visible model geometry above and below it");
  }
  const scale = config.spriteSizePx / (maxRadius * 2);
  const color = createRaster(SHEET_WIDTH, ATLAS_HEIGHT);
  const sinkDepth = createRaster(SHEET_WIDTH, ATLAS_HEIGHT);
  const viewport = { width: FRAME_SIZE, height: FRAME_SIZE, originX: FRAME_SIZE / 2, originY: FRAME_SIZE / 2, scale };
  for (const [stateIndex, state] of states.entries()) for (const [heading, projection] of projections.entries()) {
    const frame = rasterize(state, projection, viewport);
    const x = heading % COLUMNS * FRAME_SIZE;
    const y = stateIndex * SHEET_HEIGHT + Math.floor(heading / COLUMNS) * FRAME_SIZE;
    putRaster(color, frame, x, y);
    putRaster(sinkDepth, heightRaster(frame, minHeight, maxHeight), x, y);
  }
  const oarPatches = rowing && bakeOarPatches(config, rowing, states, projections, viewport, minHeight, maxHeight);
  return { color, sinkDepth, oarPatches };
}

export function bakeDockside({ triangles, bounds }, config) {
  const centered = centerAtWaterline(triangles, bounds, config.waterlineY);
  const trianglesDocked = prepareSails(centered, "furled");
  const project = ([x, y, z]) => ({ x: z, y: -y, depth: x, world: [z, y, x] });
  let xExtent = 0, topExtent = 0, bottomExtent = 0;
  for (const { vertices } of trianglesDocked) for (const { point } of vertices) {
    const projection = project(point);
    xExtent = Math.max(xExtent, Math.abs(projection.x));
    topExtent = Math.max(topExtent, -projection.y);
    bottomExtent = Math.max(bottomExtent, projection.y);
  }
  const waterlinePx = 345;
  const scale = Math.min((DOCK_WIDTH / 2 - 24) / xExtent,
    (waterlinePx - 24) / topExtent, (DOCK_HEIGHT - waterlinePx - 24) / bottomExtent);
  return { ...rasterize(trianglesDocked, project, {
    width: DOCK_WIDTH, height: DOCK_HEIGHT, originX: DOCK_WIDTH / 2, originY: waterlinePx, scale
  }), waterlinePx };
}

// Version 1 documented clockwise sheets. New bakes share the production camera
// and heading order; preserve the old file contract for existing sail-only mods.
function legacyProjection(heading) {
  const angle = heading * Math.PI * 2 / HEADINGS;
  return sailingProjection(Math.atan2(Math.cos(angle), -Math.sin(angle) / ELEVATION_COSINE));
}

function productionProjection(heading) {
  const camera = makeShipBakeCamera(THREE);
  const yaw = shipBakeYawForScreenDirection(THREE, shipBakeScreenHeading(heading), camera);
  const rotation = new THREE.Matrix4().makeRotationY(yaw);
  const viewport = { width: 2, height: 2 };
  return point => {
    const rotated = new THREE.Vector3(...point).applyMatrix4(rotation);
    const projected = projectShipBakePoint(rotated, camera, viewport);
    return { x: projected.x - 1, y: projected.y - 1, depth: projected.z, world: rotated.toArray() };
  };
}

function prepareOars(config, { min, max }) {
  const { stations, sweepScale, liftScale } = config.oars;
  const poseOptions = { sweepScale, liftScale };
  const centerX = (min[0] + max[0]) / 2;
  const centerZ = (min[2] + max[2]) / 2;
  const pivots = stations.flatMap((station, bankIndex) => station.map(([x, y, z]) => {
    const pivot = new THREE.Vector3(x - centerX, y - config.waterlineY, z - centerZ);
    const side = Math.sign(pivot.x);
    const tips = Array.from({ length: OAR_PATCH_PHASES }, (_, phase) => pivot.y + 1.35 * rowingOarPose(phase, poseOptions).lift);
    if (!side || pivot.y < 0 || Math.min(...tips) >= 0 || Math.max(...tips) <= 0) {
      throw new Error("Oar pivots must be off the centerline and let the blade cross the waterline");
    }
    return { pivot, side, bankIndex };
  }));
  return OAR_PATCH_MODES.map(mode => Array.from({ length: OAR_PATCH_PHASES }, (_, phase) =>
    pivots.flatMap(entry => makeOarStationTriangles(entry, config.oars, phase, mode, poseOptions).map(triangle => ({
      station: entry.bankIndex,
      productionColor: triangle.color,
      vertices: triangle.points.map(point => ({ point: point.toArray() }))
    })))));
}

function sailingProjection(yaw) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return ([x, y, z]) => {
    const side = cos * x + sin * z;
    const forward = -sin * x + cos * z;
    return { x: side, y: (forward - y) * ELEVATION_COSINE,
      depth: (forward + y) * ELEVATION_COSINE, world: [side, y, forward] };
  };
}

function centerAtWaterline(triangles, { min, max }, waterlineY) {
  if (!(min[1] < waterlineY && waterlineY < max[1])) throw new Error("waterlineY must cut through the hull");
  const centerX = (min[0] + max[0]) / 2;
  const centerZ = (min[2] + max[2]) / 2;
  const sails = new Map();
  for (const { sail } of triangles) if (sail && !sails.has(sail)) {
    sails.set(sail, { attachedY: sail.attachedY - waterlineY, footY: sail.footY - waterlineY });
  }
  return triangles.map(triangle => ({ ...triangle, sail: sails.get(triangle.sail) ?? null,
    vertices: triangle.vertices.map(vertex => {
      const [x, y, z] = vertex.point;
      return { ...vertex, point: [x - centerX, y - waterlineY, z - centerZ] };
    })
  }));
}

function prepareSails(triangles, state) {
  if (state === "full") return triangles;
  return triangles.flatMap(triangle => {
    if (!triangle.sail) return [triangle];
    const vertexHeight = triangle.sail.attachedY - triangle.sail.footY;
    // Source sail edges are shared by every triangle in the node. The same
    // deformation on either side of an edge keeps the silhouette joined.
    const top = triangle.sail.attachedY;
    const points = state.startsWith("luffing-") ? subdivide(triangle.vertices, 2) : [triangle.vertices];
    return points.map(vertices => ({ ...triangle, vertices: vertices.map(vertex => {
      const [x, y, z] = vertex.point;
      // Each rig's top is passed in model coordinates relative to waterline.
      if (state === "reefed" || state === "furled") {
        const ratio = state === "reefed" ? 0.54 : 0.075;
        return { ...vertex, point: [x, top + (y - top) * ratio, z] };
      }
      const foot = Math.min(1, Math.max(0, (top - y) / vertexHeight));
      const phase = Number(state.slice("luffing-".length)) * Math.PI * 2 / LUFFING_PHASES;
      const offset = Math.sin(phase - foot * Math.PI * 2) * foot * vertexHeight * 0.055;
      return { ...vertex, point: [x, y, z + offset] };
    }) }));
  });
}

function subdivide(vertices, rounds) {
  if (!rounds) return [vertices];
  const [a, b, c] = vertices;
  const ab = midpoint(a, b), bc = midpoint(b, c), ac = midpoint(a, c);
  return [[a, ab, ac], [ab, b, bc], [ac, bc, c], [ab, bc, ac]].flatMap(next => subdivide(next, rounds - 1));
}

function midpoint(a, b) {
  const average = (left, right) => left?.map((value, axis) => (value + right[axis]) / 2);
  return { point: average(a.point, b.point), uv: average(a.uv, b.uv), color: average(a.color, b.color) };
}

function rasterize(triangles, project, { width, height, originX, originY, scale }) {
  const frame = {
    ...createRaster(width, height),
    depth: new Float32Array(width * height).fill(-Infinity),
    modelHeight: new Float32Array(width * height)
  };
  rasterTriangles(frame, triangles, project, { width, height, originX, originY, scale });
  return frame;
}

function rasterTriangles(frame, triangles, project, { width, height, originX, originY, scale }) {
  const { depth, modelHeight, data } = frame;
  for (const triangle of triangles) {
    const points = triangle.vertices.map(vertex => {
      const p = project(vertex.point);
      return { ...p, x: p.x * scale + originX, y: p.y * scale + originY, vertex };
    });
    const [a, b, c] = points;
    const normal = surfaceNormal(a.world, b.world, c.world);
    const light = shipBakeLightScale(normal);
    const oarColor = triangle.productionColor && [
      Math.round(triangle.productionColor.r * light), Math.round(triangle.productionColor.g * light),
      Math.round(triangle.productionColor.b * light), 255
    ];
    rasterizeDepthTriangle(points.map(point => ({ ...point, z: point.depth })), { width, height }, depth, (index, w0, w1, w2) => {
      const rgb = oarColor || fragmentColor(triangle, w0, w1, w2, light);
      if (!rgb) return false;
      modelHeight[index] = a.vertex.point[1] * w0 + b.vertex.point[1] * w1 + c.vertex.point[1] * w2;
      data.set(rgb, index * 4);
      return true;
    });
  }
}

function surfaceNormal(a, b, c) {
  const u = b.map((n, i) => n - a[i]), v = c.map((n, i) => n - a[i]);
  const [x, y, z] = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
}

function fragmentColor(triangle, w0, w1, w2, light) {
  const [a, b, c] = triangle.vertices;
  const interpolate = (field, index, fallback) => a[field] ?
    (a[field][index] ?? fallback) * w0 + (b[field][index] ?? fallback) * w1 + (c[field][index] ?? fallback) * w2 : fallback;
  const texel = triangle.texture?.(interpolate("uv", 0, 0), interpolate("uv", 1, 0));
  const alpha = triangle.color[3] * interpolate("color", 3, 1) * ((texel?.[3] ?? 255) / 255);
  if (triangle.alphaCutoff !== null && alpha < triangle.alphaCutoff) return null;
  return [0, 1, 2].map(channel => {
    const linear = triangle.color[channel] * interpolate("color", channel, 1) *
      (texel ? srgbToLinear(texel[channel] / 255) : 1);
    return Math.round(Math.min(1, Math.max(0, linearToSrgb(linear) * light)) * 255);
  }).concat(255);
}

function srgbToLinear(channel) {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(channel) {
  return channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055;
}

// Render each station on the same z-buffer. Stored changes contain only pixels
// newly exposed by that station after accounting for hull and other oar depth.
function bakeOarPatches(config, oars, states, projections, viewport, minHeight, maxHeight) {
  const hasSails = config.sails.length > 0;
  const order = staffedOarStations(config.oars.stations.length, config.oars.stations.length);
  const bytes = Buffer.alloc(MAX_OAR_PATCH_BYTES);
  bytes.set([77, 82, 79, 50, order.length, Number(hasSails)]);
  let offset = 6;
  const sailStates = hasSails ? OAR_PATCH_SAIL_STATES : ["full"];
  for (const sail of sailStates) for (const mode of oars) for (const [phase, posed] of mode.entries()) {
    const state = sail === "luffing" ? 3 + phase : STATES.indexOf(sail);
    const stations = order.map(station => posed.filter(triangle => triangle.station === station));
    for (const project of projections) {
      const frame = rasterize(states[state], project, viewport);
      for (const triangles of stations) {
        const before = frame.depth.slice();
        rasterTriangles(frame, triangles, project, viewport);
        const countOffset = offset;
        offset += 2;
        if (offset > bytes.length) throw new Error("Oar patches exceed the 4 MiB limit; simplify the oar geometry");
        let count = 0;
        for (let pixel = 0; pixel < before.length; pixel++) {
          if (before[pixel] === frame.depth[pixel]) continue;
          if (offset + 6 > bytes.length) throw new Error("Oar patches exceed the 4 MiB limit; simplify the oar geometry");
          bytes.writeUInt16LE(pixel, offset);
          const color = pixel * 4;
          bytes[offset + 2] = frame.data[color];
          bytes[offset + 3] = frame.data[color + 1];
          bytes[offset + 4] = frame.data[color + 2];
          bytes[offset + 5] = heightByte(frame.modelHeight[pixel], minHeight, maxHeight);
          offset += 6;
          count++;
        }
        bytes.writeUInt16LE(count, countOffset);
      }
    }
  }
  return bytes.subarray(0, offset);
}

function heightByte(y, minHeight, maxHeight) {
  return y < 0 ? Math.round((1 - y / minHeight) * (WATERLINE_DEPTH_BYTE - 1)) :
    WATERLINE_DEPTH_BYTE + Math.round(y / maxHeight * (255 - WATERLINE_DEPTH_BYTE));
}

function heightRaster(image, minHeight, maxHeight) {
  const result = createRaster(image.width, image.height);
  for (let index = 0; index < image.modelHeight.length; index++) {
    const byte = index * 4;
    if (image.data[byte + 3] === 0) continue;
    const depth = heightByte(image.modelHeight[index], minHeight, maxHeight);
    result.data.set([depth, depth, depth, 255], byte);
  }
  return result;
}

export function createRaster(width, height) {
  return { width, height, data: Buffer.alloc(width * height * 4) };
}

export function putRaster(destination, source, x, y, sourceX = 0, sourceY = 0, width = source.width, height = source.height) {
  for (let row = 0; row < height; row++) {
    const start = ((sourceY + row) * source.width + sourceX) * 4;
    source.data.copy(destination.data, ((y + row) * destination.width + x) * 4, start, start + width * 4);
  }
}
