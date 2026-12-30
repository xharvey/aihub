// 霓虹调酒师：Feed 与详情页共享状态、配料表、流体制酒绘制和评酒逻辑。
export const INGREDIENTS = [
  { id: 'cyan',   name: '蓝柑基酒', short: '蓝柑', color: '#00e5ff', glow: '#7ef9ff', dark: '#007b99', flavor: '清冽柑橘' },
  { id: 'rose',   name: '玫瑰石榴', short: '玫瑰', color: '#ff2e93', glow: '#ff8cc8', dark: '#991053', flavor: '微甜花果' },
  { id: 'amber',  name: '琥珀姜汽', short: '琥珀', color: '#ffb800', glow: '#ffe17d', dark: '#9e6900', flavor: '辛香气泡' },
  { id: 'mint',   name: '翡翠薄荷', short: '薄荷', color: '#00f59b', glow: '#8affcf', dark: '#008c57', flavor: '清凉薄荷' },
  { id: 'violet', name: '紫罗兰雾', short: '紫雾', color: '#a855f7', glow: '#d8b4fe', dark: '#5b21b6', flavor: '梦幻微醺' },
  { id: 'ice',    name: '晶透碎冰', short: '碎冰', color: '#bae6fd', glow: '#f0f9ff', dark: '#38bdf8', flavor: '冰镇爽口' },
];

export const FEED_INGREDIENTS = INGREDIENTS.slice(0, 3);

export const INGREDIENT_MAP = Object.fromEntries(INGREDIENTS.map((item) => [item.id, item]));

export const MAX_LAYERS = 3;
export const MAX_MISTAKES = 3;

export const game = {
  // 共享酒杯状态：Feed 里倒的酒直接无缝带入详情页继续摇匀与装饰
  layers: [], // [{ id, ratio: 0.15..1 }]
  shaken: 0,  // 0..1
  garnished: false,
  pourAnim: null, // { id, t, dur }
  // 营业状态（Feed 预览得分 + 详情页正式营业额共用）
  revenue: 0,
  bestRevenue: 0,
  feedCups: 0,
  lastDrinkName: '',
  lastFeedback: '',
  // 详情页 5 位客人班次进度
  shiftStarted: false,
  shiftOver: false,
  guestIndex: 0,
  mistakes: 0,
  servedCount: 0,
  unlocked: new Set(),
  bubbles: [],
  particles: [],
  wavePhase: 0,
};

export function resetCup() {
  game.layers.length = 0;
  game.shaken = 0;
  game.garnished = false;
  game.pourAnim = null;
}

export function resetShift() {
  resetCup();
  game.revenue = 0;
  game.shiftStarted = true;
  game.shiftOver = false;
  game.guestIndex = 0;
  game.mistakes = 0;
  game.servedCount = 0;
  game.lastDrinkName = '';
  game.lastFeedback = '';
}

export function addLayer(id, ratio = 1) {
  if (!INGREDIENT_MAP[id]) return false;
  if (game.layers.length >= MAX_LAYERS) return false;
  game.layers.push({ id, ratio: Math.max(0.45, Math.min(1, ratio)) });
  game.pourAnim = { id, t: 0, dur: 0.34 };
  for (let i = 0; i < 8; i++) {
    game.bubbles.push({
      x: (Math.random() - 0.5) * 140,
      y: Math.random() * 40,
      r: 3 + Math.random() * 6,
      vy: 42 + Math.random() * 55,
      color: INGREDIENT_MAP[id].glow,
      life: 1,
    });
  }
  if (game.bubbles.length > 36) game.bubbles.splice(0, game.bubbles.length - 36);
  return true;
}

export function spawnBurst(x, y, color, count = 14) {
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const spd = 80 + Math.random() * 190;
    game.particles.push({
      x, y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 40,
      r: 4 + Math.random() * 6,
      color,
      t: 0,
      dur: 0.55 + Math.random() * 0.3,
    });
  }
  if (game.particles.length > 60) game.particles.splice(0, game.particles.length - 60);
}

export function updateFluid(dt) {
  game.wavePhase += dt * 3.4;
  if (game.pourAnim) {
    game.pourAnim.t += dt;
    if (game.pourAnim.t >= game.pourAnim.dur) game.pourAnim = null;
  }
  for (let i = game.bubbles.length - 1; i >= 0; i--) {
    const b = game.bubbles[i];
    b.y += b.vy * dt;
    b.x += Math.sin(game.wavePhase + i) * 12 * dt;
    b.life -= dt * 0.55;
    if (b.life <= 0) game.bubbles.splice(i, 1);
  }
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 320 * dt;
    if (p.t >= p.dur) game.particles.splice(i, 1);
  }
}

