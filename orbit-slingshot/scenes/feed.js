// Feed 场景：星轨弹射竖屏 720×1560 轻量化快捷游玩体验（独立可玩，无需强制跳横屏）。
// - 首屏主标题：「看准绿光 → 点击屏幕发射」，小字：「绿光窗口亮起时轻点屏幕」
// - 首次进入自动循环演示：绿光脉动 → 一闪而过的点击提示光圈 → 完美弹射 → 引力弧线吃星 → 停靠光晕
// - 玩家完成第一次成功弹射后，永久隐藏点击提示光圈（云存档记录）
// - 飞行中单击防误触不打断；第一关放大绿光时间窗口，容错更高
// - 底部仅保留低视觉权重按钮「打开完整星图」，不抢夺主玩法
import {
  PERFECT_WINDOW_RAD,
  drawGreenWindow,
  drawParticles,
  drawPlanet,
  drawProbe,
  drawSpaceBackground,
  drawStardust,
  drawStation,
  drawTapHintRing,
  drawTrail,
  drawTrajectory,
  evaluateLaunchTiming,
  game,
  normalizeAngleDiff,
  predictTrajectory,
  roundRect,
  solveSweetSpotAngle,
  spawnParticles,
  spawnThrusterParticle,
  stepOrbitPhysics,
  updateParticles,
} from '../orbit.js';

const TAP_SLOP = 24;
const TAP_TIME = 750;
const ENTRY_MIN_WIDTH = 160;
const FEED_LAUNCH_SPEED = 475;
const ORBIT_RADIUS = 70;
const ORBIT_ANGULAR_SPEED = 1.12;
const DEMO_TAP_AT = 0.45; // 演示开始 0.45s 闪现点击光圈并触发完美弹射

