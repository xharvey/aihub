// 星轨弹射：引力逃逸 — Feed 与详情页共享状态、轨道物理引擎与 Canvas 2D 太空渲染模块。
// 严格兼容 Canvas 2D 宿主边界：禁用 ctx.clip()、禁用逐帧 createLinearGradient、禁用高级混合模式。

export const GRAVITY_G = 32000000;
export const PROBE_RADIUS = 12;
export const MIN_LAUNCH_SPEED = 240;
export const MAX_LAUNCH_SPEED = 760;
export const BOOST_ACCEL = 420;

export const game = {
  totalStardust: 0,
  clearedCount: 0,
  levelStars: {}, // { [systemId]: 1 | 2 | 3 }
  currentLevelIndex: 0,
  feedDockedCount: 0,
  feedStreak: 0,
  particles: [],
};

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

// 预生成的深空星场（确定性分布，零运行期分配）
const BG_STARS = [];
(function seedStars() {
  let s = 133791;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const palette = ['#ffffff', '#e0f2fe', '#bae6fd', '#fde68a', '#e9d5ff'];
  for (let i = 0; i < 96; i++) {
    BG_STARS.push({
      u: rand(),
      v: rand(),
      r: 0.9 + rand() * 2.1,
      phase: rand() * Math.PI * 2,
      speed: 1.2 + rand() * 2.6,
      color: palette[i % palette.length],
      sparkle: i % 11 === 0,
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

export function spawnParticles(x, y, color, count = 14, speedMin = 60, speedMax = 210) {
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.55;
    const spd = speedMin + Math.random() * (speedMax - speedMin);
    game.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      r: 2.5 + Math.random() * 4.5,
      color,
      t: 0,
      dur: 0.42 + Math.random() * 0.38,
    });
  }
  if (game.particles.length > 90) {
    game.particles.splice(0, game.particles.length - 90);
  }
}

export function spawnThrusterParticle(x, y, angle, color = '#7ef9ff') {
  const back = angle + Math.PI + (Math.random() - 0.5) * 0.45;
  const spd = 90 + Math.random() * 110;
  game.particles.push({
    x,
    y,
    vx: Math.cos(back) * spd,
    vy: Math.sin(back) * spd,
    r: 2.2 + Math.random() * 3.2,
    color,
    t: 0,
    dur: 0.24 + Math.random() * 0.16,
  });
  if (game.particles.length > 90) {
    game.particles.splice(0, game.particles.length - 90);
  }
}

export function updateParticles(dt) {
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.pow(0.25, dt);
    p.vy *= Math.pow(0.25, dt);
    if (p.t >= p.dur) game.particles.splice(i, 1);
  }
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

// 绘制深空星云与星空背景（无逐帧渐变，100% 铺满视口）
export function drawSpaceBackground(ctx, cw, ch, phase = 0, staticMode = false) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bands = ['#040612', '#070b1f', '#0a102c', '#0e1538', '#080c22', '#040612'];
  const step = Math.ceil(ch / bands.length);
  for (let i = 0; i < bands.length; i++) {
    ctx.fillStyle = bands[i];
    ctx.fillRect(0, i * step, cw, step + 1);
  }

  // 星云光晕（多层半透明圆形叠加）
  const baseDim = Math.max(cw, ch);
  const nebulae = [
    { u: 0.18, v: 0.24, r: 0.30, c: 'rgba(56, 189, 248, 0.08)' },
    { u: 0.22, v: 0.28, r: 0.18, c: 'rgba(14, 165, 233, 0.07)' },
    { u: 0.78, v: 0.34, r: 0.28, c: 'rgba(139, 92, 246, 0.09)' },
    { u: 0.80, v: 0.38, r: 0.15, c: 'rgba(232, 121, 249, 0.06)' },
    { u: 0.50, v: 0.72, r: 0.32, c: 'rgba(245, 158, 11, 0.055)' },
    { u: 0.62, v: 0.66, r: 0.20, c: 'rgba(16, 185, 129, 0.05)' },
  ];
  for (let i = 0; i < nebulae.length; i++) {
    const n = nebulae[i];
    const wobble = staticMode ? 0 : Math.sin(phase * 0.4 + i * 1.7) * baseDim * 0.012;
    ctx.fillStyle = n.c;
    ctx.beginPath();
    ctx.arc(cw * n.u + wobble, ch * n.v - wobble * 0.6, baseDim * n.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 极淡星图坐标经纬网格
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.045)';
  ctx.lineWidth = 1;
  const grid = Math.max(56, Math.round(Math.min(cw, ch) / 9));
  ctx.beginPath();
  for (let x = grid; x < cw; x += grid) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, ch);
  }
  for (let y = grid; y < ch; y += grid) {
    ctx.moveTo(0, y);
    ctx.lineTo(cw, y);
  }
  ctx.stroke();

  // 闪烁星点
  const scaleStar = Math.max(0.85, Math.min(1.6, Math.min(cw, ch) / 680));
  for (let i = 0; i < BG_STARS.length; i++) {
    const st = BG_STARS[i];
    const sx = st.u * cw;
    const sy = st.v * ch;
    const tw = staticMode ? 0.8 : 0.48 + 0.52 * Math.sin(phase * st.speed + st.phase);
    ctx.globalAlpha = tw;
    ctx.fillStyle = st.color;
    const rad = st.r * scaleStar;
    ctx.beginPath();
    ctx.arc(sx, sy, rad, 0, Math.PI * 2);
    ctx.fill();
    if (st.sparkle) {
      ctx.strokeStyle = st.color;
      ctx.lineWidth = 1.2;
      const arm = rad * 3.1;
      ctx.beginPath();
      ctx.moveTo(sx - arm, sy);
      ctx.lineTo(sx + arm, sy);
      ctx.moveTo(sx, sy - arm);
      ctx.lineTo(sx, sy + arm);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

// 绘制引力行星或黑洞
export function drawPlanet(ctx, p, time = 0) {
  const { x, y, r, kind, color, glow, ring } = p;

  // 引力场视觉波纹圈
  const fieldR1 = r * 2.15;
  const fieldR2 = r * 3.15;
  ctx.save();
  ctx.setLineDash([8, 10]);
  ctx.strokeStyle = kind === 'blackhole' ? 'rgba(255, 77, 109, 0.24)' : 'rgba(126, 249, 255, 0.14)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(x, y, fieldR1, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = kind === 'blackhole' ? 'rgba(251, 146, 60, 0.14)' : 'rgba(126, 249, 255, 0.08)';
  ctx.beginPath();
  ctx.arc(x, y, fieldR2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  if (kind === 'blackhole') {
    const pulse = 1 + 0.06 * Math.sin(time * 4.2);
    // 吸积盘多层辉光
    ctx.fillStyle = 'rgba(255, 77, 109, 0.16)';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.95 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(251, 146, 60, 0.24)';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.42 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // 倾斜旋转吸积环
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.34 + Math.sin(time * 0.7) * 0.06);
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.85, r * 0.56, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 237, 213, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.55, r * 0.44, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 事件视界纯黑核心 + 光子球亮边
    ctx.fillStyle = '#03040a';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#fed7aa';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  // 外层大气光环
  ctx.fillStyle = glow || '#bae6fd';
  ctx.globalAlpha = 0.11;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.55, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.18;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // 行星后半光环
  if (ring) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.32);
    ctx.strokeStyle = glow || '#fde68a';
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.72, r * 0.48, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 行星主体
  ctx.fillStyle = color || '#38bdf8';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // 暗面阴影层（使用偏移圆叠加，绝不调用 ctx.clip）
  ctx.fillStyle = 'rgba(4, 6, 18, 0.34)';
  ctx.beginPath();
  ctx.arc(x + r * 0.22, y + r * 0.2, r * 0.84, 0, Math.PI * 2);
  ctx.fill();

  // 亮面高光点与反光弧
  ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.28, r * 0.38, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = glow || '#e0f2fe';
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x, y, r - 1, -Math.PI * 0.85, -Math.PI * 0.15);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // 行星前半光环
  if (ring) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.32);
    ctx.strokeStyle = glow || '#fde68a';
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.72, r * 0.48, 0, 0, Math.PI);
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// 绘制虫洞配对连线与双端漩涡门
export function drawWormholePair(ctx, wh, time = 0) {
  const color = wh.color || '#00e5ff';
  ctx.save();
  ctx.setLineDash([6, 10]);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.26;
  ctx.lineWidth = 2;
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
  ctx.globalAlpha = 0.18;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.38, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.2;
  for (let i = 0; i < 3; i++) {
    const start = time * 2.6 * dir + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.96, start, start + 1.25);
    ctx.stroke();
  }

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  for (let i = 0; i < 2; i++) {
    const start = -time * 3.8 * dir + i * Math.PI;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.56, start, start + 1.5);
    ctx.stroke();
  }

  ctx.fillStyle = '#050816';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// 绘制陨石小行星
