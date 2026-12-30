// 详情页场景：一刀切万物·十关刀法道场。
// 承接 Feed 分数与刀具解锁进度，解锁全角度自由滑动切分，挑战 10 关精密切割与避雷障碍。
import {
  KNIFE_MAP,
  KNIFE_SKINS,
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
  resetDetailChallenge,
  roundRect,
  sliceObjectModel,
  spawnSliceParticles,
  triggerSlashFlash,
  updateEffects,
} from '../slicer.js';

let stageList = [];

export async function prepareScene() {
  const res = await fetch('detail/assets/stages.json');
  if (!res.ok) throw new Error('关卡数据读取失败');
  const data = await res.json();
  stageList = Array.isArray(data.stages) ? data.stages : [];
}

export function createScene() {
  let app = null;
  let bgCache = null;
  let layoutData = null;
  let time = 0;

  let currentModel = null;
  let objRotation = 0;
  let splitData = null;
  let splitTimer = 0;
  let showGuide = false;

  let bannerText = '';
  let bannerColor = '#fde68a';

  // 触控状态：仅接受 app.box 内起手，避开右侧宿主边缘手势
  let activePointer = null; // { id, mode: 'swipe'|'knife'|'action'|'restart', x1, y1, x2, y2 }

  function currentStage() {
    return stageList[Math.min(game.stageIndex, Math.max(0, stageList.length - 1))] || null;
  }

  function loadStage(idx) {
    game.stageIndex = idx;
    const st = currentStage();
    currentModel = st ? buildObjectModel(st) : null;
    objRotation = 0;
    splitData = null;
    splitTimer = 0;
    if (st) {
      bannerText = st.tip;
      bannerColor = st.obstacle ? '#fda4af' : '#fde68a';
    }
  }

  function advanceStage() {
    if (game.stageIndex + 1 >= stageList.length) {
      game.detailOver = true;
      checkKnifeUnlocks(app.store);
      app.store.saveProgress();
      return;
    }
    loadStage(game.stageIndex + 1);
  }

  function computeLayout() {
    const box = app.box;
    if (!box) return null;
    const bw = box.right - box.left;
    const bh = box.bottom - box.top;
    const cx = (box.left + box.right) / 2;

    const statsY = box.top + 26;
    const cardY = box.top + 60;
    const cardH = Math.min(134, Math.max(106, bh * 0.135));

    // 底部操作栏：保留 >= 118px 底距，完全避开宿主右下角声音开关
    const actionH = 88;
    const actionY = box.bottom - actionH - 118;
    const knifeW = Math.max(150, Math.floor(bw * 0.43));
    const rightW = bw - knifeW - 14;
    const knifeBtn = { left: box.left, top: actionY, width: knifeW, height: actionH };
    const rightBtn = { left: box.left + knifeW + 14, top: actionY, width: rightW, height: actionH };

    // 中央砧板自由划切区
    const stageTop = cardY + cardH + 14;
    const stageBottom = actionY - 18;
    const stageH = Math.max(240, stageBottom - stageTop);
    const boardW = Math.min(bw - 8, 520);
    const boardH = Math.min(stageH - 40, 480);
    const boardX = cx;
    const boardY = stageTop + stageH * 0.54;
    const objScale = Math.max(0.70, Math.min(1.06, Math.min(boardW * 0.72, boardH * 0.72) / 268));
    const swipeZone = { left: box.left, top: stageTop, width: bw, height: stageH };

    // 结算「再来一局」按钮（距离 box.bottom 留足 118px，避开右下角声音开关）
    const restartW = Math.min(350, bw - 28);
    const restartBtn = {
      left: cx - restartW / 2,
      top: box.bottom - 92 - 118,
      width: restartW,
      height: 92,
    };

    return {
      box,
      bw,
      bh,
      cx,
      statsY,
      card: { left: box.left, top: cardY, width: bw, height: cardH },
      stageTop,
      boardX,
      boardY,
      boardW,
      boardH,
      objScale,
      swipeZone,
      knifeBtn,
      rightBtn,
      restartBtn,
    };
  }

  function inRect(p, r) {
    return r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
  }

  function cycleKnife() {
    const list = KNIFE_SKINS.filter((k) => game.unlockedKnives.has(k.id));
    if (list.length <= 1) {
      bannerText = '累计得分或切出 2% 以内误差即可解锁更多名刀！';
      bannerColor = '#fde68a';
      app.audio.playSfx('tap', 0.55);
      return;
    }
    const idx = list.findIndex((k) => k.id === game.equippedKnife);
    const next = list[(idx + 1) % list.length];
    game.equippedKnife = next.id;
    bannerText = `已换装名刀：「${next.name}」`;
    bannerColor = next.glow;
    app.audio.playSfx('tap', 0.65);
    app.vibrate();
  }

  function executeSwipeSlice(x1, y1, x2, y2) {
    const st = currentStage();
    const ld = layoutData || computeLayout();
    if (!st || !ld || !currentModel || splitData) return;

    // 延长切割线穿过整个砧板，保证视觉与几何判定完全贯通
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 36) {
      bannerText = '滑动距离太短！请一气呵成划过食材';
      bannerColor = '#fca5a5';
      return;
    }
    const ux = dx / len;
    const uy = dy / len;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const ext = Math.max(ld.boardW, ld.boardH) * 0.56;
    const fx1 = mx - ux * ext;
    const fy1 = my - uy * ext;
    const fx2 = mx + ux * ext;
    const fy2 = my + uy * ext;

    const res = sliceObjectModel(currentModel, fx1, fy1, fx2, fy2, ld.boardX, ld.boardY, objRotation, ld.objScale, st.target);
    triggerSlashFlash(fx1, fy1, fx2, fy2, game.equippedKnife);

    if (res.missed) {
      app.audio.playSfx('fail', 0.55);
      bannerText = '刀光未切中食材主体，请直接划过中央！';
      bannerColor = '#fca5a5';
      return;
    }

    splitData = res;
    splitTimer = 0;
    game.detailScore += res.score;
    game.cuts.push({
      stageId: st.id,
      name: st.name,
      target: st.target,
      matchedPct: res.matchedPct,
      errorPct: res.errorPct,
      score: res.score,
      hitObstacle: res.hitObstacle,
    });

    app.store.recordCut(res.score, res.errorPct, res.hitObstacle);
    const unlocked = checkKnifeUnlocks(app.store);

    spawnSliceParticles(x1, y1, x2, y2, res.hitObstacle ? '#ef4444' : currentModel.juiceColor, res.hitObstacle ? '#fde047' : currentModel.sparkColor, 26);
    app.vibrate();

    if (res.hitObstacle) {
      app.audio.playSfx('fail', 0.78);
      bannerText = `命中${st.obstacle ? st.obstacle.label : '硬核'}！本关记 0 分 · 点击下一关`;
      bannerColor = '#f87171';
    } else {
      app.audio.playSfx('slice', 0.8);
      if (res.errorPct <= 2.5) app.audio.playSfx('perfect', 0.75);
      if (unlocked) {
        bannerText = `${res.matchedPct.toFixed(1)}% · 解锁新刀具「${unlocked}」！+${res.score}`;
        bannerColor = '#fde047';
      } else if (res.errorPct <= 3.0) {
        bannerText = `${res.matchedPct.toFixed(1)}% / ${res.otherPct.toFixed(1)}% · 仅差 ${res.errorPct.toFixed(1)}%！${res.grade} +${res.score}`;
        bannerColor = res.badgeColor;
      } else {
        bannerText = `${res.matchedPct.toFixed(1)}% / ${res.otherPct.toFixed(1)}% · 偏差 ${res.errorPct.toFixed(1)}% · ${res.grade} +${res.score}`;
        bannerColor = res.badgeColor;
      }
    }
  }

  function rankInfo() {
    const valid = game.cuts.filter((c) => !c.hitObstacle);
    const avgErr = valid.length > 0
      ? valid.reduce((acc, c) => acc + c.errorPct, 0) / valid.length
      : 99.9;
    let title = '见习切菜匠';
    if (game.detailScore >= 840 && avgErr <= 3.0) title = '人形游标卡尺';
    else if (game.detailScore >= 650 && avgErr <= 6.0) title = '米其林神刀手';
    else if (game.detailScore >= 460) title = '匠心切片师';
    return { title, avgErr };
  }

  return {
    mount(hostApp) {
      app = hostApp;
      bgCache = app.createLayerCache();
      activePointer = null;
      layoutData = computeLayout();

      if (!game.detailStarted || game.detailOver) {
        resetDetailChallenge();
        loadStage(0);
        if (game.feedCuts > 0) {
          bannerText = `已继承 Feed 战绩（${game.score}分）· 滑动屏幕自由角度切开！`;
          bannerColor = '#fde047';
        }
      } else if (!currentModel) {
        loadStage(game.stageIndex);
      }
    },

    cancelPress() {
      activePointer = null;
    },

    unmount() {
      activePointer = null;
      bgCache?.dispose();
      bgCache = null;
      app = null;
    },

    onLayout() {
      activePointer = null;
      layoutData = computeLayout();
      bgCache?.invalidate();
    },

    update(dt) {
      time += dt;
      updateEffects(dt);
      const st = currentStage();
      if (!game.detailOver && st) {
        if (!splitData && st.spinSpeed) {
          objRotation += st.spinSpeed * dt;
        }
        if (splitData) {
          splitTimer += dt;
          if (splitTimer >= 1.9) {
            advanceStage();
          }
        }
      }
      return true;
    },

    onPointer(type, p, e) {
      if (!app || !app.box) return;
      const ld = layoutData || computeLayout();
      if (!ld) return;

      // 结算页仅响应「再来一局」
      if (game.detailOver) {
        if (type === 'pointerdown' && inRect(p, ld.restartBtn)) {
          activePointer = { id: e.pointerId, mode: 'restart' };
        } else if (type === 'pointerup' && activePointer?.id === e.pointerId && activePointer.mode === 'restart') {
          activePointer = null;
          if (inRect(p, ld.restartBtn)) {
            resetDetailChallenge();
            loadStage(0);
            app.audio.playSfx('tap', 0.68);
            app.vibrate();
          }
        } else if (type === 'pointercancel') {
          activePointer = null;
        }
        return;
      }

      if (type === 'pointerdown') {
        // 严格仅接受 app.box 内起手，避开宿主右边缘手势与底部声音开关
        const boxRect = { left: ld.box.left, top: ld.box.top, width: ld.bw, height: ld.bh };
        if (!inRect(p, boxRect)) return;

        if (inRect(p, ld.knifeBtn)) {
          activePointer = { id: e.pointerId, mode: 'knife' };
          return;
        }
        if (inRect(p, ld.rightBtn)) {
          activePointer = { id: e.pointerId, mode: 'action' };
          return;
        }
        if (inRect(p, ld.swipeZone)) {
          if (splitData && splitTimer >= 0.35) {
            app.audio.playSfx('tap', 0.55);
            advanceStage();
            return;
          }
          if (!splitData) {
            activePointer = { id: e.pointerId, mode: 'swipe', x1: p.x, y1: p.y, x2: p.x, y2: p.y };
          }
        }
        return;
      }

      if (!activePointer || e.pointerId !== activePointer.id) return;

      if (type === 'pointermove') {
        if (activePointer.mode === 'swipe') {
          activePointer.x2 = p.x;
          activePointer.y2 = p.y;
        }
        return;
      }

      if (type === 'pointerup') {
        if (activePointer.mode === 'knife' && inRect(p, ld.knifeBtn)) {
          cycleKnife();
        } else if (activePointer.mode === 'action' && inRect(p, ld.rightBtn)) {
          app.audio.playSfx('tap', 0.62);
          if (splitData) {
            advanceStage();
          } else {
            showGuide = !showGuide;
            bannerText = showGuide ? '已开启中心参考刻度线' : '已关闭参考刻度，纯盲切挑战！';
            bannerColor = '#fde68a';
          }
        } else if (activePointer.mode === 'swipe') {
          activePointer.x2 = p.x;
          activePointer.y2 = p.y;
          executeSwipeSlice(activePointer.x1, activePointer.y1, activePointer.x2, activePointer.y2);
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
            drawStudioBackground(bctx, bgCache.canvas.width, bgCache.canvas.height, 0);
          }, null, null);
        } else {
          bgCache.restore(ctx, null);
        }
      } else {
        drawStudioBackground(ctx, cw, ch, time);
      }
      if (!app.box) return;

      const ld = layoutData || computeLayout();
      const font = app.font;
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 顶部状态栏
      const bestErrText = app.store.bestError < 50 ? `${app.store.bestError.toFixed(1)}%` : '--';
      const statsText = `第 ${Math.min(game.stageIndex + 1, stageList.length)}/${stageList.length} 关   总分 ${app.store.score}   最准 ${bestErrText}   名刀 ${game.unlockedKnives.size}/${KNIFE_SKINS.length}`;
      ctx.fillStyle = '#fef3c7';
      app.drawFittedText(ctx, statsText, ld.cx, ld.statsY, ld.bw, 34, {
        fontSize: 22,
        minFontSize: 16,
        fontWeight: '700',
        fontFamily: font,
      });

      // 10 关通关结算卡片（画布内完整展示，无弹窗）
      if (game.detailOver) {
        const { title, avgErr } = rankInfo();
        const cardH = Math.min(540, ld.restartBtn.top - ld.card.top - 26);
        const cardY = ld.card.top + 16;
        ctx.fillStyle = 'rgba(34, 20, 13, 0.94)';
        roundRect(ctx, ld.box.left + 10, cardY, ld.bw - 20, cardH, 30);
        ctx.fill();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 4;
        ctx.stroke();

        ctx.fillStyle = '#fde68a';
        app.drawFittedText(ctx, '刀法道场 · 十关结业称号', ld.cx, cardY + 58, ld.bw - 56, 38, {
          fontSize: 28,
          minFontSize: 20,
          fontFamily: font,
        });

        ctx.fillStyle = '#facc15';
        app.drawFittedText(ctx, title, ld.cx, cardY + 134, ld.bw - 56, 66, {
          fontSize: 50,
          minFontSize: 32,
          fontWeight: '700',
          fontFamily: font,
        });

        ctx.fillStyle = '#ffffff';
        app.drawFittedText(ctx, `本轮道场得分：${game.detailScore}   累计总分：${app.store.score}`, ld.cx, cardY + 224, ld.bw - 56, 40, {
          fontSize: 28,
          minFontSize: 20,
          fontWeight: '700',
          fontFamily: font,
        });

        const avgStr = avgErr < 50 ? `${avgErr.toFixed(1)}%` : '--';
        ctx.fillStyle = 'rgba(254, 243, 199, 0.88)';
        app.drawFittedText(ctx, `平均误差：${avgStr}   历史最准：${bestErrText}`, ld.cx, cardY + 286, ld.bw - 56, 36, {
          fontSize: 24,
          minFontSize: 18,
          fontFamily: font,
        });

        ctx.fillStyle = '#86efac';
        app.drawFittedText(ctx, `历史最高分：${app.store.best}   已解锁名刀：${game.unlockedKnives.size}/${KNIFE_SKINS.length}`, ld.cx, cardY + 344, ld.bw - 56, 36, {
          fontSize: 24,
          minFontSize: 18,
          fontFamily: font,
        });

        // 底部装饰名刀图鉴展示
        drawChefKnife(ctx, ld.cx, cardY + Math.min(cardH - 70, 442), Math.PI * 0.5, game.equippedKnife, 0.82);

        // 「再来一局」按钮（距离底部 >= 68px）
        ctx.fillStyle = '#c2362b';
        roundRect(ctx, ld.restartBtn.left, ld.restartBtn.top, ld.restartBtn.width, ld.restartBtn.height, 46);
        ctx.fill();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.fillStyle = '#fffbeb';
        app.drawFittedText(ctx, '再来一局 · 冲刺神刀', ld.restartBtn.left + ld.restartBtn.width / 2, ld.restartBtn.top + ld.restartBtn.height / 2, ld.restartBtn.width - 28, 46, {
          fontSize: 34,
          minFontSize: 24,
          fontWeight: '700',
          fontFamily: font,
        });
        return;
      }

      // 关卡任务卡片
      const st = currentStage();
      const c = ld.card;
      ctx.fillStyle = 'rgba(34, 20, 13, 0.88)';
      roundRect(ctx, c.left, c.top, c.width, c.height, 22);
      ctx.fill();
      ctx.strokeStyle = st && st.obstacle ? 'rgba(248, 113, 113, 0.72)' : 'rgba(253, 224, 71, 0.48)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      if (st) {
        // 关卡名称 + 目标比例徽章
        ctx.fillStyle = '#fde68a';
        app.drawFittedText(ctx, `第 ${game.stageIndex + 1} 关 · ${st.name}`, ld.cx, c.top + 30, c.width - 28, 34, {
          fontSize: 28,
          minFontSize: 20,
          fontWeight: '700',
          fontFamily: font,
        });

        // 目标比例胶囊
        const targetText = `目标切出 ${st.target.toFixed(1)}%${st.spinSpeed ? ' · 旋转中' : ''}${st.obstacle ? ' · 注意避雷' : ''}`;
        ctx.fillStyle = st.obstacle ? '#fda4af' : '#86efac';
        app.drawFittedText(ctx, targetText, ld.cx, c.top + 68, c.width - 28, 30, {
          fontSize: 23,
          minFontSize: 17,
          fontWeight: '700',
          fontFamily: font,
        });

        // 底部关卡进度点
        const dotCount = stageList.length;
        const dotGap = Math.min(26, (c.width - 60) / Math.max(1, dotCount));
        const startX = ld.cx - ((dotCount - 1) * dotGap) / 2;
        const dotY = c.top + c.height - 20;
        for (let i = 0; i < dotCount; i++) {
          const cutRec = game.cuts[i];
          if (cutRec) {
            ctx.fillStyle = cutRec.hitObstacle ? '#ef4444' : cutRec.errorPct <= 2.5 ? '#facc15' : '#4ade80';
          } else if (i === game.stageIndex) {
            ctx.fillStyle = '#fffbeb';
          } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
          }
          ctx.beginPath();
          ctx.arc(startX + i * dotGap, dotY, i === game.stageIndex ? 6.5 : 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 实时提示 / 结算条
      ctx.fillStyle = bannerColor;
      app.drawFittedText(ctx, bannerText, ld.cx, ld.stageTop + 16, ld.bw - 12, 30, {
        fontSize: 21,
        minFontSize: 15,
        fontWeight: '700',
        fontFamily: font,
      });

      // 中央实木砧板
      drawCuttingBoard(ctx, ld.boardX, ld.boardY, ld.boardW, ld.boardH);

      // 可选参考刻度线
      if (showGuide && !splitData) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 251, 235, 0.38)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 8]);
        ctx.beginPath();
        ctx.moveTo(ld.boardX, ld.boardY - ld.boardH * 0.40);
        ctx.lineTo(ld.boardX, ld.boardY + ld.boardH * 0.40);
        ctx.moveTo(ld.boardX - ld.boardW * 0.40, ld.boardY);
        ctx.lineTo(ld.boardX + ld.boardW * 0.40, ld.boardY);
        ctx.stroke();
        ctx.restore();
      }

      // 绘制食材或切分后的两半
      if (!splitData) {
        drawObjectIntact(ctx, currentModel, ld.boardX, ld.boardY, objRotation, ld.objScale, time);

        // 未滑动时在砧板底部显示手指划切引导
        if (!activePointer || activePointer.mode !== 'swipe') {
          ctx.fillStyle = 'rgba(58, 36, 25, 0.78)';
          const hintW = Math.min(280, ld.boardW - 40);
          roundRect(ctx, ld.boardX - hintW / 2, ld.boardY + ld.boardH * 0.34 - 18, hintW, 36, 18);
          ctx.fill();
          ctx.fillStyle = '#fef3c7';
          app.drawFittedText(ctx, '手指划过食材 · 任意角度落刀', ld.boardX, ld.boardY + ld.boardH * 0.34, hintW - 20, 26, {
            fontSize: 19,
            minFontSize: 15,
            fontFamily: font,
          });
        }
      } else {
        const sepProgress = Math.min(1, splitTimer / 0.38);
        drawObjectSplit(ctx, splitData, ld.boardX, ld.boardY, objRotation, ld.objScale, sepProgress, font);

        // 评级章
        const badgeW = 248;
        const badgeH = 44;
        const badgeY = ld.boardY + ld.boardH * 0.36;
        ctx.fillStyle = 'rgba(28, 16, 10, 0.90)';
        roundRect(ctx, ld.boardX - badgeW / 2, badgeY - badgeH / 2, badgeW, badgeH, 22);
        ctx.fill();
        ctx.strokeStyle = splitData.badgeColor;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = splitData.badgeColor;
        app.drawFittedText(ctx, `${splitData.grade}  +${splitData.score}`, ld.boardX, badgeY, badgeW - 20, 34, {
          fontSize: 25,
          minFontSize: 18,
          fontWeight: '700',
          fontFamily: font,
        });
      }

      // 实时自由划刀瞄准轨迹（拖拽中）
      if (activePointer && activePointer.mode === 'swipe') {
        const skin = KNIFE_MAP[game.equippedKnife] || KNIFE_SKINS[0];
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = skin.glow;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(activePointer.x1, activePointer.y1);
        ctx.lineTo(activePointer.x2, activePointer.y2);
        ctx.stroke();

        ctx.globalAlpha = 1;
        ctx.strokeStyle = skin.slash;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(activePointer.x1, activePointer.y1);
        ctx.lineTo(activePointer.x2, activePointer.y2);
        ctx.stroke();

        // 刀尖跟随指尖
        const ang = Math.atan2(activePointer.y2 - activePointer.y1, activePointer.x2 - activePointer.x1) - Math.PI / 2;
        drawChefKnife(ctx, activePointer.x2, activePointer.y2, ang, game.equippedKnife, 0.72);
        ctx.restore();
      }

      drawSlashEffect(ctx);
      drawParticles(ctx);

      // 底部操作按钮：左侧切换名刀 + 右侧刻度/下一关
      const skin = KNIFE_MAP[game.equippedKnife] || KNIFE_SKINS[0];
      ctx.fillStyle = 'rgba(42, 26, 18, 0.90)';
      roundRect(ctx, ld.knifeBtn.left, ld.knifeBtn.top, ld.knifeBtn.width, ld.knifeBtn.height, 26);
      ctx.fill();
      ctx.strokeStyle = skin.glow;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#fffbeb';
      app.drawFittedText(ctx, `名刀：${skin.name}`, ld.knifeBtn.left + ld.knifeBtn.width / 2, ld.knifeBtn.top + ld.knifeBtn.height * 0.42, ld.knifeBtn.width - 18, 32, {
        fontSize: 24,
        minFontSize: 17,
        fontWeight: '700',
        fontFamily: font,
      });
      ctx.fillStyle = 'rgba(254, 243, 199, 0.78)';
      app.drawFittedText(ctx, `已解锁 ${game.unlockedKnives.size}/${KNIFE_SKINS.length} · 点击切换`, ld.knifeBtn.left + ld.knifeBtn.width / 2, ld.knifeBtn.top + ld.knifeBtn.height * 0.74, ld.knifeBtn.width - 18, 24, {
        fontSize: 17,
        minFontSize: 14,
        fontFamily: font,
      });

      const isNext = Boolean(splitData);
      ctx.fillStyle = isNext ? '#c2362b' : '#b45309';
      roundRect(ctx, ld.rightBtn.left, ld.rightBtn.top, ld.rightBtn.width, ld.rightBtn.height, 26);
      ctx.fill();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#fffbeb';
      const rightLabel = isNext
        ? (game.stageIndex + 1 >= stageList.length ? '查看结业称号' : '下一关 →')
        : (showGuide ? '参考刻度：已开' : '参考刻度：关闭');
      app.drawFittedText(ctx, rightLabel, ld.rightBtn.left + ld.rightBtn.width / 2, ld.rightBtn.top + ld.rightBtn.height / 2, ld.rightBtn.width - 20, 40, {
        fontSize: 28,
        minFontSize: 20,
        fontWeight: '700',
        fontFamily: font,
      });
    },
  };
}