export function createScene() {
  let app = null;
  let press = null;
  let cachedBox = null;
  let cachedMetrics = null;
  let bgTime = 0;

  let stageVariant = 0;
  let orbitAngle = -Math.PI * 0.78;
  let sweetAngle = -Math.PI * 0.72;
  let mode = 'demo'; // 'demo' | 'orbit' | 'flying' | 'resetting'
  let demoPhase = 'approach'; // 'approach' | 'fly' | 'pause'
  let demoTimer = 0;
  let tapHintProgress = 0;
  let resetTimer = 0;
  let greenFlash = 0;
  let dockGlow = 0;

  let flightGrade = 'normal'; // 'perfect' | 'normal' | 'fail'
  let launchTimingHint = '';
  let popupText = '';
  let popupColor = '#4ade80';
  let popupTimer = 0;
  let statusLine = '绿光窗口亮起时轻点屏幕';
  let statusTone = 'rgba(203, 213, 225, 0.86)';

  let probe = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, fuel: 0, portalCooldown: 0 };
  let trail = [];
  let stageStars = [];
  let previewCache = { points: [], willDock: false, willCrash: false };

  function currentWindowScale() {
    // 第一关（初始近地星港）放大绿光窗口，让新手更容易打出成功/完美弹射
    return game.dockCount === 0 && stageVariant === 0 ? 1.65 : 1.15;
  }

  function metrics() {
    const box = app.box;
    const safe = app.safe || box;
    if (cachedBox === box && cachedMetrics) return cachedMetrics;

    const safeW = safe.right - safe.left;
    const safeH = safe.bottom - safe.top;
    const cx = (safe.left + safe.right) / 2;

    const titleY = safe.top + Math.min(46, safeH * 0.05);
    const subY = titleY + 46;
    const statsY = subY + 32;
    const headerBand = app.centeredBand(safe.top, statsY + 26);

    // 底部「打开完整星图」按钮：视觉权重压低，圆角半透科技感，不抢夺主玩法
    const entryBox = app.placeCenteredHitbox({
      width: Math.min(310, safeW - 40),
      height: 88,
      preferredY: safe.bottom - 44 - 30,
      hardMinWidth: ENTRY_MIN_WIDTH,
      minHeight: 88,
      bottomGap: 30,
    });
    const entry = { left: entryBox.x, top: entryBox.y, width: entryBox.width, height: entryBox.height };

    // 左上角轻量化「预判线」开关（>= 88×88 热区）
    const toggleBtn = {
      left: safe.left + 6,
      top: statsY + 8,
      width: 110,
      height: 88,
    };

    const stageTop = statsY + 46;
    const stageBottom = entry.top - 22;
    const stageH = Math.max(290, stageBottom - stageTop);
    const dir = stageVariant % 2 === 0 ? 1 : -1;

    // 蓝色岩石母星
    const homePlanet = {
      x: cx - Math.min(104, safeW * 0.20) * dir,
      y: stageBottom - stageH * 0.21,
      r: 36,
      mass: 0.4,
      kind: 'terran',
      color: '#4f8fd6',
      glow: '#93c5fd',
      ring: false,
    };

    // 带环土黄色气态行星
    const relayPlanet = {
      x: cx + Math.min(88, safeW * 0.17) * dir,
      y: stageTop + stageH * 0.48,
      r: 44,
      mass: 0.94,
      kind: 'gold',
      color: '#d99b43',
      glow: '#f3cf8a',
      ring: true,
    };

    const station = {
      x: cx + Math.min(20, safeW * 0.04) * dir,
      y: stageTop + stageH * 0.14,
      r: 32,
    };

    const bounds = {
      left: safe.left - 80,
      top: stageTop - 60,
      right: safe.right + 80,
      bottom: stageBottom + 80,
    };

    const solved = solveSweetSpotAngle(
      homePlanet,
      ORBIT_RADIUS,
      FEED_LAUNCH_SPEED,
      dir,
      {
        planets: [relayPlanet],
        asteroids: [],
        wormholes: [],
        station,
        bounds,
      },
    );

    const arcPts = solved.bestPreview?.points || [];
    let starTemplates;
    if (arcPts.length >= 16) {
      const i1 = Math.floor(arcPts.length * 0.28);
      const i2 = Math.floor(arcPts.length * 0.54);
      const i3 = Math.floor(arcPts.length * 0.78);
      starTemplates = [
        { x: arcPts[i1].x, y: arcPts[i1].y },
        { x: arcPts[i2].x, y: arcPts[i2].y },
        { x: arcPts[i3].x, y: arcPts[i3].y },
      ];
    } else {
      starTemplates = [
        { x: cx - 54 * dir, y: stageTop + stageH * 0.46 },
        { x: cx - 32 * dir, y: stageTop + stageH * 0.30 },
        { x: cx - 8 * dir, y: stageTop + stageH * 0.20 },
      ];
    }

    sweetAngle = solved.sweetAngle;

    cachedBox = box;
    cachedMetrics = {
      cx,
      headerBand,
      titleY,
      subY,
      statsY,
      stageTop,
      stageBottom,
      stageH,
      homePlanet,
      relayPlanet,
      station,
      starTemplates,
      bounds,
      toggleBtn,
      entry,
      dir,
      sweetAngle: solved.sweetAngle,
    };
    return cachedMetrics;
  }

  function resetStageStars(m) {
    stageStars = m.starTemplates.map((s) => ({ x: s.x, y: s.y, collected: false }));
  }

  function showPopup(text, color, dur = 1.15) {
    popupText = text;
    popupColor = color;
    popupTimer = dur;
  }

  function syncOrbitProbe(m) {
    const hp = m.homePlanet;
    const dir = m.dir;
    probe.x = hp.x + Math.cos(orbitAngle) * ORBIT_RADIUS;
    probe.y = hp.y + Math.sin(orbitAngle) * ORBIT_RADIUS;
    const tangentAngle = orbitAngle + (Math.PI / 2) * dir;
    probe.vx = Math.cos(tangentAngle) * FEED_LAUNCH_SPEED;
    probe.vy = Math.sin(tangentAngle) * FEED_LAUNCH_SPEED;
    probe.angle = tangentAngle;
    probe.portalCooldown = 0;

    if (game.showPredictLine) {
      previewCache = predictTrajectory(
        probe.x,
        probe.y,
        probe.vx,
        probe.vy,
        {
          planets: [m.relayPlanet],
          asteroids: [],
          wormholes: [],
          station: m.station,
          bounds: m.bounds,
        },
        72,
        0.022,
      );
    } else {
      previewCache = { points: [], willDock: false, willCrash: false };
    }
  }

  function beginOrbit(m, hintText, hintTone) {
    mode = 'orbit';
    tapHintProgress = 0;
    resetTimer = 0;
    trail = [];
    flightGrade = 'normal';
    resetStageStars(m);
    orbitAngle = m.sweetAngle - 1.05 * m.dir;
    syncOrbitProbe(m);
    if (hintText) {
      statusLine = hintText;
      statusTone = hintTone || 'rgba(203, 213, 225, 0.86)';
    }
  }

  function startDemoLoop(m) {
    mode = 'demo';
    demoPhase = 'approach';
    demoTimer = 0;
    tapHintProgress = 0;
    flightGrade = 'perfect';
    greenFlash = 0;
    dockGlow = 0;
    trail = [];
    resetStageStars(m);
    orbitAngle = m.sweetAngle - ORBIT_ANGULAR_SPEED * DEMO_TAP_AT * m.dir;
    syncOrbitProbe(m);
    statusLine = '绿光窗口亮起时轻点屏幕';
    statusTone = 'rgba(203, 213, 225, 0.88)';
  }

  function fireTangentLaunch() {
    const m = metrics();
    if (mode === 'demo') {
      // 玩家在自动演示中点击：立即接管游玩；如果刚好在绿光附近点击则直接发射！
      if (demoPhase === 'approach' && Math.abs(normalizeAngleDiff(orbitAngle, m.sweetAngle)) <= PERFECT_WINDOW_RAD * currentWindowScale()) {
        // 直接顺势发射
      } else {
        beginOrbit(m, '轮到你了！看准绿光轻点屏幕', '#7dd3fc');
        return;
      }
    }

    // 防误触：飞行中单击不打断、不重置轨道
    if (mode === 'flying') {
      return;
    }

    if (mode === 'resetting') {
      beginOrbit(m, '绿光窗口亮起时轻点屏幕', 'rgba(203, 213, 225, 0.86)');
      return;
    }

    const winScale = currentWindowScale();
    const timing = evaluateLaunchTiming(orbitAngle, m.sweetAngle, m.dir, winScale);
    flightGrade = timing.grade;
    launchTimingHint = timing.timingHint;

    // 首次完成成功弹射（普通或完美），永久隐藏新手点击光圈与自动演示
    if (timing.grade === 'perfect' || timing.grade === 'normal') {
      app.store.markFirstLaunchCompleted();
      tapHintProgress = 0;
    }

    let launchAngle = orbitAngle;
    if (timing.grade === 'perfect') {
      const diff = normalizeAngleDiff(m.sweetAngle, orbitAngle);
      launchAngle = orbitAngle + diff * 0.55;
    }

    const hp = m.homePlanet;
    probe.x = hp.x + Math.cos(launchAngle) * ORBIT_RADIUS;
    probe.y = hp.y + Math.sin(launchAngle) * ORBIT_RADIUS;
    const tangent = launchAngle + (Math.PI / 2) * m.dir;
    probe.vx = Math.cos(tangent) * FEED_LAUNCH_SPEED;
    probe.vy = Math.sin(tangent) * FEED_LAUNCH_SPEED;
    probe.angle = tangent;
    probe.portalCooldown = 0;

    mode = 'flying';
    trail = [{ x: probe.x, y: probe.y }];

    if (timing.grade === 'perfect') {
      greenFlash = 1.0;
      app.store.recordPerfect();
      app.audio.playSfx('perfect', 0.78);
      app.vibrate();
      spawnParticles(probe.x, probe.y, '#4ade80', 14, 65, 175);
      showPopup('引力弹弓！', '#4ade80', 1.2);
      statusLine = '完美切线弹射 · 引力加速中';
      statusTone = '#86efac';
    } else if (timing.grade === 'normal') {
      app.audio.playSfx('launch', 0.68);
      app.vibrate();
      spawnParticles(probe.x, probe.y, '#7dd3fc', 10, 50, 140);
      showPopup('普通弹射', '#bae6fd', 0.85);
      statusLine = '普通弹射 · 瞄准绿光中心更稳';
      statusTone = '#bae6fd';
    } else {
      app.audio.playSfx('fail', 0.56);
      app.vibrate();
      spawnParticles(probe.x, probe.y, '#f87171', 10, 50, 140);
      showPopup(timing.timingHint, '#f87171', 1.05);
      statusLine = `${timing.timingHint} · 绿光窗口亮起时轻点屏幕`;
      statusTone = '#fca5a5';
    }
  }

  function inRect(p, r) {
    return r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
  }

  return {
    mount(hostApp) {
      app = hostApp;
      press = null;
      cachedBox = null;
      cachedMetrics = null;
      greenFlash = 0;
      dockGlow = 0;
      popupTimer = 0;
      const m = metrics();
      if (!game.hasCompletedFirstLaunch) {
        startDemoLoop(m);
      } else {
        beginOrbit(m, '绿光窗口亮起时轻点屏幕', 'rgba(203, 213, 225, 0.86)');
      }
    },

    unmount() {
      press = null;
      cachedBox = null;
      cachedMetrics = null;
      app = null;
    },

    onLayout(sizeChanged) {
      if (sizeChanged) press = null;
      cachedBox = null;
      cachedMetrics = null;
      if (app && app.box) {
        const m = metrics();
        if (mode === 'orbit') {
          resetStageStars(m);
          syncOrbitProbe(m);
        } else if (mode === 'demo' && demoPhase === 'approach') {
          startDemoLoop(m);
        }
      }
    },

    cancelPress() {
      press = null;
    },

    update(dt) {
      bgTime += dt;
      if (greenFlash > 0) greenFlash = Math.max(0, greenFlash - dt * 2.2);
      if (dockGlow > 0) dockGlow = Math.max(0, dockGlow - dt * 1.1);
      if (popupTimer > 0) popupTimer = Math.max(0, popupTimer - dt);
      updateParticles(dt);
      if (!app || !app.box) return true;
      const m = metrics();

      // 首次进入自动循环演示：绿光脉动 + 一闪而过的点击提示光圈 + 完美弹射弧线 + 吃星停靠
      if (mode === 'demo') {
        if (game.hasCompletedFirstLaunch) {
          beginOrbit(m, '绿光窗口亮起时轻点屏幕', 'rgba(203, 213, 225, 0.86)');
          return true;
        }
        demoTimer += dt;
        if (demoPhase === 'approach') {
          orbitAngle += ORBIT_ANGULAR_SPEED * m.dir * dt;
          syncOrbitProbe(m);
          if (demoTimer >= DEMO_TAP_AT) {
            demoPhase = 'fly';
            demoTimer = 0;
            tapHintProgress = 0.01;
            greenFlash = 1.0;
            orbitAngle = m.sweetAngle;
            syncOrbitProbe(m);
            trail = [{ x: probe.x, y: probe.y }];
            showPopup('引力弹弓！', '#4ade80', 1.1);
          }
          return true;
        }

        if (demoPhase === 'fly') {
          if (tapHintProgress > 0 && tapHintProgress < 1) {
            tapHintProgress = Math.min(1, tapHintProgress + dt * 1.6);
          }
          const res = stepOrbitPhysics(
            probe,
            {
              planets: [m.relayPlanet],
              asteroids: [],
              wormholes: [],
              stars: stageStars,
              station: m.station,
              bounds: m.bounds,
            },
            dt * 1.08,
            { substeps: 4, boost: false },
          );
          trail.push({ x: probe.x, y: probe.y });
          if (trail.length > 48) trail.shift();
          if (Math.random() < 0.4) spawnThrusterParticle(probe.x, probe.y, probe.angle, '#38bdf8');
          if (res.collectedStar) {
            spawnParticles(res.collectedStar.x, res.collectedStar.y, '#fde047', 10, 50, 140);
          }
          if (res.status === 'docked' || demoTimer >= 1.9 || res.status !== 'flying') {
            if (res.status === 'docked') {
              dockGlow = 1.0;
              spawnParticles(m.station.x, m.station.y, '#4ade80', 14, 65, 180);
            }
            demoPhase = 'pause';
            demoTimer = 0;
          }
          return true;
        }

        if (demoPhase === 'pause') {
          if (demoTimer >= 0.65) {
            startDemoLoop(m);
          }
          return true;
        }
      }

      if (mode === 'orbit') {
        orbitAngle += ORBIT_ANGULAR_SPEED * m.dir * dt;
        syncOrbitProbe(m);
        return true;
      }

      if (mode === 'resetting') {
        resetTimer -= dt;
        if (resetTimer <= 0) {
          cachedBox = null;
          cachedMetrics = null;
          const nextM = metrics();
          beginOrbit(nextM, '绿光窗口亮起时轻点屏幕', 'rgba(203, 213, 225, 0.86)');
        }
        return true;
      }

      const res = stepOrbitPhysics(
        probe,
        {
          planets: [m.relayPlanet],
          asteroids: [],
          wormholes: [],
          stars: stageStars,
          station: m.station,
          bounds: m.bounds,
        },
        dt,
        { substeps: 4, boost: false },
      );

      trail.push({ x: probe.x, y: probe.y });
      if (trail.length > 52) trail.shift();
      if (Math.random() < 0.35) {
        const ptColor = flightGrade === 'fail' ? '#f87171' : flightGrade === 'perfect' ? '#38bdf8' : '#94a3b8';
        spawnThrusterParticle(probe.x, probe.y, probe.angle, ptColor);
      }

      if (res.collectedStar) {
        app.store.addStardust(10);
        app.audio.playSfx('star', 0.72);
        app.vibrate();
        spawnParticles(res.collectedStar.x, res.collectedStar.y, '#fde047', 10, 50, 140);
      }

      if (res.status === 'docked') {
        game.feedStreak += 1;
        const starsGot = stageStars.filter((s) => s.collected).length;
        const perfectBonus = flightGrade === 'perfect' ? 20 : 0;
        const bonus = 30 + perfectBonus + starsGot * 10;
        app.store.addStardust(bonus);
        app.store.recordDock('gold_ring');
        app.store.recordRunScore(bonus);
        if (starsGot >= 3) app.store.recordAchievement('all_stars');

        if (flightGrade === 'perfect' || !game.lastHighlight) {
          game.lastHighlight = {
            systemName: '近地星轨',
            grade: flightGrade,
            score: bonus,
            points: trail.slice(),
            planets: [m.homePlanet, m.relayPlanet],
            station: m.station,
            stars: m.starTemplates.slice(),
            bounds: { left: m.bounds.left + 80, top: m.stageTop, right: m.bounds.right - 80, bottom: m.stageBottom },
          };
        }

        dockGlow = 1.0;
        app.audio.playSfx('dock', 0.76);
        app.vibrate();
        spawnParticles(m.station.x, m.station.y, '#4ade80', 16, 70, 190);
        showPopup(flightGrade === 'perfect' ? `完美停靠 +${bonus}` : `停靠成功 +${bonus}`, '#4ade80', 1.25);
        statusLine = `停靠成功 · 累计停靠 ${game.dockCount} 次`;
        statusTone = '#86efac';
        stageVariant = (stageVariant + 1) % 2;
        mode = 'resetting';
        resetTimer = 1.15;
      } else if (res.status !== 'flying') {
        game.feedStreak = 0;
        flightGrade = 'fail';
        app.audio.playSfx('fail', 0.62);
        spawnParticles(probe.x, probe.y, '#f87171', 12, 55, 160);
        const reason = launchTimingHint === '时机过早' || launchTimingHint === '时机过晚'
          ? launchTimingHint
          : res.status === 'crashed-planet'
            ? '时机偏晚'
            : '时机偏早';
        showPopup(reason, '#f87171', 1.05);
        statusLine = `${reason} · 正在重入轨道`;
        statusTone = '#fca5a5';
        mode = 'resetting';
        resetTimer = 0.85;
      }

      return true;
    },

    onPointer(type, p, e) {
      if (!app || !app.box) return;
      if (type === 'pointerdown') {
        if (!press || e.timeStamp - press.time > TAP_TIME) {
          const m = metrics();
          let hit = null;
          let hitRect = null;
          if (inRect(p, m.entry)) {
            hit = 'entry';
            hitRect = m.entry;
          } else if (inRect(p, m.toggleBtn)) {
            hit = 'toggle';
            hitRect = m.toggleBtn;
          } else if (app.isPointInteractive(p)) {
            hit = 'stage';
            hitRect = null;
          }
          if (hit) {
            press = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false, hit, hitRect };
            app.invalidate();
          }
        }
        return;
      }
      if (!press || e.pointerId !== press.id) return;
      if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) {
        press.moved = true;
        app.invalidate();
      }
      let action;
      if (type === 'pointerup' && !press.moved && e.timeStamp - press.time <= TAP_TIME) {
        if (press.hit === 'entry' && inRect(p, press.hitRect)) {
          action = 'enter-detail';
        } else if (press.hit === 'toggle' && inRect(p, press.hitRect)) {
          const on = app.store.togglePredictLine();
          const m = metrics();
          if (mode === 'orbit') syncOrbitProbe(m);
          statusLine = on ? '已开启预判虚线' : '已关闭预判虚线';
          statusTone = '#bae6fd';
          app.audio.playSfx('launch', 0.32);
        } else if (press.hit === 'stage') {
          fireTangentLaunch();
        }
      }
      if (type === 'pointerup' || type === 'pointercancel') {
        press = null;
        app.invalidate();
      }
      return action;
    },

    render(ctx) {
      if (!app) return;
      drawSpaceBackground(ctx, app.canvas.width, app.canvas.height, bgTime, false);
      if (!app.box) return;

      const m = metrics();
      const font = app.font;
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 顶部主标题 + 简洁辅助文字
      ctx.fillStyle = '#f1f5f9';
      app.drawFittedText(ctx, '看准绿光 → 点击屏幕发射', m.headerBand.cx, m.titleY, m.headerBand.width - 12, 48, {
        fontSize: 38,
        minFontSize: 24,
        fontWeight: '700',
        fontFamily: font,
      });

      ctx.fillStyle = statusTone;
      app.drawFittedText(ctx, statusLine, m.headerBand.cx, m.subY, m.headerBand.width - 16, 30, {
        fontSize: 23,
        minFontSize: 17,
        fontFamily: font,
      });

      ctx.fillStyle = 'rgba(148, 197, 255, 0.78)';
      app.drawFittedText(ctx, `星尘 ✦ ${game.totalStardust}  ·  停靠 ${game.dockCount}`, m.headerBand.cx, m.statsY, m.headerBand.width - 20, 26, {
        fontSize: 20,
        minFontSize: 15,
        fontFamily: font,
      });

      // 左上轻量化「预判线」开关
      const tb = m.toggleBtn;
      ctx.fillStyle = game.showPredictLine ? 'rgba(56, 189, 248, 0.14)' : 'rgba(15, 28, 51, 0.42)';
      roundRect(ctx, tb.left, tb.top + 20, tb.width, 46, 23);
      ctx.fill();
      ctx.strokeStyle = game.showPredictLine ? 'rgba(125, 211, 252, 0.48)' : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = game.showPredictLine ? '#bae6fd' : '#94a3b8';
      app.drawFittedText(ctx, game.showPredictLine ? '预判:开' : '预判:关', tb.left + tb.width / 2, tb.top + 43, tb.width - 14, 28, {
        fontSize: 19,
        minFontSize: 14,
        fontFamily: font,
      });

      const winScale = currentWindowScale();
      const inGreenWindow = mode === 'orbit' && Math.abs(normalizeAngleDiff(orbitAngle, m.sweetAngle)) <= PERFECT_WINDOW_RAD * winScale;

      // 轨道与脉冲绿光窗口
      drawGreenWindow(ctx, m.homePlanet.x, m.homePlanet.y, ORBIT_RADIUS, m.sweetAngle, bgTime, inGreenWindow, greenFlash, winScale);

      // 浅淡预判虚线
      if ((mode === 'orbit' || (mode === 'demo' && demoPhase === 'approach')) && game.showPredictLine && previewCache.points.length > 0) {
        drawTrajectory(ctx, previewCache.points, {
          color: inGreenWindow ? '#86efac' : '#bae6fd',
          alpha: inGreenWindow ? 0.65 : 0.36,
          radius: inGreenWindow ? 3.5 : 2.8,
          step: 2,
        });
      }

      // 扁平简约卡通星球
      drawPlanet(ctx, m.homePlanet, bgTime);
      drawPlanet(ctx, m.relayPlanet, bgTime);

      // 浮动四角星
      for (let i = 0; i < stageStars.length; i++) {
        drawStardust(ctx, stageStars[i], bgTime);
      }

      // 目标空间站
      drawStation(ctx, m.station, bgTime, dockGlow);

      // 轨迹拖尾
      if (mode === 'demo' || mode === 'flying' || mode === 'resetting') {
        drawTrail(ctx, trail, flightGrade);
      }

      // 探针飞船
      if (mode !== 'resetting' || flightGrade !== 'fail') {
        drawProbe(ctx, probe.x, probe.y, probe.angle, mode === 'flying' || (mode === 'demo' && demoPhase === 'fly'), bgTime, inGreenWindow || (mode === 'demo' && demoPhase === 'fly'));
      }

      // 新手引导：一闪而过的点击提示光圈（仅首次进入信息流演示期间显示，首次成功弹射后永久隐藏）
      if (!game.hasCompletedFirstLaunch && mode === 'demo' && tapHintProgress > 0 && tapHintProgress < 1) {
        const wx = m.homePlanet.x + Math.cos(m.sweetAngle) * ORBIT_RADIUS;
        const wy = m.homePlanet.y + Math.sin(m.sweetAngle) * ORBIT_RADIUS;
        drawTapHintRing(ctx, wx, wy, tapHintProgress);
      }

      drawParticles(ctx);

      // 弹出判定文字
      if (popupTimer > 0 && popupText) {
        const alpha = Math.min(1, popupTimer * 2.2);
        const rise = (1.2 - Math.min(1.2, popupTimer)) * 20;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = popupColor;
        app.drawFittedText(ctx, popupText, m.cx, m.stageTop + 56 - rise, 440, 56, {
          fontSize: 42,
          minFontSize: 28,
          fontWeight: '700',
          fontFamily: font,
        });
        ctx.restore();
      }

      // 底部低视觉权重按钮：「打开完整星图」（半透科技风，不抢夺主玩法）
      const entryPressed = press && !press.moved && press.hit === 'entry';
      const pillH = 60;
      const pillY = m.entry.top + (m.entry.height - pillH) / 2 + (entryPressed ? 2 : 0);
      ctx.fillStyle = entryPressed ? 'rgba(56, 189, 248, 0.24)' : 'rgba(15, 28, 51, 0.56)';
      roundRect(ctx, m.entry.left, pillY, m.entry.width, pillH, 30);
      ctx.fill();
      ctx.strokeStyle = entryPressed ? 'rgba(125, 211, 252, 0.65)' : 'rgba(148, 197, 255, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = 'rgba(226, 238, 252, 0.88)';
      app.drawFittedText(ctx, '打开完整星图', m.entry.left + m.entry.width / 2, pillY + pillH / 2, m.entry.width - 32, pillH - 12, {
        fontSize: 24,
        minFontSize: 18,
        fontWeight: '500',
        fontFamily: font,
      });
    },
  };
}
