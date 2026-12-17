// Optional review exports. WebGL builds the same meshes directly, without fetching GLBs.
import sharp from 'sharp';
import { build } from 'esbuild';
import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as T from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const out = '.integration-logs/hub';
mkdirSync(out, { recursive: true });
const modulePath = out + '/model-source-' + process.pid + '.mjs';
await build({
  stdin: {
    contents:
      "export {egretParts,egretPose} from './web/src/components/hub/flight/Egret';" +
      "export {frameParts,paper,tassel} from './web/src/components/hub/art/Lantern';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  packages: 'external',
  format: 'esm',
  outfile: modulePath,
});
const { egretParts, egretPose, frameParts, paper, tassel } = await import(pathToFileURL(modulePath)).finally(() =>
  unlinkSync(modulePath),
);

// GLTFExporter uses the browser FileReader even for a binary Blob.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
// Match the runtime texture orientation in glTF's top-left UV convention.
globalThis.self = globalThis;
globalThis.createImageBitmap = async (blob) => {
  const image = sharp(Buffer.from(await blob.arrayBuffer()));
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};
const exporter = new GLTFExporter().register((writer) => ({
  async writeMaterialAsync(material, def) {
    if (material.name !== 'silk.webp') return;
    const jpeg = await sharp('web/public/assets/hub/art/silk.webp').resize(768).flip().jpeg({ quality: 76 }).toBuffer();
    const bufferView = await writer.processBufferViewImage(new Blob([jpeg]));
    writer.json.images = [{ bufferView, mimeType: 'image/jpeg' }];
    writer.json.textures = [{ source: 0 }];
    def.pbrMetallicRoughness.baseColorTexture = { index: 0 };
    def.emissiveTexture = { index: 0 };
    def.emissiveFactor = [0.62, 0.54, 0.42];
  },
}));
const painted = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.62 });
function compact(g) {
  const result = mergeVertices(g);
  const color = result.getAttribute('color');
  const rgba = new Uint8Array(color.count * 4).fill(255);
  for (let i = 0; i < color.count; i++)
    for (let j = 0; j < 3; j++) rgba[i * 4 + j] = Math.round(color.array[i * 3 + j] * 255);
  result.setAttribute('color', new T.Uint8BufferAttribute(rgba, 4, true));
  return result;
}
function add(parent, name, geometry, material = painted) {
  const part = new T.Mesh(geometry, material);
  part.name = name;
  parent.add(part);
  return part;
}
async function save(name, model, clip) {
  const binary = await exporter.parseAsync(model, { binary: true, animations: [clip] });
  const decoded = await new GLTFLoader().parseAsync(binary, '');
  if (!decoded.animations[0]?.validate() || !decoded.scene.children.length) throw Error('Invalid model ' + name);
  if (name === 'lantern' && decoded.scene.getObjectByName('Act1')?.material.map?.image?.width !== 768)
    throw Error('Missing silk atlas');
  const mixer = new T.AnimationMixer(decoded.scene);
  mixer.clipAction(decoded.animations[0]).play();
  mixer.update(0.5);
  writeFileSync(out + '/' + name + '.glb', Buffer.from(binary));
  console.log(name, (binary.byteLength / 1024).toFixed(1), 'KiB', clip.tracks.length, 'tracks');
  if (binary.byteLength > 300 * 1024) process.exitCode = 1;
}
const bird = new T.Group();
bird.name = 'Egret';
const [torso, inner, outer, tail] = egretParts().map(compact);
add(bird, 'Torso', torso);
const times = Array.from({ length: 115 }, (_, i) => i / 20);
const poses = times.map(egretPose);
const tracks = [
  new T.VectorKeyframeTrack(
    'Egret.position',
    times,
    poses.flatMap((p) => [0, p.lift, 0]),
  ),
];
function motion(node, angles) {
  tracks.push(
    new T.QuaternionKeyframeTrack(
      node.name + '.quaternion',
      times,
      poses.flatMap((p) => new T.Quaternion().setFromEuler(new T.Euler(...angles(p))).toArray()),
    ),
  );
}
motion(add(bird, 'Tail', tail), (p) => [p.tail, 0, 0]);
bird.getObjectByName('Tail').position.set(0, 0.074, 0.2);
for (const side of ['Left', 'Right']) {
  const root = new T.Group();
  root.scale.x = side === 'Left' ? -1 : 1;
  bird.add(root);
  const arm = add(root, side + 'Shoulder', inner);
  const hand = add(arm, side + 'Wrist', outer);
  hand.position.set(0.69, 0.04, -0.157);
  motion(arm, (p) => [0, 0, p.shoulder]);
  motion(hand, (p) => [0, p.fold, p.wrist]);
}
await save('egret', bird, new T.AnimationClip('Flight', -1, tracks));

const lamp = new T.Group();
lamp.name = 'Lantern';
const [cap, frame] = frameParts().map(compact);
const fringes = [compact(tassel(true)), compact(tassel(false))];
add(lamp, 'Cap', cap);
const step = (Math.PI * 2) / 5;
const silk = new T.MeshStandardMaterial({ color: '#f4bf71', side: T.DoubleSide });
silk.name = 'silk.webp';
for (let i = 0; i < 5; i++) {
  add(lamp, 'Frame' + i, frame).rotation.y = i * step;
  add(lamp, 'Act' + (i + 1), paper(i), silk);
}
for (let i = 0; i < 10; i++) {
  const d = i % 2 ? 0.75 / Math.cos(step / 2) : 0.75;
  add(lamp, 'Tassel' + i, fringes[i % 2]).position.set(
    d * Math.sin((i * step) / 2),
    -0.755,
    d * Math.cos((i * step) / 2),
  );
}
const ticks = [0, 1, 2, 3, 4, 5];
await save(
  'lantern',
  lamp,
  new T.AnimationClip('Turn', -1, [
    new T.QuaternionKeyframeTrack(
      'Lantern.quaternion',
      ticks,
      ticks.flatMap((i) => new T.Quaternion().setFromEuler(new T.Euler(0, -i * step, 0)).toArray()),
    ),
  ]),
);
