// 一刀切万物：Feed 与详情页共享状态、纯数学多边形切割算法、精美食材与厨刀绘制。
// 严格遵守移动端 Canvas 2D 能力边界：零 ctx.clip()，零逐帧 createLinearGradient。

export const KNIFE_SKINS = [
  { id: 'chef',   name: '主厨银刀', blade: '#f1f5f9', edge: '#ffffff', spine: '#94a3b8', handle: '#6b3e26', bolster: '#cbd5e1', slash: '#fff7ed', glow: '#fde047' },
  { id: 'sakura', name: '樱花和风', blade: '#ffe4e6', edge: '#ffffff', spine: '#f472b6', handle: '#9d174d', bolster: '#fbcfe8', slash: '#fff1f2', glow: '#fb7185' },
  { id: 'gold',   name: '米其林金', blade: '#fef08a', edge: '#ffffff', spine: '#d97706', handle: '#292524', bolster: '#f59e0b', slash: '#fef9c3', glow: '#facc15' },
  { id: 'jade',   name: '翡翠禅刀', blade: '#d1fae5', edge: '#ffffff', spine: '#10b981', handle: '#064e3b', bolster: '#6ee7b7', slash: '#ecfdf5', glow: '#34d399' },
];

export const KNIFE_MAP = Object.fromEntries(KNIFE_SKINS.map((k) => [k.id, k]));

export const FEED_STAGES = [
  { id: 'watermelon', name: '冰镇大西瓜', shape: 'watermelon', target: 50, radius: 132, spinSpeed: 0, juiceColor: '#ff4d6d', sparkColor: '#ffe6ea' },
  { id: 'cake',       name: '草莓千层蛋糕', shape: 'cake',       target: 50, radius: 130, spinSpeed: 0, juiceColor: '#ff85a1', sparkColor: '#fff3d6' },
  { id: 'sushi',      name: '三文鱼厚寿司', shape: 'sushi',      target: 50, radius: 126, spinSpeed: 0, juiceColor: '#fb923c', sparkColor: '#fff7ed' },
  { id: 'pizza',      name: '意式芝士披萨', shape: 'pizza',      target: 62, radius: 134, spinSpeed: 0, juiceColor: '#facc15', sparkColor: '#fef9c3' },
  { id: 'crystal',    name: '紫晶几何宝石', shape: 'crystal',    target: 33, radius: 132, spinSpeed: 0, juiceColor: '#c084fc', sparkColor: '#f3e8ff' },
];

export const game = {
  // 跨场景共享成绩与收藏
  score: 0,
  bestScore: 0,
  bestErrorPct: 99.9,
  unlockedKnives: new Set(['chef']),
  equippedKnife: 'chef',
  feedCuts: 0,
  feedIndex: 0,
  lastFeedFeedback: '',

  // 详情页 10 关道场状态
  detailStarted: false,
  detailOver: false,
  stageIndex: 0,
  detailScore: 0,
  cuts: [], // [{ stageId, name, target, matchedPct, errorPct, score, hitObstacle }]

  // 通用粒子与刀光效果
  particles: [],
  slashFlash: null, // { x1, y1, x2, y2, t, dur, color, glow }
};

export function resetDetailChallenge() {
  game.detailStarted = true;
  game.detailOver = false;
  game.stageIndex = 0;
  game.detailScore = 0;
  game.cuts.length = 0;
  game.slashFlash = null;
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// ============================================================
// 纯数学 2D 多边形面积与 Sutherland-Hodgman 半平面精确切割
// ============================================================

export function regularPoly(sides, rx, ry = rx, startAngle = 0) {
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = startAngle + (i * Math.PI * 2) / sides;
    pts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
  }
  return pts;
}

export function rectPoly(x, y, w, h) {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

export function roundedRectPoly(x, y, w, h, r, segs = 4) {
  const rr = Math.min(r, w / 2, h / 2);
  const corners = [
    { cx: x + w - rr, cy: y + rr, a0: -Math.PI / 2, a1: 0 },
    { cx: x + w - rr, cy: y + h - rr, a0: 0, a1: Math.PI / 2 },
    { cx: x + rr, cy: y + h - rr, a0: Math.PI / 2, a1: Math.PI },
    { cx: x + rr, cy: y + rr, a0: Math.PI, a1: Math.PI * 1.5 },
  ];
  const pts = [];
  for (const c of corners) {
    for (let i = 0; i <= segs; i++) {
      const a = c.a0 + ((c.a1 - c.a0) * i) / segs;
      pts.push({ x: c.cx + Math.cos(a) * rr, y: c.cy + Math.sin(a) * rr });
    }
  }
  return pts;
}

export function polygonArea(pts) {
  if (!pts || pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    sum += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  }
  return Math.abs(sum) * 0.5;
}

export function polygonCentroid(pts) {
  if (!pts || pts.length === 0) return { x: 0, y: 0 };
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const cross = pts[j].x * pts[i].y - pts[i].x * pts[j].y;
    area2 += cross;
    cx += (pts[j].x + pts[i].x) * cross;
    cy += (pts[j].y + pts[i].y) * cross;
  }
  if (Math.abs(area2) < 1e-5) {
    let sx = 0;
    let sy = 0;
    for (const p of pts) { sx += p.x; sy += p.y; }
    return { x: sx / pts.length, y: sy / pts.length };
  }
  return { x: cx / (3 * area2), y: cy / (3 * area2) };
}

