// 详情页场景：古董修复局完整掌眼鉴宝与金缮亲手修复（5件压轴古玩）。
// 承接 Feed 资金，解锁「滑动擦拭除尘」「拖拽紫光验伪」「沿裂纹滑动涂金缮」互动体验。
import {
  GENUINE_TOTAL,
  drawAntiqueShopBackground,
  drawArtifact,
  drawParticles,
  drawVelvetPedestal,
  formatMoney,
  game,
  initCaseInteractions,
  resetShift,
  roundRect,
  spawnParticles,
  updateEffects,
} from '../antique.js';

let artifactList = [];

export async function prepareScene() {
  const res = await fetch('detail/assets/artifacts.json');
  if (!res.ok) throw new Error('古董档案数据读取失败');
  const data = await res.json();
  artifactList = Array.isArray(data.artifacts) ? data.artifacts : [];
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function createScene() {
  let app = null;
  let bgCache = null;
  let bgTime = 0;
  let layoutData = null;
  let activePointer = null; // { id, mode: 'tool-polish'|'tool-uv'|'buy'|'reject'|'next'|'restart'|'polish'|'uv'|'kintsugi', lastX, lastY }
  let lastPolishSfxAt = 0;
  let clueMessage = '';
  let clueTone = '#fde6b0';

  function currentItem() {
    if (artifactList.length === 0) return null;
    return artifactList[Math.min(game.caseIndex, artifactList.length - 1)];
  }

  function startCase(index) {
    game.caseIndex = index;
    const item = currentItem();
    initCaseInteractions(item);
    if (item) {
      clueMessage = `「${item.sellerNote}」滑动器物除尘或切紫光灯验伪`;
      clueTone = '#fde6b0';
    }
  }

  function computeLayout() {
    const box = app.box;
    if (!box) return null;
    const bw = box.right - box.left;
    const bh = box.bottom - box.top;
    const cx = (box.left + box.right) / 2;

    const statsY = box.top + 24;
    const infoCardY = box.top + 54;
    const infoCardH = Math.min(132, Math.max(112, bh * 0.115));

    // 工具切换条（擦拭除尘 / 紫光验伪）或金缮进度条，高 88px 保证大触控区
    const tabY = infoCardY + infoCardH + 12;
    const tabH = 88;
    const tabGap = 14;
    const tabW = Math.floor((bw - tabGap) / 2);
    const polishTab = { left: box.left, top: tabY, width: tabW, height: tabH };
    const uvTab = { left: box.left + tabW + tabGap, top: tabY, width: bw - tabW - tabGap, height: tabH };

    // 底部操作按钮行（高出 box.bottom 112px，彻底避让宿主右下角音量开关）
    const actionH = 92;
    const actionY = box.bottom - actionH - 112;
    const btnGap = 16;
    const rejW = Math.floor((bw - btnGap) * 0.44);
    const buyW = bw - rejW - btnGap;
    const rejectBtn = { left: box.left, top: actionY, width: rejW, height: actionH };
    const buyBtn = { left: box.left + rejW + btnGap, top: actionY, width: buyW, height: actionH };

    // 单件结算「查验下一件」或「明日再开张」主按钮（同样 >= 112px 离底）
    const fullBtnW = Math.min(420, bw - 20);
    const nextBtn = { left: cx - fullBtnW / 2, top: actionY, width: fullBtnW, height: actionH };

    // 中央鉴宝与金缮修复操作台
    const stageTop = tabY + tabH + 12;
    const stageBottom = actionY - 14;
    const stageH = Math.max(240, stageBottom - stageTop);
    const stageRect = { left: box.left, top: stageTop, width: bw, height: stageH };
    const artScale = Math.max(0.95, Math.min(1.42, stageH / 285));
    const artX = cx;
    const artY = stageTop + stageH * 0.50;

    return {
      box,
      bw,
      bh,
      cx,
      statsY,
      infoCard: { left: box.left, top: infoCardY, width: bw, height: infoCardH },
      tabY,
      tabH,
      polishTab,
      uvTab,
      stageTop,
      stageBottom,
      stageH,
      stageRect,
      artX,
      artY,
      artScale,
      rejectBtn,
      buyBtn,
      nextBtn,
    };
  }

  function inRect(p, r) {
    return r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
  }

  function toArtifactLocal(p, ld) {
    return {
      x: (p.x - ld.artX) / ld.artScale,
      y: (p.y - ld.artY) / ld.artScale,
    };
  }

  function playPolishSfx() {
    const now = performance.now();
    if (now - lastPolishSfxAt < 180) return;
    lastPolishSfxAt = now;
    app.audio.playSfx('polish', 0.56);
  }

  function applyPolishAt(localPt, designPt) {
    let wipedAny = false;
    let totalInit = 0;
    let totalLeft = 0;
    for (let i = 0; i < game.dustPatches.length; i++) {
      const d = game.dustPatches[i];
      totalInit += 1;
      const dist = Math.hypot(localPt.x - d.x, localPt.y - d.y);
      if (dist < d.r + 48 && d.alpha > 0) {
        d.alpha = Math.max(0, d.alpha - 0.16);
        wipedAny = true;
      }
      totalLeft += d.alpha;
    }
    game.dustCleaned = totalInit > 0 ? Math.max(0, Math.min(1, 1 - totalLeft / totalInit)) : 1;

    if (wipedAny) {
      playPolishSfx();
      spawnParticles(designPt.x, designPt.y, '#e7d5b5', 3, 75);
      const item = currentItem();
      if (!game.surfaceClueFound && game.dustCleaned >= 0.45 && item) {
        game.surfaceClueFound = true;
        clueMessage = `除尘发现：${item.surfaceClue}`;
        clueTone = item.isReal ? '#a7f3d0' : '#fda4af';
        app.audio.playSfx('clue', 0.72);
        app.vibrate();
        spawnParticles(designPt.x, designPt.y, '#fde68a', 12, 130);
      }
    }
  }

  function applyUvAt(localPt, designPt) {
    game.uvPos.x = Math.max(-125, Math.min(125, localPt.x));
    game.uvPos.y = Math.max(-125, Math.min(125, localPt.y));
    game.uvPos.active = true;
    const item = currentItem();
    if (item && item.uvMark && !game.uvRevealed) {
      const dist = Math.hypot(localPt.x - item.uvMark.x, localPt.y - item.uvMark.y);
      if (dist < 82) {
        game.uvRevealed = true;
        clueMessage = `紫光验出：${item.uvClue}`;
        clueTone = item.uvMark.fake ? '#67e8f9' : '#ffd166';
        app.audio.playSfx('clue', 0.78);
        app.vibrate();
        spawnParticles(designPt.x, designPt.y, item.uvMark.fake ? '#39ff14' : '#ffd166', 16, 150);
      }
    }
  }

  function applyKintsugiAt(localPt, designPt) {
    if (game.phase !== 'restore' || game.crackSegments.length === 0) return;
    let painted = false;
    let sum = 0;
    for (let i = 0; i < game.crackSegments.length; i++) {
      const seg = game.crackSegments[i];
      if (seg.progress < 1) {
        const d = distToSegment(localPt.x, localPt.y, seg.x1, seg.y1, seg.x2, seg.y2);
        if (d < 64) {
          seg.progress = Math.min(1, seg.progress + 0.22);
          painted = true;
        }
      }
      sum += seg.progress;
    }
    game.repairProgress = sum / game.crackSegments.length;

    if (painted) {
      playPolishSfx();
      spawnParticles(designPt.x, designPt.y, '#fde047', 4, 90);
      if (game.repairProgress >= 0.995) {
        completeRestoration();
      }
    }
  }

  function completeRestoration() {
    const item = currentItem();
    if (!item || game.phase !== 'restore') return;
    for (let i = 0; i < game.crackSegments.length; i++) {
      game.crackSegments[i].progress = 1;
    }
    game.repairProgress = 1;
    game.restoredCount += 1;
    game.correctDeals += 1;
    const net = item.repairValue - item.askPrice;
    game.shiftProfit += net;
    app.store.addFunds(item.repairValue);
    app.store.unlockMuseum(item.id);
    app.audio.playSfx('deal', 0.8);
    app.vibrate();
    if (layoutData) {
      spawnParticles(layoutData.artX, layoutData.artY - 20, '#ffd166', 26, 200);
    }
    game.phase = 'result';
    game.lastVerdict = {
      ok: true,
      title: `金缮圆满 · 拍出 ${formatMoney(item.repairValue)}`,
      detail: `${item.verdictReal}（已收录藏馆）`,
      deltaText: `净赚 +${formatMoney(net)}`,
    };
    clueMessage = `大获全胜！${item.name} 经金缮修复后价值倍增！`;
    clueTone = '#7ef2a6';
  }

  function handleDecision(buy) {
    const item = currentItem();
    if (!item || game.phase !== 'inspect') return;

    if (buy) {
      if (item.isReal) {
        // 购入真品 -> 扣款并立即进入金缮修复阶段
        app.store.addFunds(-item.askPrice);
        app.audio.playSfx('deal', 0.72);
        app.vibrate();
        for (let i = 0; i < game.dustPatches.length; i++) {
          game.dustPatches[i].alpha = 0;
        }
        game.dustCleaned = 1;
        game.uvPos.active = false;
        game.phase = 'restore';
        clueMessage = `真品入手！沿发光裂纹滑动涂抹金漆，拍价可飙至 ${formatMoney(item.repairValue)}`;
        clueTone = '#ffd166';
        if (layoutData) {
          spawnParticles(layoutData.artX, layoutData.artY - 10, '#ffd166', 18, 160);
        }
      } else {
        // 错收赝品 -> 打眼亏损
        const loss = item.askPrice - item.realValue;
        game.blunders += 1;
        game.shiftProfit -= loss;
        app.store.addFunds(-loss);
        app.audio.playSfx('fail', 0.74);
        app.vibrate();
        game.uvRevealed = true;
        game.uvPos.active = false;
        game.phase = 'result';
        game.lastVerdict = {
          ok: false,
          title: '打眼亏损 · 购入现代仿品',
          detail: item.verdictReal,
          deltaText: `亏损 ${formatMoney(-loss)}`,
        };
        clueMessage = item.verdictReal;
        clueTone = '#ff8a8a';
        if (layoutData) {
          spawnParticles(layoutData.artX, layoutData.artY, '#ff6b6b', 16, 150);
        }
      }
    } else {
      game.uvPos.active = false;
      if (!item.isReal) {
        // 成功识破赝品 -> 掌眼赏金
        const bonus = 12000;
        game.fakesSpotted += 1;
        game.correctDeals += 1;
        game.shiftProfit += bonus;
        app.store.addFunds(bonus);
        app.audio.playSfx('deal', 0.74);
        app.vibrate();
        game.uvRevealed = true;
        game.phase = 'result';
        game.lastVerdict = {
          ok: true,
          title: '火眼金睛 · 识破高仿赝品',
          detail: item.verdictFake,
          deltaText: `掌眼赏金 +${formatMoney(bonus)}`,
        };
        clueMessage = item.verdictFake;
        clueTone = '#7ef2a6';
        if (layoutData) {
          spawnParticles(layoutData.artX, layoutData.artY - 10, '#7ef2a6', 18, 160);
        }
      } else {
        // 错放真品 -> 走宝遗憾
        game.blunders += 1;
        app.audio.playSfx('fail', 0.7);
        app.vibrate();
        game.phase = 'result';
        game.lastVerdict = {
          ok: false,
          title: '遗憾走宝 · 错拒传世真品',
          detail: item.verdictFake,
          deltaText: '本件收益 ¥0',
        };
        clueMessage = item.verdictFake;
        clueTone = '#ff9f7f';
      }
    }
  }

  function advanceNextCase() {
    if (game.caseIndex + 1 >= artifactList.length) {
      game.shiftOver = true;
      app.store.saveProgress();
      app.audio.playSfx('deal', 0.75);
      return;
    }
    startCase(game.caseIndex + 1);
    app.audio.playSfx('clue', 0.55);
  }

  function rankTitle() {
    if (game.blunders === 0 || app.store.funds >= 260000) return '国宝级鉴宝宗师';
    if (game.blunders <= 1 || app.store.funds >= 130000) return '金牌古玩掌柜';
    return '古玩街新秀';
  }

  return {
    mount(hostApp) {
      app = hostApp;
      bgCache = app.createLayerCache();
      activePointer = null;
      layoutData = computeLayout();

      // 承接 Feed 资金无缝开局（首次进详情或重开时保留 Feed 赚取的资金）
      if (!game.shiftStarted || game.shiftOver) {
        resetShift(true);
        startCase(0);
      } else if (!clueMessage) {
        const item = currentItem();
        if (item) clueMessage = `「${item.sellerNote}」滑动器物除尘或切紫光灯验伪`;
      }
    },

    cancelPress() {
      activePointer = null;
      game.uvPos.active = false;
    },

    unmount() {
      activePointer = null;
      game.uvPos.active = false;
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
      bgTime += dt;
      updateEffects(dt);
      return true;
    },

    onPointer(type, p, e) {
      if (!app || !app.box) return;
      const ld = layoutData || computeLayout();
      if (!ld) return;

      // 闭店结算画面仅响应「明日再开张」
      if (game.shiftOver) {
        if (type === 'pointerdown' && inRect(p, ld.nextBtn)) {
          activePointer = { id: e.pointerId, mode: 'restart' };
        } else if (type === 'pointerup' && activePointer?.id === e.pointerId && activePointer.mode === 'restart') {
          activePointer = null;
          if (inRect(p, ld.nextBtn)) {
            resetShift(false);
            startCase(0);
            app.audio.playSfx('deal', 0.65);
            app.vibrate();
          }
        } else if (type === 'pointercancel') {
          activePointer = null;
        }
        return;
      }

      if (type === 'pointerdown') {
        if (!inRect(p, { left: ld.box.left, top: ld.box.top, width: ld.bw, height: ld.bh })) {
          return;
        }

        if (game.phase === 'result') {
          if (inRect(p, ld.nextBtn)) {
            activePointer = { id: e.pointerId, mode: 'next' };
          }
          return;
        }

        if (game.phase === 'inspect') {
          if (inRect(p, ld.polishTab)) {
            activePointer = { id: e.pointerId, mode: 'tool-polish' };
            return;
          }
          if (inRect(p, ld.uvTab)) {
            activePointer = { id: e.pointerId, mode: 'tool-uv' };
            return;
          }
          if (inRect(p, ld.rejectBtn)) {
            activePointer = { id: e.pointerId, mode: 'reject' };
            return;
          }
          if (inRect(p, ld.buyBtn)) {
            activePointer = { id: e.pointerId, mode: 'buy' };
            return;
          }
          if (inRect(p, ld.stageRect)) {
            const localPt = toArtifactLocal(p, ld);
            if (game.tool === 'uv') {
              activePointer = { id: e.pointerId, mode: 'uv', lastX: p.x, lastY: p.y };
              applyUvAt(localPt, p);
            } else {
              activePointer = { id: e.pointerId, mode: 'polish', lastX: p.x, lastY: p.y };
              applyPolishAt(localPt, p);
            }
            return;
          }
        }

        if (game.phase === 'restore') {
          if (inRect(p, ld.stageRect)) {
            const localPt = toArtifactLocal(p, ld);
            activePointer = { id: e.pointerId, mode: 'kintsugi', lastX: p.x, lastY: p.y };
            applyKintsugiAt(localPt, p);
            return;
          }
        }
        return;
      }

      if (!activePointer || e.pointerId !== activePointer.id) return;

      if (type === 'pointermove') {
        const step = Math.hypot(p.x - (activePointer.lastX ?? p.x), p.y - (activePointer.lastY ?? p.y));
        if (activePointer.mode === 'polish' && step > 6) {
          activePointer.lastX = p.x;
          activePointer.lastY = p.y;
          applyPolishAt(toArtifactLocal(p, ld), p);
        } else if (activePointer.mode === 'uv') {
          activePointer.lastX = p.x;
          activePointer.lastY = p.y;
          applyUvAt(toArtifactLocal(p, ld), p);
        } else if (activePointer.mode === 'kintsugi' && step > 5) {
          activePointer.lastX = p.x;
          activePointer.lastY = p.y;
          applyKintsugiAt(toArtifactLocal(p, ld), p);
        }
        return;
      }

      if (type === 'pointerup') {
        if (activePointer.mode === 'tool-polish' && inRect(p, ld.polishTab)) {
          game.tool = 'polish';
          game.uvPos.active = false;
          clueMessage = '已切换「擦拭除尘」：在器物上左右滑动拂去陈年积灰';
          clueTone = '#fde6b0';
          app.audio.playSfx('clue', 0.5);
          app.vibrate();
        } else if (activePointer.mode === 'tool-uv' && inRect(p, ld.uvTab)) {
          game.tool = 'uv';
          game.uvPos = { x: 0, y: 0, active: true };
          clueMessage = '已切换「紫光验伪」：按住拖动紫光灯扫查暗款与荧光反应';
          clueTone = '#d8b4fe';
          app.audio.playSfx('clue', 0.5);
          app.vibrate();
        } else if (activePointer.mode === 'buy' && inRect(p, ld.buyBtn)) {
          handleDecision(true);
        } else if (activePointer.mode === 'reject' && inRect(p, ld.rejectBtn)) {
          handleDecision(false);
        } else if (activePointer.mode === 'next' && inRect(p, ld.nextBtn)) {
          advanceNextCase();
        } else if (activePointer.mode === 'uv') {
          game.uvPos.active = false;
        }
        activePointer = null;
        return;
      }

      if (type === 'pointercancel') {
        game.uvPos.active = false;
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
            drawAntiqueShopBackground(bctx, bgCache.canvas.width, bgCache.canvas.height, 0);
          }, null, null);
        } else {
          bgCache.restore(ctx, null);
        }
      } else {
        drawAntiqueShopBackground(ctx, cw, ch, bgTime);
      }
      if (!app.box) return;

      const ld = layoutData || computeLayout();
      const font = app.font;
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 顶部掌眼状态栏
      ctx.fillStyle = '#fde6b0';
      const totalCases = Math.max(1, artifactList.length);
      const caseNum = Math.min(game.caseIndex + 1, totalCases);
      const statsText = `资金 ${formatMoney(app.store.funds)}   藏馆 ${game.museumUnlocked.size}/${GENUINE_TOTAL}   第 ${caseNum}/${totalCases} 件`;
      app.drawFittedText(ctx, statsText, ld.cx, ld.statsY, ld.bw, 34, {
        fontSize: 24,
        minFontSize: 18,
        fontWeight: '700',
        fontFamily: font,
      });

      // 闭店总账单结算画面（画布内，无弹窗）
      if (game.shiftOver) {
        const cardH = Math.min(580, ld.nextBtn.top - ld.infoCard.top - 28);
        const cardY = ld.infoCard.top + 12;
        ctx.fillStyle = 'rgba(32, 17, 10, 0.94)';
        roundRect(ctx, ld.box.left + 8, cardY, ld.bw - 16, cardH, 28);
        ctx.fill();
        ctx.strokeStyle = '#e0a42c';
        ctx.lineWidth = 3.5;
        ctx.stroke();

        ctx.fillStyle = '#f6d379';
        app.drawFittedText(ctx, '今日闭店总账 · 掌眼段位', ld.cx, cardY + 58, ld.bw - 56, 38, {
          fontSize: 28,
          minFontSize: 20,
          fontFamily: font,
        });

        ctx.fillStyle = '#ffe596';
        app.drawFittedText(ctx, rankTitle(), ld.cx, cardY + 132, ld.bw - 56, 68, {
          fontSize: 50,
          minFontSize: 32,
          fontWeight: '700',
          fontFamily: font,
        });

        ctx.fillStyle = '#ffffff';
        app.drawFittedText(ctx, `本店总资产：${formatMoney(app.store.funds)}`, ld.cx, cardY + 224, ld.bw - 56, 44, {
          fontSize: 34,
          minFontSize: 24,
          fontWeight: '700',
          fontFamily: font,
        });

        ctx.fillStyle = '#a7f3d0';
        app.drawFittedText(ctx, `识破赝品 ${game.fakesSpotted}/2 件 · 金缮修复 ${game.restoredCount}/${GENUINE_TOTAL} 件`, ld.cx, cardY + 292, ld.bw - 56, 38, {
          fontSize: 25,
          minFontSize: 19,
          fontFamily: font,
        });

        ctx.fillStyle = '#f6d379';
        app.drawFittedText(ctx, `藏馆累计收录：${game.museumUnlocked.size}/${GENUINE_TOTAL} 件镇馆真品`, ld.cx, cardY + 350, ld.bw - 56, 38, {
          fontSize: 25,
          minFontSize: 19,
          fontFamily: font,
        });

        ctx.fillStyle = 'rgba(250, 236, 206, 0.78)';
        app.drawFittedText(ctx, `历史最高资产：${formatMoney(app.store.bestFunds)}`, ld.cx, cardY + 408, ld.bw - 56, 34, {
          fontSize: 23,
          minFontSize: 18,
          fontFamily: font,
        });

        // 「明日再开张」重启按钮
        const restartPressed = activePointer?.mode === 'restart';
        const ry = ld.nextBtn.top + (restartPressed ? 3 : 0);
        ctx.fillStyle = restartPressed ? '#c88c1e' : '#e0a42c';
        roundRect(ctx, ld.nextBtn.left, ry, ld.nextBtn.width, ld.nextBtn.height - (restartPressed ? 3 : 0), 46);
        ctx.fill();
        ctx.strokeStyle = '#fff1be';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.fillStyle = '#241105';
        app.drawFittedText(ctx, '明日再开张', ld.nextBtn.left + ld.nextBtn.width / 2, ry + ld.nextBtn.height / 2, ld.nextBtn.width - 28, 46, {
          fontSize: 34,
          minFontSize: 24,
          fontWeight: '700',
          fontFamily: font,
        });
        return;
      }

      const item = currentItem();
      if (!item) return;

      // 顶部古玩档案与即时线索卡
      const ic = ld.infoCard;
      ctx.fillStyle = 'rgba(34, 18, 10, 0.90)';
      roundRect(ctx, ic.left, ic.top, ic.width, ic.height, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(230, 184, 96, 0.48)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#ffd97d';
      app.drawFittedText(ctx, `${item.name}（${item.era}）`, ld.cx, ic.top + 28, ic.width - 28, 32, {
        fontSize: 25,
        minFontSize: 19,
        fontWeight: '700',
        fontFamily: font,
      });

      const priceLine = game.phase === 'restore'
        ? `收购价 ${formatMoney(item.askPrice)}  →  修复后估价 ${formatMoney(item.repairValue)}`
        : `卖家报价 ${formatMoney(item.askPrice)} · 除尘 ${Math.round(game.dustCleaned * 100)}% · 紫光${game.uvRevealed ? '已验出' : '未验出'}`;
      ctx.fillStyle = 'rgba(246, 232, 206, 0.84)';
      app.drawFittedText(ctx, priceLine, ld.cx, ic.top + 60, ic.width - 28, 26, {
        fontSize: 20,
        minFontSize: 15,
        fontFamily: font,
      });

      ctx.fillStyle = clueTone;
      app.drawFittedText(ctx, clueMessage, ld.cx, ic.top + ic.height - 24, ic.width - 28, 36, {
        fontSize: 20,
        minFontSize: 15,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 2,
      });

      // 中上功能区：阶段一为工具切换条，阶段二为金缮进度条，结算为成交条
      if (game.phase === 'inspect') {
        const isPolish = game.tool === 'polish';
        // 「擦拭除尘」按钮
        ctx.fillStyle = isPolish ? '#5c3416' : 'rgba(30, 16, 10, 0.85)';
        roundRect(ctx, ld.polishTab.left, ld.polishTab.top, ld.polishTab.width, ld.polishTab.height, 22);
        ctx.fill();
        ctx.strokeStyle = isPolish ? '#f6d379' : 'rgba(218, 174, 98, 0.35)';
        ctx.lineWidth = isPolish ? 3.5 : 2;
        ctx.stroke();
        ctx.fillStyle = isPolish ? '#fff3cc' : '#d6c1a2';
        app.drawFittedText(ctx, '擦拭除尘', ld.polishTab.left + ld.polishTab.width / 2, ld.polishTab.top + 32, ld.polishTab.width - 18, 32, {
          fontSize: 26,
          minFontSize: 19,
          fontWeight: '700',
          fontFamily: font,
        });
        ctx.fillStyle = isPolish ? '#f6d379' : 'rgba(214, 193, 162, 0.72)';
        app.drawFittedText(ctx, `滑动拂灰 ${Math.round(game.dustCleaned * 100)}%`, ld.polishTab.left + ld.polishTab.width / 2, ld.polishTab.top + 64, ld.polishTab.width - 18, 24, {
          fontSize: 18,
          minFontSize: 14,
          fontFamily: font,
        });

        // 「紫光验伪」按钮
        const isUv = game.tool === 'uv';
        ctx.fillStyle = isUv ? '#3b1d60' : 'rgba(30, 16, 10, 0.85)';
        roundRect(ctx, ld.uvTab.left, ld.uvTab.top, ld.uvTab.width, ld.uvTab.height, 22);
        ctx.fill();
        ctx.strokeStyle = isUv ? '#c084fc' : 'rgba(192, 132, 252, 0.35)';
        ctx.lineWidth = isUv ? 3.5 : 2;
        ctx.stroke();
        ctx.fillStyle = isUv ? '#f3e8ff' : '#d6c1a2';
        app.drawFittedText(ctx, '紫光验伪', ld.uvTab.left + ld.uvTab.width / 2, ld.uvTab.top + 32, ld.uvTab.width - 18, 32, {
          fontSize: 26,
          minFontSize: 19,
          fontWeight: '700',
          fontFamily: font,
        });
        ctx.fillStyle = isUv ? '#d8b4fe' : 'rgba(214, 193, 162, 0.72)';
        app.drawFittedText(ctx, game.uvRevealed ? '暗款已现!' : '拖拽扫查暗记', ld.uvTab.left + ld.uvTab.width / 2, ld.uvTab.top + 64, ld.uvTab.width - 18, 24, {
          fontSize: 18,
          minFontSize: 14,
          fontFamily: font,
        });
      } else if (game.phase === 'restore') {
        // 金缮涂金进度面板
        ctx.fillStyle = 'rgba(48, 28, 10, 0.92)';
        roundRect(ctx, ld.box.left, ld.tabY, ld.bw, ld.tabH, 22);
        ctx.fill();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 3;
        ctx.stroke();

        const pct = Math.round(game.repairProgress * 100);
        const curVal = Math.round(item.askPrice + (item.repairValue - item.askPrice) * game.repairProgress);
        ctx.fillStyle = '#fef08a';
        app.drawFittedText(ctx, `金缮亲手修复 · 进度 ${pct}% · 当前估值 ${formatMoney(curVal)}`, ld.cx, ld.tabY + 28, ld.bw - 24, 30, {
          fontSize: 23,
          minFontSize: 17,
          fontWeight: '700',
          fontFamily: font,
        });

        const barX = ld.box.left + 20;
        const barW = ld.bw - 40;
        const barY = ld.tabY + 54;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        roundRect(ctx, barX, barY, barW, 18, 9);
        ctx.fill();
        if (game.repairProgress > 0) {
          ctx.fillStyle = '#eab308';
          roundRect(ctx, barX, barY, Math.max(18, barW * game.repairProgress), 18, 9);
          ctx.fill();
          ctx.fillStyle = '#fef9c3';
          roundRect(ctx, barX + 4, barY + 3, Math.max(10, barW * game.repairProgress - 8), 5, 3);
          ctx.fill();
        }
      } else if (game.phase === 'result' && game.lastVerdict) {
        const ok = game.lastVerdict.ok;
        ctx.fillStyle = ok ? 'rgba(22, 54, 38, 0.92)' : 'rgba(66, 22, 22, 0.92)';
        roundRect(ctx, ld.box.left, ld.tabY, ld.bw, ld.tabH, 22);
        ctx.fill();
        ctx.strokeStyle = ok ? '#7ef2a6' : '#ff7b7b';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.fillStyle = ok ? '#a7f3d0' : '#fecaca';
        app.drawFittedText(ctx, `${game.lastVerdict.title} · ${game.lastVerdict.deltaText}`, ld.cx, ld.tabY + 30, ld.bw - 24, 32, {
          fontSize: 24,
          minFontSize: 18,
          fontWeight: '700',
          fontFamily: font,
        });
        ctx.fillStyle = '#f8fafc';
        app.drawFittedText(ctx, game.lastVerdict.detail, ld.cx, ld.tabY + 64, ld.bw - 24, 28, {
          fontSize: 19,
          minFontSize: 15,
          fontFamily: font,
        });
      }

      // 中央器物展台与交互视觉
      drawVelvetPedestal(ctx, ld.artX, ld.artY, ld.artScale);
      drawArtifact(ctx, item.id, ld.artX, ld.artY, ld.artScale, {
        dustPatches: game.dustPatches,
        crackSegments: game.crackSegments,
        restoreMode: game.phase === 'restore',
        uvPos: game.phase === 'inspect' && game.tool === 'uv' ? game.uvPos : null,
        uvMark: item.uvMark,
        uvRevealed: game.uvRevealed,
        font,
      });

      // 舞台底部操作引导字样
      let stageHint = '';
      if (game.phase === 'inspect') {
        stageHint = game.tool === 'uv'
          ? '按住拖动紫光灯，照亮器物隐藏真伪印记'
          : '手指在器物表面反复滑动，拭去积灰查看真胎';
      } else if (game.phase === 'restore') {
        stageHint = '手指沿着发光裂纹滑动涂抹金漆，修补至 100% 即刻上拍！';
      } else {
        stageHint = '本件掌眼完成，点击下方按钮查验下一件藏品';
      }
      ctx.fillStyle = 'rgba(250, 232, 194, 0.85)';
      app.drawFittedText(ctx, stageHint, ld.cx, ld.stageBottom - 18, ld.bw - 20, 28, {
        fontSize: 21,
        minFontSize: 16,
        fontFamily: font,
      });

      drawParticles(ctx);

      // 底部操作按钮区域（严格高于 box.bottom 68px，避让宿主右下角音效开关）
      if (game.phase === 'inspect') {
        const rejPressed = activePointer?.mode === 'reject';
        const ry = ld.rejectBtn.top + (rejPressed ? 3 : 0);
        ctx.fillStyle = rejPressed ? '#5b2220' : '#401a18';
        roundRect(ctx, ld.rejectBtn.left, ry, ld.rejectBtn.width, ld.rejectBtn.height - (rejPressed ? 3 : 0), 26);
        ctx.fill();
        ctx.strokeStyle = '#e6998a';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = '#fde2dc';
        app.drawFittedText(ctx, '果断拒收', ld.rejectBtn.left + ld.rejectBtn.width / 2, ry + ld.rejectBtn.height / 2, ld.rejectBtn.width - 18, 42, {
          fontSize: 30,
          minFontSize: 21,
          fontWeight: '700',
          fontFamily: font,
        });

        const buyPressed = activePointer?.mode === 'buy';
        const by = ld.buyBtn.top + (buyPressed ? 3 : 0);
        ctx.fillStyle = buyPressed ? '#c88c1e' : '#e0a42c';
        roundRect(ctx, ld.buyBtn.left, by, ld.buyBtn.width, ld.buyBtn.height - (buyPressed ? 3 : 0), 26);
        ctx.fill();
        ctx.strokeStyle = '#fff1be';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#241105';
        app.drawFittedText(ctx, `高价收下 (${formatMoney(item.askPrice)})`, ld.buyBtn.left + ld.buyBtn.width / 2, by + ld.buyBtn.height / 2, ld.buyBtn.width - 20, 42, {
          fontSize: 28,
          minFontSize: 19,
          fontWeight: '700',
          fontFamily: font,
        });
      } else if (game.phase === 'restore') {
        // 金缮修复期间显示液金状态横匾
        ctx.fillStyle = 'rgba(54, 32, 12, 0.90)';
        roundRect(ctx, ld.nextBtn.left, ld.nextBtn.top, ld.nextBtn.width, ld.nextBtn.height, 46);
        ctx.fill();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        app.drawFittedText(ctx, `金缮涂金中 ${Math.round(game.repairProgress * 100)}% · 沿裂纹滑动`, ld.cx, ld.nextBtn.top + ld.nextBtn.height / 2, ld.nextBtn.width - 28, 42, {
          fontSize: 28,
          minFontSize: 20,
          fontWeight: '700',
          fontFamily: font,
        });
      } else if (game.phase === 'result') {
        const nextPressed = activePointer?.mode === 'next';
        const ny = ld.nextBtn.top + (nextPressed ? 3 : 0);
        const label = game.caseIndex + 1 >= artifactList.length ? '查看闭店总账' : '查验下一件藏品';
        ctx.fillStyle = nextPressed ? '#c88c1e' : '#e0a42c';
        roundRect(ctx, ld.nextBtn.left, ny, ld.nextBtn.width, ld.nextBtn.height - (nextPressed ? 3 : 0), 46);
        ctx.fill();
        ctx.strokeStyle = '#fff1be';
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.fillStyle = '#241105';
        app.drawFittedText(ctx, label, ld.nextBtn.left + ld.nextBtn.width / 2, ny + ld.nextBtn.height / 2, ld.nextBtn.width - 28, 46, {
          fontSize: 32,
          minFontSize: 22,
          fontWeight: '700',
          fontFamily: font,
        });
      }
    },
  };
}
