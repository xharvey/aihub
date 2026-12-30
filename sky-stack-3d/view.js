import {
  CanvasTexture,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { pointerToCanvasUV } from './pointer-coordinates.js';
import {
  centeredBand,
  drawFittedText,
  isPointInteractive,
  placeCenteredHitbox,
  resolveSafeRegions,
  safeBox as computeSafeBox,
} from './safe-layout.js';

function viewportRect(width, height) {
  return { left: 0, top: 0, right: width, bottom: height };
}

// 纯 arcTo 圆角路径，禁止调用 ctx.roundRect 与 ctx.clip（兼容旧 WebView 与容器规范）
export function traceRoundedRect(ctx, x, y, w, h, radius) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function fillRoundedRect(ctx, x, y, w, h, radius, fillStyle) {
  traceRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

export function strokeRoundedRect(ctx, x, y, w, h, radius, strokeStyle, lineWidth = 1.5) {
  traceRoundedRect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function pointInRect(x, y, rect) {
  return Boolean(
    rect &&
    x >= rect.x &&
    x <= rect.x + rect.width &&
    y >= rect.y &&
    y <= rect.y + rect.height,
  );
}

export function createView(canvas) {
  // 先创建 WebGLRenderer 接管屏幕主画布，严禁对主画布调用 getContext('2d')
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.autoClear = false;

  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 9 / 16, 0.1, 160);
  camera.position.set(12, 10, 12);
  camera.lookAt(0, 0, 0);

  function createHudTexture(source) {
    const next = new CanvasTexture(source);
    next.colorSpace = SRGBColorSpace;
    next.minFilter = LinearFilter;
    next.generateMipmaps = false;
    return next;
  }

  // 独立离屏 HUD 2D 画布，经 CanvasTexture 叠在正交相机上（near=0.1, far=5 规避 iOS 负 near 裁切）
  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = 720;
  hudCanvas.height = 1560;
  const hud = hudCanvas.getContext('2d');
  let texture = createHudTexture(hudCanvas);

  const overlay = new Scene();
  const overlayCamera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  overlayCamera.position.z = 1;
  const overlayGeo = new PlaneGeometry(2, 2);
  const overlayMat = new MeshBasicMaterial({
    name: 'HudOverlayMat',
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const overlayMesh = new Mesh(overlayGeo, overlayMat);
  overlayMesh.position.z = 0;
  overlayMesh.matrixAutoUpdate = false;
  overlayMesh.updateMatrix();
  overlay.add(overlayMesh);

  function syncHudSurfaceSize(targetW, targetH) {
    const nextW = Math.min(2048, Math.max(1, Math.round(targetW)));
    const nextH = Math.min(2048, Math.max(1, Math.round(targetH)));
    if (hudCanvas.width === nextW && hudCanvas.height === nextH) return;
    texture.dispose();
    hudCanvas.width = nextW;
    hudCanvas.height = nextH;
    texture = createHudTexture(hudCanvas);
    overlayMat.map = texture;
    overlayMat.needsUpdate = true;
  }

  const HUD_MIN_INTERVAL = 80;
  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let box = null;
  let lastRegions = null;
  let headerBand = null;
  let entryRect = null;
  let restartRect = null;
  let retryRect = null;
  let themeChipRects = [];
  let layoutRev = 0;
  let font = 'sans-serif';
  let lastHudKey = '';
  let lastHudDrawAt = 0;
  let hudTimer = null;
  let pendingHud = null;
  let contextLost = false;

  const onContextLost = (event) => {
    event?.preventDefault?.();
    contextLost = true;
  };
  const onContextRestored = () => {
    contextLost = false;
    texture.needsUpdate = true;
    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(overlay, overlayCamera);
  };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);

  function computeLayoutTargets(model) {
    const safe = lastRegions?.safe || box;
    let nextEntryRect = null;
    let nextThemeChips = [];
    let nextRestartRect = null;
    let nextRetryRect = null;

    if (model.entry) {
      const entryHeight = Math.max(48, Math.round((width * 92) / 720));
      const entryWidth = Math.min(220, Math.max(148, (box.right - box.left) - 24));
      const entryBottomGap = Math.max(18, Math.round((width * 36) / 720));
      const hardMinWidth = Math.min(entryWidth, Math.max(96, Math.round((width * 136) / 720)));
      if (lastRegions) {
        const placed = placeCenteredHitbox({
          width: entryWidth,
          height: entryHeight,
          preferredY: safe.bottom - entryHeight / 2 - entryBottomGap,
          hardMinWidth,
          minHeight: entryHeight,
          bottomGap: entryBottomGap,
        }, lastRegions);
        nextEntryRect = { x: placed.x, y: placed.y, width: placed.width, height: placed.height };
      } else {
        nextEntryRect = {
          x: (box.left + box.right - entryWidth) / 2,
          y: box.bottom - entryHeight - entryBottomGap,
          width: entryWidth,
          height: entryHeight,
        };
      }
    }

    if (model.sceneName === 'detail' && Array.isArray(model.themes) && model.themes.length > 1 && !model.loading) {
      const chipsTop = safe.top + 100;
      const chipH = 34;
      const band = lastRegions ? centeredBand(chipsTop, chipsTop + chipH + 4, lastRegions) : {
        left: box.left,
        right: box.right,
        width: box.right - box.left,
        cx: (box.left + box.right) / 2,
      };
      const gap = 8;
      const totalW = Math.min(288, Math.max(180, band.width - 12));
      const chipW = (totalW - gap * (model.themes.length - 1)) / model.themes.length;
      const startX = band.cx - totalW / 2;
      nextThemeChips = model.themes.map((t, idx) => ({
        id: t.id,
        label: t.shortName || t.name,
        active: t.id === model.activeThemeId,
        x: startX + idx * (chipW + gap),
        y: chipsTop,
        width: chipW,
        height: chipH,
      }));
    }

    if (model.sceneName === 'detail' && model.gameOver && !model.loading) {
      const cardH = 224;
      const cardW = Math.min(296, Math.max(216, (box.right - box.left) - 20));
      const btnH = Math.max(48, Math.round((width * 88) / 720));
      const preferredCardCy = Math.max(
        safe.top + 150 + cardH / 2,
        Math.min(safe.bottom - 36 - cardH / 2, height * 0.62),
      );
      const cardX = (safe.left + safe.right - cardW) / 2;
      const cardY = preferredCardCy - cardH / 2;
      const btnW = Math.min(204, cardW - 36);
      const placedBtn = lastRegions
        ? placeCenteredHitbox({
            width: btnW,
            height: btnH,
            preferredY: cardY + cardH - 18 - btnH / 2,
            hardMinWidth: Math.min(btnW, 132),
            minHeight: btnH,
            bottomGap: 20,
          }, lastRegions)
        : {
            x: cardX + (cardW - btnW) / 2,
            y: cardY + cardH - 18 - btnH,
            width: btnW,
            height: btnH,
          };
      nextRestartRect = {
        x: placedBtn.x,
        y: placedBtn.y,
        width: placedBtn.width,
        height: placedBtn.height,
        cardX,
        cardY,
        cardW,
        cardH,
      };
    }

    if (model.loadFailed) {
      const btnW = Math.min(220, Math.max(150, (box.right - box.left) - 28));
      const btnH = 48;
      const placed = lastRegions
        ? placeCenteredHitbox({
            width: btnW,
            height: btnH,
            preferredY: safe.bottom - 60,
            hardMinWidth: 130,
            bottomGap: 24,
          }, lastRegions)
        : { x: (box.left + box.right - btnW) / 2, y: box.bottom - 84, width: btnW, height: btnH };
      nextRetryRect = { x: placed.x, y: placed.y, width: placed.width, height: placed.height };
    }

    return { nextEntryRect, nextThemeChips, nextRestartRect, nextRetryRect };
  }

  function paintHud(model, key, now, targets) {
    entryRect = targets.nextEntryRect;
    themeChipRects = targets.nextThemeChips;
    restartRect = targets.nextRestartRect;
    retryRect = targets.nextRetryRect;

    hud.setTransform(hudCanvas.width / width, 0, 0, hudCanvas.height / height, 0, 0);
    hud.clearRect(0, 0, width, height);

    const safe = lastRegions?.safe || box;
    const theme = model.theme || {};
    const accent = theme.baseTrimColor || '#3cf2ff';
    const gold = theme.accentGold || '#ffd55e';

    // 1) 顶部核心数据卡片（安全区水平居中）
    const topBand = headerBand || {
      left: box.left,
      top: safe.top + 6,
      right: box.right,
      width: box.right - box.left,
      cx: (box.left + box.right) / 2,
    };
    const cardW = Math.min(276, Math.max(180, topBand.width - 12));
    const cardH = 86;
    const cardX = topBand.cx - cardW / 2;
    const cardY = safe.top + 6;

    fillRoundedRect(hud, cardX, cardY, cardW, cardH, 18, 'rgba(13, 20, 44, 0.62)');
    strokeRoundedRect(hud, cardX + 0.75, cardY + 0.75, cardW - 1.5, cardH - 1.5, 18, 'rgba(166, 224, 255, 0.34)', 1.5);

    hud.textAlign = 'center';
    hud.textBaseline = 'middle';

    // 顶部副标题
    hud.fillStyle = accent;
    drawFittedText(hud, model.headerTitle || '重力叠叠塔 · 云端微缩城', topBand.cx, cardY + 17, cardW - 22, 16, {
      fontSize: 12,
      minFontSize: 10,
      fontWeight: '700',
      fontFamily: font,
      maxLines: 1,
    });

    // 中部大字楼层与得分
    hud.fillStyle = '#ffffff';
    const mainMetric = `${model.floorCount} 层  ·  ${model.score} 分`;
    drawFittedText(hud, mainMetric, topBand.cx, cardY + 45, cardW - 20, 30, {
      fontSize: 23,
      minFontSize: 16,
      fontWeight: '700',
      fontFamily: font,
      maxLines: 1,
    });

    // 底部次级徽标：最高纪录 / 连击 / 特殊层
    let subLine = `最高 ${model.bestFloor} 层  ·  最高分 ${model.bestScore}`;
    let subColor = 'rgba(226, 236, 255, 0.85)';
    if (model.combo >= 2 && !model.gameOver) {
      subLine = `完美连击 ×${model.combo}  ·  最高 ${model.bestFloor} 层`;
      subColor = gold;
    } else if (model.specialLabel && !model.gameOver) {
      subLine = `${model.specialLabel}  ·  最高 ${model.bestFloor} 层`;
      subColor = gold;
    }
    hud.fillStyle = subColor;
    drawFittedText(hud, subLine, topBand.cx, cardY + 71, cardW - 22, 16, {
      fontSize: 12,
      minFontSize: 10,
      fontWeight: '600',
      fontFamily: font,
      maxLines: 1,
    });

    // 2) 详情页主题切换芯片（紧贴顶部卡片下方，绝不遮挡塔身与右下音频键）
    if (themeChipRects.length > 0) {
      for (const chip of themeChipRects) {
        fillRoundedRect(
          hud,
          chip.x,
          chip.y,
          chip.width,
          chip.height,
          17,
          chip.active ? (theme.chipActive || '#36b6ff') : 'rgba(13, 20, 44, 0.56)',
        );
        strokeRoundedRect(
          hud,
          chip.x + 0.75,
          chip.y + 0.75,
          chip.width - 1.5,
          chip.height - 1.5,
          17,
          chip.active ? '#ffffff' : 'rgba(186, 214, 255, 0.32)',
          chip.active ? 1.8 : 1.1,
        );
        hud.fillStyle = '#ffffff';
        drawFittedText(hud, chip.label, chip.x + chip.width / 2, chip.y + chip.height / 2, chip.width - 10, chip.height - 8, {
          fontSize: 12,
          minFontSize: 10,
          fontWeight: chip.active ? '700' : '600',
          fontFamily: font,
          maxLines: 1,
        });
      }
    }

    // 3) 加载详情进度条
    if (typeof model.progress === 'number' && model.progress >= 0 && model.progress < 1) {
      const barW = Math.min(230, (box.right - box.left) - 36);
      const barH = 10;
      const barX = (safe.left + safe.right - barW) / 2;
      const barY = safe.bottom - 94;
      fillRoundedRect(hud, barX, barY, barW, barH, 5, 'rgba(13, 20, 44, 0.52)');
      fillRoundedRect(hud, barX, barY, Math.max(12, barW * Math.min(1, model.progress)), barH, 5, accent);
    }

    // 4) 底部状态提示条（Feed 置于 CTA 上方；Detail 非结算时居中于底部安全带）
    if (model.message && !(model.sceneName === 'detail' && model.gameOver)) {
      const tipH = 34;
      const tipW = Math.min(272, Math.max(170, (box.right - box.left) - 24));
      let tipX;
      let tipY;
      if (entryRect) {
        const band = lastRegions ? centeredBand(entryRect.y - tipH - 10, entryRect.y - 10, lastRegions) : { cx: (box.left + box.right) / 2 };
        tipX = band.cx - tipW / 2;
        tipY = entryRect.y - tipH - 10;
      } else if (retryRect) {
        tipX = retryRect.x + (retryRect.width - tipW) / 2;
        tipY = retryRect.y - tipH - 12;
      } else {
        const bottomGap = Math.max(24, Math.round((width * 48) / 720));
        const placed = lastRegions
          ? placeCenteredHitbox({
              width: tipW,
              height: tipH,
              preferredY: safe.bottom - tipH / 2 - bottomGap,
              hardMinWidth: Math.min(tipW, 148),
              bottomGap,
            }, lastRegions)
          : { x: (box.left + box.right - tipW) / 2, y: safe.bottom - tipH - bottomGap, width: tipW, height: tipH };
        tipX = placed.x;
        tipY = placed.y;
      }

      const pillBg = model.eventTone === 'perfect'
        ? 'rgba(54, 42, 14, 0.72)'
        : model.eventTone === 'fail'
          ? 'rgba(72, 20, 34, 0.74)'
          : 'rgba(13, 20, 44, 0.58)';
      const pillBorder = model.eventTone === 'perfect'
        ? 'rgba(255, 218, 108, 0.75)'
        : model.eventTone === 'fail'
          ? 'rgba(255, 134, 156, 0.72)'
          : 'rgba(176, 216, 255, 0.28)';

      fillRoundedRect(hud, tipX, tipY, tipW, tipH, 17, pillBg);
      strokeRoundedRect(hud, tipX + 0.6, tipY + 0.6, tipW - 1.2, tipH - 1.2, 17, pillBorder, 1.2);
      hud.fillStyle = model.eventTone === 'perfect' ? gold : '#f4f8ff';
      drawFittedText(hud, model.message, tipX + tipW / 2, tipY + tipH / 2, tipW - 22, tipH - 8, {
        fontSize: 13,
        minFontSize: 11,
        fontWeight: '600',
        fontFamily: font,
        maxLines: 1,
      });
    }

    // 5) Feed 自绘详情入口按钮（「冲上平流层」）
    if (entryRect && model.entry) {
      model.entry.draw(hud, entryRect, font, drawFittedText, theme, { fillRoundedRect, strokeRoundedRect });
    }

    // 6) Detail 结算卡片 + 「重新开建」按钮
    if (restartRect) {
      const { cardX: gx, cardY: gy, cardW: gw, cardH: gh } = restartRect;
      fillRoundedRect(hud, gx, gy, gw, gh, 22, 'rgba(13, 19, 42, 0.86)');
      strokeRoundedRect(hud, gx + 1, gy + 1, gw - 2, gh - 2, 22, gold, 1.8);

      const gcx = gx + gw / 2;
      hud.fillStyle = '#ffffff';
      drawFittedText(hud, '塔楼竣工', gcx, gy + 30, gw - 28, 28, {
        fontSize: 22,
        minFontSize: 17,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 1,
      });

      // 称号金标
      const badgeW = Math.min(184, gw - 44);
      fillRoundedRect(hud, gcx - badgeW / 2, gy + 50, badgeW, 28, 14, 'rgba(255, 213, 94, 0.18)');
      strokeRoundedRect(hud, gcx - badgeW / 2, gy + 50, badgeW, 28, 14, 'rgba(255, 213, 94, 0.65)', 1.2);
      hud.fillStyle = gold;
      drawFittedText(hud, `称号 · ${model.rankTitle || '云端筑梦师'}`, gcx, gy + 64, badgeW - 14, 20, {
        fontSize: 14,
        minFontSize: 11,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 1,
      });

      hud.fillStyle = '#f2f7ff';
      drawFittedText(hud, `最终高度 ${model.floorCount} 层  ·  得分 ${model.score}`, gcx, gy + 102, gw - 24, 22, {
        fontSize: 15,
        minFontSize: 12,
        fontWeight: '600',
        fontFamily: font,
        maxLines: 1,
      });

      hud.fillStyle = 'rgba(206, 224, 255, 0.84)';
      drawFittedText(hud, `历史最高 ${model.bestFloor} 层  ·  最高分 ${model.bestScore}`, gcx, gy + 128, gw - 24, 20, {
        fontSize: 13,
        minFontSize: 11,
        fontWeight: '500',
        fontFamily: font,
        maxLines: 1,
      });

      const grad = hud.createLinearGradient(restartRect.x, restartRect.y, restartRect.x + restartRect.width, restartRect.y + restartRect.height);
      grad.addColorStop(0, theme.ctaBg || '#ff5488');
      grad.addColorStop(1, theme.chipActive || '#36b6ff');
      fillRoundedRect(hud, restartRect.x, restartRect.y, restartRect.width, restartRect.height, restartRect.height / 2, grad);
      strokeRoundedRect(hud, restartRect.x + 1, restartRect.y + 1, restartRect.width - 2, restartRect.height - 2, restartRect.height / 2, '#ffe599', 1.8);
      hud.fillStyle = '#ffffff';
      drawFittedText(hud, '重新开建', restartRect.x + restartRect.width / 2, restartRect.y + restartRect.height / 2, restartRect.width - 20, restartRect.height - 10, {
        fontSize: 18,
        minFontSize: 14,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 1,
      });
    }

    // 7) 详情分包加载失败重试按钮
    if (retryRect) {
      fillRoundedRect(hud, retryRect.x, retryRect.y, retryRect.width, retryRect.height, retryRect.height / 2, '#ff5488');
      strokeRoundedRect(hud, retryRect.x + 1, retryRect.y + 1, retryRect.width - 2, retryRect.height - 2, retryRect.height / 2, '#ffe599', 1.6);
      hud.fillStyle = '#ffffff';
      drawFittedText(hud, '点此重试加载', retryRect.x + retryRect.width / 2, retryRect.y + retryRect.height / 2, retryRect.width - 16, retryRect.height - 10, {
        fontSize: 16,
        minFontSize: 13,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 1,
      });
    }

    texture.needsUpdate = true;
    lastHudKey = key;
    lastHudDrawAt = now;
  }

  function flushPendingHud() {
    hudTimer = null;
    if (!pendingHud || !box || !width || !height) return;
    const next = pendingHud;
    pendingHud = null;
    if (next.key === lastHudKey) return;
    paintHud(next.model, next.key, performance.now(), next.targets);
  }

  return {
    scene,
    camera,
    get width() { return width; },
    get height() { return height; },
    setFont(value) { font = value; },
    layout(snapshot, sceneName = 'feed') {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      if (width !== w || height !== h || pixelRatio !== ratio) {
        width = w;
        height = h;
        pixelRatio = ratio;
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(width, height, false);
        syncHudSurfaceSize(width * pixelRatio, height * pixelRatio);
      }
      camera.aspect = width / height;
      camera.updateProjectionMatrix();

      const vp = viewportRect(width, height);
      const regions = resolveSafeRegions(vp, snapshot, sceneName);
      lastRegions = regions;
      box = computeSafeBox(regions, null, sceneName, {
        minWidth: Math.min(180, width * 0.5),
        minHeight: Math.min(160, height * 0.5),
        fallbackToSafe: true,
      });
      headerBand = centeredBand(regions.safe.top + 6, regions.safe.top + 96, regions);
      layoutRev += 1;
      lastHudKey = '';
      pendingHud = null;
      if (hudTimer !== null) {
        clearTimeout(hudTimer);
        hudTimer = null;
      }
    },
    drawHud(model, { immediate = false } = {}) {
      if (!box || !width || !height) return;
      const targets = computeLayoutTargets(model);
      // 即时同步点击热区，确保节流窗口内新按钮可立即命中
      entryRect = targets.nextEntryRect;
      themeChipRects = targets.nextThemeChips;
      restartRect = targets.nextRestartRect;
      retryRect = targets.nextRetryRect;

      const pct = typeof model.progress === 'number' ? Math.round(model.progress * 100) : '';
      const key = [
        model.sceneName,
        model.headerTitle,
        model.floorCount,
        model.score,
        model.bestFloor,
        model.bestScore,
        model.combo,
        model.gameOver ? 1 : 0,
        model.rankTitle || '',
        model.specialLabel || '',
        model.message || '',
        model.eventTone || '',
        model.activeThemeId || '',
        model.themes ? model.themes.length : 0,
        model.entry ? (model.entry.pressed ? 1 : 0) : -1,
        model.loadFailed ? 1 : 0,
        pct,
        font,
        width,
        height,
        layoutRev,
      ].join('|');

      if (key === lastHudKey) {
        if (hudTimer !== null) {
          clearTimeout(hudTimer);
          hudTimer = null;
        }
        pendingHud = null;
        return;
      }
      const now = performance.now();
      const elapsed = now - lastHudDrawAt;
      if (immediate || lastHudDrawAt === 0 || elapsed >= HUD_MIN_INTERVAL) {
        if (hudTimer !== null) {
          clearTimeout(hudTimer);
          hudTimer = null;
        }
        pendingHud = null;
        paintHud(model, key, now, targets);
        return;
      }
      pendingHud = { model, key, targets };
      if (hudTimer === null) {
        hudTimer = setTimeout(flushPendingHud, Math.max(0, HUD_MIN_INTERVAL - elapsed));
      }
    },
    input(event) {
      const uv = pointerToCanvasUV(event, canvas);
      if (!uv || !box || !width || !height) {
        return { x: 0, y: 0, uv: null, inside: false, entryHit: false, restartHit: false, retryHit: false, themeHit: null };
      }
      const x = uv.x * width;
      const y = uv.y * height;
      const inside = lastRegions
        ? isPointInteractive({ x, y }, lastRegions)
        : (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
      const entryHit = pointInRect(x, y, entryRect);
      const restartHit = pointInRect(x, y, restartRect);
      const retryHit = pointInRect(x, y, retryRect);
      let themeHit = null;
      for (const chip of themeChipRects) {
        if (pointInRect(x, y, chip)) {
          themeHit = chip.id;
          break;
        }
      }
      return { x, y, uv, inside, entryHit, restartHit, retryHit, themeHit };
    },
    render() {
      if (contextLost) return;
      renderer.clear();
      renderer.render(scene, camera);
      renderer.clearDepth();
      renderer.render(overlay, overlayCamera);
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      if (hudTimer !== null) {
        clearTimeout(hudTimer);
        hudTimer = null;
      }
      pendingHud = null;
      texture.dispose();
      overlayGeo.dispose();
      overlayMat.dispose();
      renderer.dispose();
    },
  };
}