// 半平面裁剪：保留 (P - A) · N >= 0 的一侧（sign = 1 或 -1）
export function clipHalfPlane(poly, ax, ay, nx, ny, sign = 1) {
  if (!poly || poly.length < 3) return [];
  const out = [];
  const len = poly.length;
  const dist = (p) => ((p.x - ax) * nx + (p.y - ay) * ny) * sign;
  const EPS = 1e-6;

  for (let i = 0; i < len; i++) {
    const curr = poly[i];
    const prev = poly[(i + len - 1) % len];
    const dc = dist(curr);
    const dp = dist(prev);
    const inC = dc >= -EPS;
    const inP = dp >= -EPS;

    if (inC !== inP) {
      const denom = dp - dc;
      if (Math.abs(denom) > 1e-9) {
        const t = dp / denom;
        out.push({
          x: prev.x + (curr.x - prev.x) * t,
          y: prev.y + (curr.y - prev.y) * t,
        });
      }
    }
    if (inC) out.push(curr);
  }
  return out.length >= 3 ? out : [];
}

export function splitPolygonByLine(poly, ax, ay, nx, ny) {
  return {
    pos: clipHalfPlane(poly, ax, ay, nx, ny, 1),
    neg: clipHalfPlane(poly, ax, ay, nx, ny, -1),
  };
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

// ============================================================
// 10 种美味 / 治愈系风格化物体建模（全部由凸多边形层组成）
// ============================================================

export function buildObjectModel(stage) {
  const r = stage.radius || 130;
  const shape = stage.shape || 'watermelon';
  let outer = [];
  const layers = [];
  const dots = [];

  if (shape === 'watermelon') {
    outer = regularPoly(28, r, r * 0.96, 0);
    layers.push({ poly: outer, fill: '#1b6e2d', stroke: '#114a1e', lineWidth: 4 });
    layers.push({ poly: regularPoly(28, r * 0.90, r * 0.86, 0), fill: '#4ade80' });
    layers.push({ poly: regularPoly(28, r * 0.84, r * 0.80, 0), fill: '#ecfdf5' });
    layers.push({ poly: regularPoly(28, r * 0.77, r * 0.73, 0), fill: '#ff3b5c' });
    layers.push({ poly: regularPoly(20, r * 0.50, r * 0.47, 0), fill: '#ff5e7a' });
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10 + 0.18;
      const d = r * (i % 2 === 0 ? 0.46 : 0.30);
      dots.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, rx: 5.5, ry: 9, rot: a + Math.PI / 2, color: '#2b161b' });
    }
  } else if (shape === 'cake') {
    const w = r * 1.88;
    const h = r * 1.56;
    const x0 = -w / 2;
    const y0 = -h / 2;
    outer = roundedRectPoly(x0, y0, w, h, 24, 3);
    layers.push({ poly: outer, fill: '#f6d198', stroke: '#b45309', lineWidth: 3.5 });
    // 多层千层奶油与果酱条
    const stripes = [
      { y: 0.00, h: 0.17, fill: '#ff6b8b' },
      { y: 0.17, h: 0.12, fill: '#fffbeb' },
      { y: 0.29, h: 0.13, fill: '#f4c27f' },
      { y: 0.42, h: 0.12, fill: '#fffbeb' },
      { y: 0.54, h: 0.12, fill: '#ff85a1' },
      { y: 0.66, h: 0.14, fill: '#f6d198' },
      { y: 0.80, h: 0.20, fill: '#e8ae68' },
    ];
    for (const s of stripes) {
      const inset = s.y === 0 || s.y >= 0.8 ? 8 : 5;
      layers.push({ poly: rectPoly(x0 + inset, y0 + h * s.y + 2, w - inset * 2, h * s.h - 2), fill: s.fill });
    }
    // 顶部草莓点缀
    for (let i = -2; i <= 2; i++) {
      dots.push({ x: i * 44, y: y0 + h * 0.10, rx: 11, ry: 9, rot: 0, color: '#e11d48' });
      dots.push({ x: i * 44 - 3, y: y0 + h * 0.08, rx: 3, ry: 3, rot: 0, color: '#ffe4e6' });
    }
  } else if (shape === 'crystal') {
    outer = [
      { x: 0, y: -r * 1.04 },
      { x: r * 0.68, y: -r * 0.54 },
      { x: r * 0.84, y: r * 0.18 },
      { x: r * 0.42, y: r * 0.92 },
      { x: -r * 0.42, y: r * 0.92 },
      { x: -r * 0.84, y: r * 0.18 },
      { x: -r * 0.68, y: -r * 0.54 },
    ];
    layers.push({ poly: outer, fill: '#7e22ce', stroke: '#f3e8ff', lineWidth: 3.5 });
    layers.push({ poly: outer.map((p) => ({ x: p.x * 0.78, y: p.y * 0.78 })), fill: '#a855f7' });
    layers.push({ poly: outer.map((p) => ({ x: p.x * 0.50, y: p.y * 0.50 - 8 })), fill: '#d8b4fe' });
    layers.push({
      poly: [
        { x: 0, y: -r * 0.76 },
        { x: r * 0.36, y: -r * 0.32 },
        { x: 0, y: -r * 0.12 },
        { x: -r * 0.36, y: -r * 0.32 },
      ],
      fill: '#faf5ff',
    });
    dots.push({ x: -34, y: -42, rx: 6, ry: 6, rot: 0, color: '#ffffff' });
    dots.push({ x: 32, y: 24, rx: 5, ry: 5, rot: 0, color: '#f5d0fe' });
  } else if (shape === 'sushi') {
    outer = regularPoly(24, r, r * 0.94, 0);
    layers.push({ poly: outer, fill: '#1e293b', stroke: '#0f172a', lineWidth: 4 });
    layers.push({ poly: regularPoly(24, r * 0.86, r * 0.80, 0), fill: '#f8fafc' });
    layers.push({ poly: roundedRectPoly(-r * 0.44, -r * 0.42, r * 0.88, r * 0.44, 14, 2), fill: '#fb923c' });
    layers.push({ poly: roundedRectPoly(-r * 0.46, r * 0.04, r * 0.46, r * 0.36, 12, 2), fill: '#4ade80' });
    layers.push({ poly: roundedRectPoly(r * 0.04, r * 0.04, r * 0.42, r * 0.36, 12, 2), fill: '#facc15' });
    // 三文鱼油脂纹 + 米粒点缀
    for (let i = -2; i <= 2; i++) {
      dots.push({ x: i * 18, y: -r * 0.20, rx: 3, ry: 12, rot: 0.4, color: '#ffedd5' });
    }
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + 0.3;
      dots.push({ x: Math.cos(a) * r * 0.66, y: Math.sin(a) * r * 0.62, rx: 4.5, ry: 3, rot: a, color: '#e2e8f0' });
    }
  } else if (shape === 'pizza') {
    outer = [
      { x: -r * 0.26, y: -r * 0.96 },
      { x: r * 0.56, y: -r * 0.78 },
      { x: r * 0.98, y: -r * 0.06 },
      { x: r * 0.66, y: r * 0.78 },
      { x: -r * 0.22, y: r * 0.96 },
      { x: -r * 0.92, y: r * 0.44 },
      { x: -r * 0.88, y: -r * 0.48 },
    ];
    layers.push({ poly: outer, fill: '#d97706', stroke: '#92400e', lineWidth: 4 });
    layers.push({ poly: outer.map((p) => ({ x: p.x * 0.86, y: p.y * 0.86 })), fill: '#ef4444' });
    layers.push({ poly: outer.map((p) => ({ x: p.x * 0.79, y: p.y * 0.79 })), fill: '#fde047' });
    const peps = [
      { x: -42, y: -36 }, { x: 26, y: -44 }, { x: 52, y: 12 },
      { x: -12, y: 8 }, { x: -50, y: 34 }, { x: 18, y: 52 },
    ];
    for (const p of peps) {
      dots.push({ x: p.x, y: p.y, rx: 16, ry: 16, rot: 0, color: '#dc2626' });
      dots.push({ x: p.x - 4, y: p.y - 4, rx: 4, ry: 4, rot: 0, color: '#fca5a5' });
    }
    dots.push({ x: 8, y: -12, rx: 9, ry: 5, rot: 0.6, color: '#16a34a' });
    dots.push({ x: -24, y: 42, rx: 9, ry: 5, rot: -0.5, color: '#16a34a' });
  } else if (shape === 'burger') {
    const w = r * 1.92;
    const h = r * 1.62;
    const x0 = -w / 2;
    const y0 = -h / 2;
    outer = [
      { x: x0 + w * 0.16, y: y0 },
      { x: x0 + w * 0.84, y: y0 },
      { x: x0 + w, y: y0 + h * 0.30 },
      { x: x0 + w, y: y0 + h * 0.84 },
      { x: x0 + w * 0.88, y: y0 + h },
      { x: x0 + w * 0.12, y: y0 + h },
      { x: x0, y: y0 + h * 0.84 },
      { x: x0, y: y0 + h * 0.30 },
    ];
    layers.push({ poly: outer, fill: '#e09145', stroke: '#7c2d12', lineWidth: 3.5 });
    layers.push({ poly: rectPoly(x0 + 4, y0 + h * 0.34, w - 8, h * 0.11), fill: '#4ade80' });
    layers.push({ poly: rectPoly(x0 + 4, y0 + h * 0.45, w - 8, h * 0.09), fill: '#facc15' });
    layers.push({ poly: rectPoly(x0 + 4, y0 + h * 0.54, w - 8, h * 0.16), fill: '#5c2d16' });
    layers.push({ poly: rectPoly(x0 + 4, y0 + h * 0.70, w - 8, h * 0.10), fill: '#ef4444' });
    layers.push({ poly: rectPoly(x0 + 10, y0 + h * 0.80, w - 20, h * 0.17), fill: '#d98236' });
    for (let i = -2; i <= 2; i++) {
      dots.push({ x: i * 32, y: y0 + h * 0.14 + (i % 2) * 8, rx: 6, ry: 3.5, rot: i * 0.2, color: '#fef3c7' });
    }
  } else if (shape === 'jelly') {
    outer = roundedRectPoly(-r * 0.88, -r * 0.88, r * 1.76, r * 1.76, 48, 4);
    layers.push({ poly: outer, fill: '#fb7185', stroke: '#fff1f2', lineWidth: 4 });
    layers.push({ poly: roundedRectPoly(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44, 38, 3), fill: '#fda4af' });
    layers.push({ poly: roundedRectPoly(-r * 0.48, -r * 0.52, r * 0.96, r * 0.46, 20, 2), fill: '#ffe4e6' });
    dots.push({ x: -34, y: 24, rx: 14, ry: 12, rot: 0.3, color: '#f97316' });
    dots.push({ x: 32, y: 30, rx: 12, ry: 14, rot: -0.2, color: '#fb923c' });
    dots.push({ x: -38, y: -38, rx: 8, ry: 5, rot: -0.4, color: '#ffffff' });
  } else if (shape === 'chocolate') {
    const w = r * 1.94;
    const h = r * 1.42;
    const x0 = -w / 2;
    const y0 = -h / 2;
    outer = roundedRectPoly(x0, y0, w, h, 14, 2);
    layers.push({ poly: outer, fill: '#3b1f14', stroke: '#78350f', lineWidth: 3.5 });
    const cols = 3;
    const rows = 2;
    const pad = 12;
    const cw = (w - pad * (cols + 1)) / cols;
    const ch = (h - pad * (rows + 1)) / rows;
    for (let rr = 0; rr < rows; rr++) {
      for (let cc = 0; cc < cols; cc++) {
        const bx = x0 + pad + cc * (cw + pad);
        const by = y0 + pad + rr * (ch + pad);
        layers.push({ poly: rectPoly(bx, by, cw, ch), fill: '#572d1c' });
        layers.push({ poly: rectPoly(bx + 7, by + 7, cw - 14, ch - 14), fill: '#6d3b26' });
      }
    }
    dots.push({ x: -56, y: 22, rx: 8, ry: 5, rot: 0.4, color: '#fde68a' });
    dots.push({ x: -10, y: -26, rx: 7, ry: 4.5, rot: -0.3, color: '#fde68a' });
  } else if (shape === 'tart') {
    outer = regularPoly(16, r, r, Math.PI / 16);
    layers.push({ poly: outer, fill: '#d97706', stroke: '#92400e', lineWidth: 4 });
    layers.push({ poly: regularPoly(16, r * 0.84, r * 0.84, 0), fill: '#fbbf24' });
    layers.push({ poly: regularPoly(16, r * 0.66, r * 0.66, 0), fill: '#fde047' });
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      dots.push({ x: Math.cos(a) * r * 0.44, y: Math.sin(a) * r * 0.44, rx: 11, ry: 11, rot: 0, color: i % 2 === 0 ? '#f97316' : '#ef4444' });
    }
    dots.push({ x: 0, y: 0, rx: 10, ry: 14, rot: 0.4, color: '#22c55e' });
  } else {
    // giftbox
    const s = r * 1.66;
    const x0 = -s / 2;
    const y0 = -s / 2;
    outer = roundedRectPoly(x0, y0, s, s, 20, 3);
    layers.push({ poly: outer, fill: '#e11d48', stroke: '#881337', lineWidth: 4 });
    layers.push({ poly: roundedRectPoly(x0 + 12, y0 + 12, s - 24, s - 24, 14, 2), fill: '#f43f5e' });
    // 十字金丝带
    layers.push({ poly: rectPoly(-22, y0 + 2, 44, s - 4), fill: '#facc15' });
    layers.push({ poly: rectPoly(x0 + 2, -22, s - 4, 44), fill: '#facc15' });
    layers.push({ poly: rectPoly(-10, y0 + 2, 20, s - 4), fill: '#fef08a' });
    layers.push({ poly: rectPoly(x0 + 2, -10, s - 4, 20), fill: '#fef08a' });
    dots.push({ x: -56, y: -56, rx: 8, ry: 8, rot: 0, color: '#ffe4e6' });
    dots.push({ x: 56, y: 56, rx: 8, ry: 8, rot: 0, color: '#ffe4e6' });
  }

  return {
    shape,
    outer,
    layers,
    dots,
    obstacle: stage.obstacle ? { ...stage.obstacle } : null,
    juiceColor: stage.juiceColor || '#ff4d6d',
    sparkColor: stage.sparkColor || '#fff7ed',
  };
}

