// 把「FZ Poket 菜总素材包 v1」复制并转换为 caizong/public/assets/caizong-v1。
// - 背景/道具/好友/角色立绘 → WebP（背景不透明 q82；带 alpha 的 q82/q85 + alphaQuality 90）
// - UI 拼图严格按 拼图裁剪坐标.json 裁剪 → lossless WebP（保住 alpha 边缘）
// - 跳过 media-generation 原始生成稿、frames 工作稿、prop_sheet_* / friend_sheet_* 等未引用文件
// - 生成前清空输出目录，保证死文件不会越积越多
// 幂等：输出只依赖源文件内容。运行：npm run assets:caizong-v1
import { copyFile, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'FZ Poket 菜总素材包 v1', 'caizong-assets-v1');
const CROPS = join(root, 'FZ Poket 菜总素材包 v1', '拼图裁剪坐标.json');
const OUT = join(root, 'caizong', 'public', 'assets', 'caizong-v1');

const missing = [];
const OUTPUT_EXT = new Map();

async function ensure(dir) {
  await mkdir(dir, { recursive: true });
}

// 未引用的工作稿与拼图源，不进入构建。
const SKIP_DIRS = new Set(['media-generation', 'frames']);
const SKIP_FILE_PREFIXES = ['media-generation-', 'prop_sheet_', 'friend_sheet_'];

function isSkippedDir(name) {
  return SKIP_DIRS.has(name);
}

function isSkippedFile(name) {
  return SKIP_FILE_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** 输出为 WebP；返回新的文件名（扩展名换成 .webp）。 */
async function emitWebp(srcPath, destDir, name, options) {
  const outName = name.replace(/\.png$/i, '.webp');
  const destPath = join(destDir, outName);
  await ensure(dirname(destPath));
  let pipeline = sharp(srcPath, { failOn: 'none' });
  if (options.resize) pipeline = pipeline.resize(options.resize, options.resize, { fit: 'inside' });
  if (options.lossless) {
    pipeline = pipeline.webp({ lossless: true, effort: 5 });
  } else {
    pipeline = pipeline.webp({
      quality: options.quality,
      alphaQuality: options.alphaQuality,
      effort: 5,
    });
  }
  await pipeline.toFile(destPath);
  OUTPUT_EXT.set(name, outName);
  return outName;
}

/**
 * 递归复制图片。png 可按 convert 配置转 WebP；webp 原样复制。
 * convert 为 null 时原样复制 png。
 */
async function copyTree(srcDir, destDir, convert, rel = '') {
  const entries = await readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = join(srcDir, entry.name);
    const destPath = join(destDir, entry.name);
    const relName = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (isSkippedDir(entry.name)) continue;
      await copyTree(srcPath, destDir, convert, relName);
      continue;
    }
    if (isSkippedFile(entry.name)) continue;
    if (!/\.(png|webp)$/i.test(entry.name)) continue;

    await ensure(dirname(destPath));
    if (entry.name.toLowerCase().endsWith('.png') && convert) {
      await emitWebp(srcPath, destDir, entry.name, convert);
      continue;
    }
    await copyFile(srcPath, destPath);
  }
}

// 顶栏与菜单图标的显示尺寸见 scene.css：.scene-topbar-img 26px、.scene-res-icon 18px、
// .scene-menu-img 34px。这里在用的图标按 4× 密度封顶最长边；表外的裁剪件暂无引用，维持原尺寸。
const UI_ICON_EDGE = {
  topbar_btn_menu: 104,
  topbar_btn_album: 104,
  topbar_btn_settings: 104,
  topbar_icon_tv: 104,
  topbar_icon_checkin: 104,
  small_coin: 72,
  small_fragment: 72,
};
const MENU_ICON_EDGE = 136;

async function cropSheet(sheetFile, cells, outDir, prefix) {
  const src = join(SRC, 'ui', sheetFile);
  if (!existsSync(src)) {
    missing.push(`ui/${sheetFile}`);
    return;
  }
  for (const cell of cells) {
    if (cell.x == null) continue;
    // 单元格名已带 topbar_/menu_ 等前缀时不再重复加前缀。
    const base = prefix && !cell.name.startsWith(prefix) ? `${prefix}${cell.name}` : cell.name;
    const edge = UI_ICON_EDGE[base] ?? (base.startsWith('menu_') ? MENU_ICON_EDGE : 0);
    await ensure(outDir);
    let img = sharp(src).extract({ left: cell.x, top: cell.y, width: cell.w, height: cell.h });
    if (edge) img = img.resize(edge, edge, { fit: 'inside' });
    await img.webp({ lossless: true, effort: 5 }).toFile(join(outDir, `${base}.webp`));
  }
}

async function main() {
  // 生成前清空，旧版遗留的死文件（原始生成稿/帧序列/拼图等）一并消失。
  await rm(OUT, { recursive: true, force: true });
  await ensure(OUT);

  // 1) 背景：不透明大幅插画 → WebP q82（每张约 2MB → 200-400KB）
  await copyTree(join(SRC, 'backgrounds'), join(OUT, 'backgrounds'), { quality: 82 });

  // 2) 角色：只保留运行时用得到的静态立绘；动作 WebP 原样复制（未来可启用）。
  const charSrc = join(SRC, 'character');
  const charOut = join(OUT, 'character');
  const charEntries = existsSync(charSrc) ? await readdir(charSrc, { withFileTypes: true }) : [];
  for (const entry of charEntries) {
    if (!entry.isFile()) continue;
    if (!/\.(png|webp)$/i.test(entry.name)) continue;
    if (entry.name === 'caizong_front.png') {
      await emitWebp(join(charSrc, entry.name), charOut, entry.name, { quality: 90, alphaQuality: 95, resize: 480 });
      continue;
    }
    if (entry.name === 'caizong_shadow.png') {
      await emitWebp(join(charSrc, entry.name), charOut, entry.name, { quality: 90, alphaQuality: 95, resize: 480 });
      continue;
    }
    if (entry.name.toLowerCase().endsWith('.png')) {
      // 其余静态 PNG 都是未引用素材，不进入构建。
      continue;
    }
    await ensure(charOut);
    await copyFile(join(charSrc, entry.name), join(charOut, entry.name));
  }
  if (charEntries.length === 0) missing.push('character/ (目录缺失)');

  // 3) 好友：静态 PNG → WebP q85；idle WebP 原样复制。
  await copyTree(join(SRC, 'friends'), join(OUT, 'friends'), { quality: 85, alphaQuality: 90 });

  // 4) 道具：带 alpha 的 PNG → WebP q82；跳过 prop_sheet_* 拼图源。
  await copyTree(join(SRC, 'props'), join(OUT, 'props'), { quality: 82, alphaQuality: 90 });

  // 5) UI：严格裁剪 → lossless WebP。
  const crops = JSON.parse(await readFile(CROPS, 'utf8'));
  const uiOut = join(OUT, 'ui');
  await cropSheet(crops.sheets.ui_sheet_topbar.file, crops.sheets.ui_sheet_topbar.cells, uiOut, 'topbar_');
  await cropSheet(crops.sheets.ui_sheet_menu.file, crops.sheets.ui_sheet_menu.cells, uiOut, 'menu_');
  await cropSheet(crops.sheets.ui_sheet_buttons.file, crops.sheets.ui_sheet_buttons.cells, uiOut, 'btn_');
  await cropSheet(crops.sheets.ui_sheet_small.file, crops.sheets.ui_sheet_small.cells, uiOut, 'small_');

  // cover/ 与 collect/ 是设计交付物，运行时零引用，不进入构建。

  // 6) 自检：manifest 关键交付物必须存在（扩展名按 WebP 转换结果）。
  const required = [
    'backgrounds/yard_portrait.webp', 'backgrounds/yard_landscape.webp',
    'backgrounds/yard_portrait_empty.webp', 'backgrounds/yard_landscape_empty.webp',
    'backgrounds/indoor_portrait.webp', 'backgrounds/indoor_landscape.webp',
    'backgrounds/indoor_portrait_empty.webp', 'backgrounds/indoor_landscape_empty.webp',
    'backgrounds/overlay_day.webp', 'backgrounds/overlay_dusk.webp',
    'backgrounds/overlay_night.webp', 'backgrounds/overlay_rain.webp',
    'character/caizong_front.webp', 'character/caizong_shadow.webp',
    'character/caizong_idle.webp', 'character/caizong_eat.webp', 'character/caizong_read.webp',
    'character/caizong_write.webp', 'character/caizong_wash.webp', 'character/caizong_water_plant.webp',
    'character/caizong_groom.webp', 'character/caizong_collect_clover.webp', 'character/caizong_pack.webp',
    'character/caizong_pond.webp', 'character/caizong_sleep.webp', 'character/caizong_wait_stove.webp',
    'character/caizong_walk_front.webp', 'character/caizong_walk_side.webp', 'character/caizong_walk_back.webp',
    'character/caizong_walk_out.webp', 'character/caizong_return.webp',
    'friends/friend_bee.webp', 'friends/friend_bird.webp', 'friends/friend_butterfly.webp',
    'friends/friend_crab.webp', 'friends/friend_frog.webp', 'friends/friend_mouse.webp',
    'friends/friend_snail.webp', 'friends/friend_turtle.webp',
    'friends/friend_bee_idle.webp', 'friends/friend_bird_idle.webp', 'friends/friend_butterfly_idle.webp',
    'friends/friend_crab_idle.webp', 'friends/friend_frog_idle.webp', 'friends/friend_mouse_idle.webp',
    'friends/friend_snail_idle.webp', 'friends/friend_turtle_idle.webp',
    'friends/friend_gift_envelope.webp',
    'props/prop_stone_house.webp', 'props/prop_round_table.webp', 'props/prop_bamboo_cluster.webp',
    'props/prop_banana_leaf_left.webp', 'props/prop_banana_leaf_right.webp', 'props/prop_path_stones.webp',
    'props/prop_bamboo_chair.webp', 'props/prop_bookshelf_scrolls.webp', 'props/prop_pillow.webp',
    'props/prop_candle_stand.webp',
    'ui/topbar_clover_bar.webp', 'ui/menu_activity_normal.webp', 'ui/btn_confirm_normal.webp',
    'ui/small_coin.webp', 'ui/small_fragment.webp', 'ui/small_envelope.webp',
    'ui/topbar_btn_menu.webp', 'ui/topbar_btn_album.webp', 'ui/topbar_icon_tv.webp',
    'ui/topbar_icon_checkin.webp', 'ui/topbar_btn_settings.webp',
    'ui/menu_activity_pressed.webp', 'ui/menu_activity_disabled.webp',
    'ui/menu_gacha_normal.webp', 'ui/menu_gacha_pressed.webp', 'ui/menu_gacha_disabled.webp',
    'ui/menu_shop_normal.webp', 'ui/menu_shop_pressed.webp', 'ui/menu_shop_disabled.webp',
    'ui/menu_home_normal.webp', 'ui/menu_home_pressed.webp', 'ui/menu_home_disabled.webp',
    'ui/menu_diary_normal.webp', 'ui/menu_diary_pressed.webp', 'ui/menu_diary_disabled.webp',
  ];
  for (const rel of required) {
    if (!existsSync(join(OUT, rel))) missing.push(rel);
  }

  if (missing.length) {
    console.error('缺失文件：');
    for (const m of missing) console.error('  -', m);
    process.exit(1);
  }
  console.log(`caizong-v1 assets staged: ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
