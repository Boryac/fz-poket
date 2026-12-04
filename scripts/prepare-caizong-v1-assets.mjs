// 把「FZ Poket 菜总素材包 v1」复制进 caizong/public/assets/caizong-v1，并按 拼图裁剪坐标.json
// 严格裁剪 UI 表。不生成、不联网、不占位；缺文件直接报错退出。
// 幂等：输出只依赖源文件内容。运行：npm run assets:caizong-v1
import { copyFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'FZ Poket 菜总素材包 v1', 'caizong-assets-v1');
const CROPS = join(root, 'FZ Poket 菜总素材包 v1', '拼图裁剪坐标.json');
const OUT = join(root, 'caizong', 'public', 'assets', 'caizong-v1');

const missing = [];

async function ensure(dir) {
  await mkdir(dir, { recursive: true });
}

async function copyTree(srcDir, destDir, dirFilter, fileFilter) {
  const entries = await readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = join(srcDir, entry.name);
    const destPath = join(destDir, entry.name);
    if (entry.isDirectory()) {
      if (dirFilter && !dirFilter(entry.name)) continue;
      await copyTree(srcPath, destPath, dirFilter, fileFilter);
    } else if (fileFilter && !fileFilter(entry.name)) {
      continue;
    } else if (/\.(png|webp)$/i.test(entry.name)) {
      await ensure(dirname(destPath));
      await copyFile(srcPath, destPath);
    }
  }
}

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
    const name = base;
    await ensure(outDir);
    await sharp(src)
      .extract({ left: cell.x, top: cell.y, width: cell.w, height: cell.h })
      .png()
      .toFile(join(outDir, `${name}.png`));
  }
}

async function main() {
  await ensure(OUT);

  // 1) 原样复制背景/角色/朋友/道具/收藏/封面；跳过 media-generation sidecar、frames 工作稿与 JSON 元数据。
  const skipDir = (name) => name === 'media-generation' || name === 'frames';
  const onlyImages = (name) => /\.(png|webp)$/i.test(name);
  for (const dir of ['backgrounds', 'character', 'friends', 'props', 'collect', 'cover']) {
    const srcDir = join(SRC, dir);
    if (!existsSync(srcDir)) {
      missing.push(`${dir}/ (目录缺失)`);
      continue;
    }
    await copyTree(srcDir, join(OUT, dir), skipDir, onlyImages);
  }

  // 2) UI 表严格裁剪（坐标来自 拼图裁剪坐标.json，不做任何偏移）
  const crops = JSON.parse(await readFile(CROPS, 'utf8'));
  const uiOut = join(OUT, 'ui');
  await cropSheet(crops.sheets.ui_sheet_topbar.file, crops.sheets.ui_sheet_topbar.cells, uiOut, 'topbar_');
  await cropSheet(crops.sheets.ui_sheet_menu.file, crops.sheets.ui_sheet_menu.cells, uiOut, 'menu_');
  await cropSheet(crops.sheets.ui_sheet_buttons.file, crops.sheets.ui_sheet_buttons.cells, uiOut, 'btn_');
  await cropSheet(crops.sheets.ui_sheet_small.file, crops.sheets.ui_sheet_small.cells, uiOut, 'small_');

  // 3) 自检：manifest 关键交付物必须存在
  const required = [
    'backgrounds/yard_portrait.png', 'backgrounds/yard_landscape.png',
    'backgrounds/yard_portrait_empty.png', 'backgrounds/yard_landscape_empty.png',
    'backgrounds/indoor_portrait.png', 'backgrounds/indoor_landscape.png',
    'backgrounds/indoor_portrait_empty.png', 'backgrounds/indoor_landscape_empty.png',
    'backgrounds/overlay_day.png', 'backgrounds/overlay_dusk.png',
    'backgrounds/overlay_night.png', 'backgrounds/overlay_rain.png',
    'character/caizong_idle.webp', 'character/caizong_eat.webp', 'character/caizong_read.webp',
    'character/caizong_write.webp', 'character/caizong_wash.webp', 'character/caizong_water_plant.webp',
    'character/caizong_groom.webp', 'character/caizong_collect_clover.webp', 'character/caizong_pack.webp',
    'character/caizong_pond.webp', 'character/caizong_sleep.webp', 'character/caizong_wait_stove.webp',
    'character/caizong_walk_front.webp', 'character/caizong_walk_side.webp', 'character/caizong_walk_back.webp',
    'character/caizong_walk_out.webp', 'character/caizong_return.webp',
    'character/caizong_shadow.png', 'character/caizong_front.png',
    'friends/friend_bee.png', 'friends/friend_bird.png', 'friends/friend_butterfly.png',
    'friends/friend_crab.png', 'friends/friend_frog.png', 'friends/friend_mouse.png',
    'friends/friend_snail.png', 'friends/friend_turtle.png',
    'friends/friend_bee_idle.webp', 'friends/friend_bird_idle.webp', 'friends/friend_butterfly_idle.webp',
    'friends/friend_crab_idle.webp', 'friends/friend_frog_idle.webp', 'friends/friend_mouse_idle.webp',
    'friends/friend_snail_idle.webp', 'friends/friend_turtle_idle.webp',
    'friends/friend_gift_envelope.png',
    'props/prop_stone_house.png', 'props/prop_round_table.png', 'props/prop_bamboo_cluster.png',
    'props/prop_banana_leaf_left.png', 'props/prop_banana_leaf_right.png', 'props/prop_path_stones.png',
    'props/prop_bamboo_chair.png', 'props/prop_bookshelf_scrolls.png', 'props/prop_pillow.png',
    'props/prop_candle_stand.png',
    'ui/topbar_clover_bar.png', 'ui/menu_activity_normal.png', 'ui/btn_confirm_normal.png',
    'ui/small_coin.png', 'ui/small_fragment.png', 'ui/small_envelope.png',
    'ui/topbar_btn_menu.png', 'ui/topbar_btn_album.png', 'ui/topbar_icon_tv.png',
    'ui/topbar_icon_checkin.png', 'ui/topbar_btn_settings.png',
    'ui/menu_activity_pressed.png', 'ui/menu_activity_disabled.png',
    'ui/menu_gacha_normal.png', 'ui/menu_gacha_pressed.png', 'ui/menu_gacha_disabled.png',
    'ui/menu_shop_normal.png', 'ui/menu_shop_pressed.png', 'ui/menu_shop_disabled.png',
    'ui/menu_home_normal.png', 'ui/menu_home_pressed.png', 'ui/menu_home_disabled.png',
    'ui/menu_diary_normal.png', 'ui/menu_diary_pressed.png', 'ui/menu_diary_disabled.png',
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
