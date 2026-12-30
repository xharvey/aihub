// Feed 场景：霓虹调酒师即时分层调酒预览。
// 严格遵守 Feed 规范：仅独立单击、无弹窗/Toast、主题自绘主入口调用 dy.enterDetail()。
import {
  FEED_INGREDIENTS,
  MAX_LAYERS,
  addLayer,
  drawCocktailGlass,
  drawNeonBarBackground,
  drawParticles,
  game,
  nameFeedCocktail,
  resetCup,
  roundRect,
  spawnBurst,
  updateFluid,
} from '../bartender.js';

const TAP_SLOP = 22;
const TAP_TIME = 750;
const ENTRY_MIN_WIDTH = 160;

export function createScene() {
  let app = null;
  let press = null;
  let cachedBox = null;
  let cachedMetrics = null;
  let bgTime = 0;

  function metrics() {
    const box = app.box;
    const safe = app.safe || box;
    if (cachedBox === box && cachedMetrics) return cachedMetrics;

    const safeW = safe.right - safe.left;
    const safeH = safe.bottom - safe.top;
    const cx = (safe.left + safe.right) / 2;

    const titleY = safe.top + Math.min(54, safeH * 0.06);
    const subY = titleY + 52;
    const headerBand = app.centeredBand(safe.top, subY + 34);

    // 底部主题自绘详情入口按钮（霓虹酒馆主行动号召）
    const entryBox = app.placeCenteredHitbox({
      width: Math.min(390, safeW - 24),
      height: 88,
      preferredY: safe.bottom - 44 - 36,
      hardMinWidth: ENTRY_MIN_WIDTH,
      minHeight: 88,
      bottomGap: 36,
    });
    const entry = { left: entryBox.x, top: entryBox.y, width: entryBox.width, height: entryBox.height };

    // 3 枚大颗霓虹瓶口单击区（横向居中排列，避开安全区与主入口）
    const bottlesRowH = 120;
    const bottlesRow = app.placeCenteredHitbox({
      width: Math.min(440, safeW - 20),
      height: bottlesRowH,
      preferredY: entry.top - 22 - bottlesRowH / 2,
      hardMinWidth: 288,
      minHeight: 96,
      bottomGap: Math.max(24, safe.bottom - entry.top + 16),
    });

    const gap = 14;
    const btnW = Math.floor((bottlesRow.width - gap * 2) / 3);
    const bottles = FEED_INGREDIENTS.map((ing, i) => ({
      ing,
      left: bottlesRow.x + i * (btnW + gap),
      top: bottlesRow.y,
      width: btnW,
      height: bottlesRow.height,
    }));

    // 中央酒杯舞台：自动居中在标题与瓶口之间，绝不遮挡按钮
    const stageTop = subY + 46;
    const stageBottom = bottlesRow.y - 24;
    const stageH = Math.max(200, stageBottom - stageTop);
    const glassScale = Math.max(0.72, Math.min(1.12, stageH / 310));
    const glassY = stageTop + stageH * 0.54;
    const glassX = cx;

    cachedBox = box;
    cachedMetrics = {
      headerBand,
      titleY,
      subY,
      entry,
      bottles,
      glassX,
      glassY,
      glassScale,
      statusY: stageTop + 26,
    };
    return cachedMetrics;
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
      if (game.layers.length === 0) {
        addLayer('cyan', 0.85);
      }
      if (!game.lastFeedback) {
        game.lastFeedback = '已备好蓝柑打底（1/3层）· 轻点下方霓虹酒瓶继续调配';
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
    },

    cancelPress() {
      press = null;
    },

    update(dt) {
      bgTime += dt;
      updateFluid(dt);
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
          } else {
            for (const b of m.bottles) {
              if (inRect(p, b)) {
                hit = 'bottle:' + b.ing.id;
                hitRect = b;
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
        } else if (press.hit.startsWith('bottle:')) {
          const id = press.hit.slice(7);
          if (game.layers.length >= MAX_LAYERS) {
            resetCup();
          }
          if (addLayer(id, 0.92)) {
            const m = metrics();
            const ing = FEED_INGREDIENTS.find((item) => item.id === id);
            app.audio.playSfx('pour', 0.72);
            app.vibrate();
            spawnBurst(m.glassX, m.glassY - 40, ing ? ing.glow : '#00e5ff', 10);
            if (game.layers.length >= MAX_LAYERS) {
              const res = nameFeedCocktail(game.layers);
              game.feedCups += 1;
              game.lastDrinkName = res.name;
              game.lastFeedback = `调成「${res.name}」+¥${res.bonus} · ${res.desc}`;
              app.store.addRevenue(res.bonus);
              app.audio.playSfx('success', 0.65);
              spawnBurst(m.glassX, m.glassY - 90, '#ffd166', 18);
            } else {
              game.lastDrinkName = '';
              game.lastFeedback = `已注入 ${ing.name}（${game.layers.length}/${MAX_LAYERS} 层）· 再点一层试试`;
            }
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
      drawNeonBarBackground(ctx, app.canvas.width, app.canvas.height, bgTime);
      if (!app.box) return;

      const m = metrics();
      const font = app.font;
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // 顶部标题与营业额（居中安全带）
      ctx.fillStyle = '#00e5ff';
      ctx.font = '700 46px ' + font;
      app.drawFittedText(ctx, '霓虹调酒师', m.headerBand.cx, m.titleY, m.headerBand.width - 16, 54, {
        fontSize: 46,
        minFontSize: 30,
        fontWeight: '700',
        fontFamily: font,
      });

      const subLine = `微醺实验 · 营业 ¥${app.store.score} · 最高 ¥${app.store.best}`;
      ctx.fillStyle = 'rgba(235, 244, 255, 0.84)';
      app.drawFittedText(ctx, subLine, m.headerBand.cx, m.subY, m.headerBand.width - 16, 36, {
        fontSize: 26,
        minFontSize: 20,
        fontFamily: font,
      });

      // 客人微醺提示胶囊（画布内即时状态更新，无弹窗）
      const pillW = Math.min(m.headerBand.width - 20, 500);
      const pillH = 54;
      const pillX = m.headerBand.cx - pillW / 2;
      const pillY = m.statusY - pillH / 2;
      ctx.fillStyle = 'rgba(24, 16, 54, 0.82)';
      roundRect(ctx, pillX, pillY, pillW, pillH, 27);
      ctx.fill();
      ctx.strokeStyle = game.lastDrinkName ? '#ffb800' : 'rgba(0, 229, 255, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = game.lastDrinkName ? '#ffe17d' : '#e2f4ff';
      app.drawFittedText(ctx, game.lastFeedback, m.headerBand.cx, m.statusY, pillW - 28, pillH - 10, {
        fontSize: 24,
        minFontSize: 18,
        fontFamily: font,
        maxLines: 2,
      });

      // 核心晶莹酒杯
      drawCocktailGlass(ctx, m.glassX, m.glassY, m.glassScale, 0);

      // 若已调满 3 层，在杯身下方显示成品微醺徽章
      if (game.lastDrinkName) {
        const badgeW = 240;
        const badgeH = 40;
        ctx.fillStyle = 'rgba(255, 46, 147, 0.86)';
        roundRect(ctx, m.glassX - badgeW / 2, m.glassY + 122 * m.glassScale, badgeW, badgeH, 20);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        app.drawFittedText(ctx, '★ ' + game.lastDrinkName, m.glassX, m.glassY + 122 * m.glassScale + badgeH / 2, badgeW - 20, 32, {
          fontSize: 24,
          minFontSize: 18,
          fontWeight: '700',
          fontFamily: font,
        });
      }

      // 粒子
      drawParticles(ctx);

      // 3 枚大颗霓虹瓶口单击按钮
      for (const b of m.bottles) {
        const isPressed = press && !press.moved && press.hit === 'bottle:' + b.ing.id;
        const dy = isPressed ? 4 : 0;
        ctx.fillStyle = isPressed ? b.ing.dark : 'rgba(18, 12, 42, 0.88)';
        roundRect(ctx, b.left, b.top + dy, b.width, b.height - dy, 22);
        ctx.fill();
        ctx.strokeStyle = b.ing.color;
        ctx.lineWidth = isPressed ? 4 : 3;
        ctx.stroke();

        // 瓶身小图标
        const bx = b.left + b.width / 2;
        const by = b.top + dy + 38;
        ctx.fillStyle = b.ing.color;
        roundRect(ctx, bx - 16, by - 10, 32, 34, 8);
        ctx.fill();
        ctx.fillStyle = b.ing.glow;
        roundRect(ctx, bx - 7, by - 22, 14, 14, 4);
        ctx.fill();

        // 名称
        ctx.fillStyle = '#ffffff';
        app.drawFittedText(ctx, b.ing.short, bx, b.top + dy + b.height - 28, b.width - 14, 34, {
          fontSize: 26,
          minFontSize: 20,
          fontWeight: '700',
          fontFamily: font,
        });
      }

      // 主题自绘主入口按钮：「开张营业 · 调满整夜」
      const entryPressed = press && !press.moved && press.hit === 'entry';
      const ey = m.entry.top + (entryPressed ? 3 : 0);
      ctx.fillStyle = entryPressed ? '#ff5db1' : '#ff2e93';
      roundRect(ctx, m.entry.left, ey, m.entry.width, m.entry.height - (entryPressed ? 3 : 0), 44);
      ctx.fill();
      // 霓虹双层描边与高光条
      ctx.strokeStyle = '#7ef9ff';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      roundRect(ctx, m.entry.left + 16, ey + 7, m.entry.width - 32, 16, 8);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      app.drawFittedText(ctx, '开张营业 · 调满整夜', m.entry.left + m.entry.width / 2, ey + m.entry.height / 2, m.entry.width - 32, m.entry.height - 14, {
        fontSize: 32,
        minFontSize: 22,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 2,
      });
    },
  };
}
