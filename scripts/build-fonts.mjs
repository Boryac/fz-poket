// build-fonts.mjs — 将仓库根目录的三份开源 TTF 子集化为 woff2（dev 期执行一次，产物入库）。
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'web/public/fonts');
const tmpDir = path.join(root, '.tmpbuild');
mkdirSync(outDir, { recursive: true });
mkdirSync(tmpDir, { recursive: true });

const SOURCES = [
  {
    file: 'AlibabaPuHuiTi-2-85-Bold.ttf',
    out: 'alibaba-puhuiti-2-85-bold.woff2',
    family: 'Alibaba PuHuiTi 2',
    weights: [400, 700, 900],
  },
  {
    file: 'AlimamaShuHeiTi-Bold.ttf',
    out: 'alimama-shuheiti-bold.woff2',
    family: 'Alimama ShuHeiTi',
    weights: [400, 700, 900],
  },
  {
    file: '演示佛系体.ttf',
    out: 'yan-shi-fo-xi-ti.woff2',
    family: 'YanShi FoXi Ti',
    weights: [400],
    text: '走到榕城处，拆开有福卡。福州老巷千年文脉有福之州榕城福气',
  },
];

function walk(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', 'dist', '.git'].includes(entry.name)) walk(full, files);
    } else if (/\.(tsx?|jsx?|css|html|json|go|rs|md)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

const textFiles = [
  ...walk(path.join(root, 'web/src')),
  ...walk(path.join(root, 'edge')),
  ...walk(path.join(root, 'shared')),
  path.join(root, 'web/index.html'),
  path.join(root, 'web/public/odds.json'),
];
const chars = new Set();
for (const file of textFiles) {
  for (const ch of readFileSync(file, 'utf8')) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp >= 0x20 && cp !== 0x7f) chars.add(ch);
  }
}
const baseText = [...chars].join('');
const textFile = path.join(tmpDir, 'font-chars.txt');
writeFileSync(textFile, baseText);

for (const font of SOURCES) {
  const src = path.join(root, font.file);
  const dst = path.join(outDir, font.out);
  const text = font.text ?? baseText;
  const perFontText = path.join(tmpDir, `font-${font.out}.txt`);
  writeFileSync(perFontText, text);
  execFileSync(
    'pyftsubset',
    [
      src,
      `--text-file=${perFontText}`,
      '--unicodes=U+0020-007E,U+00A0-00FF,U+2000-206F,U+3000-303F,U+FF00-FFEF',
      '--flavor=woff2',
      `--output-file=${dst}`,
      '--layout-features=*',
      '--no-hinting',
      '--desubroutinize',
    ],
    { stdio: 'inherit' },
  );
  console.log(`[fonts] ${font.out} ${(statSync(dst).size / 1024).toFixed(0)} KB`);
}

const css = SOURCES.map((font) =>
  font.weights
    .map(
      (weight) => `@font-face {
  font-family: '${font.family}';
  src: url('/fonts/${font.out}') format('woff2');
  font-weight: ${weight};
  font-style: normal;
  font-display: swap;
}`,
    )
    .join('\n'),
).join('\n\n');
writeFileSync(path.join(root, 'web/src/styles/fonts.css'), `${css}\n`);
writeFileSync(path.join(outDir, 'fonts.css'), `${css}\n`);
console.log('[fonts] wrote web/src/styles/fonts.css + web/public/fonts/fonts.css');