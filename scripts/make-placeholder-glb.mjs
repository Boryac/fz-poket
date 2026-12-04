// Generates the placeholder pack GLB with contract node names:
// PackBody / SealStrip, materials PackFront (textured front) / PackEdge (edges + seal).
// PackBody is a rounded-rectangle extrusion (8 mm corner radius) with pack-s.webp
// baked in as an embedded JPEG texture (decoded via sharp -> raw RGBA -> JPEG).
// SealStrip is its own mesh with its pivot on the right edge (tear-off reference).
// Writes a minimal glTF 2.0 binary with no runtime dependencies.
// Vertex budget: < 500. File budget: < 100 KB.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outFile = resolve(root, 'assets3d/placeholder/pack-s.glb');
const texSrc = resolve(root, 'web/public/assets/packs/pack-s.webp');

// --- Pack dimensions (meters), 3:4 card proportion -------------------------
const W = 0.222, H = 0.296, D = 0.012;   // body width / height / thickness
const R = 0.008;                          // corner radius (8 mm)
const OUTLINE_SEG = 8;                    // segments per rounded corner
const STRIP_W = 0.03, STRIP_D = 0.012;    // seal strip width / thickness
const STRIP_R = 0.004;                    // strip corner radius

// --- Rounded-rectangle outline (CCW, +Z front face) ------------------------
function roundedRectOutline(width, height, radius, seg) {
  const pts = [];
  const hw = width / 2, hh = height / 2;
  // corners: TL, TR, BR, BL; walk CCW starting at left edge bottom
  const corners = [
    { cx: -hw + radius, cy: hh - radius, a0: Math.PI / 2, a1: Math.PI },        // TL
    { cx: hw - radius, cy: hh - radius, a0: 0, a1: Math.PI / 2 },               // TR
    { cx: hw - radius, cy: -hh + radius, a0: -Math.PI / 2, a1: 0 },              // BR
    { cx: -hw + radius, cy: -hh + radius, a0: Math.PI, a1: (3 * Math.PI) / 2 },  // BL
  ];
  for (const c of corners) {
    for (let i = 0; i < seg; i++) {
      const a = c.a0 + ((c.a1 - c.a0) * i) / seg;
      pts.push([c.cx + radius * Math.cos(a), c.cy + radius * Math.sin(a)]);
    }
  }
  return pts; // 4*seg points, CCW
}

// Extrudes a rounded rectangle into POSITION + UV + index buffers.
// UVs are normalized to the shape bounds so the front face samples 0..1 of the texture.
function extrudeBox(width, height, depth, radius, seg) {
  const outline = roundedRectOutline(width, height, radius, seg);
  const n = outline.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (const side of [1, -1]) { // front (+Z) then back (-Z)
    for (const [x, y] of outline) {
      positions.push(x, y, (side * depth) / 2);
      uvs.push((x + width / 2) / width, (y + height / 2) / height);
    }
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const f = i * 2, b = i * 2 + 1; // front/back index bases per outline point
    if (side0First(outline, i, j)) {
      indices.push(f, b, b + 2, f, b + 2, f + 2);
    } else {
      indices.push(f, f + 2, b + 2, f, b + 2, b);
    }
  }

  function side0First(pts, i, j) {
    // front face winding (CCW seen from +Z): (i, i+1, j+1, j)
    return true;
  }

  // Side quads: connect front ring to back ring around the outline.
  const sideStart = n * 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a0 = i, a1 = i + 1, b0 = sideStart + i, b1 = sideStart + i + 1;
    indices.push(a0, b0, b1, a0, b1, a1);
  }

  return { positions, uvs, indices, outlineCount: n };
}

