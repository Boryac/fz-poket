#!/usr/bin/env node
// audio-assets.mjs — 复制自托管音效到 web/public，构建时不依赖网络。
// Kenney / OpenGameArt assets live in vendor/openpack/assets/sfx.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SOURCE = join(ROOT, 'vendor', 'openpack', 'assets', 'sfx');
const DEST = join(ROOT, 'web', 'public', 'audio', 'sfx');

if (!existsSync(SOURCE)) {
  console.error(`missing source: ${SOURCE}`);
  process.exit(1);
}
mkdirSync(DEST, { recursive: true });
cpSync(SOURCE, DEST, { recursive: true });
// Do not ship the one CC-BY sample from the upstream pack; use CC0 spark instead.
rmSync(join(DEST, 'sparkle.wav'), { force: true });
rmSync(join(DEST, 'README.md'), { force: true });

// Add small, named UI cues used by the shop/map layer. They point at the
// existing Kenney-derived files so no extra network fetch is required.
const manifestPath = join(DEST, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.ui_tap = ['pip.wav'];
manifest.ui_toggle = ['hover.wav'];
manifest.sheet_snap = ['setdown-1.wav'];
manifest.fence_enter = ['spark.wav'];
manifest.shop_buy = ['chime.wav', 'spark.wav'];
manifest.reward_burst = ['open-burst-1.wav', 'chime.wav'];
delete manifest.sparkle;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`audio assets ready: ${DEST}`);
