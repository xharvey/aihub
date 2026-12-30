// 古董修复局：一眼辨真伪 —— Feed 与详情页共享状态、鉴宝数据与程序化 Canvas 2D 器物绘制。
// 严格遵守移动端 Canvas 2D 规范：不使用 ctx.clip()、不逐帧创建渐变、不使用高级混合模式。

export const START_FUNDS = 50000;
export const GENUINE_TOTAL = 3;

export const FEED_ARTIFACTS = [
  {
    id: 'qinghua_vase',
    name: '青花缠枝莲纹梅瓶',
    era: '明末清初',
    askPrice: 32000,
    isReal: true,
    buyDelta: 18000,
    rejectDelta: -6000,
    hotspots: [
      { id: 'rim', dx: -78, dy: -82, anchorX: -12, anchorY: -92, tag: '瓶口釉面', clue: '口沿缩釉自然，见柔和蛤蜊光，老胎无疑！' },
      { id: 'body', dx: 84, dy: -6, anchorX: 28, anchorY: -12, tag: '青花发色', clue: '缠枝莲青料沉稳微晕散，手绘笔锋苍劲！' },
      { id: 'base', dx: -70, dy: 78, anchorX: -4, anchorY: 92, tag: '底部落款', clue: '底部落款：大清乾隆年制，笔锋自然！' },
    ],
  },
  {
    id: 'pocket_watch',
    name: '民国鎏金怀表',
    era: '民国旧藏？',
    askPrice: 28000,
    isReal: false,
    buyDelta: -14000,
    rejectDelta: 8000,
    hotspots: [
      { id: 'crown', dx: -76, dy: -82, anchorX: 0, anchorY: -86, tag: '表冠鎏金', clue: '表冠镀层过于均匀刺眼，毫无百年包浆感！' },
      { id: 'dial', dx: 84, dy: -6, anchorX: 24, anchorY: -6, tag: '机芯缝隙', clue: '表盘边缝隐约露出白色现代塑料齿轮！' },
      { id: 'back', dx: -68, dy: 76, anchorX: 4, anchorY: 56, tag: '表背微刻', clue: '表背微刻：竟然出现 2024 激光码！' },
    ],
  },
  {
    id: 'celadon_bowl',
    name: '宋代冰裂纹青瓷碗',
    era: '南宋龙泉',
    askPrice: 45000,
    isReal: true,
    buyDelta: 24000,
    rejectDelta: -8000,
    hotspots: [
      { id: 'lip', dx: -80, dy: -72, anchorX: -42, anchorY: -34, tag: '梅子青釉', clue: '釉层厚润如玉，呈典型南宋龙泉梅子青！' },
      { id: 'crackle', dx: 84, dy: -4, anchorX: 30, anchorY: 4, tag: '冰裂开片', clue: '层叠冰裂纹深浅自然，伴有细长老冲线。' },
      { id: 'foot', dx: -66, dy: 76, anchorX: 0, anchorY: 58, tag: '圈足露胎', clue: '圈足露胎现朱砂铁足，乃龙泉官窑真特征！' },
    ],
  },
];

export const game = {
  // 跨场景共享资金与馆藏进度（Feed 鉴宝盈亏无缝带入详情页！）
  funds: START_FUNDS,
  bestFunds: START_FUNDS,
  museumUnlocked: new Set(),

  // Feed 独立单击预览状态
  feedIndex: 0,
  feedCluesFound: new Set(),
  feedLastClue: '轻点古玩上的放大镜标记查验线索，再决定收下或拒收',
  feedBannerColor: '#f6d379',
  feedAppraised: 0,

  // 详情页 5 件古玩完整鉴宝修复班次
  shiftStarted: false,
  shiftOver: false,
  caseIndex: 0,
  phase: 'inspect', // 'inspect' | 'restore' | 'result'
  tool: 'polish',   // 'polish' | 'uv'
  correctDeals: 0,
  fakesSpotted: 0,
  blunders: 0,
  restoredCount: 0,
  shiftProfit: 0,

  // 当前器物互动状态（除尘、紫光、金缮裂纹）
  dustPatches: [],
  dustCleaned: 0, // 0..1
  surfaceClueFound: false,
  uvPos: { x: 0, y: -20, active: false },
  uvRevealed: false,
  crackSegments: [],
  repairProgress: 0, // 0..1
  lastVerdict: null, // { ok, title, detail, deltaText }

  // 粒子与动画时间
  particles: [],
  animTime: 0,
};

