// 星轨弹射：引力逃逸 — Feed 与详情页共享状态、轨道物理引擎、绿光窗口求解、成长图鉴与扁平简约太空渲染。
// 严格兼容 Canvas 2D 宿主边界：禁用 ctx.clip()、禁用逐帧 createLinearGradient、禁用高级混合模式。

export const GRAVITY_G = 32000000;
export const PROBE_RADIUS = 12;
export const MIN_LAUNCH_SPEED = 240;
export const MAX_LAUNCH_SPEED = 760;
export const BOOST_ACCEL = 420;
export const SHARE_CAPTION = '这波引力弹弓太丝滑｜星轨弹射';

// 三档弹射判定角度阈值（弧度）
export const PERFECT_WINDOW_RAD = 0.25; // ±14.3°：绿光窗口内完美切线
export const NORMAL_WINDOW_RAD = 0.58;  // ±33.2°：普通弹射，超出则偏早/偏晚

export const SHIP_SKINS = [
  { id: 'silver',  name: '银翼探针', cost: 0,   body: '#f1f5f9', rim: '#38bdf8', cockpit: '#22d3ee', flame: '#38bdf8', glow: 'rgba(56, 189, 248, 0.26)' },
  { id: 'emerald', name: '翡翠彗星', cost: 80,  body: '#ecfdf5', rim: '#34d399', cockpit: '#10b981', flame: '#34d399', glow: 'rgba(52, 211, 153, 0.28)' },
  { id: 'solar',   name: '日珥金箭', cost: 180, body: '#fffbeb', rim: '#f59e0b', cockpit: '#fbbf24', flame: '#fbbf24', glow: 'rgba(251, 191, 36, 0.28)' },
  { id: 'aurora',  name: '极光星梭', cost: 320, body: '#f5f3ff', rim: '#a78bfa', cockpit: '#38bdf8', flame: '#c084fc', glow: 'rgba(167, 139, 250, 0.28)' },
];

export const TRAIL_STYLES = [
  { id: 'stream',  name: '流光标准', cost: 0,   perfectColor: '#38bdf8', normalColor: '#94a3b8' },
  { id: 'sparkle', name: '星芒粒子', cost: 100, perfectColor: '#34d399', normalColor: '#a5f3fc' },
  { id: 'quantum', name: '量子光带', cost: 220, perfectColor: '#a78bfa', normalColor: '#c4b5fd' },
];

export const PLANET_CODEX = [
  { id: 'blue_rock',     name: '蓝岩母星', color: '#4f8fd6', glow: '#93c5fd', ring: false, fact: '富含硅酸盐与冰层，是探测器的理想切线起飞轨道。' },
  { id: 'gold_ring',     name: '金环气态星', color: '#d99b43', glow: '#f3cf8a', ring: true, fact: '由氢氦与冰尘环构成，强大引力能大幅弯折飞船航线。' },
  { id: 'emerald_world', name: '翡翠行星', color: '#2ea885', glow: '#86efac', ring: false, fact: '浓密甲烷云层折射出青绿色，常伴随外围碎石带。' },
  { id: 'violet_giant',  name: '紫晶巨星', color: '#8b6fd6', glow: '#c4b5fd', ring: true, fact: '超高自转速度形成绚丽大气带，引力弹弓增益极强。' },
  { id: 'crimson_pulse', name: '脉冲赤星', color: '#d65a6f', glow: '#fda4af', ring: false, fact: '双星系统中引力叠加，中缝存在高速拉格朗日通道。' },
  { id: 'singularity',   name: '奇点黑洞', color: '#e05263', glow: '#f59e6b', ring: false, fact: '吸积盘外缘时空剧烈弯曲，掠过可获极限弹弓加速。' },
];

export const ACHIEVEMENTS = [
  { id: 'first_perfect', name: '初试引力弹弓', desc: '完成首次完美切线弹射' },
  { id: 'all_stars',     name: '满星收藏家',   desc: '单关集齐全部 3 颗星星' },
  { id: 'zero_miss',     name: '零失误航手',   desc: '零失误通关任意星系' },
  { id: 'five_docks',    name: '星区开拓者',   desc: '累计成功停靠 5 次' },
];

