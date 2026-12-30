// Feed 场景：古董修复局沉浸流鉴宝预览。
// 严格遵守 Feed 容器规范：仅独立单击、无弹窗/Toast、主题自绘主入口调用 dy.enterDetail()。
import {
  FEED_ARTIFACTS,
  GENUINE_TOTAL,
  drawAntiqueShopBackground,
  drawArtifact,
  drawParticles,
  drawVelvetPedestal,
  formatMoney,
  game,
  roundRect,
  spawnParticles,
  updateEffects,
} from '../antique.js';

const TAP_SLOP = 22;
const TAP_TIME = 750;
const ENTRY_MIN_WIDTH = 180;
const HOTSPOT_HIT = 90;

export function createScene() {
  let app = null;
  let press = null;
  let cachedBox = null;
  let cachedMetrics = null;
  let bgTime = 0;

  function currentItem() {
    return FEED_ARTIFACTS[game.feedIndex % FEED_ARTIFACTS.length];
  }

  function metrics() {
    const box = app.box;
    const safe = app.safe || box;
    if (cachedBox === box && cachedMetrics) return cachedMetrics;

    const safeW = safe.right - safe.left;
    const safeH = safe.bottom - safe.top;
    const cx = (safe.left + safe.right) / 2;

    const titleY = safe.top + Math.min(46, safeH * 0.052);
    const subY = titleY + 46;
    const headerBand = app.centeredBand(safe.top, subY + 28);

    // 线索/鉴宝状态胶囊（画布内即时更新，无弹窗）
    const clueH = 60;
    const clueTop = subY + 24;
    const clueBand = app.centeredBand(clueTop, clueTop + clueH);
    const clueW = Math.min(clueBand.width - 14, 510);
    const cluePill = {
      left: clueBand.cx - clueW / 2,
      top: clueTop,
      width: clueW,
      height: clueH,
    };

    // 底部主题自绘详情入口按钮（醒目鎏金玉牌主 CTA）
    const entryBox = app.placeCenteredHitbox({
      width: Math.min(400, safeW - 24),
      height: 88,
      preferredY: safe.bottom - 44 - 36,
      hardMinWidth: ENTRY_MIN_WIDTH,
      minHeight: 88,
      bottomGap: 36,
    });
    const entry = { left: entryBox.x, top: entryBox.y, width: entryBox.width, height: entryBox.height };

    // 两个视觉弱化的次级鉴宝胶囊按钮（「高价收下」/「直接拒收」，均 >= 88×88）
    const actH = 88;
    const actRow = app.placeCenteredHitbox({
      width: Math.min(400, safeW - 24),
      height: actH,
      preferredY: entry.top - 16 - actH / 2,
      hardMinWidth: 260,
      minHeight: 88,
      bottomGap: Math.max(24, safe.bottom - entry.top + 14),
    });
    const gap = 14;
    const halfW = Math.floor((actRow.width - gap) / 2);
    const buyBtn = { left: actRow.x, top: actRow.y, width: halfW, height: actRow.height };
    const rejectBtn = { left: actRow.x + halfW + gap, top: actRow.y, width: actRow.width - halfW - gap, height: actRow.height };

    // 中央古玩鉴赏舞台（居中于线索栏与次级按钮之间）
    const stageTop = cluePill.top + cluePill.height + 12;
    const stageBottom = actRow.y - 12;
    const stageH = Math.max(220, stageBottom - stageTop);
    const stageBand = app.centeredBand(stageTop, stageBottom);
    const nameY = stageTop + 20;
    const artAreaTop = stageTop + 42;
    const artAreaH = Math.max(170, stageBottom - artAreaTop);
    const artScale = Math.max(0.84, Math.min(1.20, artAreaH / 255));
    const artX = stageBand.cx;
    const artY = artAreaTop + artAreaH * 0.49;

    cachedBox = box;
    cachedMetrics = {
      cx,
      headerBand,
      titleY,
      subY,
      cluePill,
      stageBand,
      stageTop,
      stageBottom,
      nameY,
      artX,
      artY,
      artScale,
      buyBtn,
      rejectBtn,
      entry,
    };
    return cachedMetrics;
  }

  function hotspotRects(m, item) {
    const half = HOTSPOT_HIT / 2;
    const minX = m.stageBand.left + 4 + half;
    const maxX = m.stageBand.right - 4 - half;
    const minY = m.stageTop + 40 + half;
    const maxY = m.stageBottom - 4 - half;

    return item.hotspots.map((h, idx) => {
      const rawX = m.artX + h.dx * m.artScale;
      const rawY = m.artY + h.dy * m.artScale;
      const cx = Math.max(minX, Math.min(maxX, rawX));
      const cy = Math.max(minY, Math.min(maxY, rawY));
      return {
        idx,
        h,
        cx,
        cy,
        ax: m.artX + h.anchorX * m.artScale,
        ay: m.artY + h.anchorY * m.artScale,
        left: cx - half,
        top: cy - half,
        width: HOTSPOT_HIT,
        height: HOTSPOT_HIT,
      };
    });
  }

  function inRect(p, r) {
    return r && p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;
  }

  function handleDecision(buy) {
    const item = currentItem();
    const m = metrics();
    const correct = buy ? item.isReal : !item.isReal;
    const delta = buy ? item.buyDelta : item.rejectDelta;
    app.store.addFunds(delta);
    game.feedAppraised += 1;

    if (correct) {
      app.audio.playSfx('deal', 0.72);
      spawnParticles(m.artX, m.artY - 20, '#ffd166', 18, 170);
      if (buy) {
        game.feedLastClue = `真品大赚！收下${item.name} +${formatMoney(delta)} · 已换下一件`;
      } else {
        game.feedLastClue = `火眼金睛！识破赝品免损 +${formatMoney(delta)} · 已换下一件`;
      }
      game.feedBannerColor = '#7ef2a6';
    } else {
      app.audio.playSfx('fail', 0.68);
      spawnParticles(m.artX, m.artY - 20, '#ff6b6b', 14, 140);
      if (buy) {
        game.feedLastClue = `打眼亏损！错收仿品 ${formatMoney(delta)} · 已换下一件`;
      } else {
        game.feedLastClue = `错失真宝！放走${item.name} ${formatMoney(delta)} · 已换下一件`;
      }
      game.feedBannerColor = '#ff8a8a';
    }
    app.vibrate();

    // 顺滑轮换至下一件古玩
    game.feedIndex = (game.feedIndex + 1) % FEED_ARTIFACTS.length;
    game.feedCluesFound.clear();
  }

  return {
    mount(hostApp) {
      app = hostApp;
      press = null;
      cachedBox = null;
      cachedMetrics = null;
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
      bgTime += dt;
      updateEffects(dt);
      return true;
    },

    onPointer(type, p, e) {
      if (!app || !app.box) return;
      if (type === 'pointerdown') {
        if (!press || e.timeStamp - press.time > TAP_TIME) {
          const m = metrics();
          const item = currentItem();
          let hit = null;
          let hitRect = null;
          if (inRect(p, m.entry)) {
            hit = 'entry';
            hitRect = m.entry;
          } else if (inRect(p, m.buyBtn)) {
            hit = 'buy';
            hitRect = m.buyBtn;
          } else if (inRect(p, m.rejectBtn)) {
            hit = 'reject';
            hitRect = m.rejectBtn;
          } else {
            const spots = hotspotRects(m, item);
            for (let i = 0; i < spots.length; i++) {
              if (inRect(p, spots[i])) {
                hit = 'spot:' + i;
                hitRect = spots[i];
                break;
              }
            }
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
      if (type === 'pointerup' && !press.moved && e.timeStamp - press.time <= TAP_TIME && inRect(p, press.hitRect)) {
        if (press.hit === 'entry') {
          action = 'enter-detail';
        } else if (press.hit === 'buy') {
          handleDecision(true);
        } else if (press.hit === 'reject') {
          handleDecision(false);
        } else if (press.hit.startsWith('spot:')) {
          const idx = Number(press.hit.slice(5));
          const item = currentItem();
          const spot = item.hotspots[idx];
          if (spot) {
            game.feedCluesFound.add(idx);
            game.feedLastClue = spot.clue;
            game.feedBannerColor = item.isReal ? '#ffe399' : '#ff9f7f';
            app.audio.playSfx('clue', 0.72);
            app.vibrate();
            spawnParticles(press.hitRect.cx, press.hitRect.cy, '#f6d379', 12, 120);
          }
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
      drawAntiqueShopBackground(ctx, app.canvas.width, app.canvas.height, bgTime);
      if (!app.box) return;

      const m = metrics();
      const font = app.font;
      const item = currentItem();
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 顶部标题与共享资金栏（居中安全带）
      ctx.fillStyle = '#f6d379';
      app.drawFittedText(ctx, '古董修复局', m.headerBand.cx, m.titleY, m.headerBand.width - 16, 52, {
        fontSize: 46,
        minFontSize: 30,
        fontWeight: '700',
        fontFamily: font,
      });

      const subLine = `一眼辨真伪 · 资金 ${formatMoney(app.store.funds)} · 藏馆 ${game.museumUnlocked.size}/${GENUINE_TOTAL}`;
      ctx.fillStyle = 'rgba(250, 236, 206, 0.88)';
      app.drawFittedText(ctx, subLine, m.headerBand.cx, m.subY, m.headerBand.width - 16, 34, {
        fontSize: 24,
        minFontSize: 18,
        fontFamily: font,
      });

      // 画布内线索/鉴宝结果匾额（无弹窗、无 Toast）
      const cp = m.cluePill;
      ctx.fillStyle = 'rgba(34, 18, 10, 0.88)';
      roundRect(ctx, cp.left, cp.top, cp.width, cp.height, 22);
      ctx.fill();
      ctx.strokeStyle = game.feedBannerColor || 'rgba(246, 211, 121, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = game.feedBannerColor || '#fae6b8';
      app.drawFittedText(ctx, game.feedLastClue, cp.left + cp.width / 2, cp.top + cp.height / 2, cp.width - 28, cp.height - 10, {
        fontSize: 22,
        minFontSize: 16,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 2,
      });

      // 当前器物名牌与卖家报价
      ctx.fillStyle = '#fde6b0';
      app.drawFittedText(ctx, `${item.name} · 报价 ${formatMoney(item.askPrice)}`, m.stageBand.cx, m.nameY, m.stageBand.width - 16, 32, {
        fontSize: 25,
        minFontSize: 18,
        fontWeight: '700',
        fontFamily: font,
      });

      // 丝绒底座与器物精绘
      drawVelvetPedestal(ctx, m.artX, m.artY, m.artScale);
      drawArtifact(ctx, item.id, m.artX, m.artY, m.artScale, { font });

      // 3 枚发光放大镜单击线索热点（各自 >= 90×90 命中区）
      const spots = hotspotRects(m, item);
      const pulse = 0.5 + 0.5 * Math.sin(bgTime * 4.4);
      for (let i = 0; i < spots.length; i++) {
        const sp = spots[i];
        const found = game.feedCluesFound.has(i);
        const isPressed = press && !press.moved && press.hit === 'spot:' + i;

        // 指示细连线
        ctx.strokeStyle = found ? 'rgba(126, 242, 166, 0.65)' : 'rgba(246, 211, 121, 0.52)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sp.cx, sp.cy);
        ctx.lineTo(sp.ax, sp.ay);
        ctx.stroke();

        ctx.fillStyle = found ? '#7ef2a6' : '#f6d379';
        ctx.beginPath();
        ctx.arc(sp.ax, sp.ay, 5, 0, Math.PI * 2);
        ctx.fill();

        // 外脉冲光环
        if (!found) {
          ctx.fillStyle = `rgba(246, 211, 121, ${0.14 + 0.14 * pulse})`;
          ctx.beginPath();
          ctx.arc(sp.cx, sp.cy, 34 + pulse * 6, 0, Math.PI * 2);
          ctx.fill();
        }

        // 放大镜圆徽章
        ctx.fillStyle = isPressed ? '#5a3618' : found ? 'rgba(20, 62, 42, 0.92)' : 'rgba(42, 23, 12, 0.92)';
        ctx.beginPath();
        ctx.arc(sp.cx, sp.cy, 31, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = found ? '#7ef2a6' : '#f6d379';
        ctx.lineWidth = isPressed ? 4 : 3;
        ctx.stroke();

        // 内部放大镜图形或已查验标记
        if (found) {
          ctx.strokeStyle = '#7ef2a6';
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sp.cx - 10, sp.cy);
          ctx.lineTo(sp.cx - 2, sp.cy + 8);
          ctx.lineTo(sp.cx + 12, sp.cy - 9);
          ctx.stroke();
          ctx.lineCap = 'butt';
        } else {
          ctx.strokeStyle = '#ffe7a8';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(sp.cx - 4, sp.cy - 4, 11, 0, Math.PI * 2);
          ctx.stroke();
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(sp.cx + 4, sp.cy + 4);
          ctx.lineTo(sp.cx + 13, sp.cy + 13);
          ctx.stroke();
          ctx.lineCap = 'butt';
        }

        // 热点下方微标签
        ctx.fillStyle = 'rgba(24, 14, 8, 0.84)';
        roundRect(ctx, sp.cx - 42, sp.cy + 26, 84, 24, 10);
        ctx.fill();
        ctx.fillStyle = found ? '#a7f3d0' : '#fde6b0';
        app.drawFittedText(ctx, sp.h.tag, sp.cx, sp.cy + 38, 76, 20, {
          fontSize: 16,
          minFontSize: 13,
          fontWeight: '700',
          fontFamily: font,
        });
      }

      drawParticles(ctx);

      // 次级鉴宝按钮行（视觉弱化于底部主 CTA：低饱和深漆底 + 细描边）
      const buyPressed = press && !press.moved && press.hit === 'buy';
      const by = m.buyBtn.top + (buyPressed ? 3 : 0);
      ctx.fillStyle = buyPressed ? 'rgba(38, 66, 52, 0.94)' : 'rgba(28, 42, 34, 0.84)';
      roundRect(ctx, m.buyBtn.left, by, m.buyBtn.width, m.buyBtn.height - (buyPressed ? 3 : 0), 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(134, 198, 160, 0.52)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#dcefe2';
      app.drawFittedText(ctx, '高价收下', m.buyBtn.left + m.buyBtn.width / 2, by + m.buyBtn.height / 2, m.buyBtn.width - 18, 36, {
        fontSize: 27,
        minFontSize: 20,
        fontWeight: '700',
        fontFamily: font,
      });

      const rejPressed = press && !press.moved && press.hit === 'reject';
      const ry = m.rejectBtn.top + (rejPressed ? 3 : 0);
      ctx.fillStyle = rejPressed ? 'rgba(72, 34, 28, 0.94)' : 'rgba(46, 24, 20, 0.84)';
      roundRect(ctx, m.rejectBtn.left, ry, m.rejectBtn.width, m.rejectBtn.height - (rejPressed ? 3 : 0), 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(210, 146, 130, 0.48)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#f2ded8';
      app.drawFittedText(ctx, '直接拒收', m.rejectBtn.left + m.rejectBtn.width / 2, ry + m.rejectBtn.height / 2, m.rejectBtn.width - 18, 36, {
        fontSize: 27,
        minFontSize: 20,
        fontWeight: '700',
        fontFamily: font,
      });

      // 底部突出主题自绘主入口按钮：鎏金御牌「开门收宝 · 亲手修复」
      const entryPressed = press && !press.moved && press.hit === 'entry';
      const ey = m.entry.top + (entryPressed ? 3 : 0);
      const eh = m.entry.height - (entryPressed ? 3 : 0);

      // 鎏金主体
      ctx.fillStyle = entryPressed ? '#c88c1e' : '#e0a42c';
      roundRect(ctx, m.entry.left, ey, m.entry.width, eh, 44);
      ctx.fill();

      // 玉牌内光泽条
      ctx.fillStyle = 'rgba(255, 248, 214, 0.34)';
      roundRect(ctx, m.entry.left + 18, ey + 8, m.entry.width - 36, 18, 9);
      ctx.fill();

      // 双层描金玉框
      ctx.strokeStyle = '#fff1be';
      ctx.lineWidth = 3.5;
      roundRect(ctx, m.entry.left, ey, m.entry.width, eh, 44);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(92, 48, 12, 0.45)';
      ctx.lineWidth = 1.5;
      roundRect(ctx, m.entry.left + 6, ey + 6, m.entry.width - 12, eh - 12, 38);
      ctx.stroke();

      ctx.fillStyle = '#241105';
      app.drawFittedText(ctx, '开门收宝 · 亲手修复', m.entry.left + m.entry.width / 2, ey + eh / 2 + 1, m.entry.width - 36, eh - 16, {
        fontSize: 33,
        minFontSize: 22,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 2,
      });
    },
  };
}
