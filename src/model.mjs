import { NodeIO } from "@gltf-transform/core";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { readFile, stat } from "node:fs/promises";

const MAX_MODEL_BYTES = 24 * 1024 * 1024;
const MAX_TRIANGLES = 40_000;
const MAX_TEXTURE_PIXELS = 4096 * 4096;

export async function loadShipModel(path, sailNodes) {
  if (!path.toLowerCase().endsWith(".glb")) throw new Error("Export the vessel as a self-contained .glb");
  const metadata = await stat(path);
  if (!metadata.isFile() || metadata.size > MAX_MODEL_BYTES) throw new Error("Ship GLB must be a file of at most 24 MiB");
  const doc = await new NodeIO().readBinary(await readFile(path));
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error("GLB has no renderable scene");
  const triangles = [];
  const sails = new Map(sailNodes.map(name => [name, { count: 0, attachedY: -Infinity, footY: Infinity }]));
  const textures = new Map();
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  scene.traverse(node => {
    const mesh = node.getMesh();
    if (!mesh) return;
    if (node.getSkin()) throw new Error("Apply skin poses before exporting the static ship model");
    const sail = sails.get(node.getName()) ?? null;
    if (sail) sail.count++;
    const matrix = node.getWorldMatrix();
    for (const primitive of mesh.listPrimitives()) {
      const positions = primitive.getAttribute("POSITION");
      const indices = primitive.getIndices();
      const count = indices?.getCount() ?? positions?.getCount() ?? 0;
      if (primitive.getMode() !== 4 || !positions || count % 3 || primitive.listTargets().length) {
        throw new Error(`Mesh ${node.getName()} needs static triangle geometry`);
      }
      if (triangles.length + count / 3 > MAX_TRIANGLES) throw new Error("Reduce the model to at most 40,000 triangles");
      const material = primitive.getMaterial();
      if (material?.getAlphaMode() === "BLEND") throw new Error("Use opaque or alpha-mask materials in the ship model");
      const texture = material?.getBaseColorTexture();
      const info = material?.getBaseColorTextureInfo();
      const uv = texture ? primitive.getAttribute(`TEXCOORD_${info.getTexCoord()}`) : null;
      if (texture && !uv) throw new Error(`Mesh ${node.getName()} needs the material's UV set`);
      const vertexColors = primitive.getAttribute("COLOR_0");
      for (let i = 0; i < count; i += 3) {
        triangles.push({
          sail,
          color: material?.getBaseColorFactor() ?? [1, 1, 1, 1],
          alphaCutoff: material?.getAlphaMode() === "MASK" ? material.getAlphaCutoff() : null,
          texture: texture ? textureSampler(texture, info, textures) : null,
          vertices: [i, i + 1, i + 2].map(index => {
            const id = indices ? indices.getScalar(index) : index;
            if (id < 0 || id >= positions.getCount()) throw new Error(`Broken mesh index in ${node.getName()}`);
            const point = transform(positions.getElement(id, []), matrix);
            if (point.some(value => !Number.isFinite(value))) throw new Error("Model has non-finite coordinates");
            if (sail) {
              sail.attachedY = Math.max(sail.attachedY, point[1]);
              sail.footY = Math.min(sail.footY, point[1]);
            } else for (let axis = 0; axis < 3; axis++) {
              bounds.min[axis] = Math.min(bounds.min[axis], point[axis]);
              bounds.max[axis] = Math.max(bounds.max[axis], point[axis]);
            }
            return { point, uv: uv?.getElement(id, []), color: vertexColors?.getElement(id, []) };
          })
        });
      }
    }
  });
  if (!triangles.length || !bounds.min.every(Number.isFinite)) throw new Error("GLB needs at least one fixed hull mesh");
  for (const [name, sail] of sails) {
    if (sail.count !== 1 || !(sail.attachedY - sail.footY > 0)) {
      throw new Error(`Sail node ${name} must name one mesh with an upper and lower edge`);
    }
  }
  return { triangles, bounds };
}

function transform([x, y, z], m) {
  return [m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14]];
}

function textureSampler(texture, info, textures) {
  if (!textures.has(texture)) {
    const bytes = Buffer.from(texture.getImage() ?? []);
    const mime = texture.getMimeType();
    let image;
    if (mime === "image/png") {
      if (bytes.length < 24 || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > MAX_TEXTURE_PIXELS) {
        throw new Error("Embedded PNG texture is missing or exceeds the pixel budget");
      }
      image = PNG.sync.read(bytes);
    } else if (mime === "image/jpeg") {
      image = jpeg.decode(bytes, { maxResolutionInMP: 16, maxMemoryUsageInMB: 128 });
    } else throw new Error("Embed base-color images as PNG or JPEG in the GLB");
    textures.set(texture, image);
  }
  const image = textures.get(texture);
  const wrapS = info.getWrapS(), wrapT = info.getWrapT();
  return (u, v) => {
    const x = Math.min(image.width - 1, Math.floor(wrapUv(u, wrapS) * image.width));
    const y = Math.min(image.height - 1, Math.floor(wrapUv(v, wrapT) * image.height));
    return image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4);
  };
}

function wrapUv(value, mode) {
  if (mode === 33071) return Math.min(1, Math.max(0, value));
  if (mode === 33648) {
    const tile = ((value % 2) + 2) % 2;
    return tile < 1 ? tile : 2 - tile;
  }
  return value - Math.floor(value);
}
