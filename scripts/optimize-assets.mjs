// Optimizes source PNGs into WebP cards + thumbnails, card back, baita backdrop,
// and writes web/public/assets/manifest.json (url/width/height/bytes/sha256).
// Idempotent: re-running rewrites identical bytes (no timestamps in manifest).
// Requires sharp; run: node scripts/optimize-assets.mjs
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = resolve(root, 'fz-poket-assets');
const outCards = resolve(root, 'web/public/assets/cards');
const outAssets = resolve(root, 'web/public/assets');
const outPacks = resolve(root, 'web/public/assets/packs');

// Second-level source dir for the remaining-43 batch (files named by slug only).
const srcDir43 = resolve(srcDir, 'fz-poket-cards-remaining-43', 'extracted', 'fz-poket-cards-remaining-43');

// Flat source dir for the missing-14 batch (files already named by full stem).
const srcDir14 = resolve(srcDir, 'fz-poket-cards-missing-14');

// Source prefix -> output stem. ssr is folded into the sr series (project naming).
const CARD_MAP = {
  'card-n-01-yuwan': 'card-n-01-yuwan',
  'card-n-02-rouyan': 'card-n-02-rouyan',
  'card-sr-01-shuixiexintai': 'card-sr-01-shuixiexintai',
  'card-sr-03-linzexu': 'card-sr-03-linzexu',
  'card-ssr-02-tuotaiqiqi': ['card-sr-02-tuotaiqiqi', 'card-ssr-02-tuotaiqiqi'],
  'card-ur-02-chuanzheng': 'card-ur-02-chuanzheng',
  // Remaining-43 batch: source slug -> output stem.
  'taro-paste': 'card-n-03-taro-paste',
  'guangbing': 'card-n-04-guangbing',
  'oyster-cake': 'card-n-05-oyster-cake',
  'sugar-scallion-cake': 'card-n-06-sugar-scallion-cake',
  'minqing-rice-noodles': 'card-n-07-minqing-rice-noodles',
  'aojiu-porridge': 'card-n-08-aojiu-porridge',
  'banyan-tree': 'card-n-09-banyan-tree',
  'wushan': 'card-n-10-wushan',
  'yushan': 'card-n-11-yushan',
  'gushan': 'card-n-12-gushan',
  'min-river': 'card-n-13-min-river',
  'west-lake-willow': 'card-n-14-west-lake-willow',
  'zuohai': 'card-n-15-zuohai',
  'fuzhou-goldfish': 'card-n-16-fuzhou-goldfish',
  'shoushan-stone': 'card-r-01-shoushan-stone',
  'lacquer-thread-carving': 'card-r-02-lacquer-thread-carving',
  'jasmine-tea': 'card-r-03-jasmine-tea',
  'min-opera': 'card-r-04-min-opera',
  'youshen-festival': 'card-r-05-youshen-festival',
  'yantai-mountain': 'card-r-06-yantai-mountain',
  'liangcuo-village': 'card-r-07-liangcuo-village',
  'xichan-temple': 'card-r-08-xichan-temple',
  'gushan-yongquan-temple': 'card-r-09-gushan-yongquan-temple',
  'min-river-night-cruise': 'card-r-10-min-river-night-cruise',
  'xuefeng-temple': 'card-r-11-xuefeng-temple',
  'she-costume': 'card-r-12-she-costume',
  'white-pagoda': 'card-sr-04-white-pagoda',
  'black-pagoda': 'card-sr-05-black-pagoda',
  'hualin-temple': 'card-sr-06-hualin-temple',
  'luoxing-pagoda': 'card-sr-07-luoxing-pagoda',
  'min-river-heart': 'card-sr-08-min-river-heart',
  'yan-fu-residence': 'card-sr-09-yan-fu-residence',
  'qi-jiguang-temple': 'card-sr-10-qi-jiguang-temple',
  'tanshishan-site': 'card-sr-11-tanshishan-site',
  'huangbo-temple': 'card-sr-12-huangbo-temple',
  'sanfang-qixiang': 'card-ssr-01-sanfang-qixiang',
  'shipbuilding-garden': 'card-ssr-03-shipbuilding-garden',
  'tianhuang-carving': 'card-ssr-04-tianhuang-carving',
  'fuzhou-old-house': 'card-ssr-05-fuzhou-old-house',
  'mindu-fu': 'card-ssr-06-mindu-fu',
  'sanfang-qixiang-night': 'card-ur-01-sanfang-qixiang-night',
  'min-river-light-show': 'card-ur-02-min-river-light-show',
  'twin-pagodas': 'card-ur-03-twin-pagodas',
};