export function formatMoney(n) {
  const sign = n < 0 ? '-' : '';
  const abs = Math.round(Math.abs(n));
  return sign + '¥' + abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function initCaseInteractions(item) {
  game.phase = 'inspect';
  game.tool = 'polish';
  game.surfaceClueFound = false;
  game.uvRevealed = false;
  game.uvPos = { x: 0, y: -10, active: false };
  game.dustCleaned = 0;
  game.repairProgress = 0;
  game.lastVerdict = null;

  // 依据器物类型配置除尘泥垢与金缮裂纹位置（器物局部坐标系）
  const dustPreset = {
    qinghua_vase: [
      { x: -34, y: -42, r: 28, alpha: 0.88, tint: '#5a4632' },
      { x: 26, y: -26, r: 30, alpha: 0.85, tint: '#634d36' },
      { x: -16, y: 12, r: 32, alpha: 0.90, tint: '#52402d' },
      { x: 28, y: 34, r: 26, alpha: 0.82, tint: '#614a34' },
      { x: -6, y: 66, r: 26, alpha: 0.86, tint: '#4b3b2a' },
    ],
    pocket_watch: [
      { x: -36, y: -14, r: 26, alpha: 0.86, tint: '#4c5f4b' },
      { x: 34, y: -18, r: 28, alpha: 0.84, tint: '#594835' },
      { x: -24, y: 30, r: 28, alpha: 0.88, tint: '#4a5a49' },
      { x: 26, y: 32, r: 26, alpha: 0.84, tint: '#5a4734' },
      { x: 0, y: 4, r: 24, alpha: 0.78, tint: '#5f4d3a' },
    ],
    celadon_bowl: [
      { x: -52, y: -8, r: 28, alpha: 0.86, tint: '#5e4c38' },
      { x: -10, y: 10, r: 32, alpha: 0.88, tint: '#524331' },
      { x: 42, y: -4, r: 28, alpha: 0.84, tint: '#624e3a' },
      { x: 16, y: 36, r: 26, alpha: 0.86, tint: '#4f3e2e' },
      { x: -32, y: 34, r: 24, alpha: 0.82, tint: '#594634' },
    ],
    tang_horse: [
      { x: -46, y: -24, r: 28, alpha: 0.86, tint: '#6c5439' },
      { x: 8, y: -14, r: 32, alpha: 0.88, tint: '#5e4933' },
      { x: 48, y: -6, r: 26, alpha: 0.84, tint: '#6a5339' },
      { x: -18, y: 24, r: 26, alpha: 0.82, tint: '#5a4530' },
      { x: 32, y: 26, r: 26, alpha: 0.84, tint: '#624b35' },
    ],
    qianlong_gu: [
      { x: -30, y: -68, r: 28, alpha: 0.86, tint: '#456154' },
      { x: 30, y: -62, r: 28, alpha: 0.86, tint: '#4c5e4e' },
      { x: -20, y: -4, r: 30, alpha: 0.90, tint: '#594734' },
      { x: 24, y: 12, r: 28, alpha: 0.88, tint: '#4b5f52' },
      { x: -4, y: 68, r: 28, alpha: 0.86, tint: '#534332' },
    ],
  };

  const crackPreset = {
    qinghua_vase: [
      { x1: -26, y1: -56, x2: -6, y2: -22, progress: 0 },
      { x1: -6, y1: -22, x2: 18, y2: 10, progress: 0 },
      { x1: 18, y1: 10, x2: 4, y2: 48, progress: 0 },
      { x1: 4, y1: 48, x2: 24, y2: 78, progress: 0 },
    ],
    celadon_bowl: [
      { x1: -58, y1: -28, x2: -26, y2: -4, progress: 0 },
      { x1: -26, y1: -4, x2: 6, y2: 18, progress: 0 },
      { x1: 6, y1: 18, x2: 38, y2: -6, progress: 0 },
      { x1: 38, y1: -6, x2: 64, y2: -26, progress: 0 },
    ],
    qianlong_gu: [
      { x1: -36, y1: -76, x2: -12, y2: -38, progress: 0 },
      { x1: -12, y1: -38, x2: 16, y2: -6, progress: 0 },
      { x1: 16, y1: -6, x2: -8, y2: 34, progress: 0 },
      { x1: -8, y1: 34, x2: 22, y2: 74, progress: 0 },
    ],
  };

  const id = item ? item.id : 'qinghua_vase';
  game.dustPatches = (dustPreset[id] || dustPreset.qinghua_vase).map((d) => ({ ...d }));
  game.crackSegments = (crackPreset[id] || []).map((c) => ({ ...c }));
}

export function resetShift(keepFunds = false) {
  if (!keepFunds) {
    game.funds = START_FUNDS;
  }
  game.shiftStarted = true;
  game.shiftOver = false;
  game.caseIndex = 0;
  game.correctDeals = 0;
  game.fakesSpotted = 0;
  game.blunders = 0;
  game.restoredCount = 0;
  game.shiftProfit = 0;
  game.lastVerdict = null;
}

export function spawnParticles(x, y, color, count = 12, spread = 150) {
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const spd = 45 + Math.random() * spread;
    game.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 35,
      r: 3 + Math.random() * 5,
      color,
      t: 0,
      dur: 0.48 + Math.random() * 0.34,
    });
  }
  if (game.particles.length > 72) {
    game.particles.splice(0, game.particles.length - 72);
  }
}