export const game = {
  totalStardust: 0,
  bestRunScore: 0,
  clearedCount: 0,
  levelStars: {}, // { [systemId]: 1 | 2 | 3 }
  currentLevelIndex: 0,
  dockCount: 0,
  feedStreak: 0,
  perfectCount: 0,
  showPredictLine: true,
  hasCompletedFirstLaunch: false,
  activeSkin: 'silver',
  unlockedSkins: ['silver'],
  activeTrail: 'stream',
  unlockedTrails: ['stream'],
  unlockedCodex: ['blue_rock'],
  achievements: [],
  lastHighlight: null, // { points: [{x,y,grade}], planets, station, stars, score, grade, systemName }
  particles: [],
};

export function getActiveSkin() {
  return SHIP_SKINS.find((s) => s.id === game.activeSkin) || SHIP_SKINS[0];
}

export function getActiveTrail() {
  return TRAIL_STYLES.find((t) => t.id === game.activeTrail) || TRAIL_STYLES[0];
}

export function totalStarsEarned() {
  let sum = 0;
  for (const key of Object.keys(game.levelStars)) {
    const v = game.levelStars[key];
    if (Number.isFinite(v) && v > 0) sum += Math.min(3, Math.floor(v));
  }
  return sum;
}

export function recalcClearedCount() {
  let count = 0;
  for (const key of Object.keys(game.levelStars)) {
    if (game.levelStars[key] > 0) count += 1;
  }
  game.clearedCount = count;
  return count;
}

export function unlockUnique(list, id) {
  if (!id || list.includes(id)) return false;
  list.push(id);
  return true;
}

// 稀疏柔和的深空星点（严格控制在 48 颗，缓慢微弱漂移，画面干净不杂乱）
const BG_STARS = [];
(function seedStars() {
  let s = 202607;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 48; i++) {
    BG_STARS.push({
      u: rand(),
      v: rand(),
      r: 0.9 + rand() * 1.6,
      phase: rand() * Math.PI * 2,
      speed: 0.7 + rand() * 1.4,
      drift: 0.002 + rand() * 0.004,
      bright: i % 9 === 0,
    });
  }
})();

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

export function normalizeAngleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// 粒子数量严格克制（上限 38 颗），保证网页与手机端流畅不卡顿
export function spawnParticles(x, y, color, count = 10, speedMin = 50, speedMax = 165) {
  const n = Math.min(count, 16);
  for (let i = 0; i < n; i++) {
    const ang = (Math.PI * 2 * i) / Math.max(1, n) + (Math.random() - 0.5) * 0.5;
    const spd = speedMin + Math.random() * (speedMax - speedMin);
    game.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      r: 2.0 + Math.random() * 3.2,
      color,
      t: 0,
      dur: 0.36 + Math.random() * 0.28,
    });
  }
  if (game.particles.length > 38) {
    game.particles.splice(0, game.particles.length - 38);
  }
}

export function spawnThrusterParticle(x, y, angle, color = '#38bdf8') {
  if (game.particles.length > 34) return;
  const back = angle + Math.PI + (Math.random() - 0.5) * 0.4;
  const spd = 70 + Math.random() * 85;
  game.particles.push({
    x,
    y,
    vx: Math.cos(back) * spd,
    vy: Math.sin(back) * spd,
    r: 1.8 + Math.random() * 2.4,
    color,
    t: 0,
    dur: 0.20 + Math.random() * 0.14,
  });
}

export function updateParticles(dt) {
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.pow(0.28, dt);
    p.vy *= Math.pow(0.28, dt);
    if (p.t >= p.dur) game.particles.splice(i, 1);
  }
}

