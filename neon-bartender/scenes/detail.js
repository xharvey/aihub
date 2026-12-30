// 详情页场景：霓虹调酒师完整午夜营业（承接 Feed 酒杯 + 长按控量倒酒 + 拖拽摇匀 + 滑动切柠檬）。
import {
  INGREDIENTS,
  INGREDIENT_MAP,
  MAX_LAYERS,
  MAX_MISTAKES,
  addLayer,
  drawCocktailGlass,
  drawNeonBarBackground,
  drawParticles,
  game,
  resetCup,
  resetShift,
  roundRect,
  spawnBurst,
  updateFluid,
} from '../bartender.js';

let recipeList = [];
let guestList = [];

export async function prepareScene() {
  const res = await fetch('detail/assets/recipes.json');
  if (!res.ok) throw new Error('调酒配方数据读取失败');
  const data = await res.json();
  recipeList = Array.isArray(data.recipes) ? data.recipes : [];
  guestList = Array.isArray(data.guests) ? data.guests : [];
}

function getRecipe(id) {
  return recipeList.find((r) => r.id === id) || recipeList[0];
}

function evaluateCup(targetRecipe) {
  if (!targetRecipe || game.layers.length === 0) {
    return { ok: false, score: 0, title: '空杯上酒', detail: '至少注入 2 层基酒再出品！' };
  }
  const targetSet = new Set(targetRecipe.layers);
  const actualIds = game.layers.map((l) => l.id);
  let colorMatches = 0;
  for (const id of actualIds) {
    if (targetSet.has(id)) colorMatches += 1;
  }
  let exactOrder = 0;
  for (let i = 0; i < Math.min(actualIds.length, targetRecipe.layers.length); i++) {
    if (actualIds[i] === targetRecipe.layers[i]) exactOrder += 1;
  }

  // 查找是否命中任意隐藏/招牌配方
  let matchedRecipe = null;
  for (const rec of recipeList) {
    const a = [...rec.layers].sort().join(',');
    const b = [...actualIds].sort().join(',');
    if (a === b) {
      matchedRecipe = rec;
      break;
    }
  }

  const ratio = colorMatches / Math.max(1, targetRecipe.layers.length);
  const shakeBonus = game.shaken >= 0.75 ? 1.18 : 1.0;
  const garnishOk = !targetRecipe.needGarnish || game.garnished;
  const garnishBonus = game.garnished ? 26 : 0;

  if (ratio >= 0.66) {
    const base = targetRecipe.price;
    const orderBonus = exactOrder === targetRecipe.layers.length ? 35 : 0;
    const earned = Math.round(base * shakeBonus) + orderBonus + garnishBonus - (garnishOk ? 0 : 20);
    const label = exactOrder === targetRecipe.layers.length && game.shaken >= 0.75
      ? `完美特调「${targetRecipe.name}」`
      : `好评出品「${targetRecipe.name}」`;
    return {
      ok: true,
      score: Math.max(60, earned),
      recipeId: (matchedRecipe || targetRecipe).id,
      title: label,
      detail: `${game.shaken >= 0.75 ? '摇匀丝滑' : '风味分层'}${game.garnished ? ' + 青柠提香' : ''} · +¥${Math.max(60, earned)}`,
    };
  }
  return {
    ok: false,
    score: 0,
    recipeId: matchedRecipe ? matchedRecipe.id : null,
    title: '口味偏离订单',
    detail: `客人想喝「${targetRecipe.name}」(${targetRecipe.layers.map((id) => INGREDIENT_MAP[id].short).join('+')})`,
  };
}