// Missing-14 batch: source stem == output stem (already project-named).
const MISSING14_MAP = {
  'card-n-17-guobianhu': 'card-n-17-guobianhu',
  'card-n-18-laohua': 'card-n-18-laohua',
  'card-n-19-xianmian': 'card-n-19-xianmian',
  'card-n-20-lizhirou': 'card-n-20-lizhirou',
  'card-n-21-wenquan-egg': 'card-n-21-wenquan-egg',
  'card-r-13-lantern-festival': 'card-r-13-lantern-festival',
  'card-r-14-fuzhou-pinghua': 'card-r-14-fuzhou-pinghua',
  'card-r-15-cork-carving': 'card-r-15-cork-carving',
  'card-sr-13-guling': 'card-sr-13-guling',
  'card-sr-14-wenquan-park': 'card-sr-14-wenquan-park',
  'card-sr-15-yantai-old-villa': 'card-sr-15-yantai-old-villa',
  'card-ssr-07-qingyun-mountain': 'card-ssr-07-qingyun-mountain',
  'card-ssr-08-wuhu-mountain': 'card-ssr-08-wuhu-mountain',
  'card-ur-04-minan-ancient-town': 'card-ur-04-minan-ancient-town',
};

// Source prefix -> POI cover id. Independent of CARD_MAP (sanfang-qixiang and
// fuzhou-old-house are also card sources; POI covers come from the same PNG).
const POI_MAP = {
  'sanfang-qixiang': 'poi-sanfang',
  'fuzhou-old-house': 'poi-shangxiahang',
  'yantai-mountain': 'poi-yantai',
  'black-pagoda': 'poi-wuta',
  'min-river': 'poi-zhongzhou',
  'shipbuilding-garden': 'poi-mawei',
};

const MAIN_W = 720, MAIN_H = 960;     // card main image
const THUMB_W = 360, THUMB_H = 480;   // card thumbnail
const BAITA_W = 1080, BAITA_H = 1920; // baita backdrop

// Search both source locations (top level + remaining-43 batch) and return the
// full path of the first matching PNG.
async function findSrc(prefix) {
  for (const dir of [srcDir, srcDir43, srcDir14]) {
    let entries;
    try {
      entries = await readdir(dir);
    } catch {
      continue; // dir missing -> treat as empty
    }
    const hit = entries.find((f) => f.startsWith(prefix) && f.endsWith('.png'));
    if (hit) return resolve(dir, hit);
  }
  return null;
}

async function hashOf(file) {
  const buf = await readFile(file);
  return createHash('sha256').update(buf).digest('hex');
}

// Runs a sharp pipeline to `outFile` and returns the manifest record.
async function emit(outFile, pipeline, id, role, url) {
  const info = await pipeline.toFile(outFile);
  return { id, role, url, width: info.width, height: info.height, bytes: info.size, sha256: await hashOf(outFile) };
}