// ============================================================
// 执行切割与精确面积占比计算
// ============================================================

export function calcSliceScore(errorPct, hitObstacle) {
  if (hitObstacle) {
    return { score: 0, grade: '触碰硬核！', badgeColor: '#ef4444', perfect: false };
  }
  if (errorPct <= 1.2) {
    return { score: 100, grade: '神之一刀！', badgeColor: '#facc15', perfect: true };
  }
  if (errorPct <= 2.5) {
    return { score: 94, grade: '完美神刀', badgeColor: '#34d399', perfect: true };
  }
  if (errorPct <= 5.0) {
    return { score: 85, grade: '精准手艺', badgeColor: '#38bdf8', perfect: false };
  }
  if (errorPct <= 9.0) {
    return { score: 70, grade: '相当不错', badgeColor: '#fb923c', perfect: false };
  }
  if (errorPct <= 15.0) {
    return { score: 52, grade: '略有偏差', badgeColor: '#f472b6', perfect: false };
  }
  return { score: 35, grade: '差得有点远', badgeColor: '#94a3b8', perfect: false };
}

export function sliceObjectModel(model, worldX1, worldY1, worldX2, worldY2, cx, cy, rotation, scale, targetPct) {
  // 把切割线段从画布设计坐标转换到物体局部坐标
  const cos = Math.cos(-rotation);
  const sin = Math.sin(-rotation);
  const toLocal = (wx, wy) => {
    const dx = (wx - cx) / scale;
    const dy = (wy - cy) / scale;
    return {
      x: dx * cos - dy * sin,
      y: dx * sin + dy * cos,
    };
  };

  const p1 = toLocal(worldX1, worldY1);
  const p2 = toLocal(worldX2, worldY2);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 12) return { missed: true };

  // 单位法向量（垂直于切割线，用于分离两半）
  const nx = -dy / len;
  const ny = dx / len;

  const totalArea = polygonArea(model.outer);
  if (totalArea < 1) return { missed: true };

  const outerSplit = splitPolygonByLine(model.outer, p1.x, p1.y, nx, ny);
  const areaPos = polygonArea(outerSplit.pos);
  const areaNeg = polygonArea(outerSplit.neg);
  const pctPos = (areaPos / totalArea) * 100;
  const pctNeg = (areaNeg / totalArea) * 100;

  if (pctPos < 1.5 || pctNeg < 1.5) {
    return { missed: true };
  }

  // 检测是否切中障碍硬核/炸弹钉
  let hitObstacle = false;
  if (model.obstacle) {
    const dObs = pointToSegmentDist(model.obstacle.x, model.obstacle.y, p1.x, p1.y, p2.x, p2.y);
    if (dObs < model.obstacle.r + 5) {
      hitObstacle = true;
    }
  }

  // 逐层裁剪所有子多边形
  const posLayers = [];
  const negLayers = [];
  for (const layer of model.layers) {
    const sp = splitPolygonByLine(layer.poly, p1.x, p1.y, nx, ny);
    if (sp.pos.length >= 3) posLayers.push({ ...layer, poly: sp.pos });
    if (sp.neg.length >= 3) negLayers.push({ ...layer, poly: sp.neg });
  }

  // 分配点缀（瓜籽、草莓、芝士片等）到对应半块
  const posDots = [];
  const negDots = [];
  for (const dot of model.dots) {
    const d = (dot.x - p1.x) * nx + (dot.y - p1.y) * ny;
    if (d >= 0) posDots.push(dot);
    else negDots.push(dot);
  }

  const errPos = Math.abs(pctPos - targetPct);
  const errNeg = Math.abs(pctNeg - targetPct);
  const matchedSide = errPos <= errNeg ? 'pos' : 'neg';
  const matchedPct = matchedSide === 'pos' ? pctPos : pctNeg;
  const otherPct = matchedSide === 'pos' ? pctNeg : pctPos;
  const errorPct = Math.min(errPos, errNeg);
  const rating = calcSliceScore(errorPct, hitObstacle);

  return {
    missed: false,
    hitObstacle,
    nx,
    ny,
    p1,
    p2,
    pos: {
      outer: outerSplit.pos,
      layers: posLayers,
      dots: posDots,
      pct: pctPos,
      centroid: polygonCentroid(outerSplit.pos),
      isTarget: matchedSide === 'pos',
    },
    neg: {
      outer: outerSplit.neg,
      layers: negLayers,
      dots: negDots,
      pct: pctNeg,
      centroid: polygonCentroid(outerSplit.neg),
      isTarget: matchedSide === 'neg',
    },
    matchedPct,
    otherPct,
    errorPct,
    score: rating.score,
    grade: rating.grade,
    badgeColor: rating.badgeColor,
    perfect: rating.perfect,
    obstacle: model.obstacle,
  };
}

