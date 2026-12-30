// 详情页场景：星轨弹射横屏 1560×720 深空星图（12 大星系关卡 + 拖拽弹弓瞄准 + 飞行中长按微调推进 + 云存档星级）。
// 严格遵守安全区规范：全部 HUD 与控件避开边缘及右下角宿主声音开关，禁用 ctx.clip() 与逐帧渐变。
import {
  MAX_LAUNCH_SPEED,
  MIN_LAUNCH_SPEED,
  drawAsteroid,
  drawLaunchPad,
  drawParticles,
  drawPlanet,
  drawProbe,
  drawSpaceBackground,
  drawStardust,
  drawStation,
  drawTrail,
  drawTrajectory,
  drawWormholePair,
  game,
  predictTrajectory,
  roundRect,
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
  return MIN_LAUNCH_SPEED + (MAX_LAUNCH_SPEED - MIN_LAUNCH_SPEED) * clamp(power, 0.1, 1);
}

export function createScene() {
  let app = null;
  let bgCache = null;
  let bgTime = 0;
  let layoutData = null;

  // 当前星系实例状态（像素坐标系，随 layoutData 动态映射）
  let env = null;
  let levelState = 'aim'; // 'aim' | 'flying' | 'crashed' | 'cleared' | 'all-cleared'
  let aimAngle = -0.45;
  let aimPower = 0.68;
  let preview = { points: [], willDock: false, willCrash: false };
  let lastShotPoints = null;
  let probe = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, fuel: 1, maxFuel: 1, portalCooldown: 0 };
  let trail = [];
  let crashTimer = 0;
  let collectedInRun = 0;
  let lastEarnedStars = 0;
  let lastEarnedDust = 0;
  let statusMsg = '';
  let statusColor = '#7ef9ff';

  // 触控交互状态
  let activePointer = null; // { id, mode: 'drag'|'boost'|'btn', target, startX, startY, curX, curY, nearProbe, moved }

  function currentSystem() {
    if (!systemList.length) return null;
    const idx = clamp(game.currentLevelIndex, 0, systemList.length - 1);
    game.currentLevelIndex = idx;
    return systemList[idx];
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

    // 顶部右侧功能按钮组（全部位于顶部安全区，右下角完全留空避让宿主声音开关）
    const btnGap = 10;
    const nextW = landscape ? 116 : 96;
    const resetW = landscape ? 100 : 92;
    const showPrev = bw >= 860;
    const prevW = showPrev ? 116 : 0;

    const nextBtn = { left: box.right - padX - nextW, top: hudY, width: nextW, height: hudH };
    const resetBtn = { left: nextBtn.left - btnGap - resetW, top: hudY, width: resetW, height: hudH };
    const prevBtn = showPrev
      ? { left: resetBtn.left - btnGap - prevW, top: hudY, width: prevW, height: hudH }
      : null;

    const buttonsLeft = prevBtn ? prevBtn.left : resetBtn.left;
    const leftAvail = Math.max(200, buttonsLeft - (box.left + padX) - btnGap);
    const infoW = landscape ? Math.min(430, Math.floor(leftAvail * 0.50)) : leftAvail;
    const infoPill = { left: box.left + padX, top: hudY, width: infoW, height: hudH };

    const teleLeft = infoPill.left + infoPill.width + btnGap;
    const teleW = buttonsLeft - btnGap - teleLeft;
    const telemetryPill =
      landscape && teleW >= 180
        ? { left: teleLeft, top: hudY, width: teleW, height: hudH }
        : null;

    // 主星图舞台区域
    const arenaTop = hudY + hudH + 10;
    const arenaBottom = box.bottom - 10;
    const arena = {
      left: box.left + padX,
      top: arenaTop,
      right: box.right - padX,
      bottom: arenaBottom,
      width: Math.max(200, bw - padX * 2),
      height: Math.max(200, arenaBottom - arenaTop),
    };

    // 通关结算横幅与按钮（画布内居中，远离右下角声音键）
    const bannerW = Math.min(640, arena.width - 32);
    const bannerH = Math.min(340, arena.height - 28);
    const banner = {
      left: cx - bannerW / 2,
      top: arena.top + (arena.height - bannerH) / 2,
      width: bannerW,
      height: bannerH,
    };
    const bBtnGap = 20;
    const bBtnW = Math.max(150, Math.floor((bannerW - 56 - bBtnGap) / 2));
    const bBtnY = banner.top + banner.height - 104;
    const replayBtn = { left: cx - bBtnW - bBtnGap / 2, top: bBtnY, width: bBtnW, height: 88 };
    const advanceBtn = { left: cx + bBtnGap / 2, top: bBtnY, width: bBtnW, height: 88 };

    return {
      box,
      bw,
      bh,
      cx,
      landscape,
      infoPill,
      telemetryPill,
      prevBtn,
      resetBtn,
      nextBtn,
      arena,
      banner,
      replayBtn,
      advanceBtn,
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
      color: wh.color || '#00e5ff',
    }));

    return {
      sys,
      scale,
      launch,
      station,
      planets,
      stars,
      asteroids,
      wormholes,
      bounds: { left: a.left, top: a.top, right: a.right, bottom: a.bottom },
    };
  }

  function refreshPreview() {
    if (!env) return;
    const spd = speedFromPower(aimPower);
    preview = predictTrajectory(
      env.launch.x,
      env.launch.y,
      Math.cos(aimAngle) * spd,
      Math.sin(aimAngle) * spd,
      env,
      104,
      0.024,
    );
  }

  function loadLevel(index, keepLastShot = false) {
    if (!systemList.length) return;
    game.currentLevelIndex = ((index % systemList.length) + systemList.length) % systemList.length;
    const sys = currentSystem();
    if (!layoutData) layoutData = computeLayout();
    env = buildEnvironment(layoutData, false);
    if (!env) return;

    levelState = 'aim';
    aimAngle = sys.launch.defaultAngle ?? -0.45;
    aimPower = sys.launch.defaultPower ?? 0.7;
    if (!keepLastShot) lastShotPoints = null;
    probe = {
      x: env.launch.x,
      y: env.launch.y,
      vx: 0,
      vy: 0,
      angle: aimAngle,
      fuel: sys.fuel ?? 1.0,
      maxFuel: sys.fuel ?? 1.0,
      portalCooldown: 0,
    };
    trail = [];
    collectedInRun = 0;
    crashTimer = 0;
    statusMsg = sys.hint || '向后拖拽蓄力瞄准 · 飞行中按住微调推进';
    statusColor = '#7ef9ff';
    refreshPreview();
  }

  function resetProbeToLaunch(msg, color) {
    if (!env) return;
    const sys = env.sys;
    levelState = 'aim';
    for (let i = 0; i < env.stars.length; i++) env.stars[i].collected = false;
    collectedInRun = 0;
    trail = [];
    probe = {
      x: env.launch.x,
      y: env.launch.y,
      vx: 0,
      vy: 0,
      angle: aimAngle,
      fuel: sys.fuel ?? 1.0,
      maxFuel: sys.fuel ?? 1.0,
      portalCooldown: 0,
    };
    statusMsg = msg || sys.hint || '向后拖拽蓄力瞄准 · 飞行中按住微调推进';
    statusColor = color || '#7ef9ff';
    refreshPreview();
  }

  function launchProbe() {
    if (!env || levelState !== 'aim') return;
    const spd = speedFromPower(aimPower);
    probe.x = env.launch.x;
    probe.y = env.launch.y;
    probe.vx = Math.cos(aimAngle) * spd;
    probe.vy = Math.sin(aimAngle) * spd;
    probe.angle = aimAngle;
    probe.fuel = env.sys.fuel ?? 1.0;
    probe.maxFuel = env.sys.fuel ?? 1.0;
    probe.portalCooldown = 0;
    lastShotPoints = preview.points.slice();
    trail = [{ x: probe.x, y: probe.y, boost: false }];
    levelState = 'flying';
    statusMsg = '探针加速航行中！按住屏幕任意区域启动微调推进';
    statusColor = '#fde68a';
    app.audio.playSfx('launch', 0.74);
    app.vibrate();
    spawnParticles(probe.x, probe.y, '#7ef9ff', 16, 70, 210);
  }

  function inRect(p, r) {
    return r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
  }

  return {
    mount(hostApp) {
      app = hostApp;
      bgCache = app.createLayerCache();
      activePointer = null;
      layoutData = computeLayout();
      loadLevel(game.currentLevelIndex, false);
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
            probe.x = env.launch.x;
            probe.y = env.launch.y;
            refreshPreview();
          } else if (levelState === 'flying' || levelState === 'crashed') {
            resetProbeToLaunch('视口已切换，探针已归位重发', '#7ef9ff');
          }
        }
      }
    },

    update(dt) {
      bgTime += dt;
      updateParticles(dt);
      if (!app || !env) return true;

      if (levelState === 'crashed') {
        crashTimer -= dt;
        if (crashTimer <= 0) {
          resetProbeToLaunch('参考淡蓝上次星轨微调角度与推力！', '#bae6fd');
        }
        return true;
      }

      if (levelState !== 'flying') return true;

      const boostActive = activePointer && activePointer.mode === 'boost' && probe.fuel > 0;
      const res = stepOrbitPhysics(probe, env, dt, { substeps: 4, boost: boostActive });

      trail.push({ x: probe.x, y: probe.y, boost: Boolean(boostActive) });
      if (trail.length > 72) trail.shift();
      if (boostActive) {
        spawnThrusterParticle(probe.x, probe.y, probe.angle, '#ffd166');
      } else if (Math.random() < 0.45) {
        spawnThrusterParticle(probe.x, probe.y, probe.angle, '#38bdf8');
      }

      if (res.teleported) {
        app.audio.playSfx('star', 0.65);
        app.vibrate();
        spawnParticles(res.teleported.x, res.teleported.y, res.teleported.color, 18, 70, 210);
        statusMsg = '虫洞折跃成功！继续引导探针入港';
        statusColor = res.teleported.color;
      }

      if (res.collectedStar) {
        collectedInRun += 1;
        app.store.addStardust(10);
        app.audio.playSfx('star', 0.75);
        app.vibrate();
        spawnParticles(res.collectedStar.x, res.collectedStar.y, '#ffd166', 16, 65, 190);
      }

      if (res.status === 'docked') {
        const starsEarned = collectedInRun >= 3 ? 3 : collectedInRun >= 1 ? 2 : 1;
        const dockBonus = 25 + starsEarned * 15;
        lastEarnedStars = starsEarned;
        lastEarnedDust = dockBonus + collectedInRun * 10;
        app.store.addStardust(dockBonus);
        app.store.recordLevelStars(env.sys.id, starsEarned);
        app.store.saveProgress();
        app.audio.playSfx('dock', 0.8);
        app.vibrate();
        spawnParticles(env.station.x, env.station.y, '#00f59b', 28, 90, 270);
        spawnParticles(env.station.x, env.station.y, '#ffd166', 18, 60, 210);

        const isLast = game.currentLevelIndex >= systemList.length - 1;
        levelState = isLast && game.clearedCount >= systemList.length ? 'all-cleared' : 'cleared';
        statusMsg = `成功停靠「${env.sys.name}」！获得 ${starsEarned} 星评价`;
        statusColor = '#00f59b';
        activePointer = null;
      } else if (res.status !== 'flying') {
        app.audio.playSfx('fail', 0.68);
        app.vibrate();
        spawnParticles(probe.x, probe.y, '#ff4d6d', 20, 70, 220);
        levelState = 'crashed';
        crashTimer = 0.95;
        activePointer = null;
        if (res.status === 'crashed-planet') {
          statusMsg = '坠入引力井！正在重置探针…';
        } else if (res.status === 'crashed-asteroid') {
          statusMsg = '撞击小行星带！正在重置探针…';
        } else {
          statusMsg = '偏离深空航道！正在重置探针…';
        }
        statusColor = '#fda4af';
      }

      return true;
    },

    onPointer(type, p, e) {
      if (!app || !app.box) return;
      const ld = layoutData || computeLayout();
      if (!ld || !env) return;

      if (type === 'pointerdown') {
        // 仅响应安全区 app.box 内起手，避开系统边缘与右下角声音键
        if (!inRect(p, { left: ld.box.left, top: ld.box.top, width: ld.bw, height: ld.bh })) {
          return;
        }

        // 通关/全通结算横幅按钮
        if (levelState === 'cleared' || levelState === 'all-cleared') {
          if (inRect(p, ld.replayBtn)) {
            activePointer = { id: e.pointerId, mode: 'btn', target: 'replay' };
            return;
          }
          if (inRect(p, ld.advanceBtn)) {
            activePointer = { id: e.pointerId, mode: 'btn', target: 'advance' };
            return;
          }
        }

        // 顶部 HUD 按钮
        if (ld.prevBtn && inRect(p, ld.prevBtn)) {
          activePointer = { id: e.pointerId, mode: 'btn', target: 'prev' };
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

        // 星图操作区：瞄准拖拽 / 飞行微调推进
        if (inRect(p, ld.arena)) {
          if (levelState === 'aim') {
            const nearProbe = Math.hypot(p.x - env.launch.x, p.y - env.launch.y) <= 185;
            activePointer = {
              id: e.pointerId,
              mode: 'drag',
              startX: p.x,
              startY: p.y,
              curX: p.x,
              curY: p.y,
              nearProbe,
              moved: false,
            };
            return;
          }
          if (levelState === 'flying') {
            activePointer = { id: e.pointerId, mode: 'boost' };
            if (probe.fuel > 0) {
              statusMsg = '微调推进器点火中！';
              statusColor = '#ffd166';
            }
            return;
          }
          if (levelState === 'crashed') {
            resetProbeToLaunch('探针已立即复位，继续弹射！', '#7ef9ff');
            return;
          }
        }
        return;
      }

      if (!activePointer || e.pointerId !== activePointer.id) return;

      if (type === 'pointermove') {
        if (activePointer.mode === 'drag' && levelState === 'aim') {
          activePointer.curX = p.x;
          activePointer.curY = p.y;
          const dx = activePointer.nearProbe ? env.launch.x - p.x : activePointer.startX - p.x;
          const dy = activePointer.nearProbe ? env.launch.y - p.y : activePointer.startY - p.y;
          const dist = Math.hypot(dx, dy);
          if (dist >= 14) {
            activePointer.moved = true;
            aimAngle = Math.atan2(dy, dx);
            aimPower = clamp((dist - 12) / 215, 0.14, 1.0);
            probe.angle = aimAngle;
            refreshPreview();
            const pct = Math.round(aimPower * 100);
            statusMsg = preview.willDock
              ? `推力 ${pct}% · 航道已锁定空间站！松手弹射`
              : `推力 ${pct}% · 拖拽微调角度，松手弹射`;
            statusColor = preview.willDock ? '#00f59b' : '#7ef9ff';
          }
        }
        return;
      }

      if (type === 'pointerup') {
        const ptr = activePointer;
        activePointer = null;

        if (ptr.mode === 'btn') {
          if (ptr.target === 'prev' && ld.prevBtn && inRect(p, ld.prevBtn)) {
            loadLevel(game.currentLevelIndex - 1, false);
            app.audio.playSfx('star', 0.45);
          } else if (ptr.target === 'next' && inRect(p, ld.nextBtn)) {
            loadLevel(game.currentLevelIndex + 1, false);
            app.audio.playSfx('star', 0.45);
          } else if (ptr.target === 'reset' && inRect(p, ld.resetBtn)) {
            resetProbeToLaunch('已重置本关，向后拖拽蓄力弹射', '#7ef9ff');
            app.audio.playSfx('launch', 0.4);
          } else if (ptr.target === 'replay' && inRect(p, ld.replayBtn)) {
            loadLevel(game.currentLevelIndex, false);
            app.audio.playSfx('launch', 0.5);
          } else if (ptr.target === 'advance' && inRect(p, ld.advanceBtn)) {
            const nextIdx = levelState === 'all-cleared' ? 0 : game.currentLevelIndex + 1;
            loadLevel(nextIdx, false);
            app.audio.playSfx('star', 0.55);
          }
          return;
        }

        if (ptr.mode === 'drag' && levelState === 'aim') {
          launchProbe();
        }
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

      // 离屏缓存静态深空星图背景，保证横屏 60fps 流畅度
      if (bgCache) {
        bgCache.resize(logicalW, logicalH, app.dpr);
        if (bgCache.dirty) {
          bgCache.render(
            ctx,
            (bctx) => {
              drawSpaceBackground(bctx, bgCache.canvas.width, bgCache.canvas.height, 0, true);
            },
            null,
            null,
          );
        } else {
          bgCache.restore(ctx, null);
        }
      } else {
        drawSpaceBackground(ctx, cw, ch, bgTime, false);
      }

      if (!app.box) return;
      const ld = layoutData || computeLayout();
      if (!ld || !env) return;

      const font = app.font;
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 星图主舞台边框（科技感浅青细边）
      const a = ld.arena;
      ctx.fillStyle = 'rgba(7, 12, 32, 0.36)';
      roundRect(ctx, a.left, a.top, a.width, a.height, 20);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 绘制虫洞配对与天体
      for (let i = 0; i < env.wormholes.length; i++) {
        drawWormholePair(ctx, env.wormholes[i], bgTime);
      }
      for (let i = 0; i < env.planets.length; i++) {
        drawPlanet(ctx, env.planets[i], bgTime);
      }
      for (let i = 0; i < env.asteroids.length; i++) {
        drawAsteroid(ctx, env.asteroids[i], bgTime);
      }
      for (let i = 0; i < env.stars.length; i++) {
        drawStardust(ctx, env.stars[i], bgTime);
      }

      // 发射基座 & 目标空间站
      drawLaunchPad(ctx, env.launch.x, env.launch.y, bgTime);
      drawStation(ctx, env.station, bgTime);

      // 瞄准阶段：上次星轨幽灵参考线 + 当前实时物理预测星轨 + 弹弓拉伸线
      if (levelState === 'aim') {
        if (lastShotPoints && lastShotPoints.length > 0) {
          drawTrajectory(ctx, lastShotPoints, { color: 'rgba(148, 163, 184, 0.55)', alpha: 0.45, radius: 2.6, step: 3 });
        }
        const trajColor = preview.willDock ? '#00f59b' : preview.willCrash ? '#fda4af' : '#7ef9ff';
        drawTrajectory(ctx, preview.points, {
          color: trajColor,
          alpha: preview.willDock ? 0.96 : 0.82,
          radius: preview.willDock ? 4.6 : 3.8,
          step: 2,
        });

        // 弹弓蓄力拉力指示（拖拽时高亮，静止时显示短蓄力标尺）
        const pullLen = 28 + aimPower * 124;
        const backX = env.launch.x - Math.cos(aimAngle) * pullLen;
        const backY = env.launch.y - Math.sin(aimAngle) * pullLen;
        const dragging = activePointer && activePointer.mode === 'drag';
        ctx.strokeStyle = dragging ? '#ffd166' : 'rgba(126, 249, 255, 0.55)';
        ctx.lineWidth = dragging ? 4 : 2.5;
        ctx.beginPath();
        ctx.moveTo(env.launch.x, env.launch.y);
        ctx.lineTo(backX, backY);
        ctx.stroke();

        ctx.fillStyle = dragging ? '#ffd166' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(backX, backY, dragging ? 10 : 6.5, 0, Math.PI * 2);
        ctx.fill();

        // 发射台推力百分比标签
        const pct = Math.round(aimPower * 100);
        ctx.fillStyle = dragging ? '#ffd166' : '#bae6fd';
        app.drawFittedText(ctx, `推力 ${pct}%`, env.launch.x, env.launch.y + 44, 128, 24, {
          fontSize: 20,
          minFontSize: 15,
          fontWeight: '700',
          fontFamily: font,
        });
      } else {
        drawTrail(ctx, trail);
      }

      // 探针本体
      if (levelState !== 'crashed') {
        const thrusting = levelState === 'flying' && activePointer?.mode === 'boost' && probe.fuel > 0;
        drawProbe(ctx, probe.x, probe.y, probe.angle, levelState === 'flying' ? true : thrusting, bgTime);
      }

      drawParticles(ctx);

      // 顶部 HUD 信息胶囊（左侧）
      const ip = ld.infoPill;
      ctx.fillStyle = 'rgba(12, 20, 48, 0.88)';
      roundRect(ctx, ip.left, ip.top, ip.width, ip.height, 20);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      const sysNum = String(game.currentLevelIndex + 1).padStart(2, '0');
      const sysTotal = String(systemList.length).padStart(2, '0');
      const bestOnThis = game.levelStars[env.sys.id] || 0;
      const starMarks = '★'.repeat(bestOnThis) + '☆'.repeat(3 - bestOnThis);
      ctx.fillStyle = '#7ef9ff';
      app.drawFittedText(
        ctx,
        `星系 ${sysNum}/${sysTotal} · ${env.sys.name}  ${starMarks}`,
        ip.left + ip.width / 2,
        ip.top + 28,
        ip.width - 24,
        32,
        { fontSize: 24, minFontSize: 16, fontWeight: '700', fontFamily: font },
      );

      ctx.fillStyle = '#e2f4ff';
      app.drawFittedText(
        ctx,
        `星尘 ✦ ${game.totalStardust}   总星数 ★ ${totalStarsEarned()}/${systemList.length * 3}   通关 ${game.clearedCount}/${systemList.length}`,
        ip.left + ip.width / 2,
        ip.top + 62,
        ip.width - 24,
        28,
        { fontSize: 20, minFontSize: 14, fontFamily: font },
      );

      // 顶部 HUD 中央遥测/燃料胶囊
      if (ld.telemetryPill) {
        const tp = ld.telemetryPill;
        ctx.fillStyle = 'rgba(12, 20, 48, 0.86)';
        roundRect(ctx, tp.left, tp.top, tp.width, tp.height, 20);
        ctx.fill();
        ctx.strokeStyle = levelState === 'flying' ? '#ffd166' : 'rgba(126, 249, 255, 0.35)';
        ctx.lineWidth = 2;
        ctx.stroke();

        if (levelState === 'flying') {
          const fuelRatio = probe.maxFuel > 0 ? clamp(probe.fuel / probe.maxFuel, 0, 1) : 0;
          ctx.fillStyle = '#ffd166';
          app.drawFittedText(
            ctx,
            fuelRatio > 0 ? '按住星图喷射微调推进' : '推进燃料耗尽 · 惯性滑行',
            tp.left + tp.width / 2,
            tp.top + 26,
            tp.width - 24,
            26,
            { fontSize: 20, minFontSize: 15, fontWeight: '700', fontFamily: font },
          );
          const barW = tp.width - 40;
          const barX = tp.left + 20;
          const barY = tp.top + 52;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
          roundRect(ctx, barX, barY, barW, 16, 8);
          ctx.fill();
          ctx.fillStyle = fuelRatio > 0.28 ? '#00f59b' : '#ff4d6d';
          if (fuelRatio > 0.01) {
            roundRect(ctx, barX, barY, Math.max(12, barW * fuelRatio), 16, 8);
            ctx.fill();
          }
        } else {
          ctx.fillStyle = '#fde68a';
          app.drawFittedText(ctx, env.sys.subtitle || '引力弹弓航道', tp.left + tp.width / 2, tp.top + 26, tp.width - 24, 26, {
            fontSize: 20,
            minFontSize: 15,
            fontWeight: '700',
            fontFamily: font,
          });
          ctx.fillStyle = statusColor;
          app.drawFittedText(ctx, statusMsg, tp.left + tp.width / 2, tp.top + 60, tp.width - 24, 30, {
            fontSize: 19,
            minFontSize: 14,
            fontFamily: font,
          });
        }
      }

      // 顶部 HUD 右侧按钮组（上一关 / 重飞 / 下一关，尺寸均 >= 88）
      drawHudButton(ctx, ld.prevBtn, '上一关', '#1e293b', '#38bdf8', activePointer?.target === 'prev', font);
      drawHudButton(ctx, ld.resetBtn, '重飞', '#1e293b', '#ffd166', activePointer?.target === 'reset', font);
      drawHudButton(ctx, ld.nextBtn, '下一关', '#1d4ed8', '#7ef9ff', activePointer?.target === 'next', font);

      // 局内通关 / 全星域通关结算横幅（纯画布绘制，无系统弹窗）
      if (levelState === 'cleared' || levelState === 'all-cleared') {
        const b = ld.banner;
        ctx.fillStyle = 'rgba(7, 11, 30, 0.94)';
        roundRect(ctx, b.left, b.top, b.width, b.height, 28);
        ctx.fill();
        ctx.strokeStyle = levelState === 'all-cleared' ? '#ffd166' : '#00f59b';
        ctx.lineWidth = 3.5;
        ctx.stroke();

        const isGrand = levelState === 'all-cleared';
        ctx.fillStyle = isGrand ? '#ffd166' : '#00f59b';
        app.drawFittedText(
          ctx,
          isGrand ? '✦ 全星域通关 · 引力逃逸大师 ✦' : `停靠成功 · ${env.sys.name}`,
          ld.cx,
          b.top + 52,
          b.width - 48,
          44,
          { fontSize: 34, minFontSize: 22, fontWeight: '700', fontFamily: font },
        );

        // 3 颗评价星章
        const starY = b.top + 114;
        for (let i = 0; i < 3; i++) {
          const sx = ld.cx + (i - 1) * 68;
          const lit = i < lastEarnedStars;
          ctx.fillStyle = lit ? '#ffd166' : 'rgba(148, 163, 184, 0.25)';
          ctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const ang = -Math.PI / 2 + (Math.PI * k) / 5;
            const rad = k % 2 === 0 ? 24 : 10;
            const px = sx + Math.cos(ang) * rad;
            const py = starY + Math.sin(ang) * rad;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          if (lit) {
            ctx.strokeStyle = '#fffbeb';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }

        ctx.fillStyle = '#e0f2fe';
        app.drawFittedText(
          ctx,
          `本次收获 +${lastEarnedDust} 星尘 · 累计 星尘 ✦ ${game.totalStardust}`,
          ld.cx,
          b.top + 172,
          b.width - 48,
          32,
          { fontSize: 24, minFontSize: 17, fontWeight: '700', fontFamily: font },
        );

        ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
        app.drawFittedText(
          ctx,
          `全星图进度：已通关 ${game.clearedCount}/${systemList.length} 星系 · 总星数 ★ ${totalStarsEarned()}/${systemList.length * 3}`,
          ld.cx,
          b.top + 208,
          b.width - 48,
          28,
          { fontSize: 20, minFontSize: 15, fontFamily: font },
        );

        drawHudButton(ctx, ld.replayBtn, '重飞本关', '#1e293b', '#38bdf8', activePointer?.target === 'replay', font);
        drawHudButton(
          ctx,
          ld.advanceBtn,
          isGrand ? '重新启航' : '下一星系',
          '#059669',
          '#00f59b',
          activePointer?.target === 'advance',
          font,
        );
      }
    },
  };

  function drawHudButton(ctx, rect, label, fill, stroke, pressed, font) {
    if (!rect) return;
    const dy = pressed ? 3 : 0;
    ctx.fillStyle = fill;
    roundRect(ctx, rect.left, rect.top + dy, rect.width, rect.height - dy, 20);
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = pressed ? 3.5 : 2.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    app.drawFittedText(ctx, label, rect.left + rect.width / 2, rect.top + dy + (rect.height - dy) / 2, rect.width - 16, 40, {
      fontSize: 25,
      minFontSize: 18,
      fontWeight: '700',
      fontFamily: font,
    });
  }
}
