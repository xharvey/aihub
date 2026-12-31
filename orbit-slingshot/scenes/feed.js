// Feed 场景：星轨弹射竖屏 720×1560 信息流互动体验。
// - 首屏前 1.5s 自动播放高光演示动画（完美切线 + 顺滑引力弧线 + 收集星星 + 停靠光晕），随时单击立刻接管
// - 顶部简化为大字「看准绿光，弹射飞船」与极简辅助信息，画面干净透气
// - 绿光窗口环形脉冲放大收缩，三档时机判定（完美切线「引力弹弓！」/ 普通弹射 / 时机过早・过晚）
// - 严格遵守 Feed 容器规范：仅独立单击、飞行中防误触不打断、底部仅保留主按钮「进入横屏星图」
import {
  PERFECT_WINDOW_RAD,
  drawGreenWindow,
  drawParticles,
  drawPlanet,
  drawProbe,
  drawSpaceBackground,
  drawStardust,
  drawStation,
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
const ORBIT_ANGULAR_SPEED = 1.15;

export function createScene() {
  let app = null;
  let press = null;
  let cachedBox = null;
  let cachedMetrics = null;
  let bgTime = 0;

  // 关卡状态
  let stageVariant = 0;
  let orbitAngle = -Math.PI * 0.78;
  let sweetAngle = -Math.PI * 0.72;
  let mode = 'demo'; // 'demo' | 'orbit' | 'flying' | 'resetting'
  let demoPlayed = false;
  let demoElapsed = 0;
  let demoPreview = [];
  let resetTimer = 0;
  let greenFlash = 0;
  let dockGlow = 0;

  // 分级反馈（浮字 + 轨迹等级）
  let flightGrade = 'normal'; // 'perfect' | 'normal' | 'fail'
  let launchTimingHint = '';
  let popupText = '';
  let popupColor = '#4ade80';
  let popupTimer = 0;
  let subHint = '点击星域即可切线弹射';
  let subHintColor = 'rgba(203, 213, 225, 0.85)';

  let probe = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, fuel: 0, portalCooldown: 0 };
  let trail = [];
  let stageStars = [];
  let previewCache = { points: [], willDock: false, willCrash: false };

  function metrics() {
    const box = app.box;
    const safe = app.safe || box;
    if (cachedBox === box && cachedMetrics) return cachedMetrics;

    const safeW = safe.right - safe.left;
    const safeH = safe.bottom - safe.top;
    const cx = (safe.left + safe.right) / 2;

    const titleY = safe.top + Math.min(46, safeH * 0.05);
    const subY = titleY + 46;
    const headerBand = app.centeredBand(safe.top, subY + 40);

    // 底部只保留核心主入口按钮：「进入横屏星图」，不抢占主操作区
    const entryBox = app.placeCenteredHitbox({
      width: Math.min(360, safeW - 28),
      height: 88,
      preferredY: safe.bottom - 44 - 36,
      hardMinWidth: ENTRY_MIN_WIDTH,
      minHeight: 88,
      bottomGap: 36,
    });
    const entry = { left: entryBox.x, top: entryBox.y, width: entryBox.width, height: entryBox.height };

    // 极简次级预判线开关（放左上安全区，>= 88×88 触控热区，低视觉权重）
    const toggleBtn = {
      left: safe.left + 6,
      top: subY + 26,
      width: 112,
      height: 88,
    };

    const stageTop = subY + 52;
    const stageBottom = entry.top - 28;
    const stageH = Math.max(300, stageBottom - stageTop);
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

    // 带环土黄色气态中继行星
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

    // 目标空间站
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

    // 自动精确求解当前视口下的最佳绿光弹射角，确保 100% 物理可达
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

    // 沿求解出的完美引力弧线自动摆放 3 颗四角星，保证首屏高光演示与完美切线丝滑吃星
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
    demoPreview = arcPts;

    cachedBox = box;
    cachedMetrics = {
      cx,
      headerBand,
      titleY,
      subY,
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
    resetTimer = 0;
    trail = [];
    flightGrade = 'normal';
    resetStageStars(m);
    // 让飞船从绿光窗口前 1.05 rad 处入轨，玩家很快就能看到飞船逼近绿光
    orbitAngle = m.sweetAngle - 1.05 * m.dir;
    syncOrbitProbe(m);
    if (hintText) {
      subHint = hintText;
      subHintColor = hintTone || 'rgba(203, 213, 225, 0.85)';
    }
  }

  function startOpeningDemo(m) {
    demoPlayed = true;
    demoElapsed = 0;
    mode = 'demo';
    flightGrade = 'perfect';
    greenFlash = 0.85;
    dockGlow = 0;
    resetStageStars(m);
    orbitAngle = m.sweetAngle;
    syncOrbitProbe(m);
    trail = [{ x: probe.x, y: probe.y }];
    subHint = '演示：绿光窗口切线弹射，随时轻点开玩';
    subHintColor = '#86efac';
    showPopup('引力弹弓！', '#4ade80', 1.15);
  }

  function fireTangentLaunch() {
    const m = metrics();
    // 演示中玩家点击：立即无缝接管并从当前位置开始游玩
    if (mode === 'demo') {
      beginOrbit(m, '轮到你了！看准绿光窗口轻点弹射', '#7dd3fc');
      return;
    }
    // 防误触：飞行过程中单击不打断、不重置轨道
    if (mode === 'flying') {
      return;
    }
    if (mode === 'resetting') {
      beginOrbit(m, '看准绿光窗口，轻点弹射', 'rgba(203, 213, 225, 0.85)');
      return;
    }

    const timing = evaluateLaunchTiming(orbitAngle, m.sweetAngle, m.dir);
    flightGrade = timing.grade;
    launchTimingHint = timing.timingHint;

    // 完美切线窗口内给予柔和引力吸附，保证丝滑弧线体验
    let launchAngle = orbitAngle;
    if (timing.grade === 'perfect') {
      const diff = normalizeAngleDiff(m.sweetAngle, orbitAngle);
      launchAngle = orbitAngle + diff * 0.42;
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
      subHint = '完美切线弹射 · 引力加速中';
      subHintColor = '#86efac';
    } else if (timing.grade === 'normal') {
      app.audio.playSfx('launch', 0.68);
      app.vibrate();
      spawnParticles(probe.x, probe.y, '#7dd3fc', 10, 50, 140);
      showPopup('普通弹射', '#bae6fd', 0.85);
      subHint = '柔和出轨 · 试试卡准绿光中心';
      subHintColor = '#bae6fd';
    } else {
      app.audio.playSfx('fail', 0.56);
      app.vibrate();
      spawnParticles(probe.x, probe.y, '#f87171', 10, 50, 140);
      showPopup(timing.timingHint, '#f87171', 1.05);
      subHint = `${timing.timingHint} · 等待绿光窗口再点`;
      subHintColor = '#fca5a5';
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
      if (!demoPlayed) {
        startOpeningDemo(m);
      } else {
        beginOrbit(m, '看准绿光窗口，轻点屏幕弹射', 'rgba(203, 213, 225, 0.85)');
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

      // 首屏前 1.5s 高光演示动画
      if (mode === 'demo') {
        demoElapsed += dt;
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
          dt * 1.15,
          { substeps: 4, boost: false },
        );
        trail.push({ x: probe.x, y: probe.y });
        if (trail.length > 48) trail.shift();
        if (Math.random() < 0.45) spawnThrusterParticle(probe.x, probe.y, probe.angle, '#38bdf8');
        if (res.collectedStar) {
          spawnParticles(res.collectedStar.x, res.collectedStar.y, '#fde047', 10, 50, 140);
        }
        if (res.status === 'docked' || demoElapsed >= 1.55 || res.status !== 'flying') {
          if (res.status === 'docked') {
            dockGlow = 1.0;
            spawnParticles(m.station.x, m.station.y, '#4ade80', 14, 65, 180);
          }
          beginOrbit(m, '看准绿光窗口，轻点屏幕弹射', 'rgba(203, 213, 225, 0.85)');
        }
        return true;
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
          beginOrbit(nextM, '看准绿光窗口，轻点屏幕弹射', 'rgba(203, 213, 225, 0.85)');
        }
        return true;
      }

      // 飞行阶段物理步进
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
      if (Math.random() < 0.4) {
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

        // 保存高光轨迹供横屏结算回放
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
        subHint = `已停靠 ${game.dockCount} 次 · 切换下一星轨`;
        subHintColor = '#86efac';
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
            ? '时机偏晚 · 撞击行星'
            : '时机偏早 · 偏离航道';
        showPopup(reason, '#f87171', 1.05);
        subHint = `${reason} · 正在重入轨道`;
        subHintColor = '#fca5a5';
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
          subHint = on ? '已开启预判虚线' : '已关闭预判虚线（进阶模式）';
          subHintColor = '#bae6fd';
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

      // 顶部极简大字提示 + 辅助小字（干净透气，无厚重黑框）
      ctx.fillStyle = '#f1f5f9';
      app.drawFittedText(ctx, '看准绿光，弹射飞船', m.headerBand.cx, m.titleY, m.headerBand.width - 16, 52, {
        fontSize: 42,
        minFontSize: 28,
        fontWeight: '700',
        fontFamily: font,
      });

      const subLine = `星尘 ✦ ${game.totalStardust}  ·  停靠 ${game.dockCount}  ·  ${subHint}`;
      ctx.fillStyle = subHintColor;
      app.drawFittedText(ctx, subLine, m.headerBand.cx, m.subY, m.headerBand.width - 16, 30, {
        fontSize: 22,
        minFontSize: 16,
        fontFamily: font,
      });

      // 左上轻量化「预判线」圆角半透小按钮（普通按钮风格，不抢主操作区）
      const tb = m.toggleBtn;
      ctx.fillStyle = game.showPredictLine ? 'rgba(56, 189, 248, 0.14)' : 'rgba(15, 28, 51, 0.45)';
      roundRect(ctx, tb.left, tb.top + 20, tb.width, 48, 24);
      ctx.fill();
      ctx.strokeStyle = game.showPredictLine ? 'rgba(125, 211, 252, 0.55)' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = game.showPredictLine ? '#bae6fd' : '#94a3b8';
      app.drawFittedText(ctx, game.showPredictLine ? '预判:开' : '预判:关', tb.left + tb.width / 2, tb.top + 44, tb.width - 14, 30, {
        fontSize: 20,
        minFontSize: 15,
        fontFamily: font,
      });

      // 判断飞船当前是否处于绿光窗口内
      const inGreenWindow = mode === 'orbit' && Math.abs(normalizeAngleDiff(orbitAngle, m.sweetAngle)) <= PERFECT_WINDOW_RAD;

      // 轨道与脉冲绿光窗口
      drawGreenWindow(ctx, m.homePlanet.x, m.homePlanet.y, ORBIT_RADIUS, m.sweetAngle, bgTime, inGreenWindow, greenFlash);

      // 浅淡预判虚线（默认开启，可关闭）
      if (mode === 'orbit' && game.showPredictLine && previewCache.points.length > 0) {
        drawTrajectory(ctx, previewCache.points, {
          color: inGreenWindow ? '#86efac' : '#bae6fd',
          alpha: inGreenWindow ? 0.65 : 0.36,
          radius: inGreenWindow ? 3.5 : 2.8,
          step: 2,
        });
      }

      // 扁平简约卡通星球（蓝色岩石母星 + 带环土黄色气态行星）
      drawPlanet(ctx, m.homePlanet, bgTime);
      drawPlanet(ctx, m.relayPlanet, bgTime);

      // 浮动四角星收集物
      for (let i = 0; i < stageStars.length; i++) {
        drawStardust(ctx, stageStars[i], bgTime);
      }

      // 目标空间站
      drawStation(ctx, m.station, bgTime, dockGlow);

      // 分级飞行拖尾（完美=亮蓝发光流线 / 普通=柔和 / 失误=红色警示）
      if (mode === 'demo' || mode === 'flying' || mode === 'resetting') {
        drawTrail(ctx, trail, flightGrade);
      }

      // 探针飞船
      if (mode !== 'resetting' || flightGrade !== 'fail') {
        drawProbe(ctx, probe.x, probe.y, probe.angle, mode === 'flying' || mode === 'demo', bgTime, inGreenWindow || mode === 'demo');
      }

      // 克制粒子
      drawParticles(ctx);

      // 弹出判定大字（如「引力弹弓！」「时机过早」「时机过晚」，画布内柔和浮现，无弹窗）
      if (popupTimer > 0 && popupText) {
        const alpha = Math.min(1, popupTimer * 2.2);
        const rise = (1.2 - Math.min(1.2, popupTimer)) * 22;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = popupColor;
        app.drawFittedText(ctx, popupText, m.cx, m.stageTop + 56 - rise, 440, 56, {
          fontSize: 44,
          minFontSize: 28,
          fontWeight: '700',
          fontFamily: font,
        });
        ctx.restore();
      }

      // 底部唯一主操作按钮：「进入横屏星图」（圆角半透科技风蓝青主色）
      const entryPressed = press && !press.moved && press.hit === 'entry';
      const ey = m.entry.top + (entryPressed ? 3 : 0);
      const eh = m.entry.height - (entryPressed ? 3 : 0);
      ctx.fillStyle = entryPressed ? 'rgba(14, 165, 233, 0.88)' : 'rgba(14, 116, 164, 0.72)';
      roundRect(ctx, m.entry.left, ey, m.entry.width, eh, 44);
      ctx.fill();
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // 柔和顶边高光
      ctx.fillStyle = 'rgba(224, 242, 254, 0.16)';
      roundRect(ctx, m.entry.left + 20, ey + 6, m.entry.width - 40, 14, 7);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      app.drawFittedText(ctx, '进入横屏星图', m.entry.left + m.entry.width / 2, ey + eh / 2, m.entry.width - 36, eh - 14, {
        fontSize: 32,
        minFontSize: 22,
        fontWeight: '700',
        fontFamily: font,
      });
    },
  };
}
