/// <reference path="./.dy/dy.d.ts" />
import { createAudio } from './audio.js';
import { createCloudProgress } from './cloud-progress.js';
import { createLayerCache } from './layer-cache.js';
import {
  PLANET_CODEX,
  SHIP_SKINS,
  TRAIL_STYLES,
  game,
  recalcClearedCount,
  unlockUnique,
} from './orbit.js';
import { pointerToCanvasUV } from './pointer-coordinates.js';
import { centeredBand, drawFittedText, isPointInteractive, placeCenteredHitbox, resolveSafeRegions, safeBox } from './safe-layout.js';
import { createScene as createFeedScene } from './scenes/feed.js';

const ready = dy.deferFeedReady();
const requestDetail = () => dy.enterDetail();

const TITLE = '星轨弹射';
const PORTRAIT_W = 720;
const PORTRAIT_H = 1560;
const LANDSCAPE_W = 1560;
const LANDSCAPE_H = 720;
const MIN_HIT = 88;

const canvas = document.createElement('canvas');
document.body.appendChild(canvas);
const view = { dpr: 0, scale: 1, ox: 0, oy: 0, designW: PORTRAIT_W, designH: PORTRAIT_H };
let designBounds = { left: 0, top: 0, right: PORTRAIT_W, bottom: PORTRAIT_H };

let snapshot = null;
let lastSnapshot = undefined;
let wanted = 'feed';
let regions = null;
let box = null;
let font = 'sans-serif';

function targetDesignDimensions(nextW, nextH, scene = wanted) {
  if (scene === 'detail' && nextW > nextH) {
    return { w: LANDSCAPE_W, h: LANDSCAPE_H };
  }
  return { w: PORTRAIT_W, h: PORTRAIT_H };
}

function applyCanvasSize(scene = wanted) {
  const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
  const nextW = Math.max(1, Math.round(window.innerWidth * nextDpr));
  const nextH = Math.max(1, Math.round(window.innerHeight * nextDpr));
  const dim = targetDesignDimensions(nextW, nextH, scene);
  const unchanged =
    view.dpr === nextDpr &&
    canvas.width === nextW &&
    canvas.height === nextH &&
    view.designW === dim.w &&
    view.designH === dim.h;
  if (unchanged) return false;

  view.dpr = nextDpr;
  view.designW = dim.w;
  view.designH = dim.h;
  designBounds = { left: 0, top: 0, right: dim.w, bottom: dim.h };
  if (canvas.width !== nextW) canvas.width = nextW;
  if (canvas.height !== nextH) canvas.height = nextH;
  view.scale = Math.min(canvas.width / dim.w, canvas.height / dim.h);
  view.ox = (canvas.width - dim.w * view.scale) / 2;
  view.oy = (canvas.height - dim.h * view.scale) / 2;
  return true;
}

applyCanvasSize('feed');
const ctx = canvas.getContext('2d');

function toDesign(x, y) {
  return { x: (x * view.dpr - view.ox) / view.scale, y: (y * view.dpr - view.oy) / view.scale };
}

function pointerToDesign(e) {
  const point = pointerToCanvasUV(e, canvas);
  if (!point) return null;
  return { x: (point.x * canvas.width - view.ox) / view.scale, y: (point.y * canvas.height - view.oy) / view.scale };
}

function designRect(rect) {
  const a = toDesign(rect.left, rect.top);
  const b = toDesign(rect.right, rect.bottom);
  return { left: a.x, top: a.y, right: b.x, bottom: b.y };
}

function viewportDesignRect() {
  return {
    left: -view.ox / view.scale,
    top: -view.oy / view.scale,
    right: (canvas.width - view.ox) / view.scale,
    bottom: (canvas.height - view.oy) / view.scale,
  };
}

function safeLayoutOptions() {
  return { transformRect: designRect, fallbackBounds: designBounds };
}

function computeRegions(scene = wanted) {
  return resolveSafeRegions(viewportDesignRect(), snapshot, scene, safeLayoutOptions());
}

function layoutBox(resolved = regions, scene = wanted) {
  const landscape = view.designW > view.designH;
  return safeBox(resolved || computeRegions(scene), snapshot, scene, {
    ...safeLayoutOptions(),
    minWidth: landscape ? MIN_HIT * 3 : MIN_HIT * 2,
    minHeight: landscape ? MIN_HIT * 2 : MIN_HIT * 3,
    fallbackToSafe: true,
  });
}

// 音频（包内 44.1kHz MP3，新增清脆完美切线弹射音效）
const audio = createAudio({
  bgm: 'assets/bgm.mp3',
  launch: 'assets/launch.mp3',
  perfect: 'assets/perfect.mp3',
  star: 'assets/star.mp3',
  dock: 'assets/dock.mp3',
  fail: 'assets/fail.mp3',
});

