// Patches a GLB in place (no mesh changes):
//  1. Packs the pack image as baseColorTexture on the PackFront material.
//  2. Sets PackEdge baseColorFactor to the brand gold and metallic >= 0.6.
// Usage: node scripts/patch-glb-textures.mjs <glb> <packImage.webp>
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

async function main() {
  const [glbPath, imgPath] = process.argv.slice(2);
  if (!glbPath || !imgPath) {
    console.error('usage: node scripts/patch-glb-textures.mjs <glb> <packImage.webp>');
    process.exit(2);
  }

  const buf = await readFile(glbPath);
  const jsonLen = buf.readUInt32LE(12);
  const totalLen = buf.readUInt32LE(8);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8').replace(/\0+$/, ''));

  // Embed the pack image as JPEG (GLB-friendly).
  const pngBuf = await readFile(imgPath);
  const jpegBuf = await sharp(pngBuf).jpeg({ quality: 68, mozjpeg: true }).toBuffer();
  const imgPad = (4 - (jpegBuf.length % 4)) % 4;

  const binStart = 20 + jsonLen + ((4 - (jsonLen % 4)) % 4) + 8;
  const oldBin = buf.slice(binStart, totalLen);
  const newBin = Buffer.concat([jpegBuf, Buffer.alloc(imgPad), oldBin]);

  // New bufferViews: [0] = image (offset 0), [1..] = old mesh views shifted.
  const imageBvIndex = (json.bufferViews ?? []).length;
  json.bufferViews = json.bufferViews ?? [];
  json.bufferViews.push({ buffer: 0, byteOffset: 0, byteLength: jpegBuf.length });
  for (const bv of json.bufferViews) {
    if (bv.buffer === 0 && bv.byteOffset !== undefined) {
      bv.byteOffset += jpegBuf.length + imgPad;
    }
  }

  const imageIndex = (json.images ?? []).length;
  const texIndex = (json.textures ?? []).length;
  json.images = json.images ?? [];
  json.images.push({ mimeType: 'image/jpeg', bufferView: imageBvIndex, name: 'PackFrontTexture' });
  json.textures = json.textures ?? [];
  json.textures.push({ source: imageIndex, name: 'PackFrontTex' });
  json.buffers[0].byteLength = newBin.length;

  // Patch materials.
  const materials = json.materials ?? [];
  const front = materials.find((m) => m.name === 'PackFront');
  const edge = materials.find((m) => m.name === 'PackEdge');
  if (front) {
    front.pbrMetallicRoughness = front.pbrMetallicRoughness ?? {};
    front.pbrMetallicRoughness.baseColorTexture = { index: texIndex };
    front.pbrMetallicRoughness.metallicFactor = 0.25;
    front.pbrMetallicRoughness.roughnessFactor = 0.55;
  }
  if (edge) {
    edge.pbrMetallicRoughness = edge.pbrMetallicRoughness ?? {};
    edge.pbrMetallicRoughness.baseColorFactor = [0.788, 0.635, 0.153, 1]; // #C9A227
    edge.pbrMetallicRoughness.metallicFactor = 0.85;
    edge.pbrMetallicRoughness.roughnessFactor = 0.3;
  }

  const newJsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (newJsonBuf.length % 4)) % 4;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  const total = 12 + 8 + newJsonBuf.length + jsonPad + 8 + newBin.length;
  header.writeUInt32LE(total, 8);

  const jsonChunk = Buffer.alloc(8 + newJsonBuf.length + jsonPad);
  jsonChunk.writeUInt32LE(newJsonBuf.length, 0);
  jsonChunk.writeUInt32LE(0x4e4f534a, 4);
  newJsonBuf.copy(jsonChunk, 8);
  if (jsonPad) jsonChunk.fill(0x20, 8 + newJsonBuf.length);

  const binChunk = Buffer.alloc(8 + newBin.length);
  binChunk.writeUInt32LE(newBin.length, 0);
  binChunk.writeUInt32LE(0x004e4942, 4);
  newBin.copy(binChunk, 8);

  await writeFile(glbPath, Buffer.concat([header, jsonChunk, binChunk]));
  console.log(
    `patched ${glbPath}: front texture ${jpegBuf.length}B jpeg, edge gold, total ${total}B (was ${totalLen}B)`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