export function nameFeedCocktail(layers) {
  const ids = layers.map((l) => l.id).join('-');
  const map = {
    'rose-amber-cyan': { name: '赛博日出', bonus: 68, desc: '霓虹招牌三色分层！' },
    'cyan-rose-amber': { name: '霓虹落日', bonus: 62, desc: '酸甜微醺渐变光晕！' },
    'amber-rose-cyan': { name: '电音微醺', bonus: 60, desc: '姜香碰撞蓝柑气泡！' },
    'cyan-cyan-cyan': { name: '深海蓝洞', bonus: 42, desc: '极致冰蓝纯饮！' },
    'rose-rose-rose': { name: '红粉佳人', bonus: 42, desc: '馥郁玫瑰花露！' },
    'amber-amber-amber': { name: '黄金风暴', bonus: 42, desc: '双倍烈焰姜汁！' },
  };
  if (map[ids]) return map[ids];
  const uniq = new Set(layers.map((l) => l.id)).size;
  if (uniq === 3) return { name: '午夜三重奏', bonus: 58, desc: '三层色彩和谐过渡！' };
  return { name: '微醺实验特调', bonus: 48, desc: '层次鲜明，进详情摇匀更佳！' };
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// 绘制赛博霓虹酒吧背景（无逐帧 createLinearGradient，兼容 Krypton）
export function drawNeonBarBackground(ctx, cw, ch, phase = 0) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bands = ['#090616', '#110a26', '#191038', '#1f1342', '#130d29'];
  const step = Math.ceil(ch / bands.length);
  for (let i = 0; i < bands.length; i++) {
    ctx.fillStyle = bands[i];
    ctx.fillRect(0, i * step, cw, step + 1);
  }
  // 霓虹虚化光斑
  const glows = [
    { x: 0.18, y: 0.24, r: 0.26, color: 'rgba(255, 46, 147, 0.11)' },
    { x: 0.82, y: 0.30, r: 0.24, color: 'rgba(0, 229, 255, 0.10)' },
    { x: 0.50, y: 0.58, r: 0.30, color: 'rgba(168, 85, 247, 0.09)' },
    { x: 0.25, y: 0.78, r: 0.22, color: 'rgba(255, 184, 0, 0.08)' },
  ];
  const base = Math.min(cw, ch);
  for (let i = 0; i < glows.length; i++) {
    const g = glows[i];
    const pulse = 1 + Math.sin(phase * 0.7 + i * 1.4) * 0.06;
    ctx.fillStyle = g.color;
    ctx.beginPath();
    ctx.arc(cw * g.x, ch * g.y, base * g.r * pulse, 0, Math.PI * 2);
    ctx.fill();
  }
  // 远景吧台水平霓虹灯带
  const barY = Math.floor(ch * 0.68);
  ctx.fillStyle = 'rgba(0, 229, 255, 0.16)';
  ctx.fillRect(0, barY, cw, 3);
  ctx.fillStyle = 'rgba(255, 46, 147, 0.12)';
  ctx.fillRect(0, barY + 8, cw, 2);
}

