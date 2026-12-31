// 详情页场景：星轨弹射横屏 1560×720 完整星图模式。
// - 4 大星区 12 关长距离多星球引力关卡，支持「看准绿光弹射」与「拖拽自定义角度推力」双操作
// - 防误触：飞行过程中单击不重置轨道，改为「双击重置轨道」（同时顶部保留独立重置键）
// - 内置星尘成长体系：飞船皮肤（4款）、拖尾样式（3款）、星球图鉴科普短句（6颗）、4项成就（画布内无弹窗切换）
// - 结算页自动循环回放本局完美弹射高光弧线 + 预设抖音文案「这波引力弹弓太丝滑｜星轨弹射」一键复制/分享
import {
  ACHIEVEMENTS,
  MAX_LAUNCH_SPEED,
  MIN_LAUNCH_SPEED,
  PERFECT_WINDOW_RAD,
  PLANET_CODEX,
  SHARE_CAPTION,
  SHIP_SKINS,
  TRAIL_STYLES,
  drawAsteroid,
  drawGreenWindow,
  drawParticles,
  drawPlanet,
  drawProbe,
  drawSpaceBackground,
  drawStardust,
  drawStation,
  drawTrail,
  drawTrajectory,
  drawWormholePair,
  evaluateLaunchTiming,
  game,
  normalizeAngleDiff,
  predictTrajectory,
  roundRect,
  solveSweetSpotAngle,
  spawnParticles,
  spawnThrusterParticle,
  stepOrbitPhysics,
  totalStarsEarned,
  updateParticles,
} from '../orbit.js';

let systemList = [];

