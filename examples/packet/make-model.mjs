// Original low-poly demonstration vessel. The GLB has no external textures.
import { Accessor, Document, NodeIO } from "@gltf-transform/core";
import { fileURLToPath } from "node:url";

const [destination, rig] = process.argv.slice(2);
const hasSails = rig !== "--oar-only";

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene("Packet boat");
doc.getRoot().setDefaultScene(scene);
const teak = doc.createMaterial("Dark planking").setBaseColorFactor([0.27, 0.108, 0.043, 1]);
const keel = doc.createMaterial("Copper-red bilge").setBaseColorFactor([0.35, 0.073, 0.048, 1]);
const deck = doc.createMaterial("Deck").setBaseColorFactor([0.48, 0.27, 0.10, 1]);
const cream = doc.createMaterial("Canvas").setBaseColorFactor([0.86, 0.72, 0.49, 1]);
const stripe = doc.createMaterial("Muted blue canvas").setBaseColorFactor([0.18, 0.31, 0.37, 1]);

function primitive(points, material) {
  const positions = doc.createAccessor().setBuffer(buffer).setType(Accessor.Type.VEC3)
    .setArray(new Float32Array(points.flat()));
  return doc.createPrimitive().setAttribute("POSITION", positions).setMaterial(material);
}
function object(name, parts) {
  const mesh = doc.createMesh(name);
  for (const [points, material] of parts) mesh.addPrimitive(primitive(points, material));
  const node = doc.createNode(name).setMesh(mesh);
  scene.addChild(node);
  return node;
}
const quad = (a, b, c, d) => [a, b, c, a, c, d];
function box(name, [x, y, z], [w, h, d], material) {
  const [a, b, c, e] = [[x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z]];
  const [f, g, i, j] = [a,b,c,e].map(([px,py,pz]) => [px,py,pz+d]);
  return object(name, [[[
    ...quad(b,a,e,c), ...quad(f,g,i,j), ...quad(a,f,j,e),
    ...quad(g,b,c,i), ...quad(e,j,i,c), ...quad(a,b,g,f)
  ],material]]);
}
const stations = [
  [-1.94,0.21,0.24], [-1.58,0.5,0.27], [-0.9,0.66,0.24],
  [0.55,0.68,0.23], [1.43,0.43,0.30], [2.03,0.03,0.44]
];
const rings = stations.map(([z, halfBeam, height]) => [
  [-halfBeam,height,z], [-halfBeam*0.87,-0.10,z], [0,-0.38,z],
  [halfBeam*0.87,-0.10,z], [halfBeam,height,z]
]);
const sides=[], bilge=[], boards=[];
for (let i=1; i<rings.length; i++) {
  const a=rings[i-1], b=rings[i];
  for (let j=0; j<4; j++) (j===1 || j===2 ? bilge : sides).push(...quad(a[j],b[j],b[j+1],a[j+1]));
  boards.push(...quad(a[0],a[4],b[4],b[0]));
}
for (const ring of [rings[0],rings.at(-1).toReversed()]) {
  sides.push(...quad(ring[0],ring[1],ring[3],ring[4]), ring[1],ring[2],ring[3]);
}
object("Hull", [[sides,teak],[bilge,keel],[boards,deck]]);
box("After cabin",[-0.31,0.24,-1.49],[0.62,0.23,0.62],teak);
if (hasSails) {
  box("Mainmast",[-0.045,0.22,-0.05],[0.09,2.32,0.09],deck);
  box("Mainyard",[-0.93,2.24,0.027],[1.86,0.07,0.07],deck);
  box("Bowsprit",[-0.035,0.43,1.70],[0.07,0.07,0.65],deck);
  const top = [ [-0.88,2.24,0.11], [-0.37,2.24,0.12], [0.38,2.24,0.12], [0.87,2.24,0.11] ];
  const foot = [ [-0.68,0.81,0.32], [-0.29,0.75,0.55], [0.30,0.75,0.55], [0.70,0.81,0.33] ];
  const panels = top.slice(0,-1).map((p,i) => [quad(p, top[i+1], foot[i+1], foot[i]), i === 1 ? stripe : cream]);
  object("Mainsail", panels);
}
const output = destination ?? fileURLToPath(new URL("packet.glb", import.meta.url));
await new NodeIO().write(output, doc);
process.stdout.write(`Wrote ${output}\n`);
