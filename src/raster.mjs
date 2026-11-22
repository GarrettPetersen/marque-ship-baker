import { ATLAS_HEIGHT, COLUMNS, DOCK_HEIGHT, DOCK_WIDTH, FRAME_SIZE, HEADINGS, LUFFING_PHASES,
  SHEET_HEIGHT, SHEET_WIDTH, STATES, WATERLINE_DEPTH_BYTE } from "./format.mjs";

const ELEVATION_COSINE = Math.SQRT1_2;
const SHIP_LIGHT = [0.5, 0.8, 0.33];

export function bakeSailing({ triangles, bounds }, config) {
  const centered = centerAtWaterline(triangles, bounds, config.waterlineY);
  const states = STATES.map(state => prepareSails(centered, state));
  const angles = Array.from({ length: HEADINGS }, (_, heading) => {
    const screenAngle = heading * Math.PI * 2 / HEADINGS;
    // A 45-degree camera foreshortens depth. Resolve model yaw from the
    // intended screen heading so images and steering select the same frame.
    return Math.atan2(Math.cos(screenAngle), -Math.sin(screenAngle) / ELEVATION_COSINE);
  });
  const projections = angles.map(yaw => sailingProjection(yaw));
  let maxRadius = 0, minHeight = 0, maxHeight = 0;
  for (const state of states) for (const { vertices } of state) for (const { point } of vertices) {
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
  for (const [stateIndex, state] of states.entries()) for (const [heading, projection] of projections.entries()) {
    const frame = rasterize(state, projection, {
      width: FRAME_SIZE, height: FRAME_SIZE, originX: FRAME_SIZE / 2, originY: FRAME_SIZE / 2, scale
    });
    const x = heading % COLUMNS * FRAME_SIZE;
    const y = stateIndex * SHEET_HEIGHT + Math.floor(heading / COLUMNS) * FRAME_SIZE;
    putRaster(color, frame, x, y);
    putRaster(sinkDepth, heightRaster(frame, minHeight, maxHeight), x, y);
  }
  return { color, sinkDepth };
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
  const image = createRaster(width, height);
  const depth = new Float32Array(width * height).fill(-Infinity);
  const modelHeight = new Float32Array(width * height);
  for (const triangle of triangles) {
    const points = triangle.vertices.map(vertex => {
      const p = project(vertex.point);
      return { ...p, x: p.x * scale + originX, y: p.y * scale + originY, vertex };
    });
    const [a, b, c] = points;
    const area = edge(a, b, c.x, c.y);
    if (Math.abs(area) < 1e-9) continue;
    const light = surfaceLight(a.world, b.world, c.world);
    const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const sampleX = x + 0.5, sampleY = y + 0.5;
      const w0 = edge(b, c, sampleX, sampleY) / area;
      const w1 = edge(c, a, sampleX, sampleY) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-7 || w1 < -1e-7 || w2 < -1e-7) continue;
      const index = y * width + x;
      const z = a.depth * w0 + b.depth * w1 + c.depth * w2;
      if (z <= depth[index]) continue;
      const rgb = fragmentColor(triangle, w0, w1, w2, light);
      if (!rgb) continue;
      depth[index] = z;
      modelHeight[index] = a.vertex.point[1] * w0 + b.vertex.point[1] * w1 + c.vertex.point[1] * w2;
      image.data.set(rgb, index * 4);
    }
  }
  return { ...image, modelHeight };
}

function edge(a, b, x, y) {
  return (x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x);
}

function surfaceLight(a, b, c) {
  const u = b.map((n, i) => n - a[i]), v = c.map((n, i) => n - a[i]);
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(...normal);
  const directional = normal.reduce((sum, n, i) => sum + n * SHIP_LIGHT[i], 0) / (length || 1);
  return 0.62 + 0.38 * Math.max(0, Math.min(1, directional));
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

function heightRaster(image, minHeight, maxHeight) {
  const result = createRaster(image.width, image.height);
  for (let index = 0; index < image.modelHeight.length; index++) {
    const byte = index * 4;
    if (image.data[byte + 3] === 0) continue;
    const y = image.modelHeight[index];
    const depth = y < 0 ? Math.round((1 - y / minHeight) * (WATERLINE_DEPTH_BYTE - 1)) :
      WATERLINE_DEPTH_BYTE + Math.round(y / maxHeight * (255 - WATERLINE_DEPTH_BYTE));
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