export async function prepareScene() {
  const res = await fetch('detail/assets/systems.json');
  if (!res.ok) throw new Error('星系星图数据读取失败');
  const data = await res.json();
  systemList = Array.isArray(data.systems) ? data.systems : [];
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function speedFromPower(power) {
  return MIN_LAUNCH_SPEED + (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED) * clamp(power, 0.15, 1);
}

export function createScene() {
  let app = null;
  let bgCache = null;
  let bgTime = 0;
  let layoutData = null;

  let env = null;
  let viewMode = 'play'; // 'play' | 'hangar' (皮肤/拖尾/星球图鉴/成就)
  let levelState = 'aim'; // 'aim' | 'flying' | 'crashed' | 'cleared' | 'all-cleared'

  // 轨道绕行 + 绿光窗口 + 拖拽自定义微调
  let orbitAngle = -0.6;
  let sweetAngle = -0.6;
  let aimMode = 'orbit'; // 'orbit' | 'custom'
  let aimAngle = -0.46;
  let aimPower = 0.68;
  let preview = { points: [], willDock: false, willCrash: false };
  let probe = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, fuel: 1, maxFuel: 1, portalCooldown: 0 };
  let trail = [];
  let flightGrade = 'normal'; // 'perfect' | 'normal' | 'fail'
  let launchTimingHint = '';
  let greenFlash = 0;
  let dockGlow = 0;
  let crashTimer = 0;
  let collectedInRun = 0;
  let missCountInLevel = 0;
  let lastEarnedStars = 0;
  let lastEarnedDust = 0;
  let lastRunScore = 0;
  let unlockedFactText = '';

  // 防误触：飞行中记录上次单击时间，500ms 内双击重置轨道
  let lastFlyingTapAt = 0;

  // 结算高光循环回放索引 & 分享反馈
  let replayTime = 0;
  let shareHint = '';
  let hangarMsg = '';

  // 状态提示与居中浮字
  let statusMsg = '看准绿光点击，或拖拽规划星轨';
  let statusColor = '#bae6fd';
  let popupText = '';
  let popupColor = '#4ade80';
  let popupTimer = 0;

  let activePointer = null;

  function currentSystem() {
    if (!systemList.length) return null;
    const idx = clamp(game.currentLevelIndex, 0, systemList.length - 1);
    game.currentLevelIndex = idx;
    return systemList[idx];
  }

  function currentWindowScale() {
    // 第一关【启明星港】放大绿光时间窗口，提升新手容错
    return env?.sys?.id === 'sys-01' ? 1.65 : 1.0;
  }

  function showPopup(text, color, dur = 1.15) {
    popupText = text;
    popupColor = color;
    popupTimer = dur;
  }

  function computeLayout() {
    const box = app?.box;
    if (!box) return null;
    const bw = box.right - box.left;
    const bh = box.bottom - box.top;
    const cx = (box.left + box.right) / 2;
    const landscape = bw >= bh;

    const hudH = 88;
    const hudY = box.top + 4;
    const padX = 8;
    const btnGap = 8;

    // 右侧圆角半透科技风按钮组（全在顶部安全区，右下角彻底留空避让宿主声音键）
    const nextW = landscape ? 98 : 88;
    const resetW = landscape ? 88 : 88;
    const levelsW = landscape ? 92 : 88;
    const hangarW = landscape ? 116 : 92;
    const predictW = landscape ? 108 : 88;

    const nextBtn = { left: box.right - padX - nextW, top: hudY, width: nextW, height: hudH };
    const resetBtn = { left: nextBtn.left - btnGap - resetW, top: hudY, width: resetW, height: hudH };
    const levelsBtn = { left: resetBtn.left - btnGap - levelsW, top: hudY, width: levelsW, height: hudH };
    const hangarBtn = { left: levelsBtn.left - btnGap - hangarW, top: hudY, width: hangarW, height: hudH };
    const predictBtn = { left: hangarBtn.left - btnGap - predictW, top: hudY, width: predictW, height: hudH };

    const leftAvail = Math.max(180, predictBtn.left - (box.left + padX) - btnGap);
    const infoW = landscape ? Math.min(350, Math.floor(leftAvail * 0.50)) : leftAvail;
    const infoPill = { left: box.left + padX, top: hudY, width: infoW, height: hudH };

    const teleLeft = infoPill.left + infoPill.width + btnGap;
    const teleW = predictBtn.left - btnGap - teleLeft;
    const telemetryPill = landscape && teleW >= 160
      ? { left: teleLeft, top: hudY, width: teleW, height: hudH }
      : null;

    const arenaTop = hudY + hudH + 10;
    const arenaBottom = box.bottom - 10;
    const arena = {
      left: box.left + padX,
      top: arenaTop,
      right: box.right - padX,
      bottom: arenaBottom,
      width: Math.max(220, bw - padX * 2),
      height: Math.max(200, arenaBottom - arenaTop),
    };

    // 结算面板（居中，左侧高光循环回放框 + 右侧评分与抖音分享文案）
    const bannerW = Math.min(960, arena.width - 28);
    const bannerH = Math.min(430, arena.height - 20);
    const banner = {
      left: cx - bannerW / 2,
      top: arena.top + (arena.height - bannerH) / 2,
      width: bannerW,
      height: bannerH,
    };
    const bBtnY = banner.top + banner.height - 96;
    const bGap = 14;
    const bBtnW = Math.max(140, Math.floor((bannerW - 48 - bGap * 2) / 3));
    const shareBtn = { left: banner.left + 24, top: bBtnY, width: bBtnW, height: 88 };
    const replayBtn = { left: shareBtn.left + bBtnW + bGap, top: bBtnY, width: bBtnW, height: 88 };
    const advanceBtn = { left: replayBtn.left + bBtnW + bGap, top: bBtnY, width: bBtnW, height: 88 };

    // 图鉴/涂装整页画布按钮
    const hangarCloseBtn = { left: box.right - padX - 150, top: hudY, width: 150, height: hudH };
    const skinCards = [];
    const trailCards = [];
    const leftColW = Math.floor((arena.width - 24) * 0.48);
    const skinW = Math.floor((leftColW - 12) / 2);
    for (let i = 0; i < SHIP_SKINS.length; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      skinCards.push({
        skin: SHIP_SKINS[i],
        left: arena.left + col * (skinW + 12),
        top: arena.top + 42 + row * 102,
        width: skinW,
        height: 92,
      });
    }
    const trailW = Math.floor((leftColW - 20) / 3);
    for (let i = 0; i < TRAIL_STYLES.length; i++) {
      trailCards.push({
        trail: TRAIL_STYLES[i],
        left: arena.left + i * (trailW + 10),
        top: arena.top + 292,
        width: trailW,
        height: 92,
      });
    }

    // 4×3 关卡列表卡片网格（横屏星图全部关卡直选）
    const levelCards = [];
    const lCols = 4;
    const lRows = 3;
    const lGapX = 14;
    const lGapY = 12;
    const lCardW = Math.floor((arena.width - lGapX * (lCols - 1) - 16) / lCols);
    const lCardH = Math.min(108, Math.floor((arena.height - 32 - lGapY * (lRows - 1)) / lRows));
    const lStartX = arena.left + 8;
    const lStartY = arena.top + 16;
    for (let i = 0; i < Math.max(12, systemList.length); i++) {
      const col = i % lCols;
      const row = Math.floor(i / lCols);
      levelCards.push({
        index: i,
        left: lStartX + col * (lCardW + lGapX),
        top: lStartY + row * (lCardH + lGapY),
        width: lCardW,
        height: lCardH,
      });
    }

    return {
      box,
      bw,
      bh,
      cx,
      landscape,
      infoPill,
      telemetryPill,
      predictBtn,
      hangarBtn,
      levelsBtn,
      resetBtn,
      nextBtn,
      arena,
      banner,
      shareBtn,
      replayBtn,
      advanceBtn,
      hangarCloseBtn,
      skinCards,
      trailCards,
      levelCards,
      codexRect: {
        left: arena.left + leftColW + 24,
        top: arena.top + 42,
        width: arena.width - leftColW - 24,
        height: arena.height - 52,
      },
    };
  }

  function buildEnvironment(ld, preserveCollected = false) {
    const sys = currentSystem();
    if (!sys || !ld) return null;
    const a = ld.arena;
    const scale = clamp(Math.min(a.width / 1200, a.height / 520), 0.72, 1.12);
    const mapX = (nx) => a.left + nx * a.width;
    const mapY = (ny) => a.top + ny * a.height;

    const prevCollected = preserveCollected && env ? env.stars.map((s) => s.collected) : null;
    const launch = {
      x: mapX(sys.launch.x),
      y: mapY(sys.launch.y),
      orbitR: Math.round((sys.launch.orbitRadius || 52) * scale),
    };
    const station = {
      x: mapX(sys.station.x),
      y: mapY(sys.station.y),
      r: Math.round((sys.station.r || 34) * scale),
    };
    const planets = (sys.planets || []).map((p) => ({
      x: mapX(p.x),
      y: mapY(p.y),
      r: Math.round(p.r * scale),
      mass: p.mass * scale * scale,
      kind: p.kind,
      color: p.color,
      glow: p.glow,
      ring: Boolean(p.ring),
    }));
    const stars = (sys.stars || []).map((s, i) => ({
      x: mapX(s.x),
      y: mapY(s.y),
      collected: prevCollected ? Boolean(prevCollected[i]) : false,
    }));
    const asteroids = (sys.asteroids || []).map((ast, i) => ({
      x: mapX(ast.x),
      y: mapY(ast.y),
      r: Math.round(ast.r * scale),
      seed: 1.7 + i * 2.1,
    }));
    const wormholes = (sys.wormholes || []).map((wh) => ({
      id: wh.id,
      ax: mapX(wh.ax),
      ay: mapY(wh.ay),
      bx: mapX(wh.bx),
      by: mapY(wh.by),
      r: Math.round((wh.r || 28) * scale),
      color: wh.color || '#38bdf8',
    }));

    const bounds = { left: a.left, top: a.top, right: a.right, bottom: a.bottom };
    const defaultSpd = speedFromPower(sys.launch.defaultPower ?? 0.72);
    const homeDummy = { x: launch.x, y: launch.y, r: Math.round(24 * scale) };
    const solved = solveSweetSpotAngle(homeDummy, launch.orbitR, defaultSpd, 1, {
      planets,
      asteroids,
      wormholes,
      station,
      bounds,
    });
    sweetAngle = solved.sweetAngle;

    return {
      sys,
      scale,
      launch,
      homePlanet: {
        x: launch.x,
        y: launch.y,
        r: Math.round(24 * scale),
        mass: 0,
        kind: 'terran',
        color: '#4f8fd6',
        glow: '#93c5fd',
        ring: false,
      },
      station,
      planets,
      stars,
      asteroids,
      wormholes,
      bounds,
    };
  }

  function refreshPreview() {
    if (!env) return;
    if (!game.showPredictLine) {
      preview = { points: [], willDock: false, willCrash: false };
      return;
    }
    const spd = speedFromPower(aimPower);
    let sx = env.launch.x;
    let sy = env.launch.y;
    let ang = aimAngle;
    if (aimMode === 'orbit') {
      sx = env.launch.x + Math.cos(orbitAngle) * env.launch.orbitR;
      sy = env.launch.y + Math.sin(orbitAngle) * env.launch.orbitR;
      ang = orbitAngle + Math.PI / 2;
    }
    preview = predictTrajectory(
      sx,
      sy,
      Math.cos(ang) * spd,
      Math.sin(ang) * spd,
      env,
      96,
      0.023,
    );
  }

  function loadLevel(index) {
    if (!systemList.length) return;
    game.currentLevelIndex = ((index % systemList.length) + systemList.length) % systemList.length;
    const sys = currentSystem();
    if (!layoutData) layoutData = computeLayout();
    env = buildEnvironment(layoutData, false);
    if (!env) return;

    levelState = 'aim';
    aimMode = 'orbit';
    aimAngle = sys.launch.defaultAngle ?? -0.46;
    aimPower = sys.launch.defaultPower ?? 0.72;
    orbitAngle = sweetAngle - 0.9;
    flightGrade = 'normal';
    missCountInLevel = 0;
    collectedInRun = 0;
    crashTimer = 0;
    trail = [];
    shareHint = '';
    unlockedFactText = '';
    probe = {
      x: env.launch.x + Math.cos(orbitAngle) * env.launch.orbitR,
      y: env.launch.y + Math.sin(orbitAngle) * env.launch.orbitR,
      vx: 0,
      vy: 0,
      angle: orbitAngle + Math.PI / 2,
      fuel: sys.fuel ?? 1.0,
      maxFuel: sys.fuel ?? 1.0,
      portalCooldown: 0,
    };
    statusMsg = sys.hint || '看准绿光点击弹射，或拖拽自定义蓄力';
    statusColor = '#bae6fd';
    refreshPreview();
  }

  function resetProbeToLaunch(msg, color) {
    if (!env) return;
    const sys = env.sys;
    levelState = 'aim';
    aimMode = 'orbit';
    orbitAngle = sweetAngle - 0.85;
    for (let i = 0; i < env.stars.length; i++) env.stars[i].collected = false;
    collectedInRun = 0;
    trail = [];
    flightGrade = 'normal';
    probe = {
      x: env.launch.x + Math.cos(orbitAngle) * env.launch.orbitR,
      y: env.launch.y + Math.sin(orbitAngle) * env.launch.orbitR,
      vx: 0,
      vy: 0,
      angle: orbitAngle + Math.PI / 2,
      fuel: sys.fuel ?? 1.0,
      maxFuel: sys.fuel ?? 1.0,
      portalCooldown: 0,
    };
    statusMsg = msg || sys.hint || '看准绿光点击弹射，或拖拽规划航线';
    statusColor = color || '#bae6fd';
    refreshPreview();
  }

  function launchProbe(fromCustomDrag = false) {
    if (!env || levelState !== 'aim') return;
    const spd = speedFromPower(aimPower);
    let sx = env.launch.x;
    let sy = env.launch.y;
    let ang = aimAngle;

    if (fromCustomDrag) {
      // 拖拽自定义发射：按预判是否命中空间站判定完美/普通
      const pred = predictTrajectory(sx, sy, Math.cos(ang) * spd, Math.sin(ang) * spd, env, 96, 0.023);
      flightGrade = pred.willDock ? 'perfect' : 'normal';
      launchTimingHint = pred.willDock ? '引力弹弓！' : '普通弹射';
    } else {
      const winScale = currentWindowScale();
      const timing = evaluateLaunchTiming(orbitAngle, sweetAngle, 1, winScale);
      flightGrade = timing.grade;
      launchTimingHint = timing.timingHint;
      let fireAngle = orbitAngle;
      if (timing.grade === 'perfect') {
        fireAngle = orbitAngle + normalizeAngleDiff(sweetAngle, orbitAngle) * 0.52;
      }
      sx = env.launch.x + Math.cos(fireAngle) * env.launch.orbitR;
      sy = env.launch.y + Math.sin(fireAngle) * env.launch.orbitR;
      ang = fireAngle + Math.PI / 2;
    }

    if (flightGrade === 'perfect' || flightGrade === 'normal') {
      app.store.markFirstLaunchCompleted();
    }

    probe.x = sx;
    probe.y = sy;
    probe.vx = Math.cos(ang) * spd;
    probe.vy = Math.sin(ang) * spd;
    probe.angle = ang;
    probe.fuel = env.sys.fuel ?? 1.0;
    probe.maxFuel = env.sys.fuel ?? 1.0;
    probe.portalCooldown = 0;

    trail = [{ x: probe.x, y: probe.y }];
    levelState = 'flying';
    lastFlyingTapAt = 0;

    if (flightGrade === 'perfect') {
      greenFlash = 1.0;
      app.store.recordPerfect();
      app.audio.playSfx('perfect', 0.78);
      app.vibrate();
      spawnParticles(probe.x, probe.y, '#4ade80', 14, 65, 185);
      showPopup('引力弹弓！', '#4ade80', 1.2);
      statusMsg = '完美切线！按住微推 · 双击重置';
      statusColor = '#86efac';
    } else if (flightGrade === 'normal') {
      app.audio.playSfx('launch', 0.7);
      app.vibrate();
      spawnParticles(probe.x, probe.y, '#7dd3fc', 10, 50, 150);
      showPopup('普通弹射', '#bae6fd', 0.85);
      statusMsg = '飞行中 · 按住微推 · 双击重置';
      statusColor = '#bae6fd';
    } else {
      app.audio.playSfx('fail', 0.56);
      app.vibrate();
      spawnParticles(probe.x, probe.y, '#f87171', 10, 50, 150);
      showPopup(launchTimingHint, '#f87171', 1.05);
      statusMsg = `${launchTimingHint} · 双击可立即重置`;
      statusColor = '#fca5a5';
    }
  }

  function triggerShareHighlight() {
    shareHint = '已准备抖音文案：「这波引力弹弓太丝滑｜星轨弹射」';
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(SHARE_CAPTION).catch(() => {});
      }
    } catch (_) {}
    try {
      if (typeof dy !== 'undefined' && typeof dy.shareAppMessage === 'function') {
        dy.shareAppMessage({ title: SHARE_CAPTION });
      }
    } catch (_) {}
    app.audio.playSfx('star', 0.65);
    app.vibrate();
  }

  function inRect(p, r) {
    return r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
  }

  return {
    mount(hostApp) {
      app = hostApp;
      bgCache = app.createLayerCache();
      activePointer = null;
      viewMode = 'play';
      layoutData = computeLayout();
      loadLevel(game.currentLevelIndex);
    },

    unmount() {
      activePointer = null;
      bgCache?.dispose();
      bgCache = null;
      app = null;
    },

    cancelPress() {
      activePointer = null;
    },

    onLayout() {
      activePointer = null;
      layoutData = computeLayout();
      bgCache?.invalidate();
      if (layoutData && systemList.length) {
        const wasAim = levelState === 'aim';
        env = buildEnvironment(layoutData, !wasAim);
        if (env) {
          if (wasAim) {
            refreshPreview();
          } else if (levelState === 'flying' || levelState === 'crashed') {
            resetProbeToLaunch('视口已切换，探针已归位', '#bae6fd');
          }
        }
      }
    },

    update(dt) {
      bgTime += dt;
      if (greenFlash > 0) greenFlash = Math.max(0, greenFlash - dt * 2.2);
      if (dockGlow > 0) dockGlow = Math.max(0, dockGlow - dt * 1.1);
      if (popupTimer > 0) popupTimer = Math.max(0, popupTimer - dt);
      updateParticles(dt);
      if (!app || !env) return true;

      if (levelState === 'cleared' || levelState === 'all-cleared') {
        replayTime += dt;
        return true;
      }

      if (viewMode === 'hangar' || viewMode === 'levels') return true;

      if (levelState === 'aim' && aimMode === 'orbit') {
        orbitAngle += 1.08 * dt;
        probe.x = env.launch.x + Math.cos(orbitAngle) * env.launch.orbitR;
        probe.y = env.launch.y + Math.sin(orbitAngle) * env.launch.orbitR;
        probe.angle = orbitAngle + Math.PI / 2;
        refreshPreview();
        return true;
      }

      if (levelState === 'crashed') {
        crashTimer -= dt;
        if (crashTimer <= 0) {
          resetProbeToLaunch('看准绿光点击，或拖拽规划星轨', '#bae6fd');
        }
        return true;
      }

      if (levelState !== 'flying') return true;

      const boostActive = activePointer && activePointer.mode === 'boost' && activePointer.holdMs > 180 && probe.fuel > 0;
      if (activePointer && activePointer.mode === 'boost') {
        activePointer.holdMs += dt * 1000;
      }

      const res = stepOrbitPhysics(probe, env, dt, { substeps: 4, boost: boostActive });
      trail.push({ x: probe.x, y: probe.y, jump: Boolean(res.teleported) });
      if (trail.length > 72) trail.shift();
      if (boostActive) {
        spawnThrusterParticle(probe.x, probe.y, probe.angle, '#fde047');
      } else if (Math.random() < 0.35) {
        const tc = flightGrade === 'fail' ? '#f87171' : '#38bdf8';
        spawnThrusterParticle(probe.x, probe.y, probe.angle, tc);
      }

      if (res.teleported) {
        app.audio.playSfx('star', 0.65);
        app.vibrate();
        spawnParticles(res.teleported.x, res.teleported.y, res.teleported.color, 12, 60, 170);
        statusMsg = '虫洞折跃成功！继续引导入港';
        statusColor = res.teleported.color;
      }

      if (res.collectedStar) {
        collectedInRun += 1;
        app.store.addStardust(10);
        app.audio.playSfx('star', 0.74);
        app.vibrate();
        spawnParticles(res.collectedStar.x, res.collectedStar.y, '#fde047', 12, 55, 160);
      }

      if (res.status === 'docked') {
        const starsEarned = collectedInRun >= 3 ? 3 : collectedInRun >= 1 ? 2 : 1;
        const perfectBonus = flightGrade === 'perfect' ? 25 : 0;
        const dockBonus = 30 + starsEarned * 15 + perfectBonus;
        lastEarnedStars = starsEarned;
        lastEarnedDust = dockBonus + collectedInRun * 10;
        lastRunScore = lastEarnedDust * 10 + (missCountInLevel === 0 ? 150 : 0);

        app.store.addStardust(dockBonus);
        app.store.recordDock(env.sys.planetCodexId);
        app.store.recordLevelStars(env.sys.id, starsEarned);
        app.store.recordRunScore(lastRunScore);
        if (collectedInRun >= 3) app.store.recordAchievement('all_stars');
        if (missCountInLevel === 0) app.store.recordAchievement('zero_miss');
        app.store.saveProgress();

        const codex = PLANET_CODEX.find((c) => c.id === env.sys.planetCodexId);
        unlockedFactText = codex ? `${codex.name}：${codex.fact}` : '';

        // 保存本局高光片段，供结算页自动循环回放
        game.lastHighlight = {
          systemName: env.sys.name,
          grade: flightGrade === 'fail' ? 'normal' : flightGrade,
          score: lastRunScore,
          points: trail.slice(),
          planets: env.planets.slice(),
          station: env.station,
          stars: env.stars.map((s) => ({ x: s.x, y: s.y })),
          bounds: env.bounds,
        };
        replayTime = 0;

        dockGlow = 1.0;
        app.audio.playSfx('dock', 0.8);
        app.vibrate();
        spawnParticles(env.station.x, env.station.y, '#4ade80', 16, 75, 210);

        const isLast = game.currentLevelIndex >= systemList.length - 1;
        levelState = isLast && game.clearedCount >= systemList.length ? 'all-cleared' : 'cleared';
        statusMsg = `停靠「${env.sys.name}」成功 · ${starsEarned} 星评价`;
        statusColor = '#4ade80';
        activePointer = null;
      } else if (res.status !== 'flying') {
        missCountInLevel += 1;
        flightGrade = 'fail';
        app.audio.playSfx('fail', 0.65);
        app.vibrate();
        spawnParticles(probe.x, probe.y, '#f87171', 14, 60, 180);
        levelState = 'crashed';
        crashTimer = 0.85;
        activePointer = null;
        const reason = launchTimingHint === '时机过早' || launchTimingHint === '时机过晚'
          ? launchTimingHint
          : res.status === 'crashed-planet'
            ? '撞击行星 · 调整角度'
            : res.status === 'crashed-asteroid'
              ? '撞击陨石 · 调整角度'
              : '偏离航道 · 调整时机';
        showPopup(reason, '#f87171', 1.0);
        statusMsg = `${reason} · 自动归位中`;
        statusColor = '#fca5a5';
      }

      return true;
    },

    onPointer(type, p, e) {
      if (!app || !app.box) return;
      const ld = layoutData || computeLayout();
      if (!ld || !env) return;

      if (type === 'pointerdown') {
        if (!inRect(p, { left: ld.box.left, top: ld.box.top, width: ld.bw, height: ld.bh })) return;

        // 关卡列表整页画布交互
        if (viewMode === 'levels') {
          if (inRect(p, ld.hangarCloseBtn)) {
            activePointer = { id: e.pointerId, mode: 'btn', target: 'close-levels' };
            return;
          }
          for (const lc of ld.levelCards) {
            if (lc.index < systemList.length && inRect(p, lc)) {
              viewMode = 'play';
              loadLevel(lc.index);
              app.audio.playSfx('launch', 0.36);
              app.vibrate();
              return;
            }
          }
          return;
        }

        // 图鉴 / 涂装画布视图交互
        if (viewMode === 'hangar') {
          if (inRect(p, ld.hangarCloseBtn)) {
            activePointer = { id: e.pointerId, mode: 'btn', target: 'close-hangar' };
            return;
          }
          for (const sc of ld.skinCards) {
            if (inRect(p, sc)) {
              const r = app.store.selectOrUnlockSkin(sc.skin.id);
              hangarMsg = r.msg;
              app.audio.playSfx(r.ok ? 'star' : 'fail', 0.6);
              app.vibrate();
              return;
            }
          }
          for (const tc of ld.trailCards) {
            if (inRect(p, tc)) {
              const r = app.store.selectOrUnlockTrail(tc.trail.id);
              hangarMsg = r.msg;
              app.audio.playSfx(r.ok ? 'star' : 'fail', 0.6);
              app.vibrate();
              return;
            }
          }
          return;
        }

        // 结算页交互
        if (levelState === 'cleared' || levelState === 'all-cleared') {
          if (inRect(p, ld.shareBtn)) {
            activePointer = { id: e.pointerId, mode: 'btn', target: 'share' };
            return;
          }
          if (inRect(p, ld.replayBtn)) {
            activePointer = { id: e.pointerId, mode: 'btn', target: 'replay' };
            return;
          }
          if (inRect(p, ld.advanceBtn)) {
            activePointer = { id: e.pointerId, mode: 'btn', target: 'advance' };
            return;
          }
        }

        // 顶部功能键
        if (inRect(p, ld.predictBtn)) {
          activePointer = { id: e.pointerId, mode: 'btn', target: 'predict' };
          return;
        }
        if (inRect(p, ld.hangarBtn)) {
          activePointer = { id: e.pointerId, mode: 'btn', target: 'hangar' };
          return;
        }
        if (inRect(p, ld.levelsBtn)) {
          activePointer = { id: e.pointerId, mode: 'btn', target: 'levels' };
          return;
        }
        if (inRect(p, ld.resetBtn)) {
          activePointer = { id: e.pointerId, mode: 'btn', target: 'reset' };
          return;
        }
        if (inRect(p, ld.nextBtn)) {
          activePointer = { id: e.pointerId, mode: 'btn', target: 'next' };
          return;
        }

        if (!inRect(p, ld.arena)) return;

        // 飞行中：防误触——单击不重置，500ms 内双击重置轨道；长按超过 180ms 启动微调推进
        if (levelState === 'flying') {
          const now = e.timeStamp || performance.now();
          if (now - lastFlyingTapAt <= 500 && lastFlyingTapAt > 0) {
            lastFlyingTapAt = 0;
            activePointer = null;
            resetProbeToLaunch('已双击重置轨道 · 看准绿光再次弹射', '#7dd3fc');
            app.audio.playSfx('launch', 0.36);
            return;
          }
          lastFlyingTapAt = now;
          activePointer = { id: e.pointerId, mode: 'boost', holdMs: 0 };
          statusMsg = '飞行中：按住微推 · 快速双击重置轨道';
          statusColor = '#fde047';
          return;
        }

        if (levelState === 'crashed') {
          resetProbeToLaunch();
          return;
        }

        if (levelState === 'aim') {
          activePointer = {
            id: e.pointerId,
            mode: 'aim',
            startX: p.x,
            startY: p.y,
            curX: p.x,
            curY: p.y,
            moved: false,
          };
        }
        return;
      }

      if (!activePointer || e.pointerId !== activePointer.id) return;

      if (type === 'pointermove') {
        if (activePointer.mode === 'aim' && levelState === 'aim') {
          activePointer.curX = p.x;
          activePointer.curY = p.y;
          const pullDx = activePointer.startX - p.x;
          const pullDy = activePointer.startY - p.y;
          const pullDist = Math.hypot(pullDx, pullDy);
          if (pullDist > 22) {
            activePointer.moved = true;
            aimMode = 'custom';
            aimAngle = Math.atan2(pullDy, pullDx);
            aimPower = clamp(pullDist / 230, 0.22, 1.0);
            probe.x = env.launch.x;
            probe.y = env.launch.y;
            probe.angle = aimAngle;
            refreshPreview();
            statusMsg = `自定义弹弓 · 推力 ${Math.round(aimPower * 100)}% · 松手发射`;
            statusColor = preview.willDock ? '#4ade80' : '#bae6fd';
          }
        }
        return;
      }

      if (type === 'pointerup') {
        if (activePointer.mode === 'btn') {
          const t = activePointer.target;
          activePointer = null;
          if (t === 'close-levels' && inRect(p, ld.hangarCloseBtn)) {
            viewMode = 'play';
          } else if (t === 'levels' && inRect(p, ld.levelsBtn)) {
            viewMode = 'levels';
          } else if (t === 'close-hangar' && inRect(p, ld.hangarCloseBtn)) {
            viewMode = 'play';
          } else if (t === 'hangar' && inRect(p, ld.hangarBtn)) {
            viewMode = 'hangar';
            hangarMsg = '用星尘解锁飞船涂装与拖尾，停靠可解锁星球图鉴';
          } else if (t === 'predict' && inRect(p, ld.predictBtn)) {
            const on = app.store.togglePredictLine();
            refreshPreview();
            statusMsg = on ? '已开启预判虚线' : '已关闭预判虚线';
            statusColor = '#bae6fd';
          } else if (t === 'reset' && inRect(p, ld.resetBtn)) {
            resetProbeToLaunch('轨道已重置 · 看准绿光弹射', '#bae6fd');
          } else if (t === 'next' && inRect(p, ld.nextBtn)) {
            loadLevel(game.currentLevelIndex + 1);
          } else if (t === 'share' && inRect(p, ld.shareBtn)) {
            triggerShareHighlight();
          } else if (t === 'replay' && inRect(p, ld.replayBtn)) {
            loadLevel(game.currentLevelIndex);
          } else if (t === 'advance' && inRect(p, ld.advanceBtn)) {
            loadLevel(levelState === 'all-cleared' ? 0 : game.currentLevelIndex + 1);
          }
          return;
        }

        if (activePointer.mode === 'aim' && levelState === 'aim') {
          const wasDrag = activePointer.moved;
          activePointer = null;
          launchProbe(wasDrag);
          return;
        }

        activePointer = null;
        return;
      }

      if (type === 'pointercancel') {
        activePointer = null;
      }
    },

    render(ctx) {
      if (!app) return;
      const cw = app.canvas.width;
      const ch = app.canvas.height;
      const logicalW = Math.max(1, window.innerWidth || Math.round(cw / app.dpr));
      const logicalH = Math.max(1, window.innerHeight || Math.round(ch / app.dpr));
      if (bgCache) {
        bgCache.resize(logicalW, logicalH, app.dpr);
        if (bgCache.dirty) {
          bgCache.render(ctx, (bctx) => {
            drawSpaceBackground(bctx, bgCache.canvas.width, bgCache.canvas.height, 0, true);
          }, null, null);
        } else {
          bgCache.restore(ctx, null);
        }
      } else {
        drawSpaceBackground(ctx, cw, ch, bgTime, false);
      }
      if (!app.box) return;

      const ld = layoutData || computeLayout();
      const font = app.font;
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 关卡列表整页画布
      if (viewMode === 'levels') {
        renderLevelList(ctx, ld, font);
        return;
      }

      // 图鉴 / 涂装 / 成就整页画布
      if (viewMode === 'hangar') {
        renderHangar(ctx, ld, font);
        return;
      }

      if (!env) return;

      // 顶部圆角半透科技风 HUD
      const ip = ld.infoPill;
      ctx.fillStyle = 'rgba(13, 27, 51, 0.72)';
      roundRect(ctx, ip.left, ip.top, ip.width, ip.height, 20);
      ctx.fill();
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.32)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      const sysNum = String(game.currentLevelIndex + 1).padStart(2, '0');
      const curStars = game.levelStars[env.sys.id] || 0;
      const starIcons = '★'.repeat(curStars) + '☆'.repeat(3 - curStars);
      ctx.fillStyle = '#f1f5f9';
      app.drawFittedText(ctx, `${sysNum}/${systemList.length} ${env.sys.name}  ${starIcons}`, ip.left + ip.width / 2, ip.top + 30, ip.width - 20, 32, {
        fontSize: 23,
        minFontSize: 16,
        fontWeight: '700',
        fontFamily: font,
      });
      ctx.fillStyle = '#93c5fd';
      app.drawFittedText(ctx, `星尘 ✦${game.totalStardust} · 停靠 ${game.dockCount} · ${env.sys.sector || ''}`, ip.left + ip.width / 2, ip.top + 63, ip.width - 20, 26, {
        fontSize: 18,
        minFontSize: 14,
        fontFamily: font,
      });

      // 中间状态 / 燃料胶囊
      if (ld.telemetryPill) {
        const tp = ld.telemetryPill;
        ctx.fillStyle = 'rgba(13, 27, 51, 0.68)';
        roundRect(ctx, tp.left, tp.top, tp.width, tp.height, 20);
        ctx.fill();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        if (levelState === 'flying') {
          const fuelPct = probe.maxFuel > 0 ? clamp(probe.fuel / probe.maxFuel, 0, 1) : 0;
          ctx.fillStyle = '#fde047';
          app.drawFittedText(ctx, `微推燃料 ${Math.round(fuelPct * 100)}% · 双击重置`, tp.left + tp.width / 2, tp.top + 26, tp.width - 20, 26, {
            fontSize: 19,
            minFontSize: 14,
            fontWeight: '700',
            fontFamily: font,
          });
          const barW = tp.width - 44;
          const barX = tp.left + 22;
          const barY = tp.top + 54;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
          roundRect(ctx, barX, barY, barW, 14, 7);
          ctx.fill();
          ctx.fillStyle = fuelPct > 0.25 ? '#38bdf8' : '#f87171';
          roundRect(ctx, barX, barY, Math.max(fuelPct > 0 ? 8 : 0, barW * fuelPct), 14, 7);
          ctx.fill();
        } else {
          ctx.fillStyle = '#f1f5f9';
          app.drawFittedText(ctx, env.sys.subtitle || '引力弹弓规划', tp.left + tp.width / 2, tp.top + 28, tp.width - 20, 28, {
            fontSize: 21,
            minFontSize: 15,
            fontWeight: '700',
            fontFamily: font,
          });
          ctx.fillStyle = statusColor;
          app.drawFittedText(ctx, statusMsg, tp.left + tp.width / 2, tp.top + 61, tp.width - 20, 24, {
            fontSize: 17,
            minFontSize: 13,
            fontFamily: font,
          });
        }
      }

      // 顶部 5 个圆角半透科技风按钮（明确区分普通按钮与主操作按钮）
      drawHudButton(ctx, ld.predictBtn, game.showPredictLine ? '预判:开' : '预判:关', game.showPredictLine ? '#7dd3fc' : '#94a3b8', false, font);
      drawHudButton(ctx, ld.hangarBtn, '涂装/图鉴', '#fde047', false, font);
      drawHudButton(ctx, ld.levelsBtn, '关卡', '#bae6fd', false, font);
      drawHudButton(ctx, ld.resetBtn, '重置', '#bae6fd', false, font);
      drawHudButton(ctx, ld.nextBtn, '下一关', '#ffffff', true, font);

      // 星图区极淡边框
      const a = ld.arena;
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.14)';
      ctx.lineWidth = 1.5;
      roundRect(ctx, a.left, a.top, a.width, a.height, 22);
      ctx.stroke();

      // 虫洞与陨石
      for (let i = 0; i < env.wormholes.length; i++) drawWormholePair(ctx, env.wormholes[i], bgTime);
      for (let i = 0; i < env.asteroids.length; i++) drawAsteroid(ctx, env.asteroids[i], bgTime);

      // 发射母星与绿光窗口（第一关【启明星港】窗口放大容错）
      const winScale = currentWindowScale();
      const inGreen = levelState === 'aim' && aimMode === 'orbit' && Math.abs(normalizeAngleDiff(orbitAngle, sweetAngle)) <= PERFECT_WINDOW_RAD * winScale;
      drawGreenWindow(ctx, env.launch.x, env.launch.y, env.launch.orbitR, sweetAngle, bgTime, inGreen, greenFlash, winScale);
      drawPlanet(ctx, env.homePlanet, bgTime);

      // 预判虚线
      if (levelState === 'aim' && game.showPredictLine && preview.points.length > 0) {
        drawTrajectory(ctx, preview.points, {
          color: inGreen || preview.willDock ? '#86efac' : '#bae6fd',
          alpha: inGreen || preview.willDock ? 0.65 : 0.36,
          radius: 3.0,
          step: 2,
        });
      }

      // 拖拽弹弓拉绳指示
      if (levelState === 'aim' && aimMode === 'custom' && activePointer && activePointer.mode === 'aim' && activePointer.moved) {
        const pullLen = clamp(aimPower * 120, 28, 120);
        const tailX = env.launch.x - Math.cos(aimAngle) * pullLen;
        const tailY = env.launch.y - Math.sin(aimAngle) * pullLen;
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(env.launch.x, env.launch.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();
        ctx.fillStyle = '#bae6fd';
        ctx.beginPath();
        ctx.arc(tailX, tailY, 7, 0, Math.PI * 2);
        ctx.fill();
      }

      // 引力行星、星星与空间站
      for (let i = 0; i < env.planets.length; i++) drawPlanet(ctx, env.planets[i], bgTime);
      for (let i = 0; i < env.stars.length; i++) drawStardust(ctx, env.stars[i], bgTime);
      drawStation(ctx, env.station, bgTime, dockGlow);

      // 飞行拖尾与飞船
      if (levelState === 'flying' || levelState === 'crashed' || levelState === 'cleared') {
        drawTrail(ctx, trail, flightGrade);
      }
      if (levelState !== 'crashed') {
        const boostNow = activePointer && activePointer.mode === 'boost' && activePointer.holdMs > 180 && probe.fuel > 0;
        drawProbe(ctx, probe.x, probe.y, probe.angle, levelState === 'flying' || boostNow, bgTime, inGreen);
      }

      drawParticles(ctx);

      // 浮现分级反馈文字
      if (popupTimer > 0 && popupText) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, popupTimer * 2.2);
        ctx.fillStyle = popupColor;
        app.drawFittedText(ctx, popupText, ld.cx, a.top + 54, 460, 54, {
          fontSize: 42,
          minFontSize: 28,
          fontWeight: '700',
          fontFamily: font,
        });
        ctx.restore();
      }

      // 结算画布（含本局完美弹射高光循环回放 + 预设抖音分享文案）
      if (levelState === 'cleared' || levelState === 'all-cleared') {
        renderSettlement(ctx, ld, font);
      }
    },
  };

  function drawHudButton(ctx, rect, label, textColor, primary, font) {
    ctx.fillStyle = primary ? 'rgba(14, 116, 164, 0.82)' : 'rgba(15, 28, 51, 0.65)';
    roundRect(ctx, rect.left, rect.top, rect.width, rect.height, 20);
    ctx.fill();
    ctx.strokeStyle = primary ? '#7dd3fc' : 'rgba(125, 211, 252, 0.32)';
    ctx.lineWidth = primary ? 2.4 : 1.5;
    ctx.stroke();
    ctx.fillStyle = textColor;
    app.drawFittedText(ctx, label, rect.left + rect.width / 2, rect.top + rect.height / 2, rect.width - 14, 34, {
      fontSize: 22,
      minFontSize: 15,
      fontWeight: primary ? '700' : '600',
      fontFamily: font,
    });
  }

  function renderSettlement(ctx, ld, font) {
    const b = ld.banner;
    ctx.fillStyle = 'rgba(9, 18, 35, 0.92)';
    roundRect(ctx, b.left, b.top, b.width, b.height, 28);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 左侧：本局高光弧线自动循环回放框
    const boxX = b.left + 24;
    const boxY = b.top + 24;
    const boxW = Math.floor(b.width * 0.42);
    const boxH = b.height - 134;
    ctx.fillStyle = '#091223';
    roundRect(ctx, boxX, boxY, boxW, boxH, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const hl = game.lastHighlight;
    if (hl && hl.points && hl.points.length > 2 && hl.bounds) {
      const bw = Math.max(1, hl.bounds.right - hl.bounds.left);
      const bh = Math.max(1, hl.bounds.bottom - hl.bounds.top);
      const mapPt = (x, y) => ({
        x: boxX + 16 + ((x - hl.bounds.left) / bw) * (boxW - 32),
        y: boxY + 26 + ((y - hl.bounds.top) / bh) * (boxH - 42),
      });

      // 微缩星球与空间站
      for (const pl of hl.planets || []) {
        const mp = mapPt(pl.x, pl.y);
        ctx.fillStyle = pl.color || '#d99b43';
        ctx.beginPath();
        ctx.arc(mp.x, mp.y, Math.max(6, pl.r * 0.25), 0, Math.PI * 2);
        ctx.fill();
      }
      if (hl.station) {
        const ms = mapPt(hl.station.x, hl.station.y);
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ms.x, ms.y, 9, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 循环播放高光弧线
      const prog = (replayTime % 2.2) / 2.2;
      const count = Math.max(2, Math.floor(prog * hl.points.length));
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const mp = mapPt(hl.points[i].x, hl.points[i].y);
        if (i === 0 || hl.points[i].jump) ctx.moveTo(mp.x, mp.y);
        else ctx.lineTo(mp.x, mp.y);
      }
      ctx.stroke();
      const head = mapPt(hl.points[count - 1].x, hl.points[count - 1].y);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(head.x, head.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#86efac';
    app.drawFittedText(ctx, '● 本局高光自动回放', boxX + boxW / 2, boxY + 14, boxW - 16, 22, {
      fontSize: 16,
      minFontSize: 13,
      fontFamily: font,
    });

    // 右侧：三星评价、得分记录、星球科普短句与预设抖音文案
    const rx = boxX + boxW + 24;
    const rw = b.left + b.width - rx - 24;
    const rcx = rx + rw / 2;

    ctx.fillStyle = '#4ade80';
    app.drawFittedText(
      ctx,
      levelState === 'all-cleared' ? '全星系制霸！' : `停靠「${env.sys.name}」成功`,
      rcx,
      b.top + 48,
      rw,
      40,
      { fontSize: 32, minFontSize: 22, fontWeight: '700', fontFamily: font },
    );

    ctx.fillStyle = '#fde047';
    app.drawFittedText(ctx, '★'.repeat(lastEarnedStars) + '☆'.repeat(3 - lastEarnedStars), rcx, b.top + 96, rw, 44, {
      fontSize: 40,
      minFontSize: 28,
      fontFamily: font,
    });

    ctx.fillStyle = '#f1f5f9';
    app.drawFittedText(ctx, `本局 ${lastRunScore} 分 · 最高 ${game.bestRunScore} 分 · 星尘 +${lastEarnedDust}`, rcx, b.top + 144, rw, 30, {
      fontSize: 21,
      minFontSize: 15,
      fontFamily: font,
    });

    if (unlockedFactText) {
      ctx.fillStyle = '#bae6fd';
      app.drawFittedText(ctx, `图鉴 · ${unlockedFactText}`, rcx, b.top + 188, rw, 44, {
        fontSize: 17,
        minFontSize: 13,
        fontFamily: font,
        maxLines: 2,
      });
    }

    // 预设抖音分享文案条
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    roundRect(ctx, rx, b.top + 224, rw, 54, 14);
    ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    app.drawFittedText(ctx, shareHint || `抖音文案：“${SHARE_CAPTION}”`, rcx, b.top + 251, rw - 16, 42, {
      fontSize: 17,
      minFontSize: 13,
      fontFamily: font,
      maxLines: 2,
    });

    // 底部 3 个操作按钮
    drawHudButton(ctx, ld.shareBtn, '保存高光文案', '#fde047', false, font);
    drawHudButton(ctx, ld.replayBtn, '重飞刷分', '#bae6fd', false, font);
    drawHudButton(ctx, ld.advanceBtn, levelState === 'all-cleared' ? '重新启航' : '下一星系', '#ffffff', true, font);
  }

  function renderHangar(ctx, ld, font) {
    const a = ld.arena;
    // 顶部标题条
    ctx.fillStyle = '#f1f5f9';
    app.drawFittedText(ctx, `太空机库 · 星尘 ✦${game.totalStardust} · 成就 ${game.achievements.length}/${ACHIEVEMENTS.length}`, ld.box.left + (ld.bw - 170) / 2, ld.box.top + 46, ld.bw - 190, 40, {
      fontSize: 28,
      minFontSize: 18,
      fontWeight: '700',
      fontFamily: font,
    });
    drawHudButton(ctx, ld.hangarCloseBtn, '返回星图', '#ffffff', true, font);

    // 左侧：飞船皮肤 + 拖尾样式
    ctx.fillStyle = '#7dd3fc';
    app.drawFittedText(ctx, '飞船涂装（点击解锁 / 装备）', a.left + 160, a.top + 18, 320, 26, {
      fontSize: 20,
      minFontSize: 15,
      fontWeight: '700',
      fontFamily: font,
    });

    for (const sc of ld.skinCards) {
      const unlocked = game.unlockedSkins.includes(sc.skin.id);
      const equipped = game.activeSkin === sc.skin.id;
      ctx.fillStyle = equipped ? 'rgba(56, 189, 248, 0.24)' : 'rgba(13, 27, 51, 0.72)';
      roundRect(ctx, sc.left, sc.top, sc.width, sc.height, 18);
      ctx.fill();
      ctx.strokeStyle = equipped ? '#4ade80' : 'rgba(125, 211, 252, 0.3)';
      ctx.lineWidth = equipped ? 2.5 : 1.5;
      ctx.stroke();

      ctx.fillStyle = sc.skin.rim;
      ctx.beginPath();
      ctx.arc(sc.left + 28, sc.top + sc.height / 2, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f1f5f9';
      app.drawFittedText(ctx, sc.skin.name, sc.left + sc.width / 2 + 12, sc.top + 32, sc.width - 56, 28, {
        fontSize: 21,
        minFontSize: 15,
        fontWeight: '700',
        fontFamily: font,
      });
      ctx.fillStyle = equipped ? '#4ade80' : unlocked ? '#bae6fd' : '#fde047';
      app.drawFittedText(ctx, equipped ? '已装备' : unlocked ? '点击装备' : `✦ ${sc.skin.cost} 解锁`, sc.left + sc.width / 2 + 12, sc.top + 64, sc.width - 56, 24, {
        fontSize: 17,
        minFontSize: 13,
        fontFamily: font,
      });
    }

    ctx.fillStyle = '#7dd3fc';
    app.drawFittedText(ctx, '轨迹拖尾样式', a.left + 110, a.top + 266, 220, 26, {
      fontSize: 20,
      minFontSize: 15,
      fontWeight: '700',
      fontFamily: font,
    });

    for (const tc of ld.trailCards) {
      const unlocked = game.unlockedTrails.includes(tc.trail.id);
      const equipped = game.activeTrail === tc.trail.id;
      ctx.fillStyle = equipped ? 'rgba(56, 189, 248, 0.24)' : 'rgba(13, 27, 51, 0.72)';
      roundRect(ctx, tc.left, tc.top, tc.width, tc.height, 18);
      ctx.fill();
      ctx.strokeStyle = equipped ? '#4ade80' : 'rgba(125, 211, 252, 0.3)';
      ctx.lineWidth = equipped ? 2.5 : 1.5;
      ctx.stroke();

      ctx.fillStyle = '#f1f5f9';
      app.drawFittedText(ctx, tc.trail.name, tc.left + tc.width / 2, tc.top + 32, tc.width - 14, 28, {
        fontSize: 19,
        minFontSize: 14,
        fontWeight: '700',
        fontFamily: font,
      });
      ctx.fillStyle = equipped ? '#4ade80' : unlocked ? '#bae6fd' : '#fde047';
      app.drawFittedText(ctx, equipped ? '使用中' : unlocked ? '切换' : `✦ ${tc.trail.cost}`, tc.left + tc.width / 2, tc.top + 64, tc.width - 14, 24, {
        fontSize: 16,
        minFontSize: 13,
        fontFamily: font,
      });
    }

    if (hangarMsg) {
      ctx.fillStyle = '#86efac';
      app.drawFittedText(ctx, hangarMsg, a.left + 260, a.top + 408, 520, 28, {
        fontSize: 18,
        minFontSize: 14,
        fontFamily: font,
      });
    }

    // 右侧：星球图鉴科普短句 + 成就徽章
    const cr = ld.codexRect;
    ctx.fillStyle = 'rgba(13, 27, 51, 0.68)';
    roundRect(ctx, cr.left, cr.top, cr.width, cr.height, 20);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#fde047';
    app.drawFittedText(ctx, `星球图鉴（已解锁 ${game.unlockedCodex.length}/${PLANET_CODEX.length}）`, cr.left + cr.width / 2, cr.top + 24, cr.width - 24, 26, {
      fontSize: 20,
      minFontSize: 15,
      fontWeight: '700',
      fontFamily: font,
    });

    const rowH = Math.min(38, Math.floor((cr.height - 96) / PLANET_CODEX.length));
    for (let i = 0; i < PLANET_CODEX.length; i++) {
      const p = PLANET_CODEX[i];
      const ok = game.unlockedCodex.includes(p.id);
      const ry = cr.top + 52 + i * rowH;
      ctx.fillStyle = ok ? p.color : '#334155';
      ctx.beginPath();
      ctx.arc(cr.left + 28, ry, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ok ? '#f1f5f9' : '#64748b';
      const line = ok ? `${p.name}：${p.fact}` : `${p.name}（停靠对应星区解锁科普）`;
      app.drawFittedText(ctx, line, cr.left + cr.width / 2 + 16, ry, cr.width - 60, rowH - 6, {
        fontSize: 15,
        minFontSize: 12,
        fontFamily: font,
      });
    }

    // 成就条
    const achY = cr.top + cr.height - 26;
    const achText = ACHIEVEMENTS.map((ac) => (game.achievements.includes(ac.id) ? `★${ac.name}` : `☆${ac.name}`)).join('  ');
    ctx.fillStyle = '#bae6fd';
    app.drawFittedText(ctx, achText, cr.left + cr.width / 2, achY, cr.width - 24, 34, {
      fontSize: 16,
      minFontSize: 12,
      fontFamily: font,
      maxLines: 2,
    });
  }

  function renderLevelList(ctx, ld, font) {
    ctx.fillStyle = '#f1f5f9';
    app.drawFittedText(
      ctx,
      `完整星图关卡 · 总星数 ★${totalStarsEarned()}/${systemList.length * 3} · 通关 ${game.clearedCount}/${systemList.length}`,
      ld.box.left + (ld.bw - 170) / 2,
      ld.box.top + 46,
      ld.bw - 190,
      40,
      { fontSize: 27, minFontSize: 18, fontWeight: '700', fontFamily: font },
    );
    drawHudButton(ctx, ld.hangarCloseBtn, '返回星图', '#ffffff', true, font);

    for (let i = 0; i < ld.levelCards.length; i++) {
      const lc = ld.levelCards[i];
      const sys = systemList[lc.index];
      if (!sys) continue;
      const isCur = lc.index === game.currentLevelIndex;
      const stars = game.levelStars[sys.id] || 0;
      const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);

      ctx.fillStyle = isCur ? 'rgba(14, 116, 164, 0.56)' : 'rgba(13, 27, 51, 0.72)';
      roundRect(ctx, lc.left, lc.top, lc.width, lc.height, 18);
      ctx.fill();
      ctx.strokeStyle = isCur ? '#4ade80' : stars > 0 ? 'rgba(125, 211, 252, 0.52)' : 'rgba(125, 211, 252, 0.24)';
      ctx.lineWidth = isCur ? 2.6 : 1.5;
      ctx.stroke();

      const num = String(lc.index + 1).padStart(2, '0');
      ctx.fillStyle = '#f1f5f9';
      app.drawFittedText(ctx, `${num} ${sys.name}`, lc.left + lc.width / 2, lc.top + lc.height * 0.30, lc.width - 16, 30, {
        fontSize: 22,
        minFontSize: 15,
        fontWeight: '700',
        fontFamily: font,
      });

      ctx.fillStyle = '#93c5fd';
      app.drawFittedText(ctx, sys.subtitle || sys.sector || '', lc.left + lc.width / 2, lc.top + lc.height * 0.58, lc.width - 16, 22, {
        fontSize: 16,
        minFontSize: 12,
        fontFamily: font,
      });

      ctx.fillStyle = stars > 0 ? '#fde047' : '#64748b';
      app.drawFittedText(ctx, starStr, lc.left + lc.width / 2, lc.top + lc.height * 0.82, lc.width - 16, 22, {
        fontSize: 19,
        minFontSize: 14,
        fontFamily: font,
      });
    }
  }
}
