// FZ Poket 补完 — 在 Figma 桌面端本地运行，不消耗 MCP 配额。
// 作用：修正 B/C 的视觉问题 + 建立 A/B/C 的 Prototype 连线。
// 幂等：重复运行不会产生重复节点。

const SOLID = (hex, op) => {
  const h = hex.replace('#', '');
  return {
    type: 'SOLID',
    color: {
      r: parseInt(h.slice(0, 2), 16) / 255,
      g: parseInt(h.slice(2, 4), 16) / 255,
      b: parseInt(h.slice(4, 6), 16) / 255,
    },
    opacity: op === undefined ? 1 : op,
  };
};
const K = '#0A0A0B';

async function main() {
  const page = figma.currentPage;
  const all = page.children;
  const findByPrefix = (p) => all.find((n) => n.name && n.name.startsWith(p));

  const A1 = findByPrefix('A1 开包');
  const A2 = findByPrefix('A2 开包');
  const B = findByPrefix('B 地图');
  const C = findByPrefix('C 路线');
  if (!A1 || !A2 || !B || !C) {
    figma.closePlugin('未找到 A1/A2/B/C 四个画板，请确认当前页面是 01 Screens。');
    return;
  }
  const log = [];

  /* ---------------- B 修复 ---------------- */
  const fence = B.findOne((n) => n.name === 'fence-150m');
  if (fence && fence.type === 'ELLIPSE') {
    fence.fills = [SOLID(K, 0.045)];
    fence.strokes = [SOLID(K, 0.30)];
    fence.strokeWeight = 1.2;
    fence.dashPattern = [6, 6];
    log.push('B 围栏改为浅灰虚线圈');
  }
  const scrim = B.findOne((n) => n.name === 'map-top-scrim');
  if (scrim) scrim.opacity = 0.42;
  const fade = B.findOne((n) => n.name === 'map-fade');
  if (fade) fade.opacity = 0.14;

  if (!B.findOne((n) => n.name === 'status-time')) {
    const t = figma.createText();
    t.name = 'status-time';
    t.fontName = { family: 'Inter', style: 'Semi Bold' };
    t.fontSize = 15;
    t.characters = '9:41';
    t.fills = [SOLID(K)];
    t.x = 24; t.y = 12;
    B.insertChild(0, t);
    log.push('B 补状态栏时间');
  }

  const sheet = B.findOne((n) => n.name === 'sheet-route');
  if (sheet) {
    const nowT = sheet.findOne((n) => n.name === 'time-now');
    if (nowT) { nowT.resize(80, 40); nowT.x = 20; }
    for (let i = 0; i < 3; i++) {
      const t = sheet.findOne((n) => n.name === 'time-' + i);
      if (t) { t.resize(80, 40); t.x = 108 + i * 88; }
    }
    log.push('B 时间胶囊重排 4×80');
  }

  /* ---------------- C 修复 ---------------- */
  const c3 = C.findOne((n) => n.name === 'route-3');
  if (c3) {
    c3.resize(353, 140);
    const lv = c3.findOne((n) => n.name === 'route-3-leave'); if (lv) lv.y = 84;
    const pr = c3.findOne((n) => n.name === 'route-3-price'); if (pr) pr.y = 106;
    const pl = c3.findOne((n) => n.name === 'route-3-price-label'); if (pl) pl.y = 110;
    log.push('C 第三张卡改为 140 高');
  }
  ['route-1', 'route-2', 'route-3'].forEach((cn) => {
    const card = C.findOne((n) => n.name === cn);
    if (!card) return;
    const badges = card.children.filter((ch) => ch.name && ch.name.startsWith('badge-'));
    const n = badges.length;
    badges.forEach((b, i) => { b.x = 353 - 64 - (n - 1 - i) * 52; });
  });
  const fast = C.findOne((n) => n.name === 'route-2-fast');
  if (fast) { fast.x = 353 - 78; fast.y = 104; }
  log.push('C 徽章顺序与最快徽章位置修正');

  // 选择圆点（缺则补）
  ['route-1', 'route-2', 'route-3'].forEach((cn, idx) => {
    const card = C.findOne((n) => n.name === cn);
    if (!card) return;
    const sel = idx === 1;
    if (!card.findOne((n) => n.name === 'select-radio')) {
      const ring = figma.createEllipse();
      ring.name = 'select-radio';
      ring.resize(22, 22);
      ring.x = 353 - 44; ring.y = 58;
      ring.fills = sel ? [SOLID(K)] : [SOLID('#FFFFFF')];
      ring.strokes = sel ? [] : [SOLID('#B9B9BE')];
      ring.strokeWeight = 1.4;
      card.appendChild(ring);
      if (sel) {
        const dot = figma.createEllipse();
        dot.name = 'select-dot';
        dot.resize(8, 8);
        dot.x = 353 - 44 + 7; dot.y = 58 + 7;
        dot.fills = [SOLID('#FFFFFF')];
        card.appendChild(dot);
      }
    }
  });

  /* ---------------- Prototype 连线 ---------------- */
  const nav = (destId) => [{
    trigger: { type: 'ON_CLICK' },
    actions: [{
      type: 'NODE',
      destinationId: destId,
      navigation: 'NAVIGATE',
      transition: { type: 'DISSOLVE', duration: 0.3, easing: { type: 'EASE_OUT' } },
      preserveScrollPosition: false,
    }],
  }];

  const go = B.findOne((n) => n.name === 'btn-go');
  if (go) go.reactions = nav(C.id);
  const start = C.findOne((n) => n.name === 'btn-start');
  if (start) start.reactions = nav(A1.id);
  const open = A1.findOne((n) => n.name === 'btn-open');
  if (open) open.reactions = nav(A2.id);

  const stage = A1.findOne((n) => n.name && n.name.startsWith('3D 卡包'));
  if (stage) {
    stage.reactions = [{
      trigger: { type: 'ON_DRAG' },
      actions: [{
        type: 'NODE',
        destinationId: A2.id,
        navigation: 'NAVIGATE',
        transition: { type: 'SMART_ANIMATE', duration: 0.4, easing: { type: 'EASE_OUT' } },
        preserveScrollPosition: false,
      }],
    }];
  }
  const backC = C.findOne((n) => n.name === 'nav-back');
  if (backC) backC.reactions = nav(B.id);
  const backA2 = A2.findOne((n) => n.name === 'nav-back');
  if (backA2) backA2.reactions = nav(A1.id);
  const backA1 = A1.findOne((n) => n.name === 'nav-back');
  if (backA1) backA1.reactions = nav(B.id);

  page.flowStartingPoints = [{ nodeId: B.id, name: '主流程：地图 → 路线 → 开包' }];
  log.push('Prototype 连线 + 流程起点');

  figma.closePlugin('完成：' + log.join(' / '));
}

main().catch((e) => figma.closePlugin('出错：' + e.message));
