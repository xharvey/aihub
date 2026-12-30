// Feed 场景：星轨弹射竖屏 720×1560 实时轨道切线弹射。
// 严格遵守 Feed 容器规范：仅独立单击、无弹窗/Toast、无拖动/长按、底部主题自绘入口调用 dy.enterDetail()。
import {
  drawParticles,
  drawPlanet,
  drawProbe,
  drawSpaceBackground,
  drawStardust,
  drawStation,
  drawTrail,
  drawTrajectory,
  game,
  predictTrajectory,
  roundRect,
  spawnParticles,
  spawnThrusterParticle,
  stepOrbitPhysics,
  updateParticles,
} from '../orbit.js';

const TAP_SLOP = 24;
const TAP_TIME = 750;
const ENTRY_MIN_WIDTH = 160;
const FEED_LAUNCH_SPEED = 470;
const ORBIT_RADIUS = 72;
const ORBIT_ANGULAR_SPEED = 1.08;

export function createScene() {
  let app = null;
  let press = null;
  let cachedBox = null;
  let cachedMetrics = null;
  let bgTime = 0;

  // Feed 独立小关卡状态（每次停靠后镜像切换中继行星方位，保持新鲜感）
  let stageVariant = 0;
  let orbitAngle = -Math.PI * 0.78;
  let mode = 'orbit'; // 'orbit' | 'flying' | 'resetting'
  let resetTimer = 0;
  let feedbackText = '探针绕行中 · 轻点屏幕沿切线弹射停靠空间站';
  let feedbackTone = '#7ef9ff';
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

    const titleY = safe.top + Math.min(50, safeH * 0.055);
    const subY = titleY + 46;
    const headerBand = app.centeredBand(safe.top, subY + 84);

    // 底部主题自绘详情入口按钮（进入横屏星图）
    const entryBox = app.placeCenteredHitbox({
      width: Math.min(390, safeW - 24),
      height: 88,
      preferredY: safe.bottom - 44 - 36,
      hardMinWidth: ENTRY_MIN_WIDTH,
      minHeight: 88,
      bottomGap: 36,
    });
    const entry = { left: entryBox.x, top: entryBox.y, width: entryBox.width, height: entryBox.height };

    // 切线弹射独立单击主按钮（位于详情入口上方）
    const launchBox = app.placeCenteredHitbox({
      width: Math.min(336, safeW - 36),
      height: 88,
      preferredY: entry.top - 18 - 44,
      hardMinWidth: 160,
      minHeight: 88,
      bottomGap: Math.max(24, safe.bottom - entry.top + 16),
    });
    const launchBtn = { left: launchBox.x, top: launchBox.y, width: launchBox.width, height: launchBox.height };

    const statusY = subY + 48;
    const stageTop = statusY + 42;
    const stageBottom = launchBtn.top - 22;
    const stageH = Math.max(260, stageBottom - stageTop);
    const dir = stageVariant % 2 === 0 ? 1 : -1;

    const homePlanet = {
      x: cx - Math.min(96, safeW * 0.19) * dir,
      y: stageBottom - stageH * 0.24,
      r: 36,
      mass: 0.4,
      kind: 'terran',
      color: '#0ea5e9',
      glow: '#7ef9ff',
      ring: false,
    };

    const relayPlanet = {
      x: cx + Math.min(92, safeW * 0.18) * dir,
      y: stageTop + stageH * 0.48,
      r: 44,
      mass: 0.92,
      kind: 'gold',
      color: '#f59e0b',
      glow: '#fde68a',
      ring: true,
    };

    const station = {
      x: cx + Math.min(24, safeW * 0.05) * dir,
      y: stageTop + stageH * 0.15,
      r: 32,
    };

    const starTemplates = [
      { x: cx - Math.min(72, safeW * 0.14) * dir, y: stageTop + stageH * 0.46 },
      { x: cx - Math.min(48, safeW * 0.09) * dir, y: stageTop + stageH * 0.30 },
      { x: cx - Math.min(10, safeW * 0.02) * dir, y: stageTop + stageH * 0.22 },
    ];

    const bounds = {
      left: safe.left - 80,
      top: stageTop - 60,
      right: safe.right + 80,
      bottom: stageBottom + 80,
    };

    cachedBox = box;
    cachedMetrics = {
      cx,
      headerBand,
      titleY,
      subY,
      statusY,
      stageTop,
      stageBottom,
      stageH,
      homePlanet,
      relayPlanet,
      station,
      starTemplates,
      bounds,
      launchBtn,
      entry,
    };
    return cachedMetrics;
  }

  function resetStageStars(m) {
    stageStars = m.starTemplates.map((s) => ({ x: s.x, y: s.y, collected: false }));
  }

  function syncOrbitProbe(m) {
    const hp = m.homePlanet;
    const dir = stageVariant % 2 === 0 ? 1 : -1;
    probe.x = hp.x + Math.cos(orbitAngle) * ORBIT_RADIUS;
    probe.y = hp.y + Math.sin(orbitAngle) * ORBIT_RADIUS;
    const tangentAngle = orbitAngle + (Math.PI / 2) * dir;
    probe.vx = Math.cos(tangentAngle) * FEED_LAUNCH_SPEED;
    probe.vy = Math.sin(tangentAngle) * FEED_LAUNCH_SPEED;
    probe.angle = tangentAngle;
    probe.portalCooldown = 0;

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
      78,
      0.022,
    );
  }

  function beginOrbit(m, msg, tone) {
    mode = 'orbit';
    resetTimer = 0;
    trail = [];
    resetStageStars(m);
    syncOrbitProbe(m);
    if (msg) {
      feedbackText = msg;
      feedbackTone = tone || '#7ef9ff';
    }
  }

  function fireTangentLaunch() {
    const m = metrics();
    if (mode === 'flying') {
      // 飞行中再点一下立即重置回轨道，保持极快单点节奏
      beginOrbit(m, '探针已召回母星轨道 · 瞄准切线再次弹射', '#7ef9ff');
      app.audio.playSfx('launch', 0.4);
      return;
    }
    if (mode === 'resetting') {
      beginOrbit(m, '探针已入轨 · 抓住引力窗口轻点弹射', '#7ef9ff');
      return;
    }
    syncOrbitProbe(m);
    mode = 'flying';
    trail = [{ x: probe.x, y: probe.y, boost: false }];
    feedbackText = previewCache.willDock
      ? '完美切线窗口！引力弹弓加速中…'
      : '脱离母星轨道！观察金星引力偏转…';
    feedbackTone = previewCache.willDock ? '#00f59b' : '#fde68a';
    app.audio.playSfx('launch', 0.72);
    app.vibrate();
    spawnParticles(probe.x, probe.y, '#7ef9ff', 14, 70, 180);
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
      const m = metrics();
      beginOrbit(m, '探针绕行中 · 轻点切线弹射停靠空间站', '#7ef9ff');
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
      updateParticles(dt);
      if (!app || !app.box) return true;
      const m = metrics();
      const dir = stageVariant % 2 === 0 ? 1 : -1;

      if (mode === 'orbit') {
        orbitAngle += ORBIT_ANGULAR_SPEED * dir * dt;
        syncOrbitProbe(m);
        return true;
      }

      if (mode === 'resetting') {
        resetTimer -= dt;
        if (resetTimer <= 0) {
          cachedBox = null;
          cachedMetrics = null;
          const nextM = metrics();
          beginOrbit(nextM, '探针绕行中 · 抓住绿光窗口轻点弹射', '#7ef9ff');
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

      trail.push({ x: probe.x, y: probe.y, boost: false });
      if (trail.length > 42) trail.shift();
      if (Math.random() < 0.55) spawnThrusterParticle(probe.x, probe.y, probe.angle, '#38bdf8');

      if (res.collectedStar) {
        app.store.addStardust(10);
        app.audio.playSfx('star', 0.72);
        app.vibrate();
        spawnParticles(res.collectedStar.x, res.collectedStar.y, '#ffd166', 14, 60, 170);
      }

      if (res.status === 'docked') {
        game.feedDockedCount += 1;
        game.feedStreak += 1;
        const bonus = 30 + Math.min(20, game.feedStreak * 5);
        app.store.addStardust(bonus);
        app.audio.playSfx('dock', 0.78);
        app.vibrate();
        spawnParticles(m.station.x, m.station.y, '#00f59b', 24, 90, 260);
        spawnParticles(m.station.x, m.station.y, '#ffd166', 14, 50, 180);
        feedbackText = `停靠空间站成功！+${bonus} 星尘 · 即将切换新星轨`;
        feedbackTone = '#00f59b';
        stageVariant = (stageVariant + 1) % 2;
        mode = 'resetting';
        resetTimer = 1.25;
      } else if (res.status !== 'flying') {
        game.feedStreak = 0;
        app.audio.playSfx('fail', 0.62);
        spawnParticles(probe.x, probe.y, '#ff4d6d', 16, 60, 190);
        feedbackText = res.status === 'crashed-planet' ? '坠入金星大气层！探针正在重新入轨' : '飞离星系航道！探针正在重新入轨';
        feedbackTone = '#fda4af';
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
          } else if (inRect(p, m.launchBtn)) {
            hit = 'launch';
            hitRect = m.launchBtn;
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
        } else if (press.hit === 'launch' && inRect(p, press.hitRect)) {
          fireTangentLaunch();
        } else if (press.hit === 'stage' && app.isPointInteractive(p)) {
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

      // 顶部标题与星尘计数（居中安全带）
      ctx.fillStyle = '#7ef9ff';
      app.drawFittedText(ctx, '星轨弹射', m.headerBand.cx, m.titleY, m.headerBand.width - 16, 52, {
        fontSize: 46,
        minFontSize: 30,
        fontWeight: '700',
        fontFamily: font,
      });

      const subLine = `引力逃逸 · 星尘 ✦ ${game.totalStardust} · 停靠 ${game.feedDockedCount}`;
      ctx.fillStyle = 'rgba(224, 242, 254, 0.88)';
      app.drawFittedText(ctx, subLine, m.headerBand.cx, m.subY, m.headerBand.width - 16, 34, {
        fontSize: 25,
        minFontSize: 19,
        fontFamily: font,
      });

      // 状态反馈胶囊（画布内实时更新，无弹窗）
      const pillW = Math.min(m.headerBand.width - 16, 490);
      const pillH = 48;
      const pillX = m.headerBand.cx - pillW / 2;
      const pillY = m.statusY - pillH / 2;
      ctx.fillStyle = 'rgba(13, 21, 52, 0.84)';
      roundRect(ctx, pillX, pillY, pillW, pillH, 24);
      ctx.fill();
      ctx.strokeStyle = feedbackTone;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = feedbackTone;
      app.drawFittedText(ctx, feedbackText, m.headerBand.cx, m.statusY, pillW - 24, pillH - 10, {
        fontSize: 22,
        minFontSize: 17,
        fontFamily: font,
        maxLines: 2,
      });

      // 母星环绕轨道圈
      ctx.save();
      ctx.setLineDash([6, 8]);
      ctx.strokeStyle = 'rgba(126, 249, 255, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(m.homePlanet.x, m.homePlanet.y, ORBIT_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // 天体：母星、金色中继行星、目标空间站与星尘晶体
      drawPlanet(ctx, m.homePlanet, bgTime);
      drawPlanet(ctx, m.relayPlanet, bgTime);
      drawStation(ctx, m.station, bgTime);
      for (let i = 0; i < stageStars.length; i++) {
        drawStardust(ctx, stageStars[i], bgTime);
      }

      // 绕行时绘制实时切线预测星轨；飞行时绘制离子尾迹
      if (mode === 'orbit') {
        const trajColor = previewCache.willDock ? '#00f59b' : previewCache.willCrash ? '#fda4af' : '#7ef9ff';
        drawTrajectory(ctx, previewCache.points, {
          color: trajColor,
          alpha: previewCache.willDock ? 0.96 : 0.72,
          radius: previewCache.willDock ? 4.8 : 3.8,
          step: 2,
        });
      } else {
        drawTrail(ctx, trail);
      }

      // 探针飞船
      if (mode !== 'resetting') {
        drawProbe(ctx, probe.x, probe.y, probe.angle, mode === 'flying', bgTime);
      }

      // 粒子特效
      drawParticles(ctx);

      // 切线弹射主按钮（独立单击）
      const lb = m.launchBtn;
      const lPressed = press && !press.moved && press.hit === 'launch';
      const ldy = lPressed ? 3 : 0;
      const inSweetWindow = mode === 'orbit' && previewCache.willDock;
      ctx.fillStyle = lPressed
        ? '#0369a1'
        : inSweetWindow
          ? '#059669'
          : 'rgba(15, 29, 68, 0.92)';
      roundRect(ctx, lb.left, lb.top + ldy, lb.width, lb.height - ldy, 44);
      ctx.fill();
      ctx.strokeStyle = inSweetWindow ? '#00f59b' : '#38bdf8';
      ctx.lineWidth = inSweetWindow ? 3.5 : 2.5;
      ctx.stroke();

      const launchLabel =
        mode === 'flying'
          ? '飞行中 · 轻点重置轨道'
          : inSweetWindow
            ? '✦ 绝佳引力窗口 · 立即弹射'
            : '切线弹射 · 脱离轨道';
      ctx.fillStyle = '#ffffff';
      app.drawFittedText(ctx, launchLabel, lb.left + lb.width / 2, lb.top + ldy + (lb.height - ldy) / 2, lb.width - 28, lb.height - 16, {
        fontSize: 28,
        minFontSize: 20,
        fontWeight: '700',
        fontFamily: font,
      });

      // 底部主题自绘详情入口按钮：「进入横屏星图」
      const eb = m.entry;
      const ePressed = press && !press.moved && press.hit === 'entry';
      const edy = ePressed ? 3 : 0;
      ctx.fillStyle = ePressed ? '#4f46e5' : '#2563eb';
      roundRect(ctx, eb.left, eb.top + edy, eb.width, eb.height - edy, 44);
      ctx.fill();
      ctx.strokeStyle = '#7ef9ff';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // 顶部星辉高光条
      ctx.fillStyle = 'rgba(255, 255, 255, 0.20)';
      roundRect(ctx, eb.left + 18, eb.top + edy + 7, eb.width - 36, 15, 8);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      app.drawFittedText(ctx, '✦ 进入横屏星图 ✦', eb.left + eb.width / 2, eb.top + edy + (eb.height - edy) / 2, eb.width - 30, eb.height - 14, {
        fontSize: 32,
        minFontSize: 22,
        fontWeight: '700',
        fontFamily: font,
      });
    },
  };
}