// 绘制晶莹霓虹鸡尾酒杯（支持倾斜摇晃、三层彩色流体、液面波纹、气泡与青柠切片）
export function drawCocktailGlass(ctx, cx, cy, scale = 1, tilt = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);

  const topW = 196;
  const botW = 136;
  const h = 236;
  const topY = -h * 0.52;
  const botY = h * 0.48;

  // 桌面光晕底座
  ctx.fillStyle = 'rgba(0, 229, 255, 0.14)';
  ctx.beginPath();
  ctx.ellipse(0, botY + 14, 98, 20, 0, 0, Math.PI * 2);
  ctx.fill();

  // 倾倒液柱动画
  if (game.pourAnim) {
    const ing = INGREDIENT_MAP[game.pourAnim.id];
    const p = game.pourAnim.t / game.pourAnim.dur;
    const alpha = Math.sin(Math.min(1, p) * Math.PI);
    ctx.fillStyle = ing.color;
    ctx.globalAlpha = 0.85 * alpha;
    ctx.fillRect(-10, topY - 115, 20, 140 + (1 - game.layers.length / MAX_LAYERS) * 120);
    ctx.fillStyle = ing.glow;
    ctx.fillRect(-4, topY - 115, 8, 140 + (1 - game.layers.length / MAX_LAYERS) * 120);
    ctx.globalAlpha = 1;
  }

  // 精确梯形内壁插值函数（不使用 ctx.clip，完全兼容移动端 Canvas 2D 宿主）
  const innerHalfW = (y) => {
    const t = Math.max(0, Math.min(1, (botY - y) / h));
    return (botW / 2 - 8) + ((topW / 2 - 8) - (botW / 2 - 8)) * t;
  };

  // 杯内微弱玻璃背光
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.beginPath();
  ctx.moveTo(-innerHalfW(topY + 6), topY + 6);
  ctx.lineTo(innerHalfW(topY + 6), topY + 6);
  ctx.lineTo(innerHalfW(botY - 8), botY - 8);
  ctx.lineTo(-innerHalfW(botY - 8), botY - 8);
  ctx.closePath();
  ctx.fill();

  const usableH = h - 28;
  const layerUnit = usableH / MAX_LAYERS;
  let curBottom = botY - 8;

  for (let i = 0; i < game.layers.length; i++) {
    const layer = game.layers[i];
    const ing = INGREDIENT_MAP[layer.id];
    const lh = layerUnit * (0.72 + layer.ratio * 0.28);
    const curTop = Math.max(topY + 14, curBottom - lh);
    const hwBot = innerHalfW(curBottom);
    const hwTop = innerHalfW(curTop);

    // 主体液层（按梯形内壁精确贴合）
    ctx.fillStyle = ing.color;
    ctx.globalAlpha = game.shaken > 0.3 ? 0.82 : 0.92;
    ctx.beginPath();
    ctx.moveTo(-hwBot, curBottom);
    ctx.lineTo(hwBot, curBottom);
    ctx.lineTo(hwTop, curTop);
    const steps = 10;
    for (let s = 1; s < steps; s++) {
      const frac = s / steps;
      const x = hwTop - frac * hwTop * 2;
      const wave = Math.sin(x * 0.045 + game.wavePhase + i * 1.3) * (i === game.layers.length - 1 ? 5.0 : 2.2);
      ctx.lineTo(x, curTop + wave);
    }
    ctx.lineTo(-hwTop, curTop);
    ctx.closePath();
    ctx.fill();

    // 摇匀后叠加梦幻融合光晕层
    if (game.shaken > 0.15) {
      ctx.fillStyle = ing.glow;
      ctx.globalAlpha = 0.24 * game.shaken;
      ctx.beginPath();
      ctx.moveTo(-hwBot, curBottom);
      ctx.lineTo(hwBot, curBottom);
      ctx.lineTo(hwTop, curTop);
      ctx.lineTo(-hwTop, curTop);
      ctx.closePath();
      ctx.fill();
    }

    // 液面高光边
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = ing.glow;
    ctx.fillRect(-hwTop + 2, curTop - 2, hwTop * 2 - 4, 4);
    ctx.globalAlpha = 1;

    curBottom = curTop;
  }

  // 上升气泡（约束在梯形内壁宽度内）
  const liquidTop = curBottom;
  if (game.layers.length > 0) {
    for (let i = 0; i < game.bubbles.length; i++) {
      const b = game.bubbles[i];
      const by = botY - 14 - b.y;
      if (by < liquidTop + 8) continue;
      const maxX = Math.max(8, innerHalfW(by) - b.r - 4);
      const bx = Math.max(-maxX, Math.min(maxX, b.x));
      ctx.globalAlpha = Math.max(0, Math.min(0.85, b.life));
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(bx, by, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 漂浮冰块点缀
    if (game.layers.some((l) => l.id === 'ice')) {
      ctx.fillStyle = 'rgba(240, 249, 255, 0.55)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2;
      for (let k = -1; k <= 1; k += 2) {
        ctx.save();
        ctx.translate(k * 26, liquidTop + 26 + Math.sin(game.wavePhase + k) * 3);
        ctx.rotate(k * 0.22);
        roundRect(ctx, -15, -15, 30, 30, 6);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 玻璃杯轮廓与高光反光
  ctx.strokeStyle = 'rgba(220, 245, 255, 0.85)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-topW / 2, topY);
  ctx.lineTo(-botW / 2, botY);
  ctx.lineTo(botW / 2, botY);
  ctx.lineTo(topW / 2, topY);
  ctx.stroke();

  // 杯口椭圆反光
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, topY, topW / 2, 11, 0, 0, Math.PI * 2);
  ctx.stroke();

  // 左侧竖向镜面反光条
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.moveTo(-topW / 2 + 16, topY + 20);
  ctx.lineTo(-topW / 2 + 30, topY + 20);
  ctx.lineTo(-botW / 2 + 24, botY - 22);
  ctx.lineTo(-botW / 2 + 14, botY - 22);
  ctx.closePath();
  ctx.fill();

  // 青柠切片装饰（详情页滑动切柠檬后挂杯口）
  if (game.garnished) {
    ctx.save();
    ctx.translate(topW / 2 - 4, topY + 4);
    ctx.rotate(0.35);
    ctx.fillStyle = '#84cc16';
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ecfccb';
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#bef264';
    for (let s = 0; s < 6; s++) {
      const a0 = (s * Math.PI) / 3 + 0.12;
      const a1 = a0 + Math.PI / 3 - 0.24;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 23, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
}

export function drawParticles(ctx) {
  for (let i = 0; i < game.particles.length; i++) {
    const p = game.particles[i];
    const alpha = Math.max(0, 1 - p.t / p.dur);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