export function drawAsteroid(ctx, a, time = 0) {
  const { x, y, r } = a;
  const rot = time * 0.35 + (a.seed || (x * 0.01 + y * 0.01));
  const verts = 8;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < verts; i++) {
    const ang = (Math.PI * 2 * i) / verts;
    const wobble = 0.82 + 0.24 * Math.sin(i * 2.7 + (a.seed || 1.3));
    const px = Math.cos(ang) * r * wobble;
    const py = Math.sin(ang) * r * wobble;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#334155';
  ctx.fill();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // 表面陨石坑
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(-r * 0.25, -r * 0.12, r * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(r * 0.26, r * 0.22, r * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 绘制可收集的星尘晶体
export function drawStardust(ctx, s, time = 0) {
  if (s.collected) return;
  const { x, y } = s;
  const pulse = 1 + 0.14 * Math.sin(time * 4.5 + x * 0.02);
  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = 'rgba(255, 209, 102, 0.22)';
  ctx.beginPath();
  ctx.arc(0, 0, 22 * pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.rotate(time * 1.4);
  const outer = 14 * pulse;
  const inner = 5.5 * pulse;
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
  ctx.fillStyle = '#ffd166';
  ctx.fill();
  ctx.strokeStyle = '#fffbeb';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 绘制旋转空间站停靠港
export function drawStation(ctx, st, time = 0) {
  const { x, y, r } = st;
  const pulse = 1 + 0.1 * Math.sin(time * 3.8);

  ctx.save();
  ctx.translate(x, y);

  // 外层停靠捕获光圈
  ctx.fillStyle = 'rgba(0, 245, 155, 0.14)';
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.45 * pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = '#00f59b';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.22, time * 0.9, time * 0.9 + Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 旋转主体与 4 个太阳能翼臂
  ctx.rotate(-time * 0.85);
  ctx.strokeStyle = '#7ef9ff';
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI * i) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r * 0.45), Math.sin(a) * (r * 0.45));
    ctx.lineTo(Math.cos(a) * (r * 1.05), Math.sin(a) * (r * 1.05));
    ctx.stroke();

    // 翼板末端节点
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(Math.cos(a) * (r * 1.05), Math.sin(a) * (r * 1.05), 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // 外环钢圈
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  // 核心信标
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#00f59b';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.24 * pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 绘制发射基座
export function drawLaunchPad(ctx, x, y, time = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 3; i++) {
    const a = time * 0.8 + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.arc(0, 0, 26, a, a + 1.35);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.beginPath();
  ctx.arc(0, 0, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 绘制预测虚线星轨
export function drawTrajectory(ctx, points, options = {}) {
  if (!points || points.length === 0) return;
  const color = options.color || '#7ef9ff';
  const maxAlpha = options.alpha ?? 0.9;
  const baseRadius = options.radius ?? 4.2;
  const step = options.step ?? 2;

  ctx.fillStyle = color;
  for (let i = 0; i < points.length; i += step) {
    const pt = points[i];
    if (pt.jump) continue;
    const t = i / points.length;
    ctx.globalAlpha = maxAlpha * (1 - t * 0.78);
    const rad = Math.max(1.6, baseRadius * (1 - t * 0.52));
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// 绘制探针尾迹
export function drawTrail(ctx, trail) {
  if (!trail || trail.length < 2) return;
  const n = trail.length;
  for (let i = 0; i < n; i++) {
    const pt = trail[i];
    const ratio = (i + 1) / n;
    ctx.globalAlpha = ratio * 0.75;
    ctx.fillStyle = pt.boost ? '#ffd166' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 1.8 + ratio * 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// 绘制太空探针飞船
export function drawProbe(ctx, x, y, angle, thrusting = false, time = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // 推进尾焰
  if (thrusting) {
    const flick = 0.8 + 0.35 * Math.sin(time * 42);
    ctx.fillStyle = 'rgba(255, 184, 0, 0.85)';
    ctx.beginPath();
    ctx.moveTo(-11, -6);
    ctx.lineTo(-28 * flick, 0);
    ctx.lineTo(-11, 6);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#7ef9ff';
    ctx.beginPath();
    ctx.moveTo(-11, -3.5);
    ctx.lineTo(-20 * flick, 0);
    ctx.lineTo(-11, 3.5);
    ctx.closePath();
    ctx.fill();
  }

  // 外层光晕
  ctx.fillStyle = 'rgba(126, 249, 255, 0.24)';
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.fill();

  // 三角翼机身
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(-12, -11);
  ctx.lineTo(-7, 0);
  ctx.lineTo(-12, 11);
  ctx.closePath();
  ctx.fill();

  // 机翼霓虹条
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // 驾驶舱蓝光
  ctx.fillStyle = '#00e5ff';
  ctx.beginPath();
  ctx.ellipse(4, 0, 5.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// 轨道物理步进（Symplectic Euler + 4 子步，支持引力、黑洞、虫洞与微调推进器）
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

    // 飞行中按住微调推进器
    if (options.boost && probe.fuel > 0) {
      const speed = Math.hypot(probe.vx, probe.vy);
      if (speed > 1) {
        ax += (probe.vx / speed) * BOOST_ACCEL;
        ay += (probe.vy / speed) * BOOST_ACCEL;
      }
      probe.fuel = Math.max(0, probe.fuel - subDt);
    }

    // Symplectic Euler: 先更新速度，再更新位置
    probe.vx += ax * subDt;
    probe.vy += ay * subDt;

    // 限速防止奇点数值爆炸
    const curSpd = Math.hypot(probe.vx, probe.vy);
    if (curSpd > 1250) {
      const k = 1250 / curSpd;
      probe.vx *= k;
      probe.vy *= k;
    }

    probe.x += probe.vx * subDt;
    probe.y += probe.vy * subDt;
    probe.angle = Math.atan2(probe.vy, probe.vx);

    // 虫洞跃迁检测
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
          teleported = { x: exitX, y: exitY, color: wh.color || '#00e5ff' };
          break;
        }
      }
    }

    // 星尘晶体收集检测
    for (let i = 0; i < stars.length; i++) {
      const st = stars[i];
      if (!st.collected && Math.hypot(probe.x - st.x, probe.y - st.y) <= 30) {
        st.collected = true;
        collectedStar = st;
      }
    }

    // 空间站停靠成功检测
    if (station && Math.hypot(probe.x - station.x, probe.y - station.y) <= station.r + PROBE_RADIUS + 8) {
      return { status: 'docked', collectedStar, teleported };
    }

    // 行星碰撞检测
    for (let i = 0; i < planets.length; i++) {
      const p = planets[i];
      if (Math.hypot(probe.x - p.x, probe.y - p.y) <= p.r + PROBE_RADIUS * 0.65) {
        return { status: 'crashed-planet', planet: p, collectedStar, teleported };
      }
    }

    // 小行星碰撞检测
    for (let i = 0; i < asteroids.length; i++) {
      const ast = asteroids[i];
      if (Math.hypot(probe.x - ast.x, probe.y - ast.y) <= ast.r + PROBE_RADIUS * 0.7) {
        return { status: 'crashed-asteroid', collectedStar, teleported };
      }
    }

    // 越界检测（保留充裕深空甩尾边距）
    if (bounds) {
      const pad = 160;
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

// 实时轨道预测（与真实飞行共享完全一致的 Symplectic Euler 物理积分）
export function predictTrajectory(startX, startY, vx, vy, env, maxSteps = 96, stepDt = 0.024) {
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

  for (let i = 0; i < maxSteps; i++) {
    const res = stepOrbitPhysics(sim, simEnv, stepDt, { substeps: 2, boost: false });
    points.push({ x: sim.x, y: sim.y, jump: Boolean(res.teleported) });
    if (res.status === 'docked') {
      willDock = true;
      break;
    }
    if (res.status === 'crashed-planet' || res.status === 'crashed-asteroid' || res.status === 'out-of-bounds') {
      willCrash = res.status !== 'out-of-bounds';
      break;
    }
  }

  return { points, willDock, willCrash };
}
