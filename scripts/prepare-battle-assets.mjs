// prepare-battle-assets.mjs — 把 600 道福州文化题与参考页的六个吉祥物
// 整理成对战模块可直接使用的服务端题库 + 前端角色图。
//
// 用法：npm run battle:assets
// 产物：
//   edge/internal/battle/content/questions.json
//   web/public/assets/battle/characters/*.webp
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(__dirname, '..');
const QUIZ_DIR = resolve(REPO, 'fuzhou-culture-history-quiz-600');
const QUESTIONS_OUT = resolve(REPO, 'edge/internal/battle/content/questions.json');
const CHARS_OUT = resolve(REPO, 'web/public/assets/battle/characters');

const BOARDS = [
  { file: 'board-01-history.json', category: 'history', label: '历史' },
  { file: 'board-02-figures.json', category: 'figures', label: '人物' },
  { file: 'board-03-landmarks.json', category: 'landmarks', label: '地标' },
  { file: 'board-04-intangible-heritage.json', category: 'heritage', label: '非遗' },
  { file: 'board-05-food.json', category: 'food', label: '美食' },
  { file: 'board-06-folk-customs.json', category: 'folk', label: '民俗' },
];

const CHARACTERS = [
  { id: 'rongrong', sourceName: '蓝蓝' },
  { id: 'xiaofang', sourceName: '团团' },
  { id: 'xiangxiang', sourceName: '球球' },
  { id: 'qiqi', sourceName: '米拉' },
  { id: 'yuwan', sourceName: '泡泡' },
  { id: 'fufu', sourceName: '嘟嘟' },
];

const OPTION_KEYS = ['A', 'B', 'C', 'D'];

function readBoard(board) {
  const raw = JSON.parse(readFileSync(resolve(QUIZ_DIR, board.file), 'utf8'));
  if (!Array.isArray(raw)) throw new Error(`${board.file} 不是数组`);
  return raw;
}

function normalizeQuestion(raw, board, index) {
  const stem = String(raw['题目'] ?? '').trim();
  const optionsObj = raw['选项'];
  const answerLetter = String(raw['答案'] ?? '').trim().toUpperCase();
  if (!stem || !optionsObj || !OPTION_KEYS.includes(answerLetter)) {
    throw new Error(`${board.file} 第 ${index + 1} 题字段不完整`);
  }
  const options = OPTION_KEYS.map((key) => String(optionsObj[key] ?? '').trim());
  if (options.some((item) => !item)) {
    throw new Error(`${board.file} 第 ${index + 1} 题选项不完整`);
  }
  return {
    id: `q-${board.category}-${String(index + 1).padStart(3, '0')}`,
    category: board.category,
    categoryLabel: board.label,
    stem,
    options,
    answer: OPTION_KEYS.indexOf(answerLetter),
  };
}

function buildQuestions() {
  const seen = new Set();
  const questions = [];
  for (const board of BOARDS) {
    const rows = readBoard(board);
    rows.forEach((raw, index) => {
      const q = normalizeQuestion(raw, board, index);
      if (seen.has(q.stem)) return;
      seen.add(q.stem);
      questions.push(q);
    });
    console.log(`[questions] ${board.label}: ${rows.length} 题`);
  }
  if (questions.length !== 600) {
    console.warn(`[questions] 去重后共 ${questions.length} 题（预期 600，重复题已跳过）`);
  }
  mkdirSync(dirname(QUESTIONS_OUT), { recursive: true });
  writeFileSync(QUESTIONS_OUT, `${JSON.stringify(questions, null, 2)}\n`, 'utf8');
  console.log(`[questions] 写入 ${QUESTIONS_OUT}（${questions.length} 题）`);
}

// 角色图是有透明通道的扁平插画：直接存 PNG 每张约 200KB，转 WebP（q90、alpha 无损）
// 约 22KB，色块边缘无可察觉差异；只换容器，600×596 尺寸不变。
async function extractCharacters() {
  const htmlPath = resolve(QUIZ_DIR, '答题对战.html');
  if (!existsSync(htmlPath)) throw new Error('缺少 答题对战.html');
  const html = readFileSync(htmlPath, 'utf8');
  const pattern = /<button class="char [^"]*"[^>]*data-name="([^"]+)"[^>]*>[\s\S]*?<img src="data:image\/png;base64,([^"]+)"/g;
  const found = new Map();
  for (const match of html.matchAll(pattern)) {
    const [, name, base64] = match;
    if (!found.has(name)) found.set(name, base64);
  }
  mkdirSync(CHARS_OUT, { recursive: true });
  for (const character of CHARACTERS) {
    const base64 = found.get(character.sourceName);
    if (!base64) throw new Error(`参考页中找不到角色图：${character.sourceName}`);
    const out = resolve(CHARS_OUT, `${character.id}.webp`);
    await sharp(Buffer.from(base64, 'base64'))
      .webp({ quality: 90, alphaQuality: 100, effort: 6 })
      .toFile(out);
    console.log(`[characters] ${character.id} ← ${character.sourceName}`);
  }
}

async function main() {
  buildQuestions();
  await extractCharacters();
  console.log('[done] 题库与角色图已生成');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