export function updateEffects(dt) {
  game.animTime += dt;
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.t += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 240 * dt;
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
    ctx.arc(p.x, p.y, p.r * (0.45 + 0.55 * alpha), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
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

// 暖木古玩斋背景（分层色带 + 雕花格栅 + 暖灯晕，零渐变，兼容 Krypton/Canvas 2D）
export function drawAntiqueShopBackground(ctx, cw, ch, phase = 0) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bands = ['#180e08', '#22130c', '#2c1910', '#24140d', '#190e09'];
  const step = Math.ceil(ch / bands.length);
  for (let i = 0; i < bands.length; i++) {
    ctx.fillStyle = bands[i];
    ctx.fillRect(0, i * step, cw, step + 1);
  }

  // 古董木屏风暗金格栅纹
  ctx.strokeStyle = 'rgba(218, 174, 98, 0.065)';
  ctx.lineWidth = Math.max(1, cw * 0.0025);
  const grid = Math.max(48, Math.round(cw / 8));
  for (let x = grid; x < cw; x += grid) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, ch * 0.68);
    ctx.stroke();
  }
  for (let y = grid; y < ch * 0.68; y += grid) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cw, y);
    ctx.stroke();
  }

  // 暖黄宫灯柔光圈（多层半透明同心圆替代径向渐变）
  const base = Math.min(cw, ch);
  const pulse = 1 + Math.sin(phase * 1.1) * 0.035;
  const cx = cw * 0.5;
  const cy = ch * 0.42;
  const rings = [
    { r: 0.46, a: 0.055 },
    { r: 0.34, a: 0.075 },
    { r: 0.22, a: 0.095 },
  ];
  for (let i = 0; i < rings.length; i++) {
    ctx.fillStyle = `rgba(246, 198, 108, ${rings[i].a})`;
    ctx.beginPath();
    ctx.arc(cx, cy, base * rings[i].r * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  // 红木鉴宝台面
  const deskY = Math.floor(ch * 0.62);
  ctx.fillStyle = '#331c11';
  ctx.fillRect(0, deskY, cw, ch - deskY);
  ctx.fillStyle = '#4a2818';
  ctx.fillRect(0, deskY, cw, Math.max(6, Math.round(ch * 0.008)));
  ctx.fillStyle = 'rgba(240, 199, 118, 0.35)';
  ctx.fillRect(0, deskY + Math.max(6, Math.round(ch * 0.008)), cw, Math.max(2, Math.round(ch * 0.0025)));
  ctx.fillStyle = '#24120a';
  ctx.fillRect(0, Math.floor(ch * 0.78), cw, ch - Math.floor(ch * 0.78));
}

// 丝绒垫与花梨木底座
export function drawVelvetPedestal(ctx, cx, cy, scale = 1) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // 桌面阴影
  ctx.fillStyle = 'rgba(10, 5, 2, 0.48)';
  ctx.beginPath();
  ctx.ellipse(0, 128, 146, 28, 0, 0, Math.PI * 2);
  ctx.fill();

  // 雕花紫檀木座
  ctx.fillStyle = '#3b1d10';
  roundRect(ctx, -118, 96, 236, 30, 12);
  ctx.fill();
  ctx.strokeStyle = '#c89b4b';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // 木座底脚
  ctx.fillStyle = '#261108';
  roundRect(ctx, -104, 122, 34, 12, 4);
  ctx.fill();
  roundRect(ctx, 70, 122, 34, 12, 4);
  ctx.fill();

  // 墨绿/绛红丝绒衬垫
  ctx.fillStyle = '#6f1d24';
  ctx.beginPath();
  ctx.ellipse(0, 96, 128, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e5be6b';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#8b2630';
  ctx.beginPath();
  ctx.ellipse(0, 93, 108, 14, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawQinghuaVase(ctx) {
  // 瓶身轮廓（梅瓶：小口、丰肩、收腹、稳足）
  ctx.fillStyle = '#eee9dc';
  ctx.beginPath();
  ctx.moveTo(-24, -106);
  ctx.lineTo(24, -106);
  ctx.quadraticCurveTo(22, -90, 26, -82);
  ctx.bezierCurveTo(86, -72, 92, -16, 62, 40);
  ctx.quadraticCurveTo(46, 74, 48, 98);
  ctx.lineTo(-48, 98);
  ctx.quadraticCurveTo(-46, 74, -62, 40);
  ctx.bezierCurveTo(-92, -16, -86, -72, -26, -82);
  ctx.quadraticCurveTo(-22, -90, -24, -106);
  ctx.closePath();
  ctx.fill();

  // 瓷胎右侧体积冷灰阴影
  ctx.fillStyle = 'rgba(130, 152, 178, 0.22)';
  ctx.beginPath();
  ctx.moveTo(14, -82);
  ctx.bezierCurveTo(82, -70, 88, -16, 58, 40);
  ctx.quadraticCurveTo(44, 72, 45, 96);
  ctx.lineTo(12, 96);
  ctx.quadraticCurveTo(24, 44, 34, -8);
  ctx.quadraticCurveTo(38, -56, 14, -82);
  ctx.closePath();
  ctx.fill();

  // 瓶口青花弦纹
  ctx.fillStyle = '#1e479c';
  roundRect(ctx, -28, -110, 56, 10, 5);
  ctx.fill();
  ctx.fillStyle = '#dbe7f6';
  ctx.beginPath();
  ctx.ellipse(0, -106, 20, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // 肩部青花如意云头纹
  ctx.strokeStyle = '#1e479c';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-42, -74);
  ctx.quadraticCurveTo(0, -64, 42, -74);
  ctx.stroke();

  const petals = [-46, -24, 0, 24, 46];
  for (let i = 0; i < petals.length; i++) {
    const px = petals[i];
    ctx.fillStyle = '#2452b0';
    ctx.beginPath();
    ctx.arc(px, -62 + Math.abs(px) * 0.14, 11, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = '#eee9dc';
    ctx.beginPath();
    ctx.arc(px, -62 + Math.abs(px) * 0.14, 5, 0, Math.PI);
    ctx.fill();
  }

  // 腹部主纹：青花缠枝莲
  ctx.strokeStyle = '#1f4ca8';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(-54, -18);
  ctx.bezierCurveTo(-24, -42, 24, 18, 54, -12);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-48, 22);
  ctx.bezierCurveTo(-12, 42, 18, -8, 46, 24);
  ctx.stroke();

  const lotuses = [
    { x: -34, y: -14, r: 17 },
    { x: 10, y: -22, r: 21 },
    { x: 34, y: 18, r: 16 },
    { x: -16, y: 28, r: 15 },
  ];
  for (let i = 0; i < lotuses.length; i++) {
    const l = lotuses[i];
    ctx.fillStyle = '#1d49a3';
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      ctx.beginPath();
      ctx.ellipse(l.x + Math.cos(a) * (l.r * 0.52), l.y + Math.sin(a) * (l.r * 0.52), l.r * 0.44, l.r * 0.25, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f3efe5';
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2563eb';
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r * 0.14, 0, Math.PI * 2);
    ctx.fill();
  }

  // 胫部青花仰莲瓣与圈足弦纹
  ctx.strokeStyle = '#1d49a3';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-48, 66);
  ctx.lineTo(48, 66);
  ctx.stroke();
  for (let x = -36; x <= 36; x += 18) {
    ctx.beginPath();
    ctx.moveTo(x - 8, 92);
    ctx.quadraticCurveTo(x, 68, x + 8, 92);
    ctx.stroke();
  }
  ctx.fillStyle = '#d2c8b8';
  roundRect(ctx, -46, 94, 92, 9, 4);
  ctx.fill();

  // 釉面高光与轮廓线
  ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.beginPath();
  ctx.ellipse(-44, -26, 9, 38, -0.22, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(42, 68, 128, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-24, -106);
  ctx.lineTo(24, -106);
  ctx.quadraticCurveTo(22, -90, 26, -82);
  ctx.bezierCurveTo(86, -72, 92, -16, 62, 40);
  ctx.quadraticCurveTo(46, 74, 48, 98);
  ctx.lineTo(-48, 98);
  ctx.quadraticCurveTo(-46, 74, -62, 40);
  ctx.bezierCurveTo(-92, -16, -86, -72, -26, -82);
  ctx.quadraticCurveTo(-22, -90, -24, -106);
  ctx.closePath();
  ctx.stroke();
}

function drawPocketWatch(ctx) {
  // 顶部提环与表冠
  ctx.strokeStyle = '#d9a43c';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(0, -102, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#fae19c';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(-2, -104, 20, Math.PI * 1.1, Math.PI * 1.75);
  ctx.stroke();

  ctx.fillStyle = '#c48d28';
  roundRect(ctx, -16, -90, 32, 22, 6);
  ctx.fill();
  ctx.fillStyle = '#f2cc6c';
  roundRect(ctx, -11, -88, 10, 18, 4);
  ctx.fill();

  // 鎏金外圈表壳
  ctx.fillStyle = '#9f6c18';
  ctx.beginPath();
  ctx.arc(0, 10, 88, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#dca53b';
  ctx.beginPath();
  ctx.arc(0, 8, 84, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#fae3a2';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 8, 79, Math.PI * 0.95, Math.PI * 1.85);
  ctx.stroke();

  // 象牙珐琅表盘
  ctx.fillStyle = '#faf3e0';
  ctx.beginPath();
  ctx.arc(0, 8, 69, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8b6220';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // 12 小时刻度
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6 - Math.PI / 2;
    const isMajor = i % 3 === 0;
    const r0 = isMajor ? 50 : 55;
    const r1 = 62;
    ctx.strokeStyle = '#2b1e14';
    ctx.lineWidth = isMajor ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, 8 + Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, 8 + Math.sin(a) * r1);
    ctx.stroke();
  }

  // 小秒盘
  ctx.strokeStyle = 'rgba(72, 50, 30, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(0, 38, 17, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#1e3a5f';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 38);
  ctx.lineTo(9, 31);
  ctx.stroke();

  // 蓝钢指针（10:10 黄金构图）
  ctx.strokeStyle = '#1b365d';
  ctx.lineCap = 'round';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.lineTo(-28, -12);
  ctx.stroke();

  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.lineTo(36, -18);
  ctx.stroke();

  // 中心金铆钉
  ctx.fillStyle = '#d49a2a';
  ctx.beginPath();
  ctx.arc(0, 8, 6.5, 0, Math.PI * 2);
  ctx.fill();

  // 表镜玻璃斜反光
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.beginPath();
  ctx.ellipse(-26, -18, 14, 34, 0.65, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineCap = 'butt';
}

function drawCeladonBowl(ctx) {
  // 底部朱砂铁足
  ctx.fillStyle = '#6f4832';
  roundRect(ctx, -44, 62, 88, 22, 6);
  ctx.fill();
  ctx.fillStyle = '#4e3121';
  roundRect(ctx, -40, 76, 80, 9, 4);
  ctx.fill();

  // 青瓷外腹（温润梅子青）
  ctx.fillStyle = '#6ea190';
  ctx.beginPath();
  ctx.moveTo(-104, -34);
  ctx.bezierCurveTo(-102, 26, -68, 68, -42, 70);
  ctx.lineTo(42, 70);
  ctx.bezierCurveTo(68, 68, 102, 26, 104, -34);
  ctx.closePath();
  ctx.fill();

  // 右侧深碧影调
  ctx.fillStyle = 'rgba(38, 72, 64, 0.28)';
  ctx.beginPath();
  ctx.moveTo(22, -24);
  ctx.lineTo(104, -34);
  ctx.bezierCurveTo(100, 26, 66, 68, 42, 70);
  ctx.lineTo(6, 70);
  ctx.quadraticCurveTo(36, 30, 22, -24);
  ctx.closePath();
  ctx.fill();

  // 碗内青釉椭圆
  ctx.fillStyle = '#99c4b4';
  ctx.beginPath();
  ctx.ellipse(0, -34, 104, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#7eb09f';
  ctx.beginPath();
  ctx.ellipse(0, -31, 92, 21, 0, 0, Math.PI * 2);
  ctx.fill();

  // 碗口米白玉边
  ctx.strokeStyle = '#d7ebe2';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(0, -34, 104, 28, 0, 0, Math.PI * 2);
  ctx.stroke();

  // 天然冰裂纹开片网络
  ctx.strokeStyle = 'rgba(235, 248, 242, 0.45)';
  ctx.lineWidth = 1.6;
  const veins = [
    [-76, -6, -48, 14, -56, 40],
    [-48, 14, -18, 22, -24, 54],
    [-18, 22, 16, 12, 34, 44],
    [16, 12, 54, 18, 74, -4],
    [-30, -8, -4, 4, 22, -8],
  ];
  for (let i = 0; i < veins.length; i++) {
    const v = veins[i];
    ctx.beginPath();
    ctx.moveTo(v[0], v[1]);
    ctx.lineTo(v[2], v[3]);
    ctx.lineTo(v[4], v[5]);
    ctx.stroke();
  }

  // 釉面镜光
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.beginPath();
  ctx.ellipse(-62, 12, 11, 26, -0.42, 0, Math.PI * 2);
  ctx.fill();
}

function drawTangHorse(ctx) {
  // 陶土长方底座
  ctx.fillStyle = '#c8ab84';
  roundRect(ctx, -96, 76, 192, 18, 5);
  ctx.fill();
  ctx.fillStyle = '#a4855e';
  roundRect(ctx, -96, 86, 192, 8, 3);
  ctx.fill();

  // 四肢（后腿 + 前立腿 + 腾空前蹄）
  ctx.strokeStyle = '#efe2c6';
  ctx.lineCap = 'round';
  ctx.lineWidth = 15;
  // 后左腿
  ctx.beginPath();
  ctx.moveTo(46, 12);
  ctx.lineTo(66, 46);
  ctx.lineTo(54, 78);
  ctx.stroke();
  // 后右腿
  ctx.strokeStyle = '#c97227';
  ctx.beginPath();
  ctx.moveTo(32, 14);
  ctx.lineTo(42, 48);
  ctx.lineTo(34, 78);
  ctx.stroke();
  // 前支撑腿
  ctx.strokeStyle = '#efe2c6';
  ctx.beginPath();
  ctx.moveTo(-36, 10);
  ctx.lineTo(-42, 46);
  ctx.lineTo(-36, 78);
  ctx.stroke();
  // 抬起奔蹄
  ctx.strokeStyle = '#d47c2b';
  ctx.beginPath();
  ctx.moveTo(-48, 4);
  ctx.lineTo(-76, 22);
  ctx.lineTo(-64, 48);
  ctx.stroke();

  // 骏马躯干与昂首颈部（三彩流釉：琥珀黄 + 翠绿 + 象牙白）
  ctx.fillStyle = '#d9822b';
  ctx.beginPath();
  ctx.ellipse(2, 0, 62, 32, -0.06, 0, Math.PI * 2);
  ctx.fill();

  // 昂扬马颈与马头
  ctx.fillStyle = '#f2e5cb';
  ctx.beginPath();
  ctx.moveTo(-58, -4);
  ctx.quadraticCurveTo(-76, -54, -56, -86);
  ctx.lineTo(-88, -62);
  ctx.lineTo(-78, -50);
  ctx.lineTo(-54, -54);
  ctx.quadraticCurveTo(-36, -34, -28, -2);
  ctx.closePath();
  ctx.fill();

  // 琥珀釉鬃毛
  ctx.strokeStyle = '#b95d1a';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(-56, -82);
  ctx.quadraticCurveTo(-34, -56, -26, -22);
  ctx.stroke();

  // 翠绿三彩马鞍与障泥
  ctx.fillStyle = '#2d8a5e';
  ctx.beginPath();
  ctx.moveTo(-22, -26);
  ctx.quadraticCurveTo(6, -18, 30, -24);
  ctx.lineTo(36, 16);
  ctx.quadraticCurveTo(6, 26, -24, 14);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#f6d379';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // 扬起马尾
  ctx.strokeStyle = '#c46a21';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(60, -8);
  ctx.quadraticCurveTo(92, -16, 86, 24);
  ctx.stroke();

  // 马眼与高光
  ctx.fillStyle = '#2b1b12';
  ctx.beginPath();
  ctx.arc(-68, -68, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.beginPath();
  ctx.ellipse(-26, -12, 16, 8, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineCap = 'butt';
}

function drawQianlongGu(ctx) {
  // 清乾隆粉彩描金花觚：敞口喇叭颈 + 鼓腹中节 + 撇足
  ctx.fillStyle = '#2a7b78';
  ctx.beginPath();
  ctx.moveTo(-74, -104);
  ctx.lineTo(74, -104);
  ctx.quadraticCurveTo(46, -54, 34, -28);
  ctx.bezierCurveTo(60, -14, 60, 24, 34, 38);
  ctx.quadraticCurveTo(44, 72, 62, 98);
  ctx.lineTo(-62, 98);
  ctx.quadraticCurveTo(-44, 72, -34, 38);
  ctx.bezierCurveTo(-60, 24, -60, -14, -34, -28);
  ctx.quadraticCurveTo(-46, -54, -74, -104);
  ctx.closePath();
  ctx.fill();

  // 右侧松石绿暗面
  ctx.fillStyle = 'rgba(12, 46, 48, 0.28)';
  ctx.beginPath();
  ctx.moveTo(16, -104);
  ctx.lineTo(74, -104);
  ctx.quadraticCurveTo(46, -54, 34, -28);
  ctx.bezierCurveTo(60, -14, 60, 24, 34, 38);
  ctx.quadraticCurveTo(44, 72, 62, 98);
  ctx.lineTo(14, 98);
  ctx.closePath();
  ctx.fill();

  // 描金口沿与双金箍棱边
  ctx.fillStyle = '#eab308';
  roundRect(ctx, -78, -108, 156, 11, 5);
  ctx.fill();
  roundRect(ctx, -40, -32, 80, 9, 4);
  ctx.fill();
  roundRect(ctx, -40, 32, 80, 9, 4);
  ctx.fill();
  roundRect(ctx, -64, 91, 128, 10, 4);
  ctx.fill();

  // 中腹粉彩开光牡丹团花
  ctx.fillStyle = '#fdf4e3';
  ctx.beginPath();
  ctx.ellipse(0, 4, 36, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 3;
  ctx.stroke();

  // 粉彩牡丹花瓣
  const petals = [
    { x: -12, y: 2, r: 10, c: '#ec4899' },
    { x: 12, y: 2, r: 10, c: '#f472b6' },
    { x: 0, y: -6, r: 11, c: '#f43f5e' },
    { x: 0, y: 10, r: 9, c: '#fbcfe8' },
  ];
  for (let i = 0; i < petals.length; i++) {
    ctx.fillStyle = petals[i].c;
    ctx.beginPath();
    ctx.arc(petals[i].x, petals[i].y, petals[i].r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(0, 3, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // 上颈描金蕉叶纹与下足仰莲纹
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 2.4;
  for (let x = -40; x <= 40; x += 20) {
    ctx.beginPath();
    ctx.moveTo(x - 8, -36);
    ctx.lineTo(x, -86);
    ctx.lineTo(x + 8, -36);
    ctx.stroke();
  }
  for (let x = -34; x <= 34; x += 17) {
    ctx.beginPath();
    ctx.moveTo(x - 7, 88);
    ctx.quadraticCurveTo(x, 50, x + 7, 88);
    ctx.stroke();
  }

  // 描金高光反光
  ctx.fillStyle = 'rgba(255, 252, 225, 0.36)';
  ctx.beginPath();
  ctx.ellipse(-34, -64, 7, 24, -0.35, 0, Math.PI * 2);
  ctx.fill();
}

// 统一器物渲染入口（含泥垢除尘、裂纹/金缮修补、紫光隐藏印记与紫光束）
export function drawArtifact(ctx, kind, cx, cy, scale = 1, opts = {}) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  if (kind === 'pocket_watch') drawPocketWatch(ctx);
  else if (kind === 'celadon_bowl') drawCeladonBowl(ctx);
  else if (kind === 'tang_horse') drawTangHorse(ctx);
  else if (kind === 'qianlong_gu') drawQianlongGu(ctx);
  else drawQinghuaVase(ctx);

  // 1. 泥垢与氧化斑块（详情页擦拭除尘逐渐淡出）
  const dust = opts.dustPatches;
  if (Array.isArray(dust)) {
    for (let i = 0; i < dust.length; i++) {
      const d = dust[i];
      if (d.alpha <= 0.03) continue;
      ctx.globalAlpha = d.alpha * 0.78;
      ctx.fillStyle = d.tint || '#5c4632';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = d.alpha * 0.48;
      ctx.beginPath();
      ctx.arc(d.x + d.r * 0.38, d.y - d.r * 0.24, d.r * 0.64, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 2. 器物裂纹 / 金缮液金脉络
  const cracks = opts.crackSegments;
  if (Array.isArray(cracks) && cracks.length > 0) {
    const showGuide = Boolean(opts.restoreMode);
    const pulse = 0.55 + Math.sin(game.animTime * 5.2) * 0.35;
    ctx.lineCap = 'round';
    for (let i = 0; i < cracks.length; i++) {
      const seg = cracks[i];
      // 未涂金裂纹底线
      if (seg.progress < 1) {
        if (showGuide) {
          ctx.strokeStyle = `rgba(255, 214, 102, ${0.32 * pulse})`;
          ctx.lineWidth = 14;
          ctx.beginPath();
          ctx.moveTo(seg.x1, seg.y1);
          ctx.lineTo(seg.x2, seg.y2);
          ctx.stroke();
        }
        ctx.strokeStyle = '#24130c';
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
      }
      // 已涂抹的金缮亮金液脉
      if (seg.progress > 0.02) {
        const px = seg.x1 + (seg.x2 - seg.x1) * seg.progress;
        const py = seg.y1 + (seg.y2 - seg.y1) * seg.progress;
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.42)';
        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(px, py);
        ctx.stroke();

        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 6.2;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(px, py);
        ctx.stroke();

        ctx.strokeStyle = '#fef9c3';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(px, py);
        ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
  }

  // 3. 紫光灯照射光斑与隐藏荧光真伪印记
  const uvPos = opts.uvPos;
  const uvMark = opts.uvMark;
  const uvBeamActive = Boolean(uvPos && uvPos.active);
  const uvNearMark = Boolean(
    uvBeamActive && uvMark && Math.hypot(uvPos.x - uvMark.x, uvPos.y - uvMark.y) < 98
  );

  if (uvBeamActive) {
    ctx.fillStyle = 'rgba(124, 58, 237, 0.22)';
    ctx.beginPath();
    ctx.arc(uvPos.x, uvPos.y, 78, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(192, 132, 252, 0.24)';
    ctx.beginPath();
    ctx.arc(uvPos.x, uvPos.y, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(216, 180, 254, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(uvPos.x, uvPos.y, 78, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (uvMark && (uvNearMark || opts.uvRevealed)) {
    const isFake = Boolean(uvMark.fake);
    const glowColor = isFake ? '#39ff14' : '#ffd166';
    const bgTint = isFake ? 'rgba(16, 48, 22, 0.86)' : 'rgba(64, 34, 10, 0.86)';
    ctx.fillStyle = isFake ? 'rgba(57, 255, 20, 0.20)' : 'rgba(255, 209, 102, 0.20)';
    ctx.beginPath();
    ctx.arc(uvMark.x, uvMark.y, 48, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = bgTint;
    roundRect(ctx, uvMark.x - 54, uvMark.y - 20, 108, 40, 10);
    ctx.fill();
    ctx.strokeStyle = glowColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = glowColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 20px ' + (opts.font || 'sans-serif');
    ctx.fillText(uvMark.label, uvMark.x, uvMark.y);
  }

  ctx.restore();
}
