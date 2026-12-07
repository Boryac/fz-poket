// build-fonts.mjs — 按用途切片字体子集（dev 期执行，产物入库）。
//
// 只收集「真正会显示给用户的文本」：TS/TSX 字符串字面量与 JSX 文本、CSS content、
// 内容 JSON 的字符串值、Go 非测试源码的字符串字面量。代码注释与测试文件不计入。
//
// 切片（每个字符只属于一片，浏览器按 unicode-range 按需下载）：
//   first  主程序首屏：UI 文案 + 点位 + 概率/商店 + 卡名 + 服务端文案 + 基础拉丁/标点
//   cards  卡面长文案（描述/故事，仅详情与开包页出现）
//   quiz   题库专有字（仅对战页出现）
//   cz     菜总专有字
// 手写体只服务一句口号，单独出一个最小子集。
//
// 产物：
//   web/public/fonts/<family>-<slice>.<hash8>.woff2        文件名带内容哈希，可长期缓存
//   web/public/fonts/manifest.json                         供 Vite 插件生成首屏 preload
//   web/public/fonts/fonts.css                             分享页（Go 模板）直接引用
//   web/src/styles/fonts.css、caizong/src/styles/fonts.css 同内容；两套应用共用 /fonts/ 下的同一份缓存
//
// 运行：npm run fonts（需要 pyftsubset，即 pip install fonttools brotli）
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'web/public/fonts');
const tmpDir = path.join(root, '.tmpbuild');
mkdirSync(outDir, { recursive: true });
mkdirSync(tmpDir, { recursive: true });

const SLICES = ['first', 'cards', 'quiz', 'cz'];
const HAND_TEXT = '走到榕城处，拆开有福卡。福州老巷千年文脉有福之州榕城福气';

const FAMILIES = [
  { file: 'AlibabaPuHuiTi-2-85-Bold.ttf', id: 'alibaba', family: 'Alibaba PuHuiTi 2', weights: '400 900', slices: SLICES },
  { file: 'AlimamaShuHeiTi-Bold.ttf', id: 'alimama', family: 'Alimama ShuHeiTi', weights: '400 900', slices: SLICES },
  // 手写体只用于一句口号：只保留口号用字与基础标点，不为 12 个字带上整套拉丁字形。
  { file: '演示佛系体.ttf', id: 'yan-shi', family: 'YanShi FoXi Ti', weights: '400', hand: true },
];

// first 片无条件带上的基础区：ASCII、Latin-1、通用标点、CJK 标点、全半角形式。
// 加号转义：压缩器会把裸 U+XXXX 当作算术表达式破坏。
const BASE_UNI = 'U\\+0020-007E,U\\+00A0-00FF,U\\+2000-206F,U\\+3000-303F,U\\+FF00-FFEF';
const HAND_UNI = 'U\\+3000-303F';
// 日期与数量格式在 zh-CN 下的常用字（Intl 输出不走字符串字面量），兜底保证不缺。
const SAFETY_TEXT = '年月日时分秒周星期一二三四五六日早晚午凌晨夜今天昨明前后万年千百十亿两点半个第共约余空无未知旅人';

const inBase = (cp) =>
  (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || (cp >= 0x2000 && cp <= 0x206f) || (cp >= 0x3000 && cp <= 0x303f) || (cp >= 0xff00 && cp <= 0xffef);

/** 收集「基础区之外」的可见字符：汉字、各类符号、扩展区。 */
function addVisible(set, text) {
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x80 && !inBase(cp)) set.add(ch);
  }
  return set;
}

const union = (sets) => {
  const out = new Set();
  for (const s of sets) for (const ch of s) out.add(ch);
  return out;
};

function walk(dir, exts, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (['node_modules', 'dist', 'target', '.git'].includes(e.name)) continue;
      walk(p, exts, out);
    } else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
  }
  return out;
}

/** TS/TSX：字符串字面量、模板字符串各段、JSX 文本。 */
function tsStrings(files) {
  const out = new Set();
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node) => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) addVisible(out, node.text);
      else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) addVisible(out, node.text);
      else if (ts.isJsxText(node)) addVisible(out, node.text);
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