// ============================================================
// 粒子与刀光动画
// ============================================================

export function spawnSliceParticles(x1, y1, x2, y2, juiceColor, sparkColor, count = 20) {
  for (let i = 0; i < count; i++) {
    const frac = 0.15 + Math.random() * 0.7;
    const bx = x1 + (x2 - x1) * frac;
    const by = y1 + (y2 - y1) * frac;
    const ang = Math.random() * Math.PI * 2;
    const spd = 70 + Math.random() * 220;
    const isSpark = i % 3 === 0;
    game.particles.push({
      x: bx,
      y: by,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 45,
      r: isSpark ? 3 + Math.random() * 4 : 5 + Math.random() * 6,
      color: isSpark ? sparkColor : juiceColor,
      t: 0,
      dur: 0.45 + Math.random() * 0.35,
    });
  }
  if (game.particles.length > 72) game.particles.splice(0, game.particles.length - 72);
}

export function triggerSlashFlash(x1, y1, x2, y2, skinId = game.equippedKnife) {
  const skin = KNIFE_MAP[skinId] || KNIFE_SKINS[0];
  game.slashFlash = {
    x1, y1, x2, y2,
    t: 0,
    dur: 0.36,
    color: skin.slash,
    glow: skin.glow,
  };
}

export function updateEffects(dt) {
  if (game.slashFlash) {
    game.slashFlash.t += dt;
    if (game.slashFlash.t >= game.slashFlash.dur) game.slashFlash = null;
  }
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 360 * dt;
    if (p.t >= p.dur) game.particles.splice(i, 1);
  }
}

