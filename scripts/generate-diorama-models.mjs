#!/usr/bin/env node
/**
 * Procedural Museum-Grade Miniature Fuzhou Diorama GLB Generator
 * Generates 5 intricate PBR .glb architectural landmarks under web/public/models/:
 *   1. act1_paifang.glb — 三坊七巷南后街古牌坊群
 *   2. act2_bridge.glb  — 上下杭三捷河石拱桥与骑楼
 *   3. act3_villa.glb   — 烟台山红砖老洋楼与榕荫缓坡
 *   4. act4_wuta.glb    — 乌塔（七层八角深色石塔与砚台）
 *   5. act5_shop.glb    — 中洲岛江心守卷人小店
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'web', 'public', 'models');

// Minimal FileReader polyfill for GLTFExporter in Node.js environments
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    constructor() {
      this.result = null;
      this.onloadend = null;
      this.onload = null;
      this.onerror = null;
    }
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          if (this.onload) this.onload({ target: this });
          if (this.onloadend) this.onloadend({ target: this });
        })
        .catch((err) => {
          if (this.onerror) this.onerror(err);
        });
    }
    readAsDataURL(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          const mime = blob.type || 'application/octet-stream';
          this.result = `data:${mime};base64,${b64}`;
          if (this.onload) this.onload({ target: this });
          if (this.onloadend) this.onloadend({ target: this });
        })
        .catch((err) => {
          if (this.onerror) this.onerror(err);
        });
    }
  };
}

// Deterministic PRNG (Mulberry32) for reproducible organic foliage & stonework
function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Normalize BufferGeometry for clean merging (non-indexed, position + normal only; indexed later via mergeVertices)
function normalizeGeometry(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  // Keep only position and normal (no textures -> no uv bloat) so mergeGeometries never mismatches
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

/**
 * Material-bucketed geometry builder that merges meshes per PBR material,
 * keeping draw calls minimal while preserving rich architectural detail.
 */
class ModelBuilder {
  constructor(name) {
    this.name = name;
    this.materials = new Map();
    this.buckets = new Map();
  }

  defineMaterial(key, params) {
    const mat = new THREE.MeshStandardMaterial({
      name: `${this.name}_${key}`,
      roughness: 0.75,
      metalness: 0.05,
      ...params,
    });
    this.materials.set(key, mat);
    this.buckets.set(key, []);
    return mat;
  }

  add(matKey, geo, opts = {}) {
    const bucket = this.buckets.get(matKey);
    if (!bucket) throw new Error(`Unknown material key "${matKey}" in ${this.name}`);
    const g = normalizeGeometry(geo);
    const pos = opts.pos || [0, 0, 0];
    const rot = opts.rot || [0, 0, 0];
    const scale = opts.scale || [1, 1, 1];
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(pos[0], pos[1], pos[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2], opts.order || 'XYZ')),
      new THREE.Vector3(scale[0], scale[1], scale[2]),
    );
    g.applyMatrix4(m);
    if (opts.matrix) {
      g.applyMatrix4(opts.matrix);
    }
    bucket.push(g);
  }

  addBox(matKey, w, h, d, pos = [0, 0, 0], rot = [0, 0, 0]) {
    const geo = new THREE.BoxGeometry(w, h, d);
    this.add(matKey, geo, { pos, rot });
    geo.dispose();
  }

  addCyl(matKey, rt, rb, h, segs = 12, pos = [0, 0, 0], rot = [0, 0, 0]) {
    const geo = new THREE.CylinderGeometry(rt, rb, h, segs);
    this.add(matKey, geo, { pos, rot });
    geo.dispose();
  }

  addSphere(matKey, r, ws = 12, hs = 10, pos = [0, 0, 0], scale = [1, 1, 1], rot = [0, 0, 0]) {
    const geo = new THREE.SphereGeometry(r, ws, hs);
    this.add(matKey, geo, { pos, scale, rot });
    geo.dispose();
  }

  build() {
    const group = new THREE.Group();
    group.name = this.name;
    let totalTriangles = 0;
    let totalVertices = 0;
    let meshCount = 0;

    for (const [key, geos] of this.buckets.entries()) {
      if (geos.length === 0) continue;
      const rawMerged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!rawMerged) throw new Error(`mergeGeometries failed for ${this.name}:${key}`);
      const merged = mergeVertices(rawMerged, 1e-4);
      rawMerged.dispose();
      merged.computeBoundingSphere();
      merged.computeBoundingBox();

      const mesh = new THREE.Mesh(merged, this.materials.get(key));
      mesh.name = `${this.name}_${key}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      const verts = merged.attributes.position.count;
      const tris = merged.index ? Math.floor(merged.index.count / 3) : Math.floor(verts / 3);
      totalVertices += verts;
      totalTriangles += tris;
      meshCount += 1;
    }

    // Center X/Z around 0 and sit cleanly on Y = 0
    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    const offset = new THREE.Vector3(-center.x, -box.min.y, -center.z);
    for (const child of group.children) {
      if (child.isMesh) {
        child.geometry.translate(offset.x, offset.y, offset.z);
        child.geometry.computeBoundingBox();
        child.geometry.computeBoundingSphere();
      }
    }

    const finalBox = new THREE.Box3().setFromObject(group);
    const size = finalBox.getSize(new THREE.Vector3());
    return {
      group,
      triangleCount: totalTriangles,
      vertexCount: totalVertices,
      meshCount,
      size: [Number(size.x.toFixed(3)), Number(size.y.toFixed(3)), Number(size.z.toFixed(3))],
      minY: Number(finalBox.min.y.toFixed(4)),
    };
  }
}

// ============================================================================
// Reusable Architectural Geometry Generators
// ============================================================================

/**
 * Builds a solid curved Chinese upturned flying-eave roof (飞檐翘角)
 * with concave catenary slope, corner lift, tile ribs, ridge beam & finials.
 */
function addChineseFlyingRoof(builder, {
  roofMat = 'tile',
  ridgeMat = 'ridge',
  goldMat = 'gold',
  pos = [0, 0, 0],
  rotY = 0,
  width = 2.0,
  depth = 1.0,
  height = 0.42,
  cornerLift = 0.14,
  thickness = 0.045,
  tileRibs = 13,
  finials = true,
}) {
  const segX = 14;
  const segZ = 8;
  const halfW = width * 0.5;
  const halfD = depth * 0.5;

  const evalY = (u, v) => {
    // u in [-1, 1] along X, v in [-1, 1] along Z
    const av = Math.abs(v);
    const au = Math.abs(u);
    // Concave catenary slope from ridge (v=0) to eaves (av=1)
    const slope = height * Math.pow(1 - av, 1.48);
    // Upturned flying corners near both X ends and Z eaves
    const cornerFactor = Math.pow(au, 2.2) * Math.pow(av, 1.35);
    // Slight ridge upturn at the ends (正脊起翘)
    const ridgeLift = Math.pow(au, 3.0) * (1 - av) * cornerLift * 0.35;
    return slope + cornerFactor * cornerLift + ridgeLift;
  };

  // Build closed solid roof shell (top + bottom + 4 edge skirts)
  const positions = [];
  const pushTri = (a, b, c) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  const pushQuad = (a, b, c, d) => {
    pushTri(a, b, c);
    pushTri(a, c, d);
  };

  const topGrid = [];
  const botGrid = [];
  for (let ix = 0; ix <= segX; ix++) {
    const u = (ix / segX) * 2 - 1;
    const x = u * halfW;
    topGrid[ix] = [];
    botGrid[ix] = [];
    for (let iz = 0; iz <= segZ; iz++) {
      const v = (iz / segZ) * 2 - 1;
      const z = v * halfD;
      const y = evalY(u, v);
      topGrid[ix][iz] = [x, y, z];
      botGrid[ix][iz] = [x, y - thickness, z];
    }
  }

  for (let ix = 0; ix < segX; ix++) {
    for (let iz = 0; iz < segZ; iz++) {
      // Top surface (+Y normal)
      pushQuad(topGrid[ix][iz], topGrid[ix][iz + 1], topGrid[ix + 1][iz + 1], topGrid[ix + 1][iz]);
      // Bottom surface (-Y normal)
      pushQuad(botGrid[ix][iz], botGrid[ix + 1][iz], botGrid[ix + 1][iz + 1], botGrid[ix][iz + 1]);
    }
  }
  // Front & back eave edges
  for (let ix = 0; ix < segX; ix++) {
    pushQuad(botGrid[ix][segZ], topGrid[ix][segZ], topGrid[ix + 1][segZ], botGrid[ix + 1][segZ]);
    pushQuad(topGrid[ix][0], botGrid[ix][0], botGrid[ix + 1][0], topGrid[ix + 1][0]);
  }
  // Left & right gable edges
  for (let iz = 0; iz < segZ; iz++) {
    pushQuad(topGrid[0][iz], botGrid[0][iz], botGrid[0][iz + 1], topGrid[0][iz + 1]);
    pushQuad(botGrid[segX][iz], topGrid[segX][iz], topGrid[segX][iz + 1], botGrid[segX][iz + 1]);
  }

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roofGeo.computeVertexNormals();

  const localMat = new THREE.Matrix4().compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  builder.add(roofMat, roofGeo, { matrix: localMat });
  roofGeo.dispose();

  // Cylindrical tile ribs (筒瓦) following the curved slope
  for (let i = 0; i < tileRibs; i++) {
    const u = tileRibs === 1 ? 0 : (i / (tileRibs - 1)) * 1.92 - 0.96;
    const x = u * halfW;
    for (const side of [-1, 1]) {
      const pts = [];
      for (let s = 0; s <= 5; s++) {
        const v = side * (s / 5) * 0.98;
        pts.push(new THREE.Vector3(x, evalY(u, v) + 0.012, v * halfD));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const ribGeo = new THREE.TubeGeometry(curve, 6, 0.014, 5, false);
      builder.add(roofMat, ribGeo, { matrix: localMat });
      ribGeo.dispose();
    }
  }

  // Main central ridge beam (正脊)
  const ridgePts = [];
  for (let s = 0; s <= 10; s++) {
    const u = (s / 10) * 2 - 1;
    ridgePts.push(new THREE.Vector3(u * halfW * 1.01, evalY(u, 0) + 0.028, 0));
  }
  const ridgeCurve = new THREE.CatmullRomCurve3(ridgePts);
  const ridgeGeo = new THREE.TubeGeometry(ridgeCurve, 12, 0.032, 6, false);
  builder.add(ridgeMat, ridgeGeo, { matrix: localMat });
  ridgeGeo.dispose();

  // Corner upturned ridges (垂脊) on left & right ends
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const hipPts = [];
      for (let s = 0; s <= 5; s++) {
        const t = s / 5;
        const u = sx * (0.98 + t * 0.04);
        const v = sz * t * 1.02;
        hipPts.push(new THREE.Vector3(u * halfW, evalY(Math.min(1, Math.abs(u)) * sx, Math.min(1, Math.abs(v)) * sz) + 0.02, v * halfD));
      }
      const hipCurve = new THREE.CatmullRomCurve3(hipPts);
      const hipGeo = new THREE.TubeGeometry(hipCurve, 6, 0.022, 5, false);
      builder.add(ridgeMat, hipGeo, { matrix: localMat });
      hipGeo.dispose();
    }
  }

  // Golden roof-ridge chiwen finials (吻兽)
  if (finials) {
    for (const sx of [-1, 1]) {
      const fx = sx * halfW * 0.99;
      const fy = evalY(sx, 0) + 0.065;
      const finialPts = [
        new THREE.Vector3(fx, fy - 0.02, 0),
        new THREE.Vector3(fx + sx * 0.045, fy + 0.04, 0),
        new THREE.Vector3(fx + sx * 0.025, fy + 0.11, 0),
        new THREE.Vector3(fx - sx * 0.03, fy + 0.135, 0),
      ];
      const fCurve = new THREE.CatmullRomCurve3(finialPts);
      const fGeo = new THREE.TubeGeometry(fCurve, 8, 0.024, 6, false);
      builder.add(goldMat, fGeo, { matrix: localMat });
      fGeo.dispose();
    }
  }
}

/**
 * Sculpted granite drum pedestal (抱鼓石) via LatheGeometry
 */
function addDrumPedestal(builder, matKey, pos, scale = 1.0) {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.145 * scale, 0.0),
    new THREE.Vector2(0.145 * scale, 0.045 * scale),
    new THREE.Vector2(0.12 * scale, 0.065 * scale),
    new THREE.Vector2(0.135 * scale, 0.11 * scale),
    new THREE.Vector2(0.138 * scale, 0.155 * scale),
    new THREE.Vector2(0.115 * scale, 0.195 * scale),
    new THREE.Vector2(0.095 * scale, 0.215 * scale),
    new THREE.Vector2(0.088 * scale, 0.24 * scale),
    new THREE.Vector2(0.0, 0.24 * scale),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  builder.add(matKey, geo, { pos });
  geo.dispose();
}

/**
 * Glowing silk lantern with gold top/bottom caps, suspension rod & hanging tassel
 */
function addSilkLantern(builder, {
  glowMat = 'lanternGlow',
  goldMat = 'gold',
  tasselMat = 'crimson',
  pos = [0, 0, 0],
  scale = 1.0,
}) {
  const [x, y, z] = pos;
  // Suspension cord
  builder.addCyl(goldMat, 0.006 * scale, 0.006 * scale, 0.11 * scale, 6, [x, y + 0.13 * scale, z]);
  // Top gold cap
  builder.addCyl(goldMat, 0.026 * scale, 0.044 * scale, 0.028 * scale, 8, [x, y + 0.072 * scale, z]);
  // Sculpted ribbed lantern globe via LatheGeometry
  const pts = [];
  const segs = 10;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const angle = t * Math.PI;
    const rib = 1 + 0.05 * Math.sin(t * Math.PI * 5);
    const r = Math.max(0.015, Math.sin(angle) * 0.072 * rib) * scale;
    const ly = (0.5 - t) * 0.135 * scale;
    pts.push(new THREE.Vector2(r, ly));
  }
  const globeGeo = new THREE.LatheGeometry(pts, 14);
  builder.add(glowMat, globeGeo, { pos: [x, y, z] });
  globeGeo.dispose();

  // Bottom gold cap
  builder.addCyl(goldMat, 0.042 * scale, 0.024 * scale, 0.026 * scale, 8, [x, y - 0.072 * scale, z]);
  // Hanging silk tassel
  builder.addCyl(tasselMat, 0.011 * scale, 0.018 * scale, 0.09 * scale, 6, [x, y - 0.128 * scale, z]);
}

/**
 * Authentic Fuzhou Ma'an Saddle Wall (马鞍墙) with curved wave gable & clay tile coping
 */
function addSaddleWall(builder, {
  wallMat = 'plaster',
  copingMat = 'tile',
  trimMat = 'woodDark',
  pos = [0, 0, 0],
  rotY = 0,
  length = 1.35,
  height = 1.05,
  thickness = 0.14,
  withWindow = true,
}) {
  const halfL = length * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-halfL, 0);
  shape.lineTo(halfL, 0);
  shape.lineTo(halfL, height * 0.62);
  // Right outer wing sweep up
  shape.quadraticCurveTo(halfL * 0.88, height * 0.72, halfL * 0.72, height * 0.74);
  // Step up to central saddle peak
  shape.lineTo(halfL * 0.66, height * 0.84);
  shape.quadraticCurveTo(halfL * 0.34, height * 1.05, 0, height * 0.95);
  shape.quadraticCurveTo(-halfL * 0.34, height * 1.05, -halfL * 0.66, height * 0.84);
  shape.lineTo(-halfL * 0.72, height * 0.74);
  shape.quadraticCurveTo(-halfL * 0.88, height * 0.72, -halfL, height * 0.62);
  shape.closePath();

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.008,
    bevelSegments: 2,
    curveSegments: 12,
  });
  extrudeGeo.translate(0, 0, -thickness * 0.5);

  const localMat = new THREE.Matrix4().compose(
    new THREE.Vector3(pos[0], pos[1], pos[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  builder.add(wallMat, extrudeGeo, { matrix: localMat });
  extrudeGeo.dispose();

  // Dark blue-grey clay tile coping tracing the exact saddle crest
  const crestPts = [
    new THREE.Vector3(-halfL * 1.03, height * 0.635, 0),
    new THREE.Vector3(-halfL * 0.72, height * 0.755, 0),
    new THREE.Vector3(-halfL * 0.65, height * 0.855, 0),
    new THREE.Vector3(-halfL * 0.32, height * 1.015, 0),
    new THREE.Vector3(0, height * 0.968, 0),
    new THREE.Vector3(halfL * 0.32, height * 1.015, 0),
    new THREE.Vector3(halfL * 0.65, height * 0.855, 0),
    new THREE.Vector3(halfL * 0.72, height * 0.755, 0),
    new THREE.Vector3(halfL * 1.03, height * 0.635, 0),
  ];
  for (let i = 0; i < crestPts.length - 1; i++) {
    const a = crestPts[i];
    const b = crestPts[i + 1];
    const dir = new THREE.Vector3().subVectors(b, a);
    const segLen = dir.length();
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const angle = Math.atan2(dir.y, dir.x);
    const copingGeo = new THREE.BoxGeometry(segLen + 0.03, 0.055, thickness + 0.09);
    const m = new THREE.Matrix4()
      .compose(mid, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, angle)), new THREE.Vector3(1, 1, 1))
      .premultiply(localMat);
    builder.add(copingMat, copingGeo, { matrix: m });
    copingGeo.dispose();
  }

  // Optional carved wooden lattice window frame embedded cleanly on both sides
  if (withWindow) {
    const winW = length * 0.32;
    const winH = height * 0.28;
    const winY = height * 0.44;
    const frameDepth = thickness + 0.035;
    // Outer window frame
    const frameBars = [
      [winW, 0.028, frameDepth, 0, winY + winH * 0.5],
      [winW, 0.028, frameDepth, 0, winY - winH * 0.5],
      [0.028, winH, frameDepth, -winW * 0.5, winY],
      [0.028, winH, frameDepth, winW * 0.5, winY],
      // Lattice mullions
      [0.016, winH, frameDepth * 0.92, -winW * 0.16, winY],
      [0.016, winH, frameDepth * 0.92, winW * 0.16, winY],
      [winW, 0.016, frameDepth * 0.92, 0, winY],
    ];
    for (const [bw, bh, bd, bx, by] of frameBars) {
      const g = new THREE.BoxGeometry(bw, bh, bd);
      const m = new THREE.Matrix4()
        .makeTranslation(bx, by, 0)
        .premultiply(localMat);
      builder.add(trimMat, g, { matrix: m });
      g.dispose();
    }
  }
}

/**
 * Multi-tier cantilevered timber Dougong (斗拱) bracket cluster
 */
function addDougongCluster(builder, woodMat, crimsonMat, pos, scale = 1.0) {
  const [x, y, z] = pos;
  // Base bearing block (坐斗)
  builder.addBox(crimsonMat, 0.08 * scale, 0.04 * scale, 0.08 * scale, [x, y, z]);
  // Lower bracket arm (华拱)
  builder.addBox(woodMat, 0.15 * scale, 0.035 * scale, 0.12 * scale, [x, y + 0.035 * scale, z]);
  // Upper cantilevered arm (泥道拱)
  builder.addBox(crimsonMat, 0.21 * scale, 0.038 * scale, 0.17 * scale, [x, y + 0.072 * scale, z]);
  // Flanking cap blocks (散斗)
  for (const sx of [-0.075, 0, 0.075]) {
    builder.addBox(woodMat, 0.042 * scale, 0.032 * scale, 0.055 * scale, [x + sx * scale, y + 0.105 * scale, z]);
  }
}

// ============================================================================
// MODEL 1: act1_paifang.glb — 三坊七巷南后街古牌坊群
// ============================================================================
function buildAct1Paifang() {
  const b = new ModelBuilder('act1_paifang');
  const rng = createRng(1001);

  b.defineMaterial('stoneDark', { color: '#3F4650', roughness: 0.88, metalness: 0.05 });
  b.defineMaterial('stoneLight', { color: '#6E7580', roughness: 0.84, metalness: 0.05 });
  b.defineMaterial('crimson', { color: '#8B1E1E', roughness: 0.42, metalness: 0.12 });
  b.defineMaterial('woodDark', { color: '#3A231B', roughness: 0.65, metalness: 0.08 });
  b.defineMaterial('plaqueBg', { color: '#181110', roughness: 0.25, metalness: 0.22 });
  b.defineMaterial('gold', { color: '#D9AE52', roughness: 0.26, metalness: 0.82 });
  b.defineMaterial('tile', { color: '#2B333E', roughness: 0.68, metalness: 0.12 });
  b.defineMaterial('ridge', { color: '#3C4654', roughness: 0.62, metalness: 0.15 });
  b.defineMaterial('plaster', { color: '#F4EFE6', roughness: 0.86, metalness: 0.02 });
  b.defineMaterial('lanternGlow', {
    color: '#FF4526',
    emissive: '#FF3B1F',
    emissiveIntensity: 2.8,
    roughness: 0.35,
    metalness: 0.0,
  });
  b.defineMaterial('bark', { color: '#4A3728', roughness: 0.92, metalness: 0.02 });
  b.defineMaterial('leafDeep', { color: '#1B5E47', roughness: 0.82, metalness: 0.02 });
  b.defineMaterial('leafMid', { color: '#1E6B52', roughness: 0.8, metalness: 0.02 });
  b.defineMaterial('leafBright', { color: '#2E8B67', roughness: 0.78, metalness: 0.02 });

  // 1. Stepped stone plinth & flagstone courtyard (青石板街)
  b.addBox('stoneDark', 3.45, 0.12, 2.75, [0, 0.06, -0.15]);
  b.addBox('stoneLight', 3.25, 0.06, 2.55, [0, 0.15, -0.15]);
  // Central South-Back Street stone paving strips
  for (let i = -3; i <= 3; i++) {
    b.addBox('stoneDark', 1.35, 0.022, 0.26, [-0.15, 0.19, -0.95 + i * 0.34]);
  }
  // Front entry steps
  b.addBox('stoneLight', 1.65, 0.06, 0.28, [-0.15, 0.03, 1.34]);
  b.addBox('stoneLight', 1.5, 0.06, 0.16, [-0.15, 0.09, 1.24]);

  // 2. Paifang 4 carved crimson-lacquer pillars on sculpted drum pedestals (抱鼓石)
  const gateX = -0.18;
  const gateZ = 0.52;
  const pillarXs = [-1.02, -0.42, 0.42, 1.02];
  for (let i = 0; i < pillarXs.length; i++) {
    const px = gateX + pillarXs[i];
    const isCenter = i === 1 || i === 2;
    const pHeight = isCenter ? 1.82 : 1.46;
    const pRad = isCenter ? 0.062 : 0.054;

    // Stepped square plinth under drum
    b.addBox('stoneLight', 0.28, 0.08, 0.28, [px, 0.22, gateZ]);
    // Sculpted granite drum pedestal (抱鼓石)
    addDrumPedestal(b, 'stoneLight', [px, 0.26, gateZ], isCenter ? 0.92 : 0.82);
    // Flanking carved drum stones front & back
    for (const sz of [-0.14, 0.14]) {
      b.addCyl('stoneLight', 0.075, 0.075, 0.055, 12, [px, 0.32, gateZ + sz], [0, 0, Math.PI / 2]);
    }
    // Tall crimson-lacquer pillar
    b.addCyl('crimson', pRad * 0.92, pRad, pHeight, 14, [px, 0.48 + pHeight * 0.5, gateZ]);
    // Gold decorative collar rings
    b.addCyl('gold', pRad * 1.12, pRad * 1.12, 0.032, 14, [px, 0.52, gateZ]);
    b.addCyl('gold', pRad * 1.06, pRad * 1.06, 0.032, 14, [px, 0.48 + pHeight - 0.14, gateZ]);
  }

  // 3. Crossbeams, carved lintels, and multi-tier Dougong (斗拱) brackets
  // Main center bay lintels
  b.addBox('crimson', 0.92, 0.11, 0.13, [gateX, 1.62, gateZ]);
  b.addBox('woodDark', 0.96, 0.08, 0.15, [gateX, 1.98, gateZ]);
  b.addBox('crimson', 1.02, 0.11, 0.16, [gateX, 2.24, gateZ]);
  // Gold filigree strut pillars inside upper center bay
  for (const sx of [-0.26, 0.26]) {
    b.addBox('crimson', 0.05, 0.3, 0.09, [gateX + sx, 1.82, gateZ]);
  }

  // Side bay lintels
  for (const side of [-1, 1]) {
    const sx = gateX + side * 0.72;
    b.addBox('crimson', 0.64, 0.095, 0.11, [sx, 1.38, gateZ]);
    b.addBox('woodDark', 0.68, 0.075, 0.13, [sx, 1.64, gateZ]);
    b.addBox('crimson', 0.72, 0.095, 0.14, [sx, 1.88, gateZ]);
    // Lattice openwork panels between side beams
    for (const bx of [-0.14, 0, 0.14]) {
      b.addBox('gold', 0.022, 0.17, 0.04, [sx + bx, 1.51, gateZ]);
    }
  }

  // Dougong brackets under main roof & side roofs
  for (const dx of [-0.36, -0.12, 0.12, 0.36]) {
    addDougongCluster(b, 'woodDark', 'crimson', [gateX + dx, 2.31, gateZ], 0.85);
  }
  for (const side of [-1, 1]) {
    for (const dx of [-0.16, 0.16]) {
      addDougongCluster(b, 'woodDark', 'crimson', [gateX + side * 0.72 + dx, 1.94, gateZ], 0.72);
    }
  }

  // 4. Central gold-framed inscribed plaque (南后街牌匾)
  const plaqueY = 1.94;
  // Ornate gold outer frame
  b.addBox('gold', 0.62, 0.34, 0.065, [gateX, plaqueY, gateZ + 0.095]);
  // Recessed dark lacquer tablet
  b.addBox('plaqueBg', 0.54, 0.26, 0.072, [gateX, plaqueY, gateZ + 0.102]);
  // Raised gold calligraphic character emblems (3 stylized characters: 南 后 街)
  for (const cx of [-0.15, 0, 0.15]) {
    b.addBox('gold', 0.085, 0.018, 0.015, [gateX + cx, plaqueY + 0.05, gateZ + 0.142]);
    b.addBox('gold', 0.075, 0.018, 0.015, [gateX + cx, plaqueY, gateZ + 0.142]);
    b.addBox('gold', 0.085, 0.018, 0.015, [gateX + cx, plaqueY - 0.05, gateZ + 0.142]);
    b.addBox('gold', 0.018, 0.13, 0.015, [gateX + cx, plaqueY, gateZ + 0.142]);
  }
  // Small crest ornament above plaque
  b.addSphere('gold', 0.045, 10, 8, [gateX, plaqueY + 0.2, gateZ + 0.1], [1.4, 0.8, 0.6]);

  // 5. Three curved upturned flying-eave tiled roofs (飞檐翘角)
  // Central main towering roof
  addChineseFlyingRoof(b, {
    pos: [gateX, 2.42, gateZ],
    width: 1.38,
    depth: 0.76,
    height: 0.44,
    cornerLift: 0.16,
    tileRibs: 13,
    finials: true,
  });
  // Left & right flanking flying-eave roofs
  for (const side of [-1, 1]) {
    addChineseFlyingRoof(b, {
      pos: [gateX + side * 0.76, 2.02, gateZ],
      width: 0.96,
      depth: 0.62,
      height: 0.34,
      cornerLift: 0.13,
      tileRibs: 9,
      finials: true,
    });
  }

  // 6. Flanking stepped Fuzhou saddle walls (马鞍墙) & courtyard houses
  // Left & right side lane Ma'an walls framing the historic alley behind the gate
  addSaddleWall(b, {
    pos: [-1.25, 0.18, -0.52],
    rotY: Math.PI / 2,
    length: 1.55,
    height: 1.18,
    thickness: 0.14,
    withWindow: true,
  });
  addSaddleWall(b, {
    pos: [0.88, 0.18, -0.52],
    rotY: Math.PI / 2,
    length: 1.55,
    height: 1.12,
    thickness: 0.14,
    withWindow: true,
  });
  // Back courtyard Ma'an wall & low tiled porch roof
  addSaddleWall(b, {
    pos: [-0.18, 0.18, -1.24],
    rotY: 0,
    length: 2.15,
    height: 1.24,
    thickness: 0.15,
    withWindow: true,
  });
  addChineseFlyingRoof(b, {
    pos: [-0.18, 1.05, -0.96],
    width: 1.95,
    depth: 0.56,
    height: 0.24,
    cornerLift: 0.06,
    tileRibs: 11,
    finials: false,
  });

  // 7. 6 Hanging glowing crimson silk lanterns (红灯笼)
  const lanternPositions = [
    [gateX - 0.72, 1.15, gateZ + 0.18],
    [gateX - 0.22, 1.38, gateZ + 0.2],
    [gateX + 0.22, 1.38, gateZ + 0.2],
    [gateX + 0.72, 1.15, gateZ + 0.18],
    [-1.08, 0.94, -0.15],
    [0.72, 0.94, -0.15],
  ];
  for (const lp of lanternPositions) {
    addSilkLantern(b, { pos: lp, scale: 1.08 });
  }

  // 8. Sculpted heart-shaped ancient Fuzhou banyan tree (爱心榕树) beside the gate
  const treeX = 1.32;
  const treeZ = 0.26;
  // Stone tree planter ring
  b.addCyl('stoneLight', 0.34, 0.38, 0.14, 10, [treeX, 0.22, treeZ]);
  b.addCyl('bark', 0.28, 0.3, 0.06, 10, [treeX, 0.27, treeZ]);

  // Gnarled twisted banyan trunk + 3 spreading root buttresses
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(treeX, 0.26, treeZ),
    new THREE.Vector3(treeX + 0.05, 0.58, treeZ - 0.04),
    new THREE.Vector3(treeX - 0.03, 0.95, treeZ + 0.03),
    new THREE.Vector3(treeX + 0.02, 1.24, treeZ),
  ]);
  const trunkGeo = new THREE.TubeGeometry(trunkCurve, 10, 0.085, 8, false);
  b.add('bark', trunkGeo);
  trunkGeo.dispose();

  for (let r = 0; r < 4; r++) {
    const ang = (r / 4) * Math.PI * 2 + 0.4;
    const rootCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(treeX + Math.cos(ang) * 0.04, 0.62, treeZ + Math.sin(ang) * 0.04),
      new THREE.Vector3(treeX + Math.cos(ang) * 0.16, 0.42, treeZ + Math.sin(ang) * 0.16),
      new THREE.Vector3(treeX + Math.cos(ang) * 0.24, 0.26, treeZ + Math.sin(ang) * 0.24),
    ]);
    const rGeo = new THREE.TubeGeometry(rootCurve, 6, 0.034, 6, false);
    b.add('bark', rGeo);
    rGeo.dispose();
  }

  // Two main forked boughs supporting the heart lobes
  for (const side of [-1, 1]) {
    const bough = new THREE.CatmullRomCurve3([
      new THREE.Vector3(treeX, 1.05, treeZ),
      new THREE.Vector3(treeX + side * 0.18, 1.28, treeZ + side * 0.04),
      new THREE.Vector3(treeX + side * 0.32, 1.48, treeZ),
    ]);
    const bg = new THREE.TubeGeometry(bough, 6, 0.045, 6, false);
    b.add('bark', bg);
    bg.dispose();
  }

  // Layered heart-shaped foliage clusters (using parametric heart curve)
  const leafMats = ['leafDeep', 'leafMid', 'leafBright'];
  for (let i = 0; i < 28; i++) {
    const t = (i / 28) * Math.PI * 2;
    // Parametric heart silhouette in XY
    const hx = 16 * Math.pow(Math.sin(t), 3) * 0.032;
    const hy = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 0.032;
    const jitterZ = (rng() - 0.5) * 0.26;
    const rad = 0.14 + rng() * 0.08;
    const matKey = leafMats[i % leafMats.length];
    b.addSphere(matKey, rad, 10, 8, [treeX + hx, 1.56 + hy, treeZ + jitterZ], [1.1, 0.92, 0.95]);
  }
  // Core lush fill clusters inside the heart so there are no gaps
  const coreOffsets = [
    [0, 1.48, 0, 0.28],
    [-0.22, 1.66, 0.06, 0.25],
    [0.22, 1.66, -0.05, 0.25],
    [0, 1.24, 0.03, 0.2],
    [-0.14, 1.52, -0.14, 0.22],
    [0.14, 1.52, 0.14, 0.22],
  ];
  coreOffsets.forEach(([ox, oy, oz, rad], idx) => {
    b.addSphere(leafMats[(idx + 1) % 3], rad, 10, 8, [treeX + ox, oy, treeZ + oz], [1.08, 0.95, 0.95]);
  });

  return b.build();
}

// ============================================================================
// MODEL 2: act2_bridge.glb — 上下杭三捷河石拱桥与骑楼
// ============================================================================
function buildAct2Bridge() {
  const b = new ModelBuilder('act2_bridge');

  b.defineMaterial('stoneBridge', { color: '#8A8F96', roughness: 0.84, metalness: 0.05 });
  b.defineMaterial('stoneDark', { color: '#585F68', roughness: 0.88, metalness: 0.06 });
  b.defineMaterial('stoneCarved', { color: '#A5ABB2', roughness: 0.78, metalness: 0.05 });
  b.defineMaterial('sandstone', { color: '#D8C3A5', roughness: 0.8, metalness: 0.03 });
  b.defineMaterial('ochre', { color: '#C2A37E', roughness: 0.78, metalness: 0.04 });
  b.defineMaterial('woodDark', { color: '#4B3224', roughness: 0.72, metalness: 0.05 });
  b.defineMaterial('tile', { color: '#2B323D', roughness: 0.68, metalness: 0.12 });
  b.defineMaterial('ridge', { color: '#3F4957', roughness: 0.62, metalness: 0.14 });
  b.defineMaterial('gold', { color: '#D4A84F', roughness: 0.3, metalness: 0.78 });
  b.defineMaterial('amberGlow', {
    color: '#FFBA49',
    emissive: '#FFAA33',
    emissiveIntensity: 2.2,
    roughness: 0.3,
    metalness: 0.0,
  });
  b.defineMaterial('boatWood', { color: '#5E3D28', roughness: 0.82, metalness: 0.04 });
  b.defineMaterial('canopy', { color: '#262B30', roughness: 0.86, metalness: 0.05 });

  // 1. Stone canal embankments on left & right banks
  b.addBox('stoneDark', 1.05, 0.24, 1.55, [-1.32, 0.12, 0.45]);
  b.addBox('stoneDark', 1.25, 0.24, 2.15, [1.22, 0.12, -0.05]);
  // Rear stone quay supporting the arcade colonnade
  b.addBox('stoneDark', 2.85, 0.24, 1.15, [0.18, 0.12, -0.78]);
  // Dressed granite quay coping lip
  b.addBox('stoneCarved', 2.88, 0.05, 0.12, [0.18, 0.255, -0.22]);

  // 2. Graceful semi-circular dressed-stone arch bridge (三捷河石拱桥)
  const bridgeGroupMat = new THREE.Matrix4().compose(
    new THREE.Vector3(-0.35, 0.0, 0.56),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.28, 0)),
    new THREE.Vector3(1, 1, 1),
  );

  const spanHalf = 0.88;
  const archR = 0.56;
  const deckPeakY = 0.84;
  const bridgeW = 0.64;

  // Extruded stone arch span
  const archShape = new THREE.Shape();
  archShape.moveTo(-spanHalf, 0);
  archShape.lineTo(-archR, 0);
  archShape.absarc(0, 0.06, archR, Math.PI, 0, true);
  archShape.lineTo(spanHalf, 0);
  archShape.lineTo(spanHalf, 0.34);
  archShape.quadraticCurveTo(0, deckPeakY + 0.16, -spanHalf, 0.34);
  archShape.closePath();

  const archGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: bridgeW,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 24,
  });
  archGeo.translate(0, 0, -bridgeW * 0.5);
  b.add('stoneBridge', archGeo, { matrix: bridgeGroupMat });
  archGeo.dispose();

  // Radial dressed stone voussoir blocks (拱券石) along both faces of the arch
  const voussoirCount = 13;
  for (let i = 0; i < voussoirCount; i++) {
    const a = Math.PI - ((i + 0.5) / voussoirCount) * Math.PI;
    const vx = Math.cos(a) * (archR + 0.045);
    const vy = 0.06 + Math.sin(a) * (archR + 0.045);
    for (const sz of [-bridgeW * 0.5 - 0.01, bridgeW * 0.5 + 0.01]) {
      const vg = new THREE.BoxGeometry(0.11, 0.11, 0.055);
      const vm = new THREE.Matrix4()
        .compose(
          new THREE.Vector3(vx, vy, sz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a)),
          new THREE.Vector3(1, 1, 1),
        )
        .premultiply(bridgeGroupMat);
      b.add('stoneCarved', vg, { matrix: vm });
      vg.dispose();
    }
  }

  // Stepped stone ramps & deck slabs curving over the bridge
  const stepCount = 14;
  for (let i = 0; i <= stepCount; i++) {
    const u = (i / stepCount) * 2 - 1; // [-1, 1]
    const sx = u * (spanHalf + 0.22);
    const sy = 0.24 + (1 - u * u) * (deckPeakY - 0.22);
    const sg = new THREE.BoxGeometry(0.17, 0.055, bridgeW + 0.06);
    const sm = new THREE.Matrix4().makeTranslation(sx, sy, 0).premultiply(bridgeGroupMat);
    b.add('stoneCarved', sg, { matrix: sm });
    sg.dispose();
  }

  // Carved stone balusters & lotus-bud post finials along both sides of the bridge
  const postCount = 9;
  for (const sz of [-bridgeW * 0.5 + 0.03, bridgeW * 0.5 - 0.03]) {
    const railPts = [];
    for (let i = 0; i < postCount; i++) {
      const u = (i / (postCount - 1)) * 2 - 1;
      const px = u * (spanHalf + 0.12);
      const py = 0.28 + (1 - u * u) * (deckPeakY - 0.24);
      railPts.push(new THREE.Vector3(px, py + 0.22, sz));

      // Baluster post
      const pg = new THREE.BoxGeometry(0.055, 0.24, 0.055);
      const pm = new THREE.Matrix4().makeTranslation(px, py + 0.12, sz).premultiply(bridgeGroupMat);
      b.add('stoneCarved', pg, { matrix: pm });
      pg.dispose();

      // Lotus-bud carved finial on top of each post
      const fg = new THREE.SphereGeometry(0.038, 8, 8);
      fg.scale(0.95, 1.3, 0.95);
      const fm = new THREE.Matrix4().makeTranslation(px, py + 0.275, sz).premultiply(bridgeGroupMat);
      b.add('stoneCarved', fg, { matrix: fm });
      fg.dispose();

      // Stone balustrade panel between posts
      if (i < postCount - 1) {
        const u2 = ((i + 1) / (postCount - 1)) * 2 - 1;
        const px2 = u2 * (spanHalf + 0.12);
        const py2 = 0.28 + (1 - u2 * u2) * (deckPeakY - 0.24);
        const dx = px2 - px;
        const dy = py2 - py;
        const len = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);
        const panelG = new THREE.BoxGeometry(len - 0.04, 0.14, 0.032);
        const panelM = new THREE.Matrix4()
          .compose(
            new THREE.Vector3((px + px2) * 0.5, (py + py2) * 0.5 + 0.11, sz),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, ang)),
            new THREE.Vector3(1, 1, 1),
          )
          .premultiply(bridgeGroupMat);
        b.add('stoneBridge', panelG, { matrix: panelM });
        panelG.dispose();
      }
    }
    // Continuous carved stone handrail
    const railCurve = new THREE.CatmullRomCurve3(railPts);
    const railGeo = new THREE.TubeGeometry(railCurve, 16, 0.028, 6, false);
    b.add('stoneCarved', railGeo, { matrix: bridgeGroupMat });
    railGeo.dispose();
  }

  // 3. Flanking Min-style Arcade Colonnade (上下杭骑楼)
  const qX = 0.42;
  const qZ = -0.68;
  const qY = 0.24;
  const qW = 2.05;
  const qD = 0.92;

  // Ground floor recessed storefront wall
  b.addBox('ochre', qW - 0.12, 0.68, qD - 0.28, [qX, qY + 0.34, qZ - 0.1]);
  // Glowing warm shopfront windows inside the arcade
  for (const wx of [-0.62, 0, 0.62]) {
    b.addBox('amberGlow', 0.42, 0.42, 0.04, [qX + wx, qY + 0.3, qZ + 0.24]);
    // Wooden mullions over shop window
    b.addBox('woodDark', 0.44, 0.03, 0.055, [qX + wx, qY + 0.51, qZ + 0.245]);
    b.addBox('woodDark', 0.025, 0.42, 0.055, [qX + wx, qY + 0.3, qZ + 0.245]);
  }

  // Arched ground-floor colonnade pillars (5 pillars = 4 bays)
  const colXs = [-0.96, -0.48, 0, 0.48, 0.96];
  for (const cx of colXs) {
    // Pillar base & shaft & capital
    b.addBox('stoneCarved', 0.13, 0.1, 0.13, [qX + cx, qY + 0.05, qZ + 0.42]);
    b.addBox('sandstone', 0.1, 0.56, 0.1, [qX + cx, qY + 0.38, qZ + 0.42]);
    b.addBox('stoneCarved', 0.135, 0.06, 0.135, [qX + cx, qY + 0.68, qZ + 0.42]);
  }
  // Semicircular arcade spandrel arches between pillars
  for (let i = 0; i < colXs.length - 1; i++) {
    const midX = qX + (colXs[i] + colXs[i + 1]) * 0.5;
    const archSpandrel = new THREE.Shape();
    archSpandrel.moveTo(-0.24, 0);
    archSpandrel.lineTo(-0.18, 0);
    archSpandrel.absarc(0, 0, 0.18, Math.PI, 0, true);
    archSpandrel.lineTo(0.24, 0);
    archSpandrel.lineTo(0.24, 0.24);
    archSpandrel.lineTo(-0.24, 0.24);
    archSpandrel.closePath();
    const spGeo = new THREE.ExtrudeGeometry(archSpandrel, { depth: 0.1, bevelEnabled: false, curveSegments: 12 });
    spGeo.translate(0, 0, -0.05);
    b.add('sandstone', spGeo, { pos: [midX, qY + 0.62, qZ + 0.42] });
    spGeo.dispose();
  }

  // Second floor projecting balcony & upper gallery
  b.addBox('stoneCarved', qW + 0.08, 0.08, qD + 0.1, [qX, qY + 0.88, qZ + 0.02]);
  b.addBox('sandstone', qW, 0.72, qD - 0.12, [qX, qY + 1.28, qZ - 0.04]);
  // Upper floor balcony balustrade
  b.addBox('stoneCarved', qW + 0.04, 0.035, 0.045, [qX, qY + 1.12, qZ + 0.46]);
  for (let bx = -0.96; bx <= 0.961; bx += 0.12) {
    b.addCyl('sandstone', 0.015, 0.018, 0.18, 6, [qX + bx, qY + 1.01, qZ + 0.46]);
  }
  // Upper arched windows with wooden shutters & warm amber glow
  for (const wx of [-0.66, -0.22, 0.22, 0.66]) {
    b.addBox('amberGlow', 0.22, 0.32, 0.03, [qX + wx, qY + 1.32, qZ + 0.37]);
    b.addBox('woodDark', 0.26, 0.03, 0.045, [qX + wx, qY + 1.49, qZ + 0.38]);
    b.addBox('woodDark', 0.06, 0.32, 0.035, [qX + wx - 0.14, qY + 1.32, qZ + 0.38]);
    b.addBox('woodDark', 0.06, 0.32, 0.035, [qX + wx + 0.14, qY + 1.32, qZ + 0.38]);
  }

  // Ornate curved gable parapet & dark tiled pitched roof
  addChineseFlyingRoof(b, {
    pos: [qX, qY + 1.66, qZ - 0.02],
    width: qW + 0.26,
    depth: qD + 0.22,
    height: 0.46,
    cornerLift: 0.09,
    tileRibs: 15,
    finials: true,
  });

  // Side stepped gables flanking the arcade
  for (const side of [-1, 1]) {
    addSaddleWall(b, {
      wallMat: 'sandstone',
      pos: [qX + side * (qW * 0.5 + 0.02), qY + 0.88, qZ - 0.04],
      rotY: Math.PI / 2,
      length: qD + 0.06,
      height: 1.02,
      thickness: 0.1,
      withWindow: false,
    });
  }

  // Warm glowing amber shop lanterns & vertical signboards (招牌)
  for (const sx of [-0.72, 0.72]) {
    b.addBox('woodDark', 0.04, 0.04, 0.24, [qX + sx, qY + 1.18, qZ + 0.52]);
    b.addBox('gold', 0.15, 0.44, 0.045, [qX + sx, qY + 0.94, qZ + 0.62]);
    b.addBox('amberGlow', 0.11, 0.38, 0.052, [qX + sx, qY + 0.94, qZ + 0.62]);
  }
  for (const lx of [-0.24, 0.24]) {
    addSilkLantern(b, {
      glowMat: 'amberGlow',
      goldMat: 'gold',
      tasselMat: 'woodDark',
      pos: [qX + lx, qY + 0.56, qZ + 0.46],
      scale: 0.85,
    });
  }

  // 4. Tiny moored wooden sampan boat (乌篷小舟) tucked near bridge abutment
  const boatMat = new THREE.Matrix4().compose(
    new THREE.Vector3(0.68, 0.06, 0.82),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.52, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  // Curved sampan hull via lofted curve/extrusion
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.46, 0.11);
  hullShape.quadraticCurveTo(-0.34, 0.0, 0, -0.02);
  hullShape.quadraticCurveTo(0.34, 0.0, 0.46, 0.11);
  hullShape.lineTo(0.38, 0.13);
  hullShape.quadraticCurveTo(0, 0.04, -0.38, 0.13);
  hullShape.closePath();
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 12,
  });
  hullGeo.translate(0, 0, -0.12);
  b.add('boatWood', hullGeo, { matrix: boatMat });
  hullGeo.dispose();

  // Arched bamboo canopy (乌篷)
  const canopyGeo = new THREE.CylinderGeometry(0.13, 0.135, 0.36, 12, 1, false, 0, Math.PI);
  canopyGeo.rotateZ(Math.PI / 2);
  canopyGeo.translate(0, 0.09, 0);
  b.add('canopy', canopyGeo, { matrix: boatMat });
  canopyGeo.dispose();

  // Tiny warm bow lantern & mooring stake
  const bowLamp = new THREE.SphereGeometry(0.032, 8, 8);
  bowLamp.translate(0.34, 0.17, 0);
  b.add('amberGlow', bowLamp, { matrix: boatMat });
  bowLamp.dispose();
  b.addCyl('woodDark', 0.025, 0.03, 0.36, 8, [0.95, 0.18, 0.64]);

  return b.build();
}

// ============================================================================
// MODEL 3: act3_villa.glb — 烟台山红砖老洋楼与榕荫缓坡
// ============================================================================
function buildAct3Villa() {
  const b = new ModelBuilder('act3_villa');
  const rng = createRng(3003);

  b.defineMaterial('grassDeep', { color: '#2A593E', roughness: 0.9, metalness: 0.02 });
  b.defineMaterial('grassMid', { color: '#39704F', roughness: 0.88, metalness: 0.02 });
  b.defineMaterial('hedge', { color: '#1F4B35', roughness: 0.86, metalness: 0.02 });
  b.defineMaterial('stone', { color: '#7D828A', roughness: 0.85, metalness: 0.05 });
  b.defineMaterial('brick', { color: '#9E3B33', roughness: 0.78, metalness: 0.04 });
  b.defineMaterial('brickDark', { color: '#7C2B25', roughness: 0.8, metalness: 0.04 });
  b.defineMaterial('limestone', { color: '#F3EFE6', roughness: 0.72, metalness: 0.04 });
  b.defineMaterial('shutter', { color: '#1E4D3B', roughness: 0.68, metalness: 0.06 });
  b.defineMaterial('roofTile', { color: '#873629', roughness: 0.7, metalness: 0.08 });
  b.defineMaterial('iron', { color: '#242930', roughness: 0.38, metalness: 0.72 });
  b.defineMaterial('windowGlow', {
    color: '#FFE099',
    emissive: '#FFD080',
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.0,
  });
  b.defineMaterial('bark', { color: '#4E3A2B', roughness: 0.92, metalness: 0.02 });
  b.defineMaterial('leafA', { color: '#245F43', roughness: 0.84, metalness: 0.02 });
  b.defineMaterial('leafB', { color: '#357A56', roughness: 0.82, metalness: 0.02 });

  // 1. Sculpted terraced emerald-jade hillside (烟台山缓坡)
  b.addCyl('grassDeep', 1.65, 1.92, 0.22, 18, [0, 0.11, 0]);
  b.addCyl('grassMid', 1.32, 1.56, 0.22, 18, [0.04, 0.32, -0.06]);
  b.addCyl('grassMid', 1.05, 1.24, 0.14, 16, [0.06, 0.48, -0.1]);

  // Stone retaining walls & winding garden steps up the front slope
  b.addBox('stone', 1.25, 0.24, 0.12, [0.05, 0.34, 1.12]);
  for (let s = 0; s < 6; s++) {
    b.addBox('stone', 0.44, 0.065, 0.18, [0.05, 0.05 + s * 0.082, 1.56 - s * 0.12]);
  }
  // Trimmed garden hedges flanking the steps
  for (const sx of [-0.46, 0.56]) {
    b.addBox('hedge', 0.42, 0.14, 0.22, [sx, 0.28, 1.26]);
    b.addSphere('hedge', 0.11, 8, 6, [sx - 0.16, 0.36, 1.26]);
    b.addSphere('hedge', 0.11, 8, 6, [sx + 0.16, 0.36, 1.26]);
  }

  // 2. Two-story colonial red-brick villa (红砖老洋楼)
  const vX = 0.06;
  const vY = 0.54;
  const vZ = -0.12;
  const vW = 1.52;
  const vD = 1.08;
  const floorH = 0.56;

  // Stone foundation plinth
  b.addBox('stone', vW + 0.12, 0.1, vD + 0.18, [vX, vY + 0.05, vZ + 0.04]);

  // Main two-story red brick core
  b.addBox('brick', vW, floorH * 2, vD - 0.18, [vX, vY + 0.1 + floorH, vZ - 0.08]);

  // Crisp white limestone corner quoins (alternating long/short blocks at all 4 corners)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const qx = vX + sx * (vW * 0.5 + 0.005);
      const qz = vZ - 0.08 + sz * ((vD - 0.18) * 0.5 + 0.005);
      for (let i = 0; i < 8; i++) {
        const longX = i % 2 === 0;
        b.addBox(
          'limestone',
          longX ? 0.12 : 0.075,
          0.11,
          longX ? 0.075 : 0.12,
          [qx - sx * (longX ? 0.04 : 0.02), vY + 0.17 + i * 0.135, qz - sz * (longX ? 0.02 : 0.04)],
        );
      }
    }
  }

  // White limestone horizontal stringcourses & roof cornice
  b.addBox('limestone', vW + 0.1, 0.055, vD + 0.16, [vX, vY + 0.1 + floorH, vZ + 0.02]);
  b.addBox('limestone', vW + 0.14, 0.07, vD + 0.2, [vX, vY + 0.1 + floorH * 2 + 0.02, vZ + 0.02]);

  // Front arched ground-floor & upper veranda colonnades (拱券外廊)
  const verZ = vZ + vD * 0.5 + 0.02;
  const colXs = [-0.66, -0.22, 0.22, 0.66];
  for (const floor of [0, 1]) {
    const fy = vY + 0.1 + floor * floorH;
    for (const cx of colXs) {
      b.addBox('limestone', 0.09, 0.05, 0.09, [vX + cx, fy + 0.025, verZ]);
      b.addCyl('limestone', 0.036, 0.042, floorH - 0.1, 10, [vX + cx, fy + floorH * 0.5, verZ]);
      b.addBox('limestone', 0.095, 0.045, 0.095, [vX + cx, fy + floorH - 0.03, verZ]);
    }
    // Semicircular veranda arches between columns
    for (let i = 0; i < colXs.length - 1; i++) {
      const midX = vX + (colXs[i] + colXs[i + 1]) * 0.5;
      const archS = new THREE.Shape();
      archS.moveTo(-0.22, 0);
      archS.lineTo(-0.17, 0);
      archS.absarc(0, 0, 0.17, Math.PI, 0, true);
      archS.lineTo(0.22, 0);
      archS.lineTo(0.22, 0.2);
      archS.lineTo(-0.22, 0.2);
      archS.closePath();
      const ag = new THREE.ExtrudeGeometry(archS, { depth: 0.08, bevelEnabled: false, curveSegments: 12 });
      ag.translate(0, 0, -0.04);
      b.add('brick', ag, { pos: [midX, fy + floorH - 0.2, verZ] });
      ag.dispose();
    }
    // Veranda balustrade on upper floor (and flanking ground floor)
    if (floor === 1) {
      b.addBox('limestone', vW - 0.12, 0.03, 0.04, [vX, fy + 0.18, verZ]);
      for (let bx = -0.6; bx <= 0.61; bx += 0.1) {
        b.addCyl('limestone', 0.013, 0.015, 0.15, 6, [vX + bx, fy + 0.095, verZ]);
      }
    }
  }

  // Front & side windows with warm sunlit glow & dark green louvered shutters
  for (const floor of [0, 1]) {
    const wy = vY + 0.1 + floor * floorH + 0.28;
    for (const wx of [-0.44, 0, 0.44]) {
      const fz = vZ + (vD - 0.18) * 0.5 - 0.075;
      b.addBox('limestone', 0.22, 0.3, 0.035, [vX + wx, wy, fz]);
      b.addBox('windowGlow', 0.16, 0.24, 0.042, [vX + wx, wy, fz + 0.004]);
      // Dark green louvered shutters
      b.addBox('shutter', 0.065, 0.26, 0.03, [vX + wx - 0.135, wy, fz + 0.012]);
      b.addBox('shutter', 0.065, 0.26, 0.03, [vX + wx + 0.135, wy, fz + 0.012]);
    }
    // Side facade windows
    for (const sx of [-1, 1]) {
      for (const wz of [-0.28, 0.14]) {
        const fx = vX + sx * (vW * 0.5 + 0.005);
        b.addBox('limestone', 0.035, 0.28, 0.2, [fx, wy, vZ + wz]);
        b.addBox('windowGlow', 0.042, 0.22, 0.15, [fx + sx * 0.004, wy, vZ + wz]);
        b.addBox('shutter', 0.03, 0.24, 0.055, [fx + sx * 0.01, wy, vZ + wz - 0.125]);
        b.addBox('shutter', 0.03, 0.24, 0.055, [fx + sx * 0.01, wy, vZ + wz + 0.125]);
      }
    }
  }

  // Terracotta-tiled hipped roof (四坡红瓦顶) with ridge cresting, dormer & chimney
  const roofBaseY = vY + 0.1 + floorH * 2 + 0.055;
  const roofH = 0.52;
  // Built cleanly via truncated pyramid (4-sided hipped roof)
  const hipGeo = new THREE.CylinderGeometry(0.42, 1.24, roofH, 4);
  hipGeo.rotateY(Math.PI / 4);
  hipGeo.scale(1.06, 1.0, 0.84);
  b.add('roofTile', hipGeo, { pos: [vX, roofBaseY + roofH * 0.5, vZ + 0.02] });
  hipGeo.dispose();

  // Cast-iron ridge cresting along roof peak
  b.addBox('iron', 0.66, 0.035, 0.035, [vX, roofBaseY + roofH + 0.015, vZ + 0.02]);
  for (let ix = -0.3; ix <= 0.31; ix += 0.1) {
    b.addCyl('iron', 0.008, 0.012, 0.11, 6, [vX + ix, roofBaseY + roofH + 0.065, vZ + 0.02]);
  }

  // Front dormer window projecting from roof
  const dormZ = vZ + 0.42;
  const dormY = roofBaseY + 0.22;
  b.addBox('limestone', 0.3, 0.24, 0.26, [vX, dormY, dormZ]);
  b.addBox('windowGlow', 0.18, 0.16, 0.03, [vX, dormY, dormZ + 0.125]);
  const dormRoof = new THREE.ConeGeometry(0.24, 0.18, 4);
  dormRoof.rotateY(Math.PI / 4);
  b.add('roofTile', dormRoof, { pos: [vX, dormY + 0.19, dormZ + 0.01] });
  dormRoof.dispose();

  // Brick chimney with limestone cap
  b.addBox('brickDark', 0.18, 0.46, 0.18, [vX + 0.46, roofBaseY + 0.42, vZ - 0.18]);
  b.addBox('limestone', 0.23, 0.055, 0.23, [vX + 0.46, roofBaseY + 0.65, vZ - 0.18]);

  // 3. Sculpted garden trees & cast-iron courtyard lamp posts
  const treeSpots = [
    [-1.12, 0.34, 0.42, 0.92],
    [1.18, 0.36, -0.35, 1.02],
    [-0.98, 0.42, -0.82, 0.85],
  ];
  for (const [tx, ty, tz, ts] of treeSpots) {
    b.addCyl('bark', 0.045 * ts, 0.075 * ts, 0.52 * ts, 8, [tx, ty + 0.24 * ts, tz]);
    for (let k = 0; k < 7; k++) {
      const ang = (k / 7) * Math.PI * 2;
      const dist = k === 0 ? 0 : 0.16 * ts;
      const ly = ty + (0.56 + (k === 0 ? 0.14 : (rng() - 0.3) * 0.12)) * ts;
      b.addSphere(
        k % 2 === 0 ? 'leafA' : 'leafB',
        (0.16 + rng() * 0.07) * ts,
        9,
        7,
        [tx + Math.cos(ang) * dist, ly, tz + Math.sin(ang) * dist],
        [1.1, 0.88, 1.1],
      );
    }
  }

  // Cast-iron courtyard lamp posts flanking the garden steps
  for (const lx of [-0.32, 0.42]) {
    const lz = 1.05;
    const ly = 0.43;
    b.addCyl('iron', 0.028, 0.042, 0.08, 8, [lx, ly + 0.04, lz]);
    b.addCyl('iron', 0.014, 0.02, 0.38, 8, [lx, ly + 0.25, lz]);
    b.addSphere('windowGlow', 0.055, 10, 8, [lx, ly + 0.47, lz]);
    b.addCyl('iron', 0.01, 0.055, 0.04, 8, [lx, ly + 0.53, lz]);
  }

  return b.build();
}

// ============================================================================
// MODEL 4: act4_wuta.glb — 乌塔（七层八角深色石塔与砚台）
// ============================================================================
function buildAct4Wuta() {
  const b = new ModelBuilder('act4_wuta');

  b.defineMaterial('graniteDark', { color: '#2F3640', roughness: 0.84, metalness: 0.08 });
  b.defineMaterial('graniteMid', { color: '#404A56', roughness: 0.8, metalness: 0.08 });
  b.defineMaterial('graniteLight', { color: '#5D6774', roughness: 0.78, metalness: 0.06 });
  b.defineMaterial('eaveDark', { color: '#222831', roughness: 0.72, metalness: 0.12 });
  b.defineMaterial('bronzeGold', { color: '#D4A84F', roughness: 0.25, metalness: 0.85 });
  b.defineMaterial('inkstone', { color: '#1A2028', roughness: 0.28, metalness: 0.18 });
  b.defineMaterial('spiritGlow', {
    color: '#5CE1FF',
    emissive: '#38BDF8',
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.1,
  });

  // 1. Multi-stepped octagonal lotus-carved stone plinth (须弥座)
  b.addCyl('graniteDark', 1.18, 1.28, 0.12, 8, [0, 0.06, 0]);
  b.addCyl('graniteMid', 1.02, 1.08, 0.1, 8, [0, 0.17, 0]);
  // Recessed waist of Sumeru pedestal (束腰)
  b.addCyl('graniteDark', 0.88, 0.88, 0.12, 8, [0, 0.28, 0]);
  // Upper lotus-petal overhang (仰莲)
  b.addCyl('graniteLight', 0.98, 0.88, 0.09, 8, [0, 0.385, 0]);
  // Carved stone railing posts around the plinth
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    b.addCyl('graniteLight', 0.032, 0.036, 0.16, 6, [Math.cos(a) * 0.95, 0.49, Math.sin(a) * 0.95]);
  }
  // Front entry stairs leading up the plinth
  for (let s = 0; s < 4; s++) {
    b.addBox('graniteLight', 0.38, 0.08, 0.14, [0, 0.04 + s * 0.095, 1.16 - s * 0.09]);
  }

  // 2. 7-tier octagonal dark-granite stone pagoda (七层八角石塔)
  const tiers = [
    { r: 0.68, h: 0.48, eaveR: 0.88 },
    { r: 0.61, h: 0.44, eaveR: 0.80 },
    { r: 0.54, h: 0.40, eaveR: 0.72 },
    { r: 0.47, h: 0.37, eaveR: 0.64 },
    { r: 0.40, h: 0.34, eaveR: 0.56 },
    { r: 0.34, h: 0.31, eaveR: 0.48 },
    { r: 0.28, h: 0.28, eaveR: 0.41 },
  ];

  let curY = 0.43;
  for (let tIdx = 0; tIdx < tiers.length; tIdx++) {
    const { r, h, eaveR } = tiers[tIdx];
    // Octagonal stone shaft
    b.addCyl('graniteDark', r * 0.95, r, h, 8, [0, curY + h * 0.5, 0]);
    // Carved stringcourse belt
    b.addCyl('graniteMid', r * 1.03, r * 1.03, 0.045, 8, [0, curY + 0.03, 0]);

    // 8 octagonal corner pillar ribs + alternating arched Buddha niches
    for (let side = 0; side < 8; side++) {
      const cornerAng = (side / 8) * Math.PI * 2 + Math.PI / 8;
      // Corner stone rib
      b.addCyl(
        'graniteMid',
        0.024,
        0.028,
        h * 0.92,
        6,
        [Math.cos(cornerAng) * (r * 0.96), curY + h * 0.5, Math.sin(cornerAng) * (r * 0.96)],
      );

      // Recessed arched Buddha niche on alternating faces
      if ((side + tIdx) % 2 === 0) {
        const faceAng = (side / 8) * Math.PI * 2;
        const apothem = r * Math.cos(Math.PI / 8);
        const nx = Math.cos(faceAng) * (apothem - 0.01);
        const nz = Math.sin(faceAng) * (apothem - 0.01);
        const nicheMat = new THREE.Matrix4().compose(
          new THREE.Vector3(nx, curY + h * 0.46, nz),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -faceAng + Math.PI / 2, 0)),
          new THREE.Vector3(1, 1, 1),
        );
        // Stone niche surround
        const archFrame = new THREE.BoxGeometry(r * 0.34, h * 0.52, 0.04);
        b.add('graniteLight', archFrame, { matrix: nicheMat });
        archFrame.dispose();
        // Seated golden-bronze miniature Buddha silhouette inside niche
        const buddha = new THREE.SphereGeometry(r * 0.075, 7, 6);
        buddha.scale(0.9, 1.35, 0.7);
        buddha.translate(0, -0.02, 0.022);
        b.add('bronzeGold', buddha, { matrix: nicheMat });
        buddha.dispose();
      }
    }

    // Octagonal upturned flying eave roof for this tier
    const eaveY = curY + h;
    // Main octagonal flared eave skirt
    b.addCyl('eaveDark', r * 0.84, eaveR, 0.11, 8, [0, eaveY + 0.035, 0]);
    b.addCyl('graniteMid', r * 0.92, eaveR * 0.94, 0.04, 8, [0, eaveY - 0.02, 0]);

    // 8 upturned flying eave corners (飞檐翘角) + tiny hanging bronze wind-bells
    for (let side = 0; side < 8; side++) {
      const ang = (side / 8) * Math.PI * 2 + Math.PI / 8;
      const innerX = Math.cos(ang) * (r * 0.82);
      const innerZ = Math.sin(ang) * (r * 0.82);
      const outerX = Math.cos(ang) * (eaveR * 1.07);
      const outerZ = Math.sin(ang) * (eaveR * 1.07);

      const ridgeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(innerX, eaveY + 0.1, innerZ),
        new THREE.Vector3((innerX + outerX) * 0.5, eaveY + 0.045, (innerZ + outerZ) * 0.5),
        new THREE.Vector3(outerX, eaveY + 0.085, outerZ),
      ]);
      const rGeo = new THREE.TubeGeometry(ridgeCurve, 5, 0.018, 5, false);
      b.add('graniteLight', rGeo);
      rGeo.dispose();

      // Tiny hanging bronze wind-bell (风铃) beneath each upturned corner
      b.addCyl('bronzeGold', 0.008, 0.018, 0.038, 6, [outerX * 0.97, eaveY + 0.025, outerZ * 0.97]);
    }

    curY += h + 0.085;
  }

  // 3. Golden-bronze lotus & gourd finial spire (塔刹)
  const spirePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.24, 0.0),
    new THREE.Vector2(0.21, 0.06),
    new THREE.Vector2(0.14, 0.12),
    new THREE.Vector2(0.16, 0.16),
    new THREE.Vector2(0.09, 0.21),
    new THREE.Vector2(0.11, 0.25),
    new THREE.Vector2(0.07, 0.30),
    new THREE.Vector2(0.09, 0.34),
    new THREE.Vector2(0.045, 0.40),
    new THREE.Vector2(0.075, 0.46),
    new THREE.Vector2(0.038, 0.52),
    new THREE.Vector2(0.055, 0.58),
    new THREE.Vector2(0.016, 0.65),
    new THREE.Vector2(0.0, 0.72),
  ];
  const spireGeo = new THREE.LatheGeometry(spirePts, 14);
  b.add('bronzeGold', spireGeo, { pos: [0, curY + 0.02, 0] });
  spireGeo.dispose();

  // 4. Miniature stone scholar's table, two stone stools & glowing inkstone (石桌砚台)
  const tX = 1.24;
  const tZ = 0.72;
  // Stone scholar's round table
  b.addCyl('graniteMid', 0.14, 0.18, 0.26, 12, [tX, 0.13, tZ]);
  b.addCyl('graniteLight', 0.34, 0.32, 0.065, 16, [tX, 0.285, tZ]);
  // Two carved stone drum stools
  for (const [sx, sz] of [[-0.44, 0.14], [0.42, -0.18]]) {
    b.addCyl('graniteLight', 0.11, 0.12, 0.18, 12, [tX + sx, 0.09, tZ + sz]);
    b.addCyl('graniteMid', 0.13, 0.12, 0.035, 12, [tX + sx, 0.185, tZ + sz]);
  }
  // Carved dark inkstone (砚台) with faint jade-cyan spirit glow pooling inside
  b.addBox('inkstone', 0.26, 0.045, 0.18, [tX, 0.34, tZ], [0, 0.25, 0]);
  b.addBox('spiritGlow', 0.16, 0.022, 0.11, [tX - 0.015, 0.358, tZ], [0, 0.25, 0]);
  // Miniature ink stick resting beside the inkstone
  b.addBox('inkstone', 0.12, 0.022, 0.026, [tX + 0.16, 0.33, tZ + 0.06], [0, -0.4, 0]);

  return b.build();
}

// ============================================================================
// MODEL 5: act5_shop.glb — 中洲岛江心守卷人小店
// ============================================================================
function buildAct5Shop() {
  const b = new ModelBuilder('act5_shop');

  b.defineMaterial('quayStone', { color: '#6E7278', roughness: 0.86, metalness: 0.05 });
  b.defineMaterial('quayDark', { color: '#4B5057', roughness: 0.9, metalness: 0.05 });
  b.defineMaterial('dockWood', { color: '#785339', roughness: 0.82, metalness: 0.04 });
  b.defineMaterial('timber', { color: '#5A3826', roughness: 0.7, metalness: 0.06 });
  b.defineMaterial('stucco', { color: '#F2E9DA', roughness: 0.8, metalness: 0.02 });
  b.defineMaterial('tile', { color: '#262D38', roughness: 0.68, metalness: 0.12 });
  b.defineMaterial('ridge', { color: '#394352', roughness: 0.6, metalness: 0.16 });
  b.defineMaterial('gold', { color: '#D9AE52', roughness: 0.26, metalness: 0.82 });
  b.defineMaterial('crimson', { color: '#942828', roughness: 0.72, metalness: 0.04 });
  b.defineMaterial('warmGlow', {
    color: '#FFA03A',
    emissive: '#FF8C24',
    emissiveIntensity: 2.6,
    roughness: 0.25,
    metalness: 0.0,
  });
  b.defineMaterial('softGlow', {
    color: '#FFD07A',
    emissive: '#FFA838',
    emissiveIntensity: 1.6,
    roughness: 0.3,
    metalness: 0.0,
  });

  // 1. Sculpted river-island stone quay & wooden dock steps with mooring posts
  b.addCyl('quayDark', 1.56, 1.72, 0.2, 12, [0, 0.1, -0.05]);
  b.addCyl('quayStone', 1.44, 1.52, 0.08, 12, [0, 0.23, -0.05]);

  // Wooden plank jetty extending toward the front (+Z)
  for (let i = 0; i < 6; i++) {
    b.addBox('dockWood', 0.92, 0.04, 0.11, [0, 0.22, 1.05 + i * 0.13]);
  }
  // Wooden dock steps descending to water edge
  b.addBox('dockWood', 0.64, 0.05, 0.16, [0, 0.14, 1.84]);
  b.addBox('dockWood', 0.64, 0.05, 0.16, [0, 0.07, 1.98]);
  // Timber mooring posts with coiled rope rings
  for (const [mx, mz] of [[-0.46, 1.62], [0.46, 1.62], [-0.95, 1.05], [0.95, 1.05]]) {
    b.addCyl('timber', 0.045, 0.052, 0.42, 8, [mx, 0.26, mz]);
    const rope = new THREE.TorusGeometry(0.054, 0.012, 6, 12);
    rope.rotateX(Math.PI / 2);
    b.add('stucco', rope, { pos: [mx, 0.34, mz] });
    rope.dispose();
  }

  // 2. Two-story Min-meets-European riverside tea & card shop (守卷人小店)
  const sY = 0.27;
  const sW = 1.68;
  const sD = 1.24;

  // Ground floor cream stucco & timber-framed walls
  b.addBox('stucco', sW, 0.82, sD, [0, sY + 0.41, -0.1]);
  // Timber corner posts & horizontal fascia beams
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.addBox('timber', 0.09, 0.86, 0.09, [sx * (sW * 0.5), sY + 0.42, -0.1 + sz * (sD * 0.5)]);
    }
  }
  b.addBox('timber', sW + 0.08, 0.075, sD + 0.08, [0, sY + 0.83, -0.1]);

  // Large glowing warm-amber showcase windows & open doorway
  const frontZ = -0.1 + sD * 0.5;
  // Central open doorway glow
  b.addBox('timber', 0.46, 0.68, 0.08, [0, sY + 0.34, frontZ + 0.01]);
  b.addBox('warmGlow', 0.38, 0.62, 0.05, [0, sY + 0.32, frontZ + 0.015]);
  // Miniature interior tea counter silhouetted inside doorway
  b.addBox('timber', 0.36, 0.16, 0.08, [0, sY + 0.12, frontZ + 0.035]);
  // Flanking large warm-amber showcase windows with wooden lattice grids
  for (const wx of [-0.52, 0.52]) {
    b.addBox('timber', 0.48, 0.5, 0.07, [wx, sY + 0.42, frontZ + 0.01]);
    b.addBox('warmGlow', 0.42, 0.44, 0.05, [wx, sY + 0.42, frontZ + 0.025]);
    // Window mullions
    b.addBox('timber', 0.022, 0.44, 0.06, [wx, sY + 0.42, frontZ + 0.035]);
    b.addBox('timber', 0.42, 0.022, 0.06, [wx, sY + 0.42, frontZ + 0.035]);
  }
  // Side glowing showcase windows
  for (const sx of [-1, 1]) {
    b.addBox('timber', 0.07, 0.46, 0.52, [sx * (sW * 0.5 + 0.01), sY + 0.42, -0.05]);
    b.addBox('warmGlow', 0.05, 0.4, 0.46, [sx * (sW * 0.5 + 0.025), sY + 0.42, -0.05]);
  }

  // Lower curved dark-tile eave skirt (一楼重檐)
  addChineseFlyingRoof(b, {
    roofMat: 'tile',
    ridgeMat: 'gold',
    goldMat: 'gold',
    pos: [0, sY + 0.85, -0.1],
    width: sW + 0.44,
    depth: sD + 0.44,
    height: 0.24,
    cornerLift: 0.09,
    tileRibs: 15,
    finials: false,
  });

  // Second floor Min-meets-European tea loft
  const f2Y = sY + 1.02;
  const f2W = 1.38;
  const f2D = 1.02;
  b.addBox('stucco', f2W, 0.68, f2D, [0, f2Y + 0.34, -0.1]);
  // Timber framing on upper floor
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.addBox('timber', 0.075, 0.7, 0.075, [sx * (f2W * 0.5), f2Y + 0.34, -0.1 + sz * (f2D * 0.5)]);
    }
  }
  // Upper European-arched glowing windows & wooden balcony railing
  for (const wx of [-0.36, 0, 0.36]) {
    const f2FrontZ = -0.1 + f2D * 0.5;
    b.addBox('softGlow', 0.22, 0.3, 0.04, [wx, f2Y + 0.36, f2FrontZ + 0.005]);
    b.addCyl('softGlow', 0.11, 0.11, 0.04, 12, [wx, f2Y + 0.51, f2FrontZ + 0.005], [Math.PI / 2, 0, 0]);
    b.addBox('timber', 0.26, 0.03, 0.06, [wx, f2Y + 0.2, f2FrontZ + 0.015]);
  }
  // Upper wraparound wooden veranda rail
  b.addBox('timber', f2W + 0.22, 0.032, 0.04, [0, f2Y + 0.22, -0.1 + f2D * 0.5 + 0.14]);
  for (let rx = -0.72; rx <= 0.73; rx += 0.12) {
    b.addBox('timber', 0.022, 0.18, 0.022, [rx, f2Y + 0.12, -0.1 + f2D * 0.5 + 0.14]);
  }

  // Upper curved dark-tile main roof with gold ridge trim & finials (二楼飞檐金脊)
  addChineseFlyingRoof(b, {
    roofMat: 'tile',
    ridgeMat: 'gold',
    goldMat: 'gold',
    pos: [0, f2Y + 0.68, -0.1],
    width: f2W + 0.52,
    depth: f2D + 0.52,
    height: 0.48,
    cornerLift: 0.15,
    tileRibs: 13,
    finials: true,
  });

  // 3. Hanging cloth noren (暖帘), signboard & curling golden-lit teapot awning motif
  // Crimson cloth noren panels across the open doorway
  for (const nx of [-0.13, 0, 0.13]) {
    b.addBox('crimson', 0.11, 0.22, 0.025, [nx, sY + 0.58, frontZ + 0.09]);
  }
  b.addCyl('timber', 0.014, 0.014, 0.52, 8, [0, sY + 0.7, frontZ + 0.09], [0, 0, Math.PI / 2]);

  // Striped scalloped entrance awning
  b.addBox('crimson', 1.48, 0.045, 0.34, [0, sY + 0.76, frontZ + 0.18], [0.28, 0, 0]);
  for (let ax = -0.6; ax <= 0.61; ax += 0.24) {
    b.addBox('stucco', 0.1, 0.052, 0.34, [ax, sY + 0.76, frontZ + 0.18], [0.28, 0, 0]);
  }

  // Sculpted golden teapot emblem + curling golden steam motif mounted above the awning!
  const potY = sY + 0.96;
  const potZ = frontZ + 0.24;
  // Teapot body
  b.addSphere('gold', 0.11, 12, 10, [0, potY, potZ], [1.18, 0.85, 0.72]);
  // Teapot lid & finial knob
  b.addCyl('gold', 0.055, 0.07, 0.025, 10, [0, potY + 0.095, potZ]);
  b.addSphere('gold', 0.024, 8, 6, [0, potY + 0.12, potZ]);
  // Curved spout
  const spoutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.09, potY - 0.01, potZ),
    new THREE.Vector3(0.18, potY + 0.03, potZ),
    new THREE.Vector3(0.22, potY + 0.1, potZ),
  ]);
  const spoutGeo = new THREE.TubeGeometry(spoutCurve, 8, 0.018, 6, false);
  b.add('gold', spoutGeo);
  spoutGeo.dispose();
  // Curved handle
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.09, potY + 0.05, potZ),
    new THREE.Vector3(-0.19, potY + 0.04, potZ),
    new THREE.Vector3(-0.18, potY - 0.04, potZ),
    new THREE.Vector3(-0.08, potY - 0.05, potZ),
  ]);
  const handleGeo = new THREE.TubeGeometry(handleCurve, 8, 0.016, 6, false);
  b.add('gold', handleGeo);
  handleGeo.dispose();
  // Curling golden-lit steam plume rising from spout
  const steamCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.22, potY + 0.13, potZ),
    new THREE.Vector3(0.27, potY + 0.21, potZ),
    new THREE.Vector3(0.19, potY + 0.3, potZ),
    new THREE.Vector3(0.25, potY + 0.39, potZ),
  ]);
  const steamGeo = new THREE.TubeGeometry(steamCurve, 12, 0.015, 6, false);
  b.add('warmGlow', steamGeo);
  steamGeo.dispose();

  // Vertical hanging shop signboard on the right eave
  b.addBox('timber', 0.035, 0.035, 0.22, [sW * 0.5 + 0.14, sY + 0.88, frontZ + 0.06]);
  b.addBox('gold', 0.15, 0.44, 0.04, [sW * 0.5 + 0.16, sY + 0.64, frontZ + 0.14]);
  b.addBox('warmGlow', 0.11, 0.38, 0.048, [sW * 0.5 + 0.16, sY + 0.64, frontZ + 0.14]);

  // 4 warm glowing lanterns hanging under the shop eaves
  for (const [lx, lz] of [[-0.68, frontZ + 0.22], [0.68, frontZ + 0.22], [-0.88, -0.05], [0.88, -0.05]]) {
    addSilkLantern(b, {
      glowMat: 'warmGlow',
      goldMat: 'gold',
      tasselMat: 'crimson',
      pos: [lx, sY + 0.66, lz],
      scale: 0.9,
    });
  }

  return b.build();
}

// ============================================================================
// Export & Verification Pipeline
// ============================================================================

async function exportToGlb(group, outPath) {
  const exporter = new GLTFExporter();
  const arrayBuffer = await exporter.parseAsync(group, { binary: true });
  const buf = Buffer.from(arrayBuffer);

  // Verify GLB binary header: magic 'glTF' (0x46546C67 little-endian), version 2, length match
  const magicAscii = buf.subarray(0, 4).toString('ascii');
  const version = buf.readUInt32LE(4);
  const declaredLen = buf.readUInt32LE(8);
  if (magicAscii !== 'glTF' || version !== 2 || declaredLen !== buf.length) {
    throw new Error(
      `Invalid GLB header for ${path.basename(outPath)}: magic=${magicAscii}, version=${version}, len=${declaredLen}/${buf.length}`,
    );
  }

  fs.writeFileSync(outPath, buf);
  return {
    bytes: buf.length,
    magicHex: `0x${buf.readUInt32BE(0).toString(16).toUpperCase()}`,
    version,
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const specs = [
    { file: 'act1_paifang.glb', build: buildAct1Paifang },
    { file: 'act2_bridge.glb', build: buildAct2Bridge },
    { file: 'act3_villa.glb', build: buildAct3Villa },
    { file: 'act4_wuta.glb', build: buildAct4Wuta },
    { file: 'act5_shop.glb', build: buildAct5Shop },
  ];

  console.log(`Generating 5 Fuzhou diorama GLB models into ${OUT_DIR}...\n`);
  const summary = [];

  for (const spec of specs) {
    const built = spec.build();
    const outPath = path.join(OUT_DIR, spec.file);
    const info = await exportToGlb(built.group, outPath);

    // Dispose merged geometries & materials
    built.group.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material?.dispose();
      }
    });

    const kb = (info.bytes / 1024).toFixed(1);
    const okSize = info.bytes > 20 * 1024 && info.bytes < 1.5 * 1024 * 1024;
    if (!okSize) {
      throw new Error(`${spec.file} size ${kb}KB outside allowed 20KB–1.5MB range`);
    }

    const row = {
      file: spec.file,
      sizeKB: `${kb} KB`,
      triangles: built.triangleCount,
      meshes: built.meshCount,
      sizeXYZ: built.size.join(' x '),
      minY: built.minY,
      magic: info.magicHex,
    };
    summary.push(row);
    console.log(
      `  [OK] ${row.file.padEnd(18)} | ${row.sizeKB.padStart(9)} | ${String(row.triangles).padStart(6)} tris | ${String(row.meshes).padStart(2)} mats | dims ${row.sizeXYZ} | minY=${row.minY} | magic=${row.magic}`,
    );
  }

  console.log('\nAll 5 diorama GLB models generated and verified successfully.');
}

main().catch((err) => {
  console.error('Model generation failed:', err);
  process.exit(1);
});