function cssStrings(dir) {
  const out = new Set();
  for (const file of walk(dir, ['.css'])) {
    for (const m of readFileSync(file, 'utf8').matchAll(/content\s*:\s*(['"])(.*?)\1/g)) addVisible(out, m[2]);
  }
  return out;
}

function jsonStrings(value, out = new Set()) {
  if (typeof value === 'string') addVisible(out, value);
  else if (Array.isArray(value)) value.forEach((v) => jsonStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => jsonStrings(v, out));
  return out;
}

/** Go：非测试源码里的字符串字面量（服务端可能回传给前端显示的文案）。 */
function goStrings(dir) {
  const out = new Set();
  for (const file of walk(dir, ['.go']).filter((f) => !f.endsWith('_test.go'))) {
    const code = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*\/\//.test(line))
      .join('\n');
    for (const m of code.matchAll(/"(?:[^"\\\n]|\\.)*"|`[^`]*`/g)) {
      const raw = m[0];
      if (raw.startsWith('`')) {
        addVisible(out, raw.slice(1, -1));
        continue;
      }
      let s = raw.slice(1, -1);
      try {
        s = JSON.parse(raw);
      } catch {
        /* 非 JSON 转义写法，按原样取 */
      }
      addVisible(out, s);
    }
  }
  return out;
}

const readJson = (rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));

// ---- 各来源 ----
const webSrc = path.join(root, 'web/src');
const isDataFile = (name) => (f) => f.endsWith(path.join('data', name));
const webUi = tsStrings(walk(webSrc, ['.ts', '.tsx']).filter((f) => !/[\\/]data[\\/](cards|pois|poiStories)\.ts$/.test(f)));
const webCss = cssStrings(webSrc);
const webCardsTs = tsStrings(walk(webSrc, ['.ts']).filter(isDataFile('cards.ts')));
const webStoriesTs = tsStrings(walk(webSrc, ['.ts']).filter(isDataFile('poiStories.ts')));
const webPoisTs = tsStrings(walk(webSrc, ['.ts']).filter(isDataFile('pois.ts')));

const contentDir = path.join(root, 'edge/internal/api/content');
const cardsJson = readJson('edge/internal/api/content/cards.json');
const cardNames = new Set();
(function names(v) {
  if (Array.isArray(v)) v.forEach(names);
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (k === 'name' && typeof x === 'string') addVisible(cardNames, x);
      else names(x);
    }
  }
})(cardsJson);
const contentRest = union(
  readdirSync(contentDir)
    .filter((f) => f.endsWith('.json') && f !== 'cards.json')
    .map((f) => jsonStrings(JSON.parse(readFileSync(path.join(contentDir, f), 'utf8')))),
);
const htmlText = new Set();
for (const m of readFileSync(path.join(root, 'web/index.html'), 'utf8').matchAll(/>([^<>]+)</g)) addVisible(htmlText, m[1]);

const first = union([
  webUi,
  webCss,
  webPoisTs,
  contentRest,
  cardNames,
  goStrings(path.join(root, 'edge')),
  htmlText,
  addVisible(new Set(), SAFETY_TEXT),
]);
const cardsAll = union([
  jsonStrings(cardsJson),
  webCardsTs,
  webStoriesTs,
  jsonStrings(readJson('web/public/share-templates/default.json')),
]);
const cards = new Set([...cardsAll].filter((ch) => !first.has(ch)));
const quiz = new Set([...jsonStrings(readJson('edge/internal/battle/content/questions.json'))].filter((ch) => !first.has(ch) && !cards.has(ch)));
const czSrc = path.join(root, 'caizong/src');
const cz = new Set([...union([tsStrings(walk(czSrc, ['.ts', '.tsx'])), cssStrings(czSrc)])].filter((ch) => !first.has(ch) && !cards.has(ch) && !quiz.has(ch)));

const sets = { first, cards, quiz, cz };

