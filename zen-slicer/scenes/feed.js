// Feed 场景：一刀切万物即时解压切片体验。
// 严格遵守 Feed 规范：纯独立单击（无拖动/滑动/长按/连点加速）、无弹窗/Toast、主题自绘主入口调用 dy.enterDetail()。
import {
  FEED_STAGES,
  buildObjectModel,
  checkKnifeUnlocks,
  drawChefKnife,
  drawCuttingBoard,
  drawObjectIntact,
  drawObjectSplit,
  drawParticles,
  drawSlashEffect,
  drawStudioBackground,
  game,
  roundRect,
  sliceObjectModel,
  spawnSliceParticles,
  triggerSlashFlash,
  updateEffects,
} from '../slicer.js';

const TAP_SLOP = 22;
const TAP_TIME = 750;
const ENTRY_MIN_WIDTH = 160;

export function createScene() {
  let app = null;
  let press = null;
  let cachedBox = null;
  let cachedMetrics = null;
  let time = 0;

  let currentStage = FEED_STAGES[0];
  let currentModel = null;
  let splitData = null;
  let splitTimer = 0;
  let knifePhase = 0;
  let dropAnim = 0; // 0 = 正常巡航，>0 落刀冲击动画
  let feedbackText = '';
  let feedbackColor = '#fef3c7';

  function loadFeedStage(index) {
    game.feedIndex = ((index % FEED_STAGES.length) + FEED_STAGES.length) % FEED_STAGES.length;
    currentStage = FEED_STAGES[game.feedIndex];
    currentModel = buildObjectModel(currentStage);
    splitData = null;
    splitTimer = 0;
    dropAnim = 0;
    knifePhase = -0.35;
    feedbackText = `目标：切出 ${currentStage.target.toFixed(1)}% · 轻点落刀切开${currentStage.name}`;
    feedbackColor = '#fef3c7';
  }

  function metrics() {
    const box = app.box;
    const safe = app.safe || box;
    if (cachedBox === box && cachedMetrics) return cachedMetrics;

    const safeW = safe.right - safe.left;
    const safeH = safe.bottom - safe.top;
    const cx = (safe.left + safe.right) / 2;

    const titleY = safe.top + Math.min(54, safeH * 0.055);
    const subY = titleY + 50;
    const headerBand = app.centeredBand(safe.top, subY + 40);

    // 底部主题自绘详情入口按钮（和风朱印金边风格，高度 88，底距 36）
    const entryBox = app.placeCenteredHitbox({
      width: Math.min(390, safeW - 24),
      height: 88,
      preferredY: safe.bottom - 44 - 36,
      hardMinWidth: ENTRY_MIN_WIDTH,
      minHeight: 88,
      bottomGap: 36,
    });
    const entry = { left: entryBox.x, top: entryBox.y, width: entryBox.width, height: entryBox.height };

    // 显式落刀单击大按钮（>= 240×120，确保首屏即懂单点操作且极易命中）
    const sliceBtnH = 120;
    const sliceBtnBox = app.placeCenteredHitbox({
      width: Math.min(360, safeW - 28),
      height: sliceBtnH,
      preferredY: entry.top - 22 - sliceBtnH / 2,
      hardMinWidth: 180,
      minHeight: 100,
      bottomGap: Math.max(24, safe.bottom - entry.top + 16),
    });
    const sliceBtn = { left: sliceBtnBox.x, top: sliceBtnBox.y, width: sliceBtnBox.width, height: sliceBtnBox.height };

    // 中央砧板舞台（严格位于标题状态条与下方按钮之间，绝不遮挡）
    const statusY = subY + 54;
    const stageTop = statusY + 42;
    const stageBottom = sliceBtn.top - 20;
    const stageH = Math.max(250, stageBottom - stageTop);
    const boardBand = app.centeredBand(stageTop, stageBottom);
    const boardW = Math.min(470, Math.max(280, boardBand.width - 16));
    const boardH = Math.min(390, stageH - 12);
    const boardX = boardBand.cx;
    const boardY = stageTop + stageH * 0.52;
    const objScale = Math.max(0.68, Math.min(1.0, Math.min(boardW * 0.72, boardH * 0.72) / 264));

    cachedBox = box;
    cachedMetrics = {
      headerBand,
      titleY,
      subY,
      statusY,
      boardX,
      boardY,
      boardW,
      boardH,
      objScale,
      sliceBtn,
      entry,
      cx,
    };
    return cachedMetrics;
  }

  function inRect(p, r) {
    return r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
  }

  function currentKnifeX(m) {
    const sweepAmp = currentStage.radius * m.objScale * 0.76;
    return m.boardX + Math.sin(knifePhase) * sweepAmp;
  }

  function performTapSlice() {
    const m = metrics();
    // 若已切开且超过 0.35s，再次单击立即切换下一个食材
    if (splitData) {
      if (splitTimer >= 0.35) {
        app.audio.playSfx('tap', 0.55);
        loadFeedStage(game.feedIndex + 1);
      }
      return;
    }

    const kx = currentKnifeX(m);
    const y1 = m.boardY - m.boardH * 0.44;
    const y2 = m.boardY + m.boardH * 0.44;
    const res = sliceObjectModel(currentModel, kx, y1, kx, y2, m.boardX, m.boardY, 0, m.objScale, currentStage.target);

    dropAnim = 1;
    triggerSlashFlash(kx, y1, kx, y2, game.equippedKnife);
    spawnSliceParticles(kx, m.boardY - 80 * m.objScale, kx, m.boardY + 80 * m.objScale, currentModel.juiceColor, currentModel.sparkColor, 22);
    app.vibrate();

    if (res.missed) {
      app.audio.playSfx('fail', 0.6);
      feedbackText = '刀口擦边而过！等刀移到中间再落刀';
      feedbackColor = '#fca5a5';
      return;
    }

    splitData = res;
    splitTimer = 0;
    game.feedCuts += 1;
    app.store.recordCut(res.score, res.errorPct, false);
    const unlocked = checkKnifeUnlocks(app.store);

    app.audio.playSfx('slice', 0.78);
    if (res.errorPct <= 2.0) {
      app.audio.playSfx('perfect', 0.72);
    }

    const pctText = `${res.matchedPct.toFixed(1)}% / ${res.otherPct.toFixed(1)}%`;
    if (unlocked) {
      feedbackText = `${pctText} · 解锁「${unlocked}」+${res.score}`;
      feedbackColor = '#fde047';
    } else if (res.errorPct <= 2.0) {
      feedbackText = `${pctText} · 仅差 ${res.errorPct.toFixed(1)}%！${res.grade} +${res.score}`;
      feedbackColor = '#fde047';
    } else {
      feedbackText = `${pctText} · 偏差 ${res.errorPct.toFixed(1)}% · ${res.grade} +${res.score}`;
      feedbackColor = '#86efac';
    }
    game.lastFeedFeedback = feedbackText;
  }

  return {
    mount(hostApp) {
      app = hostApp;
      press = null;
      cachedBox = null;
      cachedMetrics = null;
      loadFeedStage(game.feedIndex);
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
    },

    cancelPress() {
      press = null;
    },

    update(dt) {
      time += dt;
      updateEffects(dt);
      if (dropAnim > 0) dropAnim = Math.max(0, dropAnim - dt * 4.5);

      if (!splitData) {
        knifePhase += dt * 1.85;
      } else {
        splitTimer += dt;
        if (splitTimer >= 1.35) {
          loadFeedStage(game.feedIndex + 1);
        }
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
          } else if (inRect(p, m.sliceBtn)) {
            hit = 'slice';
            hitRect = m.sliceBtn;
          } else if (app.isPointInteractive(p)) {
            hit = 'board';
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
          app.audio.playSfx('tap', 0.65);
          action = 'enter-detail';
        } else if (press.hit === 'slice' && inRect(p, press.hitRect)) {
          performTapSlice();
        } else if (press.hit === 'board' && app.isPointInteractive(p) && !inRect(p, metrics().entry)) {
          performTapSlice();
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
      drawStudioBackground(ctx, app.canvas.width, app.canvas.height, time);
      if (!app.box) return;

      const m = metrics();
      const font = app.font;
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 顶部标题与战绩（居中安全带）
      ctx.fillStyle = '#fde68a';
      app.drawFittedText(ctx, '一刀切万物', m.headerBand.cx, m.titleY, m.headerBand.width - 16, 54, {
        fontSize: 46,
        minFontSize: 30,
        fontWeight: '700',
        fontFamily: font,
      });

      const bestErrStr = app.store.bestError < 50 ? ` · 最准 ${app.store.bestError.toFixed(1)}%` : '';
      const subLine = `解压切片局 · 得分 ${app.store.score} · 最高 ${app.store.best}${bestErrStr}`;
      ctx.fillStyle = 'rgba(254, 243, 199, 0.86)';
      app.drawFittedText(ctx, subLine, m.headerBand.cx, m.subY, m.headerBand.width - 16, 36, {
        fontSize: 25,
        minFontSize: 19,
        fontFamily: font,
      });

      // 目标比例 / 切分结果胶囊（纯画布即时更新，无弹窗）
      const pillW = Math.min(m.headerBand.width - 16, 520);
      const pillH = 56;
      const pillX = m.headerBand.cx - pillW / 2;
      const pillY = m.statusY - pillH / 2;
      ctx.fillStyle = 'rgba(30, 18, 12, 0.84)';
      roundRect(ctx, pillX, pillY, pillW, pillH, 28);
      ctx.fill();
      ctx.strokeStyle = splitData ? splitData.badgeColor : 'rgba(253, 224, 71, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = feedbackColor;
      app.drawFittedText(ctx, feedbackText, m.headerBand.cx, m.statusY, pillW - 28, pillH - 10, {
        fontSize: 24,
        minFontSize: 17,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 2,
      });

      // 中央实木砧板
      drawCuttingBoard(ctx, m.boardX, m.boardY, m.boardW, m.boardH);

      // 砧板右上角目标占比印章
      const tagW = 136;
      const tagH = 38;
      const tagX = m.boardX + m.boardW / 2 - tagW - 22;
      const tagY = m.boardY - m.boardH / 2 + 20;
      ctx.fillStyle = 'rgba(180, 48, 34, 0.90)';
      roundRect(ctx, tagX, tagY, tagW, tagH, 19);
      ctx.fill();
      ctx.fillStyle = '#fffbeb';
      app.drawFittedText(ctx, `目标 ${currentStage.target}%`, tagX + tagW / 2, tagY + tagH / 2, tagW - 16, 28, {
        fontSize: 21,
        minFontSize: 16,
        fontWeight: '700',
        fontFamily: font,
      });

      // 食材（未切开 vs 精确劈开两半）
      if (!splitData) {
        drawObjectIntact(ctx, currentModel, m.boardX, m.boardY, 0, m.objScale, time);

        // 刀口下方虚线引导线 + 左右巡航主厨刀
        const kx = currentKnifeX(m);
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 251, 235, 0.72)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(kx, m.boardY - m.boardH * 0.38);
        ctx.lineTo(kx, m.boardY + m.boardH * 0.38);
        ctx.stroke();
        ctx.restore();

        const knifeY = m.boardY - m.boardH * 0.25 + dropAnim * 68;
        drawChefKnife(ctx, kx, knifeY, 0.04, game.equippedKnife, Math.max(0.82, m.objScale));
      } else {
        const sepProgress = Math.min(1, splitTimer / 0.38);
        drawObjectSplit(ctx, splitData, m.boardX, m.boardY, 0, m.objScale, sepProgress, font);

        // 画布内即时切分评价章
        const badgeW = 248;
        const badgeH = 44;
        const badgeY = m.boardY + m.boardH * 0.34;
        ctx.fillStyle = 'rgba(28, 16, 10, 0.90)';
        roundRect(ctx, m.boardX - badgeW / 2, badgeY - badgeH / 2, badgeW, badgeH, 22);
        ctx.fill();
        ctx.strokeStyle = splitData.badgeColor;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = splitData.badgeColor;
        app.drawFittedText(ctx, `${splitData.grade}  +${splitData.score}`, m.boardX, badgeY, badgeW - 22, 34, {
          fontSize: 25,
          minFontSize: 18,
          fontWeight: '700',
          fontFamily: font,
        });
      }

      drawSlashEffect(ctx);
      drawParticles(ctx);

      // 落刀主单击按钮（大面积 >= 180×120，手感清脆）
      const slicePressed = press && !press.moved && (press.hit === 'slice' || press.hit === 'board');
      const sy = m.sliceBtn.top + (slicePressed ? 4 : 0);
      ctx.fillStyle = slicePressed ? '#b45309' : '#d97706';
      roundRect(ctx, m.sliceBtn.left, sy, m.sliceBtn.width, m.sliceBtn.height - (slicePressed ? 4 : 0), 30);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      roundRect(ctx, m.sliceBtn.left + 18, sy + 8, m.sliceBtn.width - 36, 18, 9);
      ctx.fill();

      ctx.fillStyle = '#fffbeb';
      app.drawFittedText(ctx, splitData ? '轻点切下一个食材' : '轻点落刀 · 一刀切开', m.sliceBtn.left + m.sliceBtn.width / 2, sy + m.sliceBtn.height * 0.42, m.sliceBtn.width - 32, 42, {
        fontSize: 32,
        minFontSize: 22,
        fontWeight: '700',
        fontFamily: font,
      });
      ctx.fillStyle = 'rgba(254, 243, 199, 0.90)';
      app.drawFittedText(ctx, splitData ? '越接近目标占比得分越高' : `当前：${currentStage.name}（目标 ${currentStage.target}%）`, m.sliceBtn.left + m.sliceBtn.width / 2, sy + m.sliceBtn.height * 0.74, m.sliceBtn.width - 32, 28, {
        fontSize: 20,
        minFontSize: 16,
        fontFamily: font,
      });

      // 底部主题自绘主入口按钮：「进入刀法道场」
      const entryPressed = press && !press.moved && press.hit === 'entry';
      const ey = m.entry.top + (entryPressed ? 3 : 0);
      ctx.fillStyle = entryPressed ? '#991b1b' : '#c2362b';
      roundRect(ctx, m.entry.left, ey, m.entry.width, m.entry.height - (entryPressed ? 3 : 0), 44);
      ctx.fill();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      roundRect(ctx, m.entry.left + 18, ey + 7, m.entry.width - 36, 14, 7);
      ctx.fill();

      ctx.fillStyle = '#fffbeb';
      app.drawFittedText(ctx, '进入刀法道场', m.entry.left + m.entry.width / 2, ey + m.entry.height / 2, m.entry.width - 32, m.entry.height - 14, {
        fontSize: 32,
        minFontSize: 22,
        fontWeight: '700',
        fontFamily: font,
      });
    },
  };
}
