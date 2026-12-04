import type { CardDef, Poi, Rarity } from '@/types';

export interface ShareTemplate {
  canvas: { width: number; height: number; background: string };
  margin: number;
  card: { x: number; y: number; width: number; height: number; radius: number; borderColor: string };
  rarityBadge: { x: number; y: number; width: number; height: number; radius: number; fontSize: number; fontWeight: number };
  rarityColors: Record<Rarity, { bg: string; fg: string }>;
  cardName: { y: number; fontSize: number; fontWeight: number; color: string; maxWidth: number };
  poiLine: { y: number; fontSize: number; fontWeight: number; color: string; maxWidth: number };
  dateLine: { y: number; fontSize: number; fontWeight: number; color: string; align: 'right'; maxWidth: number };
  watermark: { y: number; fontSize: number; fontWeight: number; color: string; letterSpacing: number; text: string; align: 'center' };
}

const FALLBACK_TEMPLATE: ShareTemplate = {
  canvas: { width: 720, height: 960, background: '#F6F6F7' },
  margin: 48,
  card: { x: 72, y: 120, width: 576, height: 768, radius: 24, borderColor: '#E4E4E7' },
  rarityBadge: { x: 96, y: 144, width: 88, height: 34, radius: 17, fontSize: 20, fontWeight: 700 },
  rarityColors: {
    N: { bg: '#EFEFF1', fg: '#1C1C1E' },
    R: { bg: '#EFEFF1', fg: '#1C1C1E' },
    SR: { bg: '#0E7C74', fg: '#FFFFFF' },
    SSR: { bg: '#C9A227', fg: '#0A0A0B' },
    UR: { bg: '#7C5CBF', fg: '#FFFFFF' },
  },
  cardName: { y: 92, fontSize: 34, fontWeight: 800, color: '#0A0A0B', maxWidth: 576 },
  poiLine: { y: 916, fontSize: 22, fontWeight: 600, color: '#1C1C1E', maxWidth: 400 },
  dateLine: { y: 916, fontSize: 20, fontWeight: 500, color: '#6B6B70', align: 'right', maxWidth: 200 },
  watermark: { y: 948, fontSize: 18, fontWeight: 600, color: '#B9B9BE', letterSpacing: 2, text: 'FZ Poket! · 走到榕城处', align: 'center' },
};

let templateCache: ShareTemplate | null = null;

async function loadTemplate(): Promise<ShareTemplate> {
  if (templateCache) return templateCache;
  try {
    const response = await fetch('/share-templates/default.json');
    if (!response.ok) throw new Error(`template HTTP ${response.status}`);
    const parsed = (await response.json()) as ShareTemplate;
    templateCache = parsed;
    return parsed;
  } catch {
    return FALLBACK_TEMPLATE;
  }
}

function resolveColor(value: string, fallback: string): string {
  if (!value.startsWith('var(')) return value;
  const name = value.slice(4, -1).trim();
  const css = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return css || fallback;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: { fontSize: number; fontWeight: number; color: string; align?: CanvasTextAlign; letterSpacing?: number },
): void {
  ctx.save();
  ctx.fillStyle = opts.color;
  ctx.font = `${opts.fontWeight} ${opts.fontSize}px 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif`;
  ctx.textAlign = opts.align ?? 'left';
  ctx.textBaseline = 'alphabetic';
  if ('letterSpacing' in ctx) {
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${opts.letterSpacing ?? 0}px`;
  }
  ctx.fillText(text, x, y);
  ctx.restore();
}

async function drawCardArt(ctx: CanvasRenderingContext2D, card: CardDef, tpl: ShareTemplate): Promise<void> {
  const { card: layout } = tpl;
  const image = new Image();
  image.decoding = 'async';
  image.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(`card art load failed: ${card.artUrl}`));
    image.src = card.artUrl;
  });
  ctx.save();
  roundedRect(ctx, layout.x, layout.y, layout.width, layout.height, layout.radius);
  ctx.clip();
  ctx.drawImage(image, layout.x, layout.y, layout.width, layout.height);
  ctx.restore();
}

/**
 * 合成 720×960 分享海报：卡图 + 卡名 + 稀有度徽标 + 点位名 + 日期 + 水印。
 * 隐私红线：仅绘制点位名（POI name），不含经纬度 / 设备信息。
 */
export async function generatePoster(card: CardDef, poi: Poi, date: string): Promise<string> {
  const tpl = await loadTemplate();
  const canvas = document.createElement('canvas');
  canvas.width = tpl.canvas.width;
  canvas.height = tpl.canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable');

  ctx.fillStyle = resolveColor(tpl.canvas.background, FALLBACK_TEMPLATE.canvas.background);
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  drawText(ctx, card.name, tpl.canvas.width / 2, tpl.cardName.y, {
    fontSize: tpl.cardName.fontSize,
    fontWeight: tpl.cardName.fontWeight,
    color: resolveColor(tpl.cardName.color, FALLBACK_TEMPLATE.cardName.color),
    align: 'center',
  });

  await drawCardArt(ctx, card, tpl);

  const colors = tpl.rarityColors[card.rarity] ?? tpl.rarityColors.N;
  const badge = tpl.rarityBadge;
  ctx.save();
  ctx.fillStyle = resolveColor(colors.bg, FALLBACK_TEMPLATE.rarityColors.N.bg);
  roundedRect(ctx, badge.x, badge.y, badge.width, badge.height, badge.radius);
  ctx.fill();
  ctx.restore();
  drawText(ctx, card.rarity, badge.x + badge.width / 2, badge.y + badge.height / 2 + badge.fontSize / 3, {
    fontSize: badge.fontSize,
    fontWeight: badge.fontWeight,
    color: resolveColor(colors.fg, FALLBACK_TEMPLATE.rarityColors.N.fg),
    align: 'center',
  });

  drawText(ctx, poi.name, tpl.margin, tpl.poiLine.y, {
    fontSize: tpl.poiLine.fontSize,
    fontWeight: tpl.poiLine.fontWeight,
    color: resolveColor(tpl.poiLine.color, FALLBACK_TEMPLATE.poiLine.color),
  });
  drawText(ctx, date, tpl.canvas.width - tpl.margin, tpl.dateLine.y, {
    fontSize: tpl.dateLine.fontSize,
    fontWeight: tpl.dateLine.fontWeight,
    color: resolveColor(tpl.dateLine.color, FALLBACK_TEMPLATE.dateLine.color),
    align: 'right',
  });

  const watermark = tpl.watermark;
  drawText(ctx, watermark.text, tpl.canvas.width / 2, watermark.y, {
    fontSize: watermark.fontSize,
    fontWeight: watermark.fontWeight,
    color: resolveColor(watermark.color, FALLBACK_TEMPLATE.watermark.color),
    align: 'center',
    letterSpacing: watermark.letterSpacing,
  });

  return canvas.toDataURL('image/png');
}

export function downloadPoster(dataUrl: string, filename = 'fz-poket-poster.png'): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function copyShareText(card: CardDef, poi: Poi, date: string): Promise<boolean> {
  const text = `我在 FZ Poket! 走到了「${poi.name}」，开出了「${card.name}」（${card.rarity}）——${date}，一起走到榕城处！`;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Clipboard API 需要安全上下文或授权；降级由调用方提示手动复制。
  }
  return false;
}

export function formatPosterDate(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return typeof value === 'string' ? value : date.toISOString();
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
}