export function drawParticles(ctx) {
  for (let i = 0; i < game.particles.length; i++) {
    const p = game.particles[i];
    const alpha = Math.max(0, 1 - p.t / p.dur);
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * (0.45 + 0.55 * alpha), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// 绘制扁平简约低饱和度藏青星空背景（稀疏柔和白星缓慢流动，干净透气）
export function drawSpaceBackground(ctx, cw, ch, phase = 0, staticMode = false) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bands = ['#091223', '#0b162b', '#0e1b33', '#11213d', '#0c182e', '#091223'];
  const step = Math.ceil(ch / bands.length);
  for (let i = 0; i < bands.length; i++) {
    ctx.fillStyle = bands[i];
    ctx.fillRect(0, i * step, cw, step + 1);
  }

  // 极淡柔和深蓝星云薄雾（低饱和度，绝不杂乱）
  const baseDim = Math.max(cw, ch);
  ctx.fillStyle = 'rgba(56, 128, 198, 0.055)';
  ctx.beginPath();
  ctx.arc(cw * 0.24, ch * 0.28, baseDim * 0.28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(72, 110, 178, 0.048)';
  ctx.beginPath();
  ctx.arc(cw * 0.78, ch * 0.66, baseDim * 0.30, 0, Math.PI * 2);
  ctx.fill();

  // 稀疏柔和白星（缓慢微弱流动）
  const scaleStar = Math.max(0.85, Math.min(1.4, Math.min(cw, ch) / 720));
  for (let i = 0; i < BG_STARS.length; i++) {
    const st = BG_STARS[i];
    const u = staticMode ? st.u : (st.u + phase * st.drift) % 1;
    const sx = u * cw;
    const sy = st.v * ch;
    const tw = staticMode ? 0.55 : 0.32 + 0.42 * (0.5 + 0.5 * Math.sin(phase * st.speed + st.phase));
    ctx.globalAlpha = tw;
    ctx.fillStyle = st.bright ? '#e2f1ff' : '#cbd5e1';
    const rad = st.r * scaleStar;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// 绘制扁平简约卡通行星（带淡半透明引力范围圈，线条干净）
export function drawPlanet(ctx, p, time = 0) {
  const { x, y, r, kind, color, glow, ring } = p;

  // 干净的半透明淡色引力圈（单层柔和淡填充 + 清晰细圆环）
  const fieldR = r * 2.35;
  ctx.fillStyle = kind === 'blackhole' ? 'rgba(224, 82, 99, 0.05)' : 'rgba(148, 197, 255, 0.045)';
  ctx.beginPath();
  ctx.arc(x, y, fieldR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = kind === 'blackhole' ? 'rgba(245, 158, 107, 0.22)' : 'rgba(148, 197, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, fieldR, 0, Math.PI * 2);
  ctx.stroke();

  if (kind === 'blackhole') {
    const pulse = 1 + 0.04 * Math.sin(time * 3.4);
    ctx.fillStyle = 'rgba(245, 158, 107, 0.14)';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.48 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.3);
    ctx.strokeStyle = '#f59e6b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.72, r * 0.48, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#070b14';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fed7aa';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    return;
  }

  // 淡色大气晕环
  ctx.fillStyle = glow || '#93c5fd';
  ctx.globalAlpha = 0.12;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // 行星后半光环（带环土黄色气态行星等）
  if (ring) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.28);
    ctx.strokeStyle = glow || '#f3cf8a';
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.66, r * 0.44, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 扁平卡通星球主体
  ctx.fillStyle = color || '#4f8fd6';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // 简约暗面层（无 ctx.clip，使用偏移半透明圆）
  ctx.fillStyle = 'rgba(9, 18, 35, 0.24)';
  ctx.beginPath();
  ctx.arc(x + r * 0.2, y + r * 0.18, r * 0.84, 0, Math.PI * 2);
  ctx.fill();

  // 岩石行星简约环形山 / 气态行星平缓云带
  if (kind === 'terran' || kind === 'emerald') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.arc(x - r * 0.28, y - r * 0.22, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + r * 0.24, y + r * 0.26, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    roundRect(ctx, x - r * 0.56, y - r * 0.22, r * 1.12, r * 0.16, r * 0.08);
    ctx.fill();
    roundRect(ctx, x - r * 0.42, y + r * 0.08, r * 0.88, r * 0.13, r * 0.06);
    ctx.fill();
  }

  // 柔和边缘亮弧
  ctx.strokeStyle = glow || '#bae6fd';
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, r - 1, -Math.PI * 0.82, -Math.PI * 0.18);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // 行星前半光环
  if (ring) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.28);
    ctx.strokeStyle = glow || '#f3cf8a';
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.66, r * 0.44, 0, 0, Math.PI);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// 绘制母星轨道与「环形脉冲绿光弹射窗口」（缓慢放大收缩脉动，支持新手大窗口缩放）
export function drawGreenWindow(ctx, cx, cy, orbitR, sweetAngle, time = 0, inWindow = false, flash = 0, windowScale = 1.0) {
  // 轨道基础淡环
  ctx.save();
  ctx.setLineDash([7, 8]);
  ctx.strokeStyle = 'rgba(148, 197, 255, 0.26)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, orbitR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 轨道上的绿光最佳弧段（第一关【启明星港】按 windowScale 放大，提高新手容错）
  const arcHalf = PERFECT_WINDOW_RAD * windowScale;
  ctx.strokeStyle = inWindow ? '#4ade80' : 'rgba(52, 211, 153, 0.80)';
  ctx.lineWidth = inWindow ? 9 : 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, orbitR, sweetAngle - arcHalf, sweetAngle + arcHalf);
  ctx.stroke();

  // 最佳点环形脉冲绿光（缓慢放大收缩脉动）
  const wx = cx + Math.cos(sweetAngle) * orbitR;
  const wy = cy + Math.sin(sweetAngle) * orbitR;
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.8);
  const outerR = (20 + pulse * 14) * (0.9 + (windowScale - 1) * 0.25) + flash * 26;
  const innerR = (13 + pulse * 4) * (0.92 + (windowScale - 1) * 0.18);

  // 外层脉冲光晕
  ctx.fillStyle = 'rgba(52, 211, 153, ' + (0.14 + pulse * 0.14 + flash * 0.28).toFixed(2) + ')';
  ctx.beginPath();
  ctx.arc(wx, wy, outerR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(74, 222, 128, ' + (0.48 + (1 - pulse) * 0.42).toFixed(2) + ')';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(wx, wy, outerR, 0, Math.PI * 2);
  ctx.stroke();

  // 内层醒目绿光环
  ctx.strokeStyle = inWindow ? '#bbf7d0' : '#4ade80';
  ctx.lineWidth = inWindow ? 3.5 : 2.6;
  ctx.beginPath();
  ctx.arc(wx, wy, innerR, 0, Math.PI * 2);
  ctx.stroke();

  // 绿光核心亮点
  ctx.fillStyle = inWindow ? '#ffffff' : '#86efac';
  ctx.beginPath();
  ctx.arc(wx, wy, inWindow ? 5.5 : 4.2, 0, Math.PI * 2);
  ctx.fill();

  // 完美弹射瞬间的绿光爆闪波纹
  if (flash > 0.02) {
    ctx.strokeStyle = 'rgba(134, 239, 172, ' + (flash * 0.9).toFixed(2) + ')';
    ctx.lineWidth = 4 * flash + 1;
    ctx.beginPath();
    ctx.arc(wx, wy, 22 + (1 - flash) * 86, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

// 新手引导：一闪而过的点击提示光圈（仅在首次进入信息流自动演示时展示，首次成功弹射后永久隐藏）
export function drawTapHintRing(ctx, x, y, progress) {
  if (progress <= 0 || progress >= 1) return;
  const fade = progress < 0.25 ? progress / 0.25 : 1 - (progress - 0.25) / 0.75;
  const ringR = 16 + progress * 44;
  ctx.save();
  ctx.translate(x, y);

  // 扩散点击涟漪圈
  ctx.strokeStyle = 'rgba(134, 239, 172, ' + (fade * 0.92).toFixed(2) + ')';
  ctx.lineWidth = 3.5 * fade + 1;
  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, Math.PI * 2);
  ctx.stroke();

  // 第二层淡光环
  ctx.strokeStyle = 'rgba(224, 242, 254, ' + (fade * 0.65).toFixed(2) + ')';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, ringR * 0.66, 0, Math.PI * 2);
  ctx.stroke();

  // 模拟指尖按压圆点
  const pressScale = progress < 0.3 ? 0.85 : 1;
  ctx.fillStyle = 'rgba(248, 250, 252, ' + (fade * 0.88).toFixed(2) + ')';
  ctx.beginPath();
  ctx.arc(0, 0, 12 * pressScale, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(74, 222, 128, ' + (fade * 0.95).toFixed(2) + ')';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();
}

// 绘制虫洞配对
export function drawWormholePair(ctx, wh, time = 0) {
  const color = wh.color || '#38bdf8';
  ctx.save();
  ctx.setLineDash([6, 10]);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(wh.ax, wh.ay);
  ctx.lineTo(wh.bx, wh.by);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  drawSingleWormhole(ctx, wh.ax, wh.ay, wh.r, color, time, 1);
  drawSingleWormhole(ctx, wh.bx, wh.by, wh.r, color, time, -1);
}

function drawSingleWormhole(ctx, x, y, r, color, time, dir) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.14;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.32, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.8;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    const start = time * 2.4 * dir + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, start, start + 1.2);
    ctx.stroke();
  }
  ctx.fillStyle = '#091223';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// 绘制陨石小行星