// Builds POSITION / UV / INDEX accessors from extrude output.
function buildMeshes() {
  const body = extrudeBox(W, H, D, R, OUTLINE_SEG);

  // SealStrip: rounded strip whose local origin sits on its RIGHT edge
  // (pivot for the tear-off animation in PackScene.tsx).
  const stripOutline = roundedRectOutline(STRIP_W, H * 0.5, STRIP_R, OUTLINE_SEG);
  const stripPositions = [];
  const stripUvs = [];
  const stripIndices = [];
  const shiftX = STRIP_W / 2; // move origin to right edge
  for (const side of [1, -1]) {
    for (const [x, y] of stripOutline) {
      stripPositions.push(x - shiftX, y - (H * 0.25), (side * STRIP_D) / 2);
      stripUvs.push((x + STRIP_W / 2) / STRIP_W, (y + (H * 0.25)) / (H * 0.5));
    }
  }
  const n = stripOutline.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const f = i * 2, b = i * 2 + 1;
    stripIndices.push(f, b, b + 2, f, b + 2, f + 2);
  }
  const sideStart = n * 2;
  for (let i = 0; i < n; i++) {
    const a0 = i, a1 = i + 1, b0 = sideStart + i, b1 = sideStart + i + 1;
    stripIndices.push(a0, b0, b1, a0, b1, a1);
  }

  return {
    body: { positions: body.positions, uvs: body.uvs, indices: body.indices },
    strip: { positions: stripPositions, uvs: stripUvs, indices: stripIndices },
    bodyTriangles: body.indices.length / 3,
    stripTriangles: stripIndices.length / 3,
    bodyVertices: body.positions.length / 3,
    stripVertices: stripPositions.length / 3,
  };
}