export function checkKnifeUnlocks(store) {
  let newlyUnlocked = null;
  if (game.score >= 250 && !game.unlockedKnives.has('sakura')) {
    game.unlockedKnives.add('sakura');
    newlyUnlocked = KNIFE_MAP.sakura.name;
  }
  if (game.bestErrorPct <= 2.0 && !game.unlockedKnives.has('gold')) {
    game.unlockedKnives.add('gold');
    newlyUnlocked = KNIFE_MAP.gold.name;
  }
  if ((game.score >= 600 || game.detailOver) && !game.unlockedKnives.has('jade')) {
    game.unlockedKnives.add('jade');
    newlyUnlocked = KNIFE_MAP.jade.name;
  }
  if (newlyUnlocked && store) store.saveProgress();
  return newlyUnlocked;
}

// ============================================================
// 温暖日式木质厨坊背景、砧板、食材、厨刀绘制（零渐变 / 零 clip）
// ============================================================

export function drawStudioBackground(ctx, cw, ch, phase = 0) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 温暖奶油与胡桃木色阶色带
  const bands = ['#2a1a12', '#352116', '#422a1d', '#3a2419', '#2b1b13'];
  const step = Math.ceil(ch / bands.length);
  for (let i = 0; i < bands.length; i++) {
    ctx.fillStyle = bands[i];
    ctx.fillRect(0, i * step, cw, step + 1);
  }
  // 柔光暖阳氛围圈
  const base = Math.min(cw, ch);
  const pulse = 1 + Math.sin(phase * 0.8) * 0.04;
  ctx.fillStyle = 'rgba(255, 198, 128, 0.09)';
  ctx.beginPath();
  ctx.arc(cw * 0.50, ch * 0.44, base * 0.44 * pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 140, 82, 0.06)';
  ctx.beginPath();
  ctx.arc(cw * 0.22, ch * 0.24, base * 0.28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(250, 204, 21, 0.05)';
  ctx.beginPath();
  ctx.arc(cw * 0.80, ch * 0.72, base * 0.26, 0, Math.PI * 2);
  ctx.fill();

  // 细木纹装饰条（极淡暖光）
  ctx.fillStyle = 'rgba(255, 224, 185, 0.035)';
  for (let i = 0; i < 6; i++) {
    const y = Math.floor(((i + 0.5) / 6) * ch);
    ctx.fillRect(0, y, cw, 2);
  }
}