export function createScene() {
  let app = null;
  let bgCache = null;
  let bgTime = 0;
  let patienceLeft = 36;
  let shakeTilt = 0;
  let statusBanner = '';
  let bannerColor = '#00e5ff';
  let bannerTimer = 0;

  // 触控状态：长按倒酒 / 拖拽摇匀 / 滑动切柠檬 / 按钮点按
  let activePointer = null; // { id, mode: 'bottle'|'shake'|'garnish'|'btn', target, lastX, lastY, holdTime }
  let layoutData = null;

  function currentGuest() {
    return guestList[Math.min(game.guestIndex, Math.max(0, guestList.length - 1))] || null;
  }

  function computeLayout() {
    const box = app.box;
    if (!box) return null;
    const bw = box.right - box.left;
    const bh = box.bottom - box.top;
    const cx = (box.left + box.right) / 2;

    const topY = box.top;
    const statsY = topY + 26;
    const guestCardY = topY + 62;
    const guestCardH = Math.min(132, Math.max(104, bh * 0.13));

    // 底部操作按钮行（清空重调 + 出品上酒，留足底距避开右下角宿主声音开关）
    const actionH = 88;
    const actionY = box.bottom - actionH - 64;
    const clearW = Math.max(120, Math.floor(bw * 0.32));
    const serveW = bw - clearW - 14;
    const clearBtn = { left: box.left, top: actionY, width: clearW, height: actionH };
    const serveBtn = { left: box.left + clearW + 14, top: actionY, width: serveW, height: actionH };

    // 6 瓶配料架（2 行 × 3 列，每格 >= 88×88）
    const shelfGap = 10;
    const shelfH = Math.min(196, Math.max(182, bh * 0.21));
    const shelfTop = actionY - shelfH - 14;
    const cellW = Math.floor((bw - shelfGap * 2) / 3);
    const cellH = Math.floor((shelfH - shelfGap) / 2);
    const bottles = INGREDIENTS.map((ing, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      return {
        ing,
        left: box.left + col * (cellW + shelfGap),
        top: shelfTop + row * (cellH + shelfGap),
        width: cellW,
        height: cellH,
      };
    });

    // 中央调酒与交互区（玻璃杯可左右拖拽摇匀 + 右侧青柠可滑动切片）
    const stageTop = guestCardY + guestCardH + 14;
    const stageBottom = shelfTop - 12;
    const stageH = Math.max(180, stageBottom - stageTop);
    const glassScale = Math.max(0.68, Math.min(1.0, stageH / 285));
    const glassX = cx - Math.min(48, bw * 0.08);
    const glassY = stageTop + stageH * 0.54;
    const shakeZone = { left: box.left, top: stageTop, width: bw * 0.68, height: stageH };

    // 右侧滑动切柠檬区（>= 104×112，避开右边缘宿主手势）
    const limeW = Math.max(108, Math.min(144, bw * 0.28));
    const limeH = Math.min(156, Math.max(108, stageH * 0.56));
    const limeZone = {
      left: box.right - limeW - 4,
      top: stageTop + (stageH - limeH) / 2,
      width: limeW,
      height: limeH,
    };

    // 结算重开按钮
    const restartW = Math.min(340, bw - 32);
    const restartBtn = {
      left: cx - restartW / 2,
      top: box.bottom - 140,
      width: restartW,
      height: 92,
    };

    return {
      box,
      cx,
      bw,
      statsY,
      guestCard: { left: box.left, top: guestCardY, width: bw, height: guestCardH },
      stageTop,
      stageH,
      glassX,
      glassY,
      glassScale,
      shakeZone,
      limeZone,
      bottles,
      clearBtn,
      serveBtn,
      restartBtn,
    };
  }

  function inRect(p, r) {
    return r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
  }

  function showBanner(text, color) {
    statusBanner = text;
    bannerColor = color;
    bannerTimer = 2.4;
  }

  function advanceGuest() {
    resetCup();
    if (game.mistakes >= MAX_MISTAKES || game.guestIndex + 1 >= guestList.length) {
      game.shiftOver = true;
      app.store.saveProgress();
      return;
    }
    game.guestIndex += 1;
    const g = currentGuest();
    patienceLeft = g ? g.patience : 34;
  }

  function serveCurrentCup() {
    if (game.shiftOver) return;
    const g = currentGuest();
    const target = g ? getRecipe(g.recipeId) : null;
    const res = evaluateCup(target);
    if (res.recipeId) app.store.unlockRecipe(res.recipeId);
    if (res.ok) {
      game.servedCount += 1;
      app.store.addRevenue(res.score);
      app.audio.playSfx('success', 0.72);
      app.vibrate();
      if (layoutData) spawnBurst(layoutData.glassX, layoutData.glassY - 40, '#ffd166', 20);
      showBanner(`${res.title} · ${res.detail}`, '#00f59b');
      advanceGuest();
    } else {
      game.mistakes += 1;
      app.audio.playSfx('fail', 0.68);
      app.vibrate();
      showBanner(`${res.title}（${res.detail}）`, '#ff4d6d');
      advanceGuest();
    }
  }

  function rankTitle() {
    if (game.servedCount >= 5 && game.mistakes === 0) return '赛博调酒宗师';
    if (game.servedCount >= 3) return '午夜微醺主理人';
    return '霓虹见习调酒师';
  }

  return {
    mount(hostApp) {
      app = hostApp;
      bgCache = app.createLayerCache();
      activePointer = null;
      layoutData = computeLayout();

      // 承接 Feed 中已经倒入的酒杯；若是冷启动且未开班，从第 1 位客人开始
      if (!game.shiftStarted || game.shiftOver) {
        const preservedLayers = game.layers.slice();
        resetShift();
        if (preservedLayers.length > 0) {
          game.layers.push(...preservedLayers);
          showBanner(`已承接 Feed 半成品酒杯（${preservedLayers.length}层），摇匀出品吧！`, '#00e5ff');
        } else {
          showBanner('长按或点选瓶口倒酒 · 拖拽酒杯摇匀 · 滑动切青柠', '#00e5ff');
        }
      }
      const g = currentGuest();
      patienceLeft = g ? g.patience : 36;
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
      bgTime += dt;
      updateFluid(dt);
      shakeTilt *= Math.pow(0.001, dt);
      if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);

      // 长按瓶口精准加量
      if (activePointer && activePointer.mode === 'bottle') {
        activePointer.holdTime += dt;
        const topLayer = game.layers[game.layers.length - 1];
        if (topLayer && topLayer.id === activePointer.target && topLayer.ratio < 1) {
          topLayer.ratio = Math.min(1, topLayer.ratio + dt * 0.65);
        }
      }

      // 客人耐心倒计时
      if (!game.shiftOver && guestList.length > 0) {
        patienceLeft -= dt;
        if (patienceLeft <= 0) {
          game.mistakes += 1;
          app.audio.playSfx('fail', 0.65);
          showBanner('客人等不及离开了！节奏加快一点~', '#ff4d6d');
          advanceGuest();
        }
      }
      return true;
    },

    onPointer(type, p, e) {
      if (!app || !app.box) return;
      const ld = layoutData || computeLayout();
      if (!ld) return;

      // 结算画面仅响应「再来一夜」按钮
      if (game.shiftOver) {
        if (type === 'pointerdown' && inRect(p, ld.restartBtn)) {
          activePointer = { id: e.pointerId, mode: 'restart' };
        } else if (type === 'pointerup' && activePointer?.id === e.pointerId && activePointer.mode === 'restart') {
          activePointer = null;
          if (inRect(p, ld.restartBtn)) {
            resetShift();
            const g = currentGuest();
            patienceLeft = g ? g.patience : 36;
            showBanner('新一夜开张！按订单调出完美霓虹特调', '#00e5ff');
            app.audio.playSfx('pour', 0.6);
            app.vibrate();
          }
        } else if (type === 'pointercancel') {
          activePointer = null;
        }
        return;
      }

      if (type === 'pointerdown') {
        // 仅接收 app.box 内起手的触点，避开右侧 44pt 宿主手势热区
        if (!inRect(p, { left: ld.box.left, top: ld.box.top, width: ld.bw, height: ld.box.bottom - ld.box.top })) {
          return;
        }
        if (inRect(p, ld.clearBtn)) {
          activePointer = { id: e.pointerId, mode: 'clear' };
          return;
        }
        if (inRect(p, ld.serveBtn)) {
          activePointer = { id: e.pointerId, mode: 'serve' };
          return;
        }
        for (const b of ld.bottles) {
          if (inRect(p, b)) {
            if (game.layers.length < MAX_LAYERS) {
              addLayer(b.ing.id, 0.58);
              app.audio.playSfx('pour', 0.7);
              app.vibrate();
              spawnBurst(ld.glassX, ld.glassY - 35, b.ing.glow, 8);
              showBanner(`注入 ${b.ing.name}（按住可微调加量）`, b.ing.glow);
            } else {
              showBanner('酒杯已满 3 层，拖拽酒杯摇匀或直接出品！', '#ffe17d');
            }
            activePointer = { id: e.pointerId, mode: 'bottle', target: b.ing.id, holdTime: 0 };
            return;
          }
        }
        if (inRect(p, ld.limeZone)) {
          activePointer = { id: e.pointerId, mode: 'garnish', startX: p.x, startY: p.y, sliced: false };
          return;
        }
        if (inRect(p, ld.shakeZone)) {
          activePointer = { id: e.pointerId, mode: 'shake', lastX: p.x, lastY: p.y, dist: 0 };
          return;
        }
        return;
      }

      if (!activePointer || e.pointerId !== activePointer.id) return;

      if (type === 'pointermove') {
        if (activePointer.mode === 'shake' && game.layers.length > 0) {
          const dx = p.x - activePointer.lastX;
          const dy = p.y - activePointer.lastY;
          const step = Math.hypot(dx, dy);
          activePointer.lastX = p.x;
          activePointer.lastY = p.y;
          activePointer.dist += step;
          shakeTilt = Math.max(-0.24, Math.min(0.24, dx * 0.012));
          if (step > 4 && game.shaken < 1) {
            const prev = game.shaken;
            game.shaken = Math.min(1, game.shaken + step / 360);
            if (Math.floor(prev * 4) !== Math.floor(game.shaken * 4)) {
              app.audio.playSfx('shake', 0.55);
              app.vibrate();
              spawnBurst(ld.glassX, ld.glassY - 50, '#7ef9ff', 6);
            }
            if (game.shaken >= 1 && prev < 1) {
              showBanner('摇匀完成！风味融合度 100%，点击出品吧', '#00f59b');
            }
          }
        } else if (activePointer.mode === 'garnish' && !activePointer.sliced) {
          const swipe = Math.hypot(p.x - activePointer.startX, p.y - activePointer.startY);
          if (swipe > 36) {
            activePointer.sliced = true;
            if (!game.garnished) {
              game.garnished = true;
              app.audio.playSfx('shake', 0.65);
              app.vibrate();
              spawnBurst(ld.limeZone.left + ld.limeZone.width / 2, ld.limeZone.top + ld.limeZone.height / 2, '#bef264', 14);
              showBanner('青柠切片完成，已挂上霓虹杯口！', '#bef264');
            }
          }
        }
        return;
      }

      if (type === 'pointerup') {
        if (activePointer.mode === 'clear' && inRect(p, ld.clearBtn)) {
          resetCup();
          app.audio.playSfx('pour', 0.45);
          showBanner('已清空酒杯，重新调制！', '#bae6fd');
        } else if (activePointer.mode === 'serve' && inRect(p, ld.serveBtn)) {
          serveCurrentCup();
        } else if (activePointer.mode === 'garnish' && !activePointer.sliced && inRect(p, ld.limeZone)) {
          // 轻点青柠区也可触发切青柠兜底
          if (!game.garnished) {
            game.garnished = true;
            app.audio.playSfx('shake', 0.65);
            app.vibrate();
            spawnBurst(ld.limeZone.left + ld.limeZone.width / 2, ld.limeZone.top + ld.limeZone.height / 2, '#bef264', 12);
            showBanner('青柠切片已挂上杯口！', '#bef264');
          }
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
            drawNeonBarBackground(bctx, bgCache.canvas.width, bgCache.canvas.height, 0);
          }, null, null);
        } else {
          bgCache.restore(ctx, null);
        }
      } else {
        drawNeonBarBackground(ctx, cw, ch, bgTime);
      }
      if (!app.box) return;

      const ld = layoutData || computeLayout();
      const font = app.font;
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 顶部状态栏
      ctx.fillStyle = '#ffffff';
      const statsText = `营业 ¥${app.store.score}   最高 ¥${app.store.best}   图鉴 ${game.unlocked.size}/12   失误 ${game.mistakes}/${MAX_MISTAKES}`;
      app.drawFittedText(ctx, statsText, ld.cx, ld.statsY, ld.bw, 34, {
        fontSize: 24,
        minFontSize: 18,
        fontWeight: '700',
        fontFamily: font,
      });

      // 结算画面（画布内完整结算，无弹窗）
      if (game.shiftOver) {
        const cardH = Math.min(540, ld.box.bottom - ld.box.top - 220);
        const cardY = ld.guestCard.top + 30;
        ctx.fillStyle = 'rgba(20, 12, 48, 0.94)';
        roundRect(ctx, ld.box.left + 12, cardY, ld.bw - 24, cardH, 32);
        ctx.fill();
        ctx.strokeStyle = '#ff2e93';
        ctx.lineWidth = 4;
        ctx.stroke();

        ctx.fillStyle = '#ffe17d';
        app.drawFittedText(ctx, '午夜打烊 · 今晚称号', ld.cx, cardY + 62, ld.bw - 64, 42, {
          fontSize: 30,
          minFontSize: 22,
          fontFamily: font,
        });
        ctx.fillStyle = '#00e5ff';
        app.drawFittedText(ctx, rankTitle(), ld.cx, cardY + 138, ld.bw - 64, 68, {
          fontSize: 52,
          minFontSize: 34,
          fontWeight: '700',
          fontFamily: font,
        });
        ctx.fillStyle = '#ffffff';
        app.drawFittedText(ctx, `今晚总营业额：¥${app.store.score}`, ld.cx, cardY + 230, ld.bw - 64, 44, {
          fontSize: 34,
          minFontSize: 24,
          fontWeight: '700',
          fontFamily: font,
        });
        ctx.fillStyle = 'rgba(235, 244, 255, 0.84)';
        app.drawFittedText(ctx, `成功接待 ${game.servedCount}/${guestList.length} 位客人 · 解锁特调 ${game.unlocked.size}/12 款`, ld.cx, cardY + 296, ld.bw - 64, 40, {
          fontSize: 26,
          minFontSize: 20,
          fontFamily: font,
        });
        ctx.fillStyle = '#a855f7';
        app.drawFittedText(ctx, `历史最高纪录：¥${app.store.best}`, ld.cx, cardY + 356, ld.bw - 64, 38, {
          fontSize: 26,
          minFontSize: 20,
          fontFamily: font,
        });

        // 再来一夜按钮
        ctx.fillStyle = '#ff2e93';
        roundRect(ctx, ld.restartBtn.left, ld.restartBtn.top, ld.restartBtn.width, ld.restartBtn.height, 46);
        ctx.fill();
        ctx.strokeStyle = '#7ef9ff';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        app.drawFittedText(ctx, '再来一夜 · 冲刺新高', ld.restartBtn.left + ld.restartBtn.width / 2, ld.restartBtn.top + ld.restartBtn.height / 2, ld.restartBtn.width - 28, 48, {
          fontSize: 34,
          minFontSize: 24,
          fontWeight: '700',
          fontFamily: font,
        });
        return;
      }

      // 客人订单卡
      const g = currentGuest();
      const target = g ? getRecipe(g.recipeId) : null;
      const gc = ld.guestCard;
      ctx.fillStyle = 'rgba(22, 14, 52, 0.88)';
      roundRect(ctx, gc.left, gc.top, gc.width, gc.height, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (g && target) {
        const pct = Math.max(0, Math.min(1, patienceLeft / g.patience));
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        roundRect(ctx, gc.left + 16, gc.top + gc.height - 14, gc.width - 32, 7, 4);
        ctx.fill();
        ctx.fillStyle = pct > 0.35 ? '#00f59b' : '#ff4d6d';
        roundRect(ctx, gc.left + 16, gc.top + gc.height - 14, Math.max(8, (gc.width - 32) * pct), 7, 4);
        ctx.fill();

        ctx.fillStyle = '#ffe17d';
        app.drawFittedText(ctx, `第 ${game.guestIndex + 1}/${guestList.length} 位 · ${g.name}（赏金 ¥${target.price}）`, ld.cx, gc.top + 26, gc.width - 28, 30, {
          fontSize: 23,
          minFontSize: 18,
          fontWeight: '700',
          fontFamily: font,
        });

        ctx.fillStyle = '#f1f5f9';
        app.drawFittedText(ctx, g.mood, ld.cx, gc.top + 60, gc.width - 28, 34, {
          fontSize: 22,
          minFontSize: 17,
          fontFamily: font,
          maxLines: 2,
        });

        // 配方色块提示（前 2 位明示配方，后 3 位仅提示标签与装饰要求）
        const chipY = gc.top + gc.height - 34;
        if (g.showFormula) {
          const totalChipW = target.layers.length * 88 + (target.needGarnish ? 86 : 0);
          let sx = ld.cx - totalChipW / 2;
          for (const lid of target.layers) {
            const ing = INGREDIENT_MAP[lid];
            ctx.fillStyle = ing.color;
            roundRect(ctx, sx, chipY - 13, 78, 26, 13);
            ctx.fill();
            ctx.fillStyle = '#090616';
            ctx.font = '700 18px ' + font;
            ctx.fillText(ing.short, sx + 39, chipY);
            sx += 88;
          }
          if (target.needGarnish) {
            ctx.fillStyle = '#bef264';
            roundRect(ctx, sx, chipY - 13, 78, 26, 13);
            ctx.fill();
            ctx.fillStyle = '#090616';
            ctx.font = '700 18px ' + font;
            ctx.fillText('+青柠', sx + 39, chipY);
          }
        } else {
          ctx.fillStyle = '#d8b4fe';
          app.drawFittedText(ctx, `盲猜挑战 · 风味「${target.tag}」${target.needGarnish ? ' · 需切青柠' : ''}`, ld.cx, chipY, gc.width - 32, 26, {
            fontSize: 20,
            minFontSize: 16,
            fontFamily: font,
          });
        }
      }

      // 中央玻璃杯 + 拖拽摇匀进度环
      drawCocktailGlass(ctx, ld.glassX, ld.glassY, ld.glassScale, shakeTilt);

      // 摇匀进度指示（杯下方）
      const shakeBarW = 190;
      const shakeBarX = ld.glassX - shakeBarW / 2;
      const shakeBarY = ld.glassY + 118 * ld.glassScale;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      roundRect(ctx, shakeBarX, shakeBarY, shakeBarW, 12, 6);
      ctx.fill();
      ctx.fillStyle = game.shaken >= 0.75 ? '#00f59b' : '#00e5ff';
      roundRect(ctx, shakeBarX, shakeBarY, Math.max(game.shaken > 0 ? 10 : 0, shakeBarW * game.shaken), 12, 6);
      ctx.fill();
      ctx.fillStyle = '#e2f4ff';
      app.drawFittedText(ctx, game.shaken >= 0.75 ? '已摇匀 · 丝滑加成!' : `左右拖动酒杯摇匀 ${Math.round(game.shaken * 100)}%`, ld.glassX, shakeBarY + 26, 260, 24, {
        fontSize: 19,
        minFontSize: 15,
        fontFamily: font,
      });

      // 右侧滑动切青柠区
      const lz = ld.limeZone;
      ctx.fillStyle = game.garnished ? 'rgba(132, 204, 22, 0.25)' : 'rgba(24, 16, 54, 0.75)';
      roundRect(ctx, lz.left, lz.top, lz.width, lz.height, 22);
      ctx.fill();
      ctx.strokeStyle = game.garnished ? '#bef264' : 'rgba(190, 242, 100, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const lcx = lz.left + lz.width / 2;
      const lcy = lz.top + lz.height * 0.42;
      ctx.fillStyle = '#84cc16';
      ctx.beginPath();
      ctx.arc(lcx, lcy, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ecfccb';
      ctx.beginPath();
      ctx.arc(lcx, lcy, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#bef264';
      app.drawFittedText(ctx, game.garnished ? '已挂青柠' : '滑动切青柠', lcx, lz.top + lz.height - 24, lz.width - 12, 28, {
        fontSize: 20,
        minFontSize: 15,
        fontWeight: '700',
        fontFamily: font,
      });

      // 实时反馈条
      if (statusBanner) {
        ctx.fillStyle = bannerColor;
        app.drawFittedText(ctx, statusBanner, ld.cx, ld.stageTop + 14, ld.bw - 12, 28, {
          fontSize: 21,
          minFontSize: 16,
          fontWeight: '700',
          fontFamily: font,
        });
      }

      drawParticles(ctx);

      // 6 瓶配料架
      for (const b of ld.bottles) {
        const holding = activePointer && activePointer.mode === 'bottle' && activePointer.target === b.ing.id;
        ctx.fillStyle = holding ? b.ing.dark : 'rgba(18, 12, 42, 0.9)';
        roundRect(ctx, b.left, b.top, b.width, b.height, 18);
        ctx.fill();
        ctx.strokeStyle = b.ing.color;
        ctx.lineWidth = holding ? 4 : 2.5;
        ctx.stroke();

        const bx = b.left + b.width / 2;
        ctx.fillStyle = b.ing.color;
        ctx.beginPath();
        ctx.arc(bx, b.top + 30, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        app.drawFittedText(ctx, b.ing.short, bx, b.top + b.height - 24, b.width - 12, 28, {
          fontSize: 24,
          minFontSize: 18,
          fontWeight: '700',
          fontFamily: font,
        });
      }

      // 底部按钮：清空重调 + 出品上酒
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      roundRect(ctx, ld.clearBtn.left, ld.clearBtn.top, ld.clearBtn.width, ld.clearBtn.height, 26);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      app.drawFittedText(ctx, '清空重调', ld.clearBtn.left + ld.clearBtn.width / 2, ld.clearBtn.top + ld.clearBtn.height / 2, ld.clearBtn.width - 16, 40, {
        fontSize: 28,
        minFontSize: 20,
        fontWeight: '700',
        fontFamily: font,
      });

      const canServe = game.layers.length > 0;
      ctx.fillStyle = canServe ? '#ff2e93' : 'rgba(255, 46, 147, 0.38)';
      roundRect(ctx, ld.serveBtn.left, ld.serveBtn.top, ld.serveBtn.width, ld.serveBtn.height, 26);
      ctx.fill();
      ctx.strokeStyle = canServe ? '#7ef9ff' : 'rgba(126, 249, 255, 0.3)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      app.drawFittedText(ctx, '出品上酒', ld.serveBtn.left + ld.serveBtn.width / 2, ld.serveBtn.top + ld.serveBtn.height / 2, ld.serveBtn.width - 20, 44, {
        fontSize: 34,
        minFontSize: 24,
        fontWeight: '700',
        fontFamily: font,
      });
    },
  };
}
