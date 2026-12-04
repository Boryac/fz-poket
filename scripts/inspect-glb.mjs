// Inspects a GLB: nodes, meshes, materials, primitives. Read-only.
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = process.argv[2] ?? resolve(root, '3d/pack-white.glb');
const buf = await readFile(file);
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8').replace(/\0+$/, ''));

console.log(`file: ${file}  bytes: ${buf.length}`);
console.log('nodes:', JSON.stringify((json.nodes ?? []).map((n) => ({ name: n.name, mesh: n.mesh })), null, 1));
console.log('materials:', JSON.stringify((json.materials ?? []).map((m) => m.name)));
console.log('meshes:', JSON.stringify(
  (json.meshes ?? []).map((m) => ({
    name: m.name,
    prims: (m.primitives ?? []).map((p) => ({ attrs: Object.keys(p.attributes ?? {}), mat: p.material })),
  })),
  null,
  1,
));
console.log('animations:', JSON.stringify((json.animations ?? []).map((a) => a.channels?.length ?? 0)));