export function drawCuttingBoard(ctx, cx, cy, w, h) {
  const x = cx - w / 2;
  const y = cy - h / 2;

  // 柔和底部投影
  ctx.fillStyle = 'rgba(18, 9, 4, 0.44)';
  roundRect(ctx, x + 6, y + 14, w, h, 34);
  ctx.fill();

  // 砧板外层深胡桃木厚边
  ctx.fillStyle = '#8b5a36';
  roundRect(ctx, x, y + 5, w, h, 32);
  ctx.fill();

  // 砧板主面（温润蜂蜜橡木）
  ctx.fillStyle = '#d4a26a';
  roundRect(ctx, x, y, w, h - 6, 32);
  ctx.fill();

  // 木纹色条
  ctx.fillStyle = 'rgba(161, 102, 47, 0.16)';
  const plankCount = 5;
  const plankH = (h - 32) / plankCount;
  for (let i = 0; i < plankCount; i++) {
    if (i % 2 === 0) {
      roundRect(ctx, x + 14, y + 14 + i * plankH, w - 28, plankH - 3, 8);
      ctx.fill();
    }
  }

  // 导汁凹槽边框
  ctx.strokeStyle = 'rgba(122, 74, 38, 0.42)';
  ctx.lineWidth = 3;
  roundRect(ctx, x + 16, y + 16, w - 32, h - 38, 22);
  ctx.stroke();

  // 顶部提手圆孔
  ctx.fillStyle = '#3a2419';
  roundRect(ctx, cx - 34, y + 24, 68, 14, 7);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 232, 198, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawPolygonPath(ctx, pts) {
  if (!pts || pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

function drawHalfGeometry(ctx, layers, dots) {
  for (const layer of layers) {
    if (!layer.poly || layer.poly.length < 3) continue;
    drawPolygonPath(ctx, layer.poly);
    ctx.fillStyle = layer.fill;
    ctx.fill();
    if (layer.stroke) {
      ctx.strokeStyle = layer.stroke;
      ctx.lineWidth = layer.lineWidth || 3;
      ctx.stroke();
    }
  }
  for (const d of dots) {
    ctx.save();
    ctx.translate(d.x, d.y);
    if (d.rot) ctx.rotate(d.rot);
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, d.rx, d.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function drawObstaclePin(ctx, obs, time = 0) {
  if (!obs) return;
  const pulse = 1 + Math.sin(time * 6) * 0.08;
  ctx.save();
  ctx.translate(obs.x, obs.y);
  // 警示外圈
  ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
  ctx.beginPath();
  ctx.arc(0, 0, (obs.r + 7) * pulse, 0, Math.PI * 2);
  ctx.fill();
  // 深色硬核本体
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.arc(0, 0, obs.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  // 红色危险叉号
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-7, -7);
  ctx.lineTo(7, 7);
  ctx.moveTo(7, -7);
  ctx.lineTo(-7, 7);
  ctx.stroke();
  ctx.restore();
}

export function drawObjectIntact(ctx, model, cx, cy, rotation = 0, scale = 1, time = 0) {
  if (!model) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.scale(scale, scale);

  // 柔和阴影
  ctx.save();
  ctx.translate(6, 10);
  drawPolygonPath(ctx, model.outer);
  ctx.fillStyle = 'rgba(42, 22, 10, 0.28)';
  ctx.fill();
  ctx.restore();

  drawHalfGeometry(ctx, model.layers, model.dots);
  if (model.obstacle) drawObstaclePin(ctx, model.obstacle, time);
  ctx.restore();
}

export function drawObjectSplit(ctx, splitData, cx, cy, rotation = 0, scale = 1, sepProgress = 1, font = 'sans-serif') {
  if (!splitData) return;
  const ease = 1 - Math.pow(1 - Math.max(0, Math.min(1, sepProgress)), 3);
  const sep = 26 * ease;
  const tilt = 0.065 * ease;

  const drawSide = (side, dir) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.scale(scale, scale);
    ctx.translate(splitData.nx * sep * dir, splitData.ny * sep * dir);
    ctx.rotate(tilt * dir);

    // 阴影
    ctx.save();
    ctx.translate(5, 9);
    drawPolygonPath(ctx, side.outer);
    ctx.fillStyle = 'rgba(42, 22, 10, 0.26)';
    ctx.fill();
    ctx.restore();

    drawHalfGeometry(ctx, side.layers, side.dots);

    // 切面高光描边
    drawPolygonPath(ctx, side.outer);
    ctx.strokeStyle = side.isTarget ? 'rgba(254, 240, 138, 0.9)' : 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = side.isTarget ? 3.5 : 2;
    ctx.stroke();
    ctx.restore();

    // 在每块质心处绘制清晰的百分比气泡（始终水平朝上，易于阅读）
    const lx = (side.centroid.x + splitData.nx * sep * dir) * scale;
    const ly = (side.centroid.y + splitData.ny * sep * dir) * scale;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const wx = cx + lx * cos - ly * sin;
    const wy = cy + lx * sin + ly * cos;

    const label = `${side.pct.toFixed(1)}%`;
    const bw = 92;
    const bh = 38;
    ctx.fillStyle = side.isTarget ? 'rgba(24, 15, 10, 0.88)' : 'rgba(24, 15, 10, 0.72)';
    roundRect(ctx, wx - bw / 2, wy - bh / 2, bw, bh, 19);
    ctx.fill();
    ctx.strokeStyle = side.isTarget ? '#facc15' : 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = side.isTarget ? 2.5 : 1.5;
    ctx.stroke();
    ctx.fillStyle = side.isTarget ? '#fef08a' : '#f8fafc';
    ctx.font = '700 22px ' + font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, wx, wy);
  };

  drawSide(splitData.pos, 1);
  drawSide(splitData.neg, -1);

  if (splitData.obstacle) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.scale(scale, scale);
    drawObstaclePin(ctx, splitData.obstacle, 0);
    ctx.restore();
  }
}

export function drawChefKnife(ctx, x, y, angle = 0, skinId = game.equippedKnife, scale = 1) {
  const skin = KNIFE_MAP[skinId] || KNIFE_SKINS[0];
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  // 刀身投影
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.beginPath();
  ctx.moveTo(4, -56);
  ctx.lineTo(28, -56);
  ctx.lineTo(24, 48);
  ctx.quadraticCurveTo(18, 72, 4, 82);
  ctx.closePath();
  ctx.fill();

  // 刀柄（木柄/玉柄 + 金属铆钉）
  ctx.fillStyle = skin.handle;
  roundRect(ctx, -10, -124, 24, 62, 10);
  ctx.fill();
  ctx.fillStyle = skin.bolster;
  ctx.fillRect(-10, -68, 26, 12);
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.arc(2, -108, 3.5, 0, Math.PI * 2);
  ctx.arc(2, -88, 3.5, 0, Math.PI * 2);
  ctx.fill();

  // 刀刃主体（左侧为锋利刀口，右侧为刀背）
  ctx.fillStyle = skin.blade;
  ctx.beginPath();
  ctx.moveTo(-2, -56);
  ctx.lineTo(24, -56);
  ctx.lineTo(20, 46);
  ctx.quadraticCurveTo(14, 70, -2, 80);
  ctx.closePath();
  ctx.fill();

  // 刀背暗面
  ctx.fillStyle = skin.spine;
  ctx.beginPath();
  ctx.moveTo(15, -56);
  ctx.lineTo(24, -56);
  ctx.lineTo(20, 46);
  ctx.lineTo(13, 56);
  ctx.closePath();
  ctx.fill();

  // 锋利白亮刀刃边
  ctx.strokeStyle = skin.edge;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-2, -54);
  ctx.lineTo(-2, 78);
  ctx.stroke();

  ctx.restore();
}

export function drawSlashEffect(ctx) {
  const sf = game.slashFlash;
  if (!sf) return;
  const p = sf.t / sf.dur;
  const alpha = Math.max(0, 1 - p);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.globalAlpha = alpha * 0.55;
  ctx.strokeStyle = sf.glow;
  ctx.lineWidth = 18 * alpha + 4;
  ctx.beginPath();
  ctx.moveTo(sf.x1, sf.y1);
  ctx.lineTo(sf.x2, sf.y2);
  ctx.stroke();

  ctx.globalAlpha = alpha;
  ctx.strokeStyle = sf.color;
  ctx.lineWidth = 6 * alpha + 2;
  ctx.beginPath();
  ctx.moveTo(sf.x1, sf.y1);
  ctx.lineTo(sf.x2, sf.y2);
  ctx.stroke();
  ctx.restore();
}

export function drawParticles(ctx) {
  for (let i = 0; i < game.particles.length; i++) {
    const p = game.particles[i];
    const alpha = Math.max(0, 1 - p.t / p.dur);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * (0.45 + 0.55 * alpha), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