async function main() {
  const sharp = (await import('sharp')).default;
  await mkdir(outCards, { recursive: true });
  await mkdir(outPacks, { recursive: true });

  const images = [];

  const outPoi = resolve(root, 'web/public/assets/poi');
  await mkdir(outPoi, { recursive: true });

  for (const [prefix, outName] of Object.entries(CARD_MAP)) {
    const src = await findSrc(prefix);
    if (!src) {
      console.warn(`skip (not found): ${prefix}`);
      continue;
    }
    const stems = Array.isArray(outName) ? outName : [outName];
    for (const name of stems) {
      const base = sharp(resolve(srcDir, src));
      const main = resolve(outCards, `${name}.webp`);
      const thumb = resolve(outCards, `${name}-thumb.webp`);
      images.push(await emit(main, base.clone().resize(MAIN_W, MAIN_H, { fit: 'cover' }).webp({ quality: 82 }), name, 'card', `/assets/cards/${name}.webp`));
      images.push(await emit(thumb, base.clone().resize(THUMB_W, THUMB_H, { fit: 'cover' }).webp({ quality: 70 }), `${name}-thumb`, 'thumb', `/assets/cards/${name}-thumb.webp`));
      console.log(`card ${name}: -> ${MAIN_W}x${MAIN_H} + ${THUMB_W}x${THUMB_H} webp`);
    }
  }

  // Missing-14 batch: same card/thumb pipeline, source stem == output stem.
  for (const [stem, name] of Object.entries(MISSING14_MAP)) {
    const src = await findSrc(stem);
    if (!src) {
      console.warn(`skip (not found): ${stem}`);
      continue;
    }
    const base = sharp(src);
    const main = resolve(outCards, `${name}.webp`);
    const thumb = resolve(outCards, `${name}-thumb.webp`);
    images.push(await emit(main, base.clone().resize(MAIN_W, MAIN_H, { fit: 'cover' }).webp({ quality: 82 }), name, 'card', `/assets/cards/${name}.webp`));
    images.push(await emit(thumb, base.clone().resize(THUMB_W, THUMB_H, { fit: 'cover' }).webp({ quality: 70 }), `${name}-thumb`, 'thumb', `/assets/cards/${name}-thumb.webp`));
    console.log(`card ${name}: -> ${MAIN_W}x${MAIN_H} + ${THUMB_W}x${THUMB_H} webp`);
  }

  // POI cover images (one per mapped source; baita.webp already exists).
  for (const [prefix, poiId] of Object.entries(POI_MAP)) {
    const src = await findSrc(prefix);
    if (!src) {
      console.warn(`poi skip (not found): ${prefix}`);
      continue;
    }
    const id = poiId;
    const outFile = resolve(outPoi, `${id}.webp`);
    images.push(await emit(outFile, sharp(resolve(srcDir, src)).resize(MAIN_W, MAIN_H, { fit: 'cover' }).webp({ quality: 82 }), id, 'poi-cover', `/assets/poi/${id}.webp`));
    console.log(`poi ${id}: -> ${MAIN_W}x${MAIN_H} webp`);
  }

  // Pack image (pack-s.webp + thumb). A/B covers are separate illustrations generated by
  // scripts/make-pack-covers.mjs; their alpha silhouettes by scripts/make-pack-alpha.mjs.
  const packSrc = await findSrc('pack-s-');
  if (packSrc) {
    const base = sharp(resolve(srcDir, packSrc));
    images.push(await emit(resolve(outPacks, 'pack-s.webp'), base.clone().resize(MAIN_W, MAIN_H, { fit: 'cover' }).webp({ quality: 85 }), 'pack-s', 'pack', '/assets/packs/pack-s.webp'));
    images.push(await emit(resolve(outPacks, 'pack-s-thumb.webp'), base.clone().resize(THUMB_W, THUMB_H, { fit: 'cover' }).webp({ quality: 70 }), 'pack-s-thumb', 'pack-thumb', '/assets/packs/pack-s-thumb.webp'));
    console.log(`pack-s.webp + thumb written`);
  }

  // Card back (+ thumb for grid placeholders and small decor)
  const backSrc = await findSrc('card-back');
  if (backSrc) {
    const base = sharp(resolve(srcDir, backSrc));
    images.push(await emit(resolve(outCards, 'card-back.webp'), base.clone().resize(MAIN_W, MAIN_H, { fit: 'cover' }).webp({ quality: 85 }), 'card-back', 'card-back', '/assets/cards/card-back.webp'));
    images.push(await emit(resolve(outCards, 'card-back-thumb.webp'), base.clone().resize(THUMB_W, THUMB_H, { fit: 'cover' }).webp({ quality: 70 }), 'card-back-thumb', 'thumb', '/assets/cards/card-back-thumb.webp'));
    console.log(`card-back.webp + thumb written`);
  }

  // Baita (white pagoda) backdrop
  const baitaSrc = await findSrc('bg-baita');
  if (baitaSrc) {
    images.push(await emit(resolve(outAssets, 'baita.webp'), sharp(resolve(srcDir, baitaSrc)).resize(BAITA_W, BAITA_H, { fit: 'cover' }).webp({ quality: 80 }), 'baita', 'backdrop', '/assets/baita.webp'));
    console.log(`baita.webp written (${BAITA_W}x${BAITA_H})`);
  }

  images.sort((a, b) => a.id.localeCompare(b.id));
  await writeFile(resolve(outAssets, 'manifest.json'), JSON.stringify({ version: '1.0.0', images }, null, 2) + '\n');
  console.log(`manifest: ${images.length} images -> web/public/assets/manifest.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