// 云存档：星尘积分、最高分、停靠计数、星级、皮肤/拖尾、星球图鉴、成就与预判线开关
const cloud = createCloudProgress(
  () => ({
    totalStardust: game.totalStardust,
    bestRunScore: game.bestRunScore,
    dockCount: game.dockCount,
    perfectCount: game.perfectCount,
    levelStars: game.levelStars,
    showPredictLine: game.showPredictLine,
    hasCompletedFirstLaunch: game.hasCompletedFirstLaunch,
    activeSkin: game.activeSkin,
    unlockedSkins: game.unlockedSkins,
    activeTrail: game.activeTrail,
    unlockedTrails: game.unlockedTrails,
    unlockedCodex: game.unlockedCodex,
    achievements: game.achievements,
  }),
  (record) => {
    if (!record || typeof record !== 'object') throw new Error('无效云存档');
    if (Number.isSafeInteger(record.totalStardust) && record.totalStardust > game.totalStardust) {
      game.totalStardust = record.totalStardust;
    }
    if (Number.isSafeInteger(record.bestRunScore) && record.bestRunScore > game.bestRunScore) {
      game.bestRunScore = record.bestRunScore;
    }
    if (Number.isSafeInteger(record.dockCount) && record.dockCount > game.dockCount) {
      game.dockCount = record.dockCount;
    }
    if (Number.isSafeInteger(record.perfectCount) && record.perfectCount > game.perfectCount) {
      game.perfectCount = record.perfectCount;
    }
    if (typeof record.showPredictLine === 'boolean') {
      game.showPredictLine = record.showPredictLine;
    }
    if (record.hasCompletedFirstLaunch === true) {
      game.hasCompletedFirstLaunch = true;
    }
    if (Array.isArray(record.unlockedSkins)) {
      for (const id of record.unlockedSkins) {
        if (SHIP_SKINS.some((s) => s.id === id)) unlockUnique(game.unlockedSkins, id);
      }
    }
    if (typeof record.activeSkin === 'string' && game.unlockedSkins.includes(record.activeSkin)) {
      game.activeSkin = record.activeSkin;
    }
    if (Array.isArray(record.unlockedTrails)) {
      for (const id of record.unlockedTrails) {
        if (TRAIL_STYLES.some((t) => t.id === id)) unlockUnique(game.unlockedTrails, id);
      }
    }
    if (typeof record.activeTrail === 'string' && game.unlockedTrails.includes(record.activeTrail)) {
      game.activeTrail = record.activeTrail;
    }
    if (Array.isArray(record.unlockedCodex)) {
      for (const id of record.unlockedCodex) {
        if (PLANET_CODEX.some((p) => p.id === id)) unlockUnique(game.unlockedCodex, id);
      }
    }
    if (Array.isArray(record.achievements)) {
      for (const id of record.achievements) {
        if (typeof id === 'string') unlockUnique(game.achievements, id);
      }
    }
    if (record.levelStars && typeof record.levelStars === 'object') {
      for (const [id, stars] of Object.entries(record.levelStars)) {
        if (typeof id === 'string' && Number.isSafeInteger(stars) && stars > 0) {
          const clamped = Math.min(3, stars);
          if (!game.levelStars[id] || clamped > game.levelStars[id]) {
            game.levelStars[id] = clamped;
          }
        }
      }
      recalcClearedCount();
    }
    invalidate();
  },
);