export function drawAsteroid(ctx, a, time = 0) {
  const { x, y, r } = a;
  const rot = time * 0.28 + (a.seed || 1.2);
  const verts = 7;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < verts; i++) {
    const ang = (Math.PI * 2 * i) / verts;
    const wobble = 0.84 + 0.18 * Math.sin(i * 2.5 + (a.seed || 1.3));
    const px = Math.cos(ang) * r * wobble;
    const py = Math.sin(ang) * r * wobble;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#3b4a63';
  ctx.fill();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

// 绘制简约四角星收集物（轻微上下浮动）
export function drawStardust(ctx, s, time = 0) {
  if (s.collected) return;
  const bob = Math.sin(time * 3.0 + s.x * 0.03) * 4.5;
  const pulse = 1 + 0.08 * Math.sin(time * 3.6 + s.y * 0.02);
  ctx.save();
  ctx.translate(s.x, s.y + bob);

  ctx.fillStyle = 'rgba(253, 224, 71, 0.16)';
  ctx.beginPath();
  ctx.arc(0, 0, 19 * pulse, 0, Math.PI * 2);
  ctx.fill();

  const outer = 13.5 * pulse;
  const inner = 4.6 * pulse;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const ang = (Math.PI * i) / 4;
    const rad = i % 2 === 0 ? outer : inner;
    const px = Math.cos(ang) * rad;
    const py = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#fde047';
  ctx.fill();
  ctx.strokeStyle = '#fef9c3';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

// 绘制目标空间站（停靠成功时柔和光晕放大）
export function drawStation(ctx, st, time = 0, dockGlow = 0) {
  const { x, y, r } = st;
  const pulse = 1 + 0.07 * Math.sin(time * 3.2);

  ctx.save();
  ctx.translate(x, y);

  // 成功停靠柔和光晕
  if (dockGlow > 0.02) {
    ctx.fillStyle = 'rgba(74, 222, 128, ' + (0.28 * dockGlow).toFixed(2) + ')';
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.5 + (1 - dockGlow) * 1.1), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(52, 211, 153, 0.11)';
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.38 * pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = 'rgba(74, 222, 128, 0.72)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.15, time * 0.7, time * 0.7 + Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.rotate(-time * 0.65);
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI * i) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r * 0.42), Math.sin(a) * (r * 0.42));
    ctx.lineTo(Math.cos(a) * (r * 0.96), Math.sin(a) * (r * 0.96));
    ctx.stroke();
  }

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#0f1c33';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.38, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#4ade80';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.21 * pulse, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 绘制浅淡预判虚线（新手辅助，低饱和不刺眼）
export function drawTrajectory(ctx, points, options = {}) {
  if (!points || points.length === 0) return;
  const color = options.color || '#bae6fd';
  const maxAlpha = options.alpha ?? 0.42;
  const baseRadius = options.radius ?? 3.2;
  const step = options.step ?? 2;

  ctx.fillStyle = color;
  for (let i = 0; i < points.length; i += step) {
    const pt = points[i];
    if (pt.jump) continue;
    const t = i / points.length;
    ctx.globalAlpha = maxAlpha * (1 - t * 0.78);
    const rad = Math.max(1.4, baseRadius * (1 - t * 0.48));
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// 绘制分级轨迹拖尾：完美切线=亮蓝发光流线；普通=柔和浅蓝；失误=红色警示
export function drawTrail(ctx, trail, grade = 'normal') {
  if (!trail || trail.length < 2) return;
  const style = getActiveTrail();
  const isPerfect = grade === 'perfect';
  const isFail = grade === 'fail';

  const coreColor = isFail ? '#f87171' : isPerfect ? style.perfectColor : style.normalColor;
  const outerColor = isFail
    ? 'rgba(248, 113, 113, 0.28)'
    : isPerfect
      ? 'rgba(56, 189, 248, 0.28)'
      : 'rgba(148, 163, 184, 0.16)';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 外层发光流线
  if (isPerfect || isFail) {
    ctx.strokeStyle = outerColor;
    ctx.lineWidth = isPerfect ? 13 : 9;
    ctx.beginPath();
    for (let i = 0; i < trail.length; i++) {
      const pt = trail[i];
      if (i === 0 || pt.jump) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
  }

  // 主流线
  ctx.strokeStyle = coreColor;
  ctx.globalAlpha = isPerfect ? 0.92 : isFail ? 0.85 : 0.62;
  ctx.lineWidth = isPerfect ? 4.8 : 3.2;
  ctx.beginPath();
  for (let i = 0; i < trail.length; i++) {
    const pt = trail[i];
    if (i === 0 || pt.jump) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
  ctx.stroke();

  // 特殊拖尾样式点缀
  if (isPerfect && style.id === 'sparkle') {
    ctx.fillStyle = '#ffffff';
    for (let i = 2; i < trail.length; i += 4) {
      const pt = trail[i];
      ctx.globalAlpha = (i / trail.length) * 0.85;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (isPerfect && style.id === 'quantum') {
    ctx.strokeStyle = '#e0f2fe';
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < trail.length; i++) {
      const pt = trail[i];
      if (i === 0 || pt.jump) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
  }

  ctx.restore();
  ctx.globalAlpha = 1;
}

// 绘制小巧三角探针飞船（支持已解锁皮肤 + 简洁发光尾焰）
export function drawProbe(ctx, x, y, angle, thrusting = false, time = 0, highlightGlow = false) {
  const skin = getActiveSkin();
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  if (thrusting) {
    const flick = 0.85 + 0.25 * Math.sin(time * 36);
    ctx.fillStyle = skin.flame;
    ctx.globalAlpha = 0.82;
    ctx.beginPath();
    ctx.moveTo(-10, -5);
    ctx.lineTo(-24 * flick, 0);
    ctx.lineTo(-10, 5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(-10, -2.5);
    ctx.lineTo(-16 * flick, 0);
    ctx.lineTo(-10, 2.5);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // 柔和机身光晕
  ctx.fillStyle = highlightGlow ? 'rgba(74, 222, 128, 0.34)' : skin.glow;
  ctx.beginPath();
  ctx.arc(0, 0, highlightGlow ? 20 : 16, 0, Math.PI * 2);
  ctx.fill();

  // 小巧三角翼机身
  ctx.fillStyle = skin.body;
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(-11, -10);
  ctx.lineTo(-6, 0);
  ctx.lineTo(-11, 10);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = highlightGlow ? '#4ade80' : skin.rim;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = skin.cockpit;
  ctx.beginPath();
  ctx.ellipse(3, 0, 4.8, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// 轨道物理步进（Symplectic Euler + 4 子步）
export function stepOrbitPhysics(probe, env, dt, options = {}) {
  const substeps = options.substeps ?? 4;
  const subDt = dt / substeps;
  const planets = env.planets || [];
  const asteroids = env.asteroids || [];
  const wormholes = env.wormholes || [];
  const stars = env.stars || [];
  const station = env.station;
  const bounds = env.bounds;

  let collectedStar = null;
  let teleported = null;

  for (let s = 0; s < substeps; s++) {
    if (probe.portalCooldown > 0) {
      probe.portalCooldown = Math.max(0, probe.portalCooldown - subDt);
    }

    let ax = 0;
    let ay = 0;
    for (let i = 0; i < planets.length; i++) {
      const p = planets[i];
      const dx = p.x - probe.x;
      const dy = p.y - probe.y;
      const distSq = dx * dx + dy * dy;
      const dist = Math.sqrt(distSq) || 0.001;
      const minD = p.r * 0.85;
      const effSq = Math.max(distSq, minD * minD);
      const a = (GRAVITY_G * p.mass) / effSq;
      ax += (dx / dist) * a;
      ay += (dy / dist) * a;
    }

    if (options.boost && probe.fuel > 0) {
      const speed = Math.hypot(probe.vx, probe.vy);
      if (speed > 1) {
        ax += (probe.vx / speed) * BOOST_ACCEL;
        ay += (probe.vy / speed) * BOOST_ACCEL;
      }
      probe.fuel = Math.max(0, probe.fuel - subDt);
    }

    probe.vx += ax * subDt;
    probe.vy += ay * subDt;

    const curSpd = Math.hypot(probe.vx, probe.vy);
    if (curSpd > 1250) {
      const k = 1250 / curSpd;
      probe.vx *= k;
      probe.vy *= k;
    }

    probe.x += probe.vx * subDt;
    probe.y += probe.vy * subDt;
    probe.angle = Math.atan2(probe.vy, probe.vx);

    if (probe.portalCooldown <= 0 && wormholes.length > 0) {
      for (let i = 0; i < wormholes.length; i++) {
        const wh = wormholes[i];
        const da = Math.hypot(probe.x - wh.ax, probe.y - wh.ay);
        const db = Math.hypot(probe.x - wh.bx, probe.y - wh.by);
        const hitR = wh.r + 6;
        if (da <= hitR || db <= hitR) {
          const toB = da <= hitR;
          const spd = Math.hypot(probe.vx, probe.vy) || 1;
          const nx = probe.vx / spd;
          const ny = probe.vy / spd;
          const exitX = toB ? wh.bx : wh.ax;
          const exitY = toB ? wh.by : wh.ay;
          probe.x = exitX + nx * (wh.r + 12);
          probe.y = exitY + ny * (wh.r + 12);
          probe.portalCooldown = 0.30;
          teleported = { x: exitX, y: exitY, color: wh.color || '#38bdf8' };
          break;
        }
      }
    }

    for (let i = 0; i < stars.length; i++) {
      const st = stars[i];
      if (!st.collected && Math.hypot(probe.x - st.x, probe.y - st.y) <= 32) {
        st.collected = true;
        collectedStar = st;
      }
    }

    if (station && Math.hypot(probe.x - station.x, probe.y - station.y) <= station.r + PROBE_RADIUS + 10) {
      return { status: 'docked', collectedStar, teleported };
    }

    for (let i = 0; i < planets.length; i++) {
      const p = planets[i];
      if (Math.hypot(probe.x - p.x, probe.y - p.y) <= p.r + PROBE_RADIUS * 0.62) {
        return { status: 'crashed-planet', planet: p, collectedStar, teleported };
      }
    }

    for (let i = 0; i < asteroids.length; i++) {
      const ast = asteroids[i];
      if (Math.hypot(probe.x - ast.x, probe.y - ast.y) <= ast.r + PROBE_RADIUS * 0.68) {
        return { status: 'crashed-asteroid', collectedStar, teleported };
      }
    }

    if (bounds) {
      const pad = 150;
      if (
        probe.x < bounds.left - pad ||
        probe.x > bounds.right + pad ||
        probe.y < bounds.top - pad ||
        probe.y > bounds.bottom + pad
      ) {
        return { status: 'out-of-bounds', collectedStar, teleported };
      }
    }
  }

  return { status: 'flying', collectedStar, teleported };
}

// 实时轨道预测（与真实飞行共享完全一致的物理积分）
export function predictTrajectory(startX, startY, vx, vy, env, maxSteps = 84, stepDt = 0.022) {
  const sim = {
    x: startX,
    y: startY,
    vx,
    vy,
    angle: Math.atan2(vy, vx),
    fuel: 0,
    portalCooldown: 0,
  };
  const simEnv = {
    planets: env.planets || [],
    asteroids: env.asteroids || [],
    wormholes: env.wormholes || [],
    stars: [],
    station: env.station,
    bounds: env.bounds,
  };

  const points = [];
  let willDock = false;
  let willCrash = false;
  let minStationDist = Infinity;

  for (let i = 0; i < maxSteps; i++) {
    const res = stepOrbitPhysics(sim, simEnv, stepDt, { substeps: 2, boost: false });
    points.push({ x: sim.x, y: sim.y, jump: Boolean(res.teleported) });
    if (env.station) {
      const d = Math.hypot(sim.x - env.station.x, sim.y - env.station.y);
      if (d < minStationDist) minStationDist = d;
    }
    if (res.status === 'docked') {
      willDock = true;
      break;
    }
    if (res.status === 'crashed-planet' || res.status === 'crashed-asteroid' || res.status === 'out-of-bounds') {
      willCrash = res.status !== 'out-of-bounds';
      break;
    }
  }

  return { points, willDock, willCrash, minStationDist };
}

// 精确求解母星绕行轨道上的「最佳绿光窗口角」及沿途星星排布点
export function solveSweetSpotAngle(homePlanet, orbitR, launchSpeed, dir, env) {
  const samples = 72;
  let bestAngle = -Math.PI * 0.72;
  let bestScore = -Infinity;
  let bestPreview = null;

  for (let i = 0; i < samples; i++) {
    const ang = -Math.PI + (Math.PI * 2 * i) / samples;
    const px = homePlanet.x + Math.cos(ang) * orbitR;
    const py = homePlanet.y + Math.sin(ang) * orbitR;
    const tangent = ang + (Math.PI / 2) * dir;
    const vx = Math.cos(tangent) * launchSpeed;
    const vy = Math.sin(tangent) * launchSpeed;
    const pred = predictTrajectory(px, py, vx, vy, env, 96, 0.022);
    const score = (pred.willDock ? 10000 : 0) - pred.minStationDist - (pred.willCrash ? 400 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestAngle = ang;
      bestPreview = pred;
    }
  }
  return { sweetAngle: bestAngle, bestPreview };
}

// 根据当前轨道角与最佳绿光角，判定三档时机（完美 / 普通 / 过早 / 过晚），支持第一关放大容错窗口
export function evaluateLaunchTiming(currentAngle, sweetAngle, dir, windowScale = 1.0) {
  // signed > 0 表示飞船已越过绿光中心（过晚）；signed < 0 表示未到绿光中心（过早）
  const signed = normalizeAngleDiff(currentAngle, sweetAngle) * dir;
  const abs = Math.abs(signed);
  if (abs <= PERFECT_WINDOW_RAD * windowScale) {
    return { grade: 'perfect', timingHint: '引力弹弓！', signed };
  }
  if (abs <= NORMAL_WINDOW_RAD * Math.max(1.0, (windowScale + 1) * 0.5)) {
    return { grade: 'normal', timingHint: '普通弹射', signed };
  }
  return {
    grade: 'fail',
    timingHint: signed < 0 ? '时机过早' : '时机过晚',
    signed,
  };
}