// ---- 子集化 ----
const subset = (ttf, text, extraUni, dst) => {
  const textFile = path.join(tmpDir, `font-${path.basename(dst)}.txt`);
  writeFileSync(textFile, text);
  execFileSync(
    'pyftsubset',
    [
      path.join(root, ttf),
      `--text-file=${textFile}`,
      ...(extraUni ? [`--unicodes=${extraUni}`] : []),
      '--flavor=woff2',
      `--output-file=${dst}`,
      '--layout-features=*',
      '--no-hinting',
      '--desubroutinize',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
};

/**
 * 码点列表合并成尽量短的 unicode-range：连续码点合并为区间。
 * `U\+XXXX` 用反斜杠转义加号：CSS 压缩器（esbuild/lightningcss）会把裸的 `U+4E00`
 * 当作算术表达式破坏（U+4E00 → U4），转义后两个压缩器都会原样保留。
 */
function codepointRanges(chars) {
  const cps = [...new Set([...chars].map((c) => c.codePointAt(0)))].sort((a, b) => a - b);
  const hex = (n) => `U\\+${n.toString(16).toUpperCase()}`;
  const parts = [];
  let start = cps[0];
  let prev = cps[0];
  const flush = () => parts.push(start === prev ? hex(start) : `${hex(start)}-${hex(prev)}`);
  for (let i = 1; i < cps.length; i += 1) {
    if (cps[i] === prev + 1) {
      prev = cps[i];
      continue;
    }
    flush();
    start = prev = cps[i];
  }
  if (cps.length) flush();
  return parts.join(', ');
}

const manifest = [];
const css = [];
const produced = [];
const keep = new Set(['README.md', 'fonts.css', 'manifest.json']);
// 每片独立 font-family：Chrome 对同族多面会无视 unicode-range 全量下载，
// 独立族名 + CSS 栈回退才能让浏览器只下载命中的切片。
const FAMILY_NAME = {
  first: '',
  cards: ' Cards',
  quiz: ' Quiz',
  cz: ' CZ',
  hand: '',
};
for (const fam of FAMILIES) {
  const targets = fam.hand
    ? [['hand', new Set([...HAND_TEXT]), HAND_UNI]]
    : fam.slices.map((s) => [s, sets[s], s === 'first' ? BASE_UNI : null]);
  for (const [slice, chars, extraUni] of targets) {
    if (!chars.size) continue;
    const tmpOut = path.join(tmpDir, `${fam.id}-${slice}.woff2`);
    subset(fam.file, [...chars].sort().join(''), extraUni, tmpOut);
    const buf = readFileSync(tmpOut);
    const hash = createHash('sha256').update(buf).digest('hex').slice(0, 8);
    const file = `${fam.id}-${slice}.${hash}.woff2`;
    writeFileSync(path.join(outDir, file), buf);
    keep.add(file);
    produced.push({ file, chars });
    manifest.push({ family: fam.family, file, slice, bytes: buf.length, chars: chars.size, preload: slice === 'first' });
    const cjk = [...chars].filter((c) => c.codePointAt(0) >= 0x2e80).length;
    console.log(`[fonts] ${file.padEnd(34)} ${(buf.length / 1024).toFixed(1).padStart(6)}KB  ${slice.padEnd(5)} 汉字 ${cjk}`);
    const range = [extraUni, codepointRanges(chars)].filter(Boolean).join(', ');
    css.push(
      `/* ${fam.id} · ${slice}：${cjk} 个汉字，${(buf.length / 1024).toFixed(0)}KB */\n` +
        `@font-face {\n  font-family: '${fam.family}${FAMILY_NAME[slice] ?? ''}';\n  font-style: normal;\n  font-weight: ${fam.weights};\n  font-display: swap;\n  src: url('/fonts/${file}') format('woff2');\n  unicode-range: ${range};\n}`,
    );
  }
}

const cssText = `${css.join('\n')}\n`;
writeFileSync(path.join(root, 'web/src/styles/fonts.css'), cssText);
writeFileSync(path.join(root, 'caizong/src/styles/fonts.css'), cssText);
writeFileSync(path.join(outDir, 'fonts.css'), cssText);
writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

// 清掉旧产物（含此前未切片的整字体）
for (const f of readdirSync(outDir)) {
  if (f.endsWith('.woff2') && !keep.has(f)) rmSync(path.join(outDir, f));
}
console.log(`[fonts] ${manifest.length} 个子集，共 ${(manifest.reduce((a, m) => a + m.bytes, 0) / 1024).toFixed(0)}KB → ${outDir}`);

// ---- 命中率自查：读回每个子集的 cmap，确认集合里的字符都真的在字形表里 ----
// 子集化只会丢掉字体里本来没有的字形（例如超纲生僻字），不会报错；
// 这里逐片对比，缺失即报出（运行 npm run fonts 时自动执行）。
const cmapProbe = `
import json, os, sys
from fontTools.ttLib import TTFont
out = {}
for path in sys.argv[1:]:
    font = TTFont(path, lazy=True)
    out[os.path.basename(path)] = sorted(font.getBestCmap().keys())
    font.close()
print(json.dumps(out))
`;
let cmaps = null;
try {
  const raw = execFileSync('python', ['-c', cmapProbe, ...produced.map((p) => path.join(outDir, p.file))], {
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  cmaps = JSON.parse(raw.toString('utf8'));
} catch {
  console.warn('[fonts] 跳过覆盖率自查（当前环境没有可用的 python + fontTools）');
}
if (cmaps) {
  let checked = 0;
  const missing = [];
  for (const { file, chars } of produced) {
    const have = new Set(cmaps[file] ?? []);
    for (const ch of chars) {
      checked += 1;
      const cp = ch.codePointAt(0);
      // 基础区由 unicode-range 兜底，只需核对副文本里的非基础字符。
      if (cp >= 0x80 && !inBase(cp) && !have.has(cp)) missing.push(`${file}: ${ch} (U+${cp.toString(16).toUpperCase()})`);
    }
  }
  if (missing.length) {
    // 源字体本身缺这些字形（生僻字、装饰符号），浏览器会回退到栈内其他字体；
    // 这里如实报出覆盖率与缺口，供评估是否需要补字体，不阻断构建。
    const rate = ((checked - missing.length) / checked * 100).toFixed(2);
    console.warn(`[fonts] 覆盖率自查：${checked - missing.length}/${checked} = ${rate}%，缺 ${missing.length} 个字形（回退栈内其他字体）`);
    for (const line of missing.slice(0, 12)) console.warn(`  ${line}`);
    if (missing.length > 12) console.warn(`  …另 ${missing.length - 12} 个`);
  } else {
    console.log(`[fonts] 覆盖率自查通过：${checked} 字符全部命中字形表`);
  }
}