const store = {
  addStardust(delta) {
    if (!Number.isFinite(delta) || delta <= 0) return;
    game.totalStardust += Math.round(delta);
    cloud.changed();
  },
  recordDock(codexId) {
    game.dockCount += 1;
    if (codexId) unlockUnique(game.unlockedCodex, codexId);
    if (game.dockCount >= 5) unlockUnique(game.achievements, 'five_docks');
    cloud.changed();
  },
  recordPerfect() {
    game.perfectCount += 1;
    unlockUnique(game.achievements, 'first_perfect');
    cloud.changed();
  },
  recordAchievement(id) {
    if (unlockUnique(game.achievements, id)) {
      cloud.changed();
      return true;
    }
    return false;
  },
  recordRunScore(score) {
    if (Number.isFinite(score) && score > game.bestRunScore) {
      game.bestRunScore = Math.round(score);
      cloud.changed();
    }
  },
  recordLevelStars(systemId, stars) {
    if (!systemId || !Number.isFinite(stars) || stars <= 0) return false;
    const clamped = Math.max(1, Math.min(3, Math.floor(stars)));
    const prev = game.levelStars[systemId] || 0;
    if (clamped > prev) {
      game.levelStars[systemId] = clamped;
      recalcClearedCount();
      cloud.changed();
      return true;
    }
    return false;
  },
  togglePredictLine() {
    game.showPredictLine = !game.showPredictLine;
    cloud.changed();
    return game.showPredictLine;
  },
  markFirstLaunchCompleted() {
    if (!game.hasCompletedFirstLaunch) {
      game.hasCompletedFirstLaunch = true;
      cloud.changed();
    }
  },
  selectOrUnlockSkin(skinId) {
    const skin = SHIP_SKINS.find((s) => s.id === skinId);
    if (!skin) return { ok: false, msg: '未知涂装' };
    if (game.unlockedSkins.includes(skin.id)) {
      game.activeSkin = skin.id;
      cloud.changed();
      return { ok: true, msg: `已装备「${skin.name}」` };
    }
    if (game.totalStardust < skin.cost) {
      return { ok: false, msg: `星尘不足（需 ${skin.cost}）` };
    }
    game.totalStardust -= skin.cost;
    game.unlockedSkins.push(skin.id);
    game.activeSkin = skin.id;
    cloud.changed();
    return { ok: true, msg: `已解锁「${skin.name}」` };
  },
  selectOrUnlockTrail(trailId) {
    const tr = TRAIL_STYLES.find((t) => t.id === trailId);
    if (!tr) return { ok: false, msg: '未知拖尾' };
    if (game.unlockedTrails.includes(tr.id)) {
      game.activeTrail = tr.id;
      cloud.changed();
      return { ok: true, msg: `已切换「${tr.name}」` };
    }
    if (game.totalStardust < tr.cost) {
      return { ok: false, msg: `星尘不足（需 ${tr.cost}）` };
    }
    game.totalStardust -= tr.cost;
    game.unlockedTrails.push(tr.id);
    game.activeTrail = tr.id;
    cloud.changed();
    return { ok: true, msg: `已解锁「${tr.name}」` };
  },
  saveProgress() {
    cloud.changed();
  },
};

let lastVibrateAt = 0;

const app = {
  title: TITLE,
  get W() { return view.designW; },
  get H() { return view.designH; },
  get isLandscape() { return view.designW > view.designH; },
  canvas,
  store,
  audio,
  selfDrawnDetail: true,
  createLayerCache,
  get dpr() { return view.dpr || 1; },
  get font() { return font; },
  get box() { return box; },
  get safe() { return (regions || computeRegions(wanted)).safe; },
  centeredBand(yTop, yBottom) {
    return centeredBand(yTop, yBottom, regions || computeRegions(wanted));
  },
  placeCenteredHitbox(spec) {
    return placeCenteredHitbox(
      { minHeight: MIN_HIT, ...spec, hardMinWidth: spec.hardMinWidth ?? spec.minWidth ?? MIN_HIT },
      regions || computeRegions(wanted),
    );
  },
  drawFittedText,
  isPointInteractive(point, options) {
    return isPointInteractive(point, regions || computeRegions(wanted), snapshot, wanted, options);
  },
  invalidate,
  applyDesignTransform(target) {
    target.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
  },
  vibrate() {
    if (typeof dy.vibrateShort !== 'function') return;
    const now = performance.now();
    if (now - lastVibrateAt < 70) return;
    lastVibrateAt = now;
    dy.vibrateShort({});
  },
};

function loadDetailModule() {
  return import('./scenes/detail.js');
}

const loaded = { feed: createFeedScene };
let active = null;
let activeName = '';
let switching = null;
let loadFailed = false;
let readyCalled = false;
let detailPreloaded = false;
let paused = true;
let last = 0;
let frameId = null;

function prefetchDetailIfFeed() {
  if (detailPreloaded || paused || activeName !== 'feed' || wanted !== 'feed') return;
  detailPreloaded = true;
  loadDetailModule().catch((err) => {
    detailPreloaded = false;
    console.warn('[scene] 详情分包预加载失败', err);
  });
}