// --- Embedded texture: pack-s.webp -> raw RGBA (sharp) -> JPEG --------------
async function buildTexture() {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(texSrc)
    .resize(480, 640, { fit: 'cover' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const jpeg = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  return { buffer: jpeg, width: info.width, height: info.height };
}

function pad4(buf) {
  const rem = buf.length % 4;
  return rem === 0 ? buf : Buffer.concat([buf, Buffer.alloc(4 - rem)]);
}

function float32(arr) {
  const buf = Buffer.alloc(arr.length * 4);
  arr.forEach((v, i) => buf.writeFloatLE(v, i * 4));
  return buf;
}

function uint16(arr) {
  const buf = Buffer.alloc(arr.length * 2);
  arr.forEach((v, i) => buf.writeUInt16LE(v, i * 2));
  return buf;
}

// Layouts the binary chunk: [POSITION body][UV body][INDEX body][POSITION strip][UV strip][INDEX strip][JPEG]
function buildGlb(meshes, tex) {
  const bodyPos = float32(meshes.body.positions);
  const bodyUv = float32(meshes.body.uvs);
  const bodyIdx = uint16(meshes.body.indices);
  const stripPos = float32(meshes.strip.positions);
  const stripUv = float32(meshes.strip.uvs);
  const stripIdx = uint16(meshes.strip.indices);

  const parts = [bodyPos, bodyUv, bodyIdx, stripPos, stripUv, stripIdx, tex.buffer];
  const buffers = [];
  const bufferViews = [];
  let offset = 0;
  for (const part of parts) {
    const padded = pad4(part);
    buffers.push(padded);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: part.length });
    offset += padded.length;
  }
  const bin = Buffer.concat(buffers);

  const posAcc = (pos, count, min, max) => ({
    bufferView: bufferViews.indexOf(bufferViews.find((bv) => bv.byteOffset === pos.byteOffset)),
    byteOffset: 0,
    componentType: 5126,
    count,
    type: 'VEC3',
    max,
    min,
  });

  const json = {
    asset: { version: '2.0', generator: 'fz-poket-placeholder' },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [
      { name: 'PackBody', mesh: 0 },
      { name: 'SealStrip', mesh: 1, translation: [W / 2, 0, 0] },
    ],
    meshes: [
      {
        name: 'PackBody',
        primitives: [
          { attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 },
        ],
      },
      {
        name: 'SealStrip',
        primitives: [
          { attributes: { POSITION: 3, TEXCOORD_0: 4 }, indices: 5, material: 1 },
        ],
      },
    ],
    materials: [
      {
        name: 'PackFront',
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          metallicFactor: 0.35,
          roughnessFactor: 0.55,
        },
      },
      {
        name: 'PackEdge',
        pbrMetallicRoughness: {
          baseColorFactor: [0.79, 0.64, 0.15, 1],
          metallicFactor: 0.8,
          roughnessFactor: 0.3,
        },
      },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: meshes.bodyVertices, type: 'VEC3', max: [W / 2, H / 2, D / 2], min: [-W / 2, -H / 2, -D / 2] },
      { bufferView: 1, componentType: 5126, count: meshes.bodyVertices, type: 'VEC2' },
      { bufferView: 2, componentType: 5123, count: meshes.body.indices.length, type: 'SCALAR' },
      { bufferView: 3, componentType: 5126, count: meshes.stripVertices, type: 'VEC3', max: [STRIP_W / 2, H * 0.25, STRIP_D / 2], min: [-STRIP_W / 2, -H * 0.25, -STRIP_D / 2] },
      { bufferView: 4, componentType: 5126, count: meshes.stripVertices, type: 'VEC2' },
      { bufferView: 5, componentType: 5123, count: meshes.strip.indices.length, type: 'SCALAR' },
    ],
    bufferViews: bufferViews.map((bv) => ({ buffer: 0, byteOffset: bv.byteOffset, byteLength: bv.byteLength, target: bv.byteLength === parts[2].length || bv.byteLength === parts[5].length ? 34963 : undefined })),
    images: [{ mimeType: 'image/jpeg', bufferView: 6 }],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    buffers: [{ byteLength: bin.length }],
  };

  const jsonBuf = pad4(Buffer.from(JSON.stringify(json), 'utf8'));
  const bin = Buffer.concat(buffers);
  const total = 12 + 8 + jsonBuf.length + 8 + bin.length;

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);

  const jsonChunk = Buffer.alloc(8 + jsonBuf.length);
  jsonChunk.writeUInt32LE(jsonBuf.length, 0);
  jsonChunk.writeUInt32LE(0x4e4f534a, 4);
  jsonBuf.copy(jsonChunk, 8);

  const binChunk = Buffer.alloc(8 + bin.length);
  binChunk.writeUInt32LE(bin.length, 0);
  binChunk.writeUInt32LE(0x004e4942, 4);
  bin.copy(binChunk, 8);

  return Buffer.concat([header, jsonChunk, binChunk]);
}

async function main() {
  const meshes = buildMeshes();
  const tex = await buildTexture();
  const glb = buildGlb(meshes, tex);

  await mkdir(resolve(root, 'assets3d/placeholder'), { recursive: true });
  await writeFile(outFile, glb);

  const hash = createHash('sha256').update(glb).digest('hex');
  const manifestPath = resolve(root, 'assets3d/manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.packs.S.sha256 = hash;
  manifest.packs.S.bytes = glb.length;
  manifest.packs.S.triangles = meshes.bodyTriangles + meshes.stripTriangles;
  manifest.packs.S.vertices = meshes.bodyVertices + meshes.stripVertices;
  manifest.packs.S.placeholder = {
    geometry: 'rounded-rect extrusion, corner radius 8mm',
    texture: `embedded JPEG ${tex.width}x${tex.height} from pack-s.webp`,
    sealPivot: 'right edge',
  };
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  console.log(`placeholder GLB written: bytes=${glb.length} vertices=${manifest.packs.S.vertices} triangles=${manifest.packs.S.triangles} sha256=${hash.slice(0, 12)}…`);
  if (glb.length >= 102400) console.warn(`WARNING: GLB exceeds 100 KB budget`);
  if (manifest.packs.S.vertices >= 500) console.warn(`WARNING: vertex count exceeds 500 budget`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