function render() {
  if (paused) return;
  if (active) {
    active.render(ctx);
  } else {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#091223';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (wanted !== 'detail' || activeName === wanted || !box) return;
  app.applyDesignTransform(ctx);
  ctx.fillStyle = '#0e1b33';
  ctx.fillRect(box.left, box.bottom - MIN_HIT, box.right - box.left, MIN_HIT);
  ctx.fillStyle = '#e0f2fe';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '28px ' + font;
  ctx.fillText(
    loadFailed ? '星图加载失败，点此重试' : '正在展开横屏星图…',
    (box.left + box.right) / 2,
    box.bottom - MIN_HIT / 2,
  );
}

function markReady() {
  if (readyCalled || paused || !active || activeName !== wanted || !box) return;
  readyCalled = true;
  ready();
  setTimeout(() => {
    void cloud.start();
    prefetchDetailIfFeed();
    loadFont().catch((err) => console.warn('[font] 中文字体加载失败', err));
  }, 0);
}

function switchScene(name) {
  const sceneChanged = name !== wanted;
  if (sceneChanged) {
    active?.cancelPress?.();
    loadFailed = false;
    invalidate();
  }
  wanted = name;
  const sizeChanged = applyCanvasSize(wanted);
  if (sceneChanged || sizeChanged || !regions) {
    regions = computeRegions(wanted);
    box = layoutBox(regions, wanted);
  }
  if (switching || name === activeName || loadFailed) {
    if (sizeChanged && active && typeof active.onLayout === 'function') {
      active.onLayout(true);
    }
    return;
  }
  if (loaded[name]) {
    if (active) active.unmount();
    active = loaded[name]();
    activeName = name;
    active.mount(app);
    render();
    markReady();
    invalidate();
    return;
  }
  if (active && activeName !== name) {
    active.unmount();
    active = null;
    activeName = '';
    render();
  }
  switching = loadDetailModule()
    .then(async (mod) => {
      if (mod.prepareScene) await mod.prepareScene();
      return mod.createScene;
    })
    .then((createScene) => {
      loaded[name] = createScene;
    })
    .catch((err) => {
      console.warn('[scene] 加载失败', name, err);
      if (wanted === name) {
        loadFailed = true;
        invalidate();
      }
    })
    .then(() => {
      switching = null;
      switchScene(wanted);
    });
}

function relayout(sizeChanged) {
  const snapshotChanged = snapshot !== lastSnapshot;
  const nextRegions = computeRegions(wanted);
  const nextBox = layoutBox(nextRegions, wanted);
  const sameBox =
    nextBox === box ||
    (nextBox &&
      box &&
      nextBox.left === box.left &&
      nextBox.top === box.top &&
      nextBox.right === box.right &&
      nextBox.bottom === box.bottom);
  regions = nextRegions;
  lastSnapshot = snapshot;
  if (!sizeChanged && !snapshotChanged && sameBox) return;
  box = nextBox;
  if (active && typeof active.onLayout === 'function') active.onLayout(sizeChanged);
  if (active) {
    render();
    markReady();
  }
}

function resize() {
  const sizeChanged = applyCanvasSize(wanted);
  if (!safeAreaSub?.supportsChanges) snapshot = dy.refreshSafeArea();
  relayout(sizeChanged);
}

let enteringDetail = false;
['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach((type) => {
  canvas.addEventListener(type, (e) => {
    const point = pointerToDesign(e);
    if (paused || !point) return;
    if (type === 'pointerdown') audio.unlock();
    if (
      loadFailed &&
      wanted === 'detail' &&
      box &&
      type === 'pointerup' &&
      point.x >= box.left &&
      point.x <= box.right &&
      point.y >= box.bottom - MIN_HIT &&
      point.y <= box.bottom
    ) {
      loadFailed = false;
      switchScene(wanted);
      invalidate();
    } else if (active && activeName === wanted) {
      const action = active.onPointer(type, point, e);
      if (activeName === 'feed' && action === 'enter-detail' && requestDetail && !enteringDetail) {
        enteringDetail = true;
        requestDetail()
          .catch((err) => {
            console.warn('[scene] 进入详情失败', err);
          })
          .finally(() => {
            enteringDetail = false;
          });
      }
      if (type !== 'pointermove') invalidate();
    }
  });
});

window.addEventListener('resize', resize);
let safeAreaSub = null;

function invalidate() {
  if (paused || frameId !== null) return;
  last = performance.now();
  frameId = requestAnimationFrame(frame);
}

function frame(now) {
  frameId = null;
  if (paused) return;
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  const animating = active?.update && active.update(dt) !== false;
  render();
  markReady();
  if (animating && frameId === null) frameId = requestAnimationFrame(frame);
}

async function loadFont() {
  const path = 'fonts/NotoSansSC-Subset.ttf';
  let family = dy.loadFont?.(path);
  if (!family && typeof FontFace === 'function' && document.fonts) {
    const face = await new FontFace('GameFont', 'url(' + path + ')').load();
    document.fonts.add(face);
    family = face.family;
  }
  if (family) {
    font = JSON.stringify(family) + ', sans-serif';
    invalidate();
  }
}

if (typeof dy.setPreferredFramesPerSecond === 'function') dy.setPreferredFramesPerSecond(60);
safeAreaSub = dy.watchSafeArea((next) => {
  snapshot = next;
  relayout(applyCanvasSize(wanted));
});
window.addEventListener('pagehide', (event) => {
  if (event && event.persisted) return;
  audio.setVisible(false);
  safeAreaSub?.unsubscribe();
});
dy.onLifecycleChange((state) => {
  paused = !state.visible;
  audio.setVisible(state.visible);
  if (paused) {
    active?.cancelPress?.();
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    return;
  }
  if (state.type === 'show') void cloud.start();
  switchScene(state.scene ?? 'feed');
  if (readyCalled && state.type === 'show') setTimeout(prefetchDetailIfFeed, 0);
  invalidate();
});
