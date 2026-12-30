/// <reference path="./.dy/dy.d.ts" />
import { createAudio } from './audio.js';
import { createCloudProgress } from './cloud-progress.js';
import { createLayerCache } from './layer-cache.js';
import { pointerToCanvasUV } from './pointer-coordinates.js';
import { centeredBand, drawFittedText, isPointInteractive, placeCenteredHitbox, resolveSafeRegions, safeBox } from './safe-layout.js';
import { KNIFE_MAP, game } from './slicer.js';
import { createScene as createFeedScene } from './scenes/feed.js';

const ready = dy.deferFeedReady();
const requestDetail = () => dy.enterDetail();

const TITLE = '一刀切万物';
const W = 720;
const H = 1560;
const MIN_HIT = 88;
const DESIGN_BOUNDS = { left: 0, top: 0, right: W, bottom: H };

const canvas = document.createElement('canvas');
document.body.appendChild(canvas);
const view = { dpr: 0, scale: 1, ox: 0, oy: 0 };

function applyCanvasSize() {
  const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
  const nextW = Math.max(1, Math.round(window.innerWidth * nextDpr));
  const nextH = Math.max(1, Math.round(window.innerHeight * nextDpr));
  if (view.dpr === nextDpr && canvas.width === nextW && canvas.height === nextH) return false;
  view.dpr = nextDpr;
  if (canvas.width !== nextW) canvas.width = nextW;
  if (canvas.height !== nextH) canvas.height = nextH;
  view.scale = Math.min(canvas.width / W, canvas.height / H);
  view.ox = (canvas.width - W * view.scale) / 2;
  view.oy = (canvas.height - H * view.scale) / 2;
  return true;
}

applyCanvasSize();
const ctx = canvas.getContext('2d');
let snapshot = null;
let lastSnapshot = undefined;
let wanted = 'feed';
let regions = null;
let box = null;
let font = 'sans-serif';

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
  return { transformRect: designRect, fallbackBounds: DESIGN_BOUNDS };
}

function computeRegions(scene = wanted) {
  return resolveSafeRegions(viewportDesignRect(), snapshot, scene, safeLayoutOptions());
}

function layoutBox(resolved = regions, scene = wanted) {
  return safeBox(resolved || computeRegions(scene), snapshot, scene, {
    ...safeLayoutOptions(),
    minWidth: MIN_HIT * 2,
    minHeight: MIN_HIT * 3,
  });
}

// 包内预制 44.1kHz MP3 音频：Feed 可见即尝试播放 BGM，不阻塞首屏
const audio = createAudio({
  bgm: 'assets/bgm.mp3',
  slice: 'assets/slice.mp3',
  perfect: 'assets/perfect.mp3',
  tap: 'assets/tap.mp3',
  fail: 'assets/fail.mp3',
});

// 云存档：最高分 + 最佳误差 + 已解锁刀具皮肤
const cloud = createCloudProgress(
  () => ({
    bestScore: game.bestScore,
    bestError: Number(game.bestErrorPct.toFixed(1)),
    unlockedKnives: Array.from(game.unlockedKnives),
  }),
  (record) => {
    if (!record || typeof record !== 'object') throw new Error('无效云存档');
    if (Number.isSafeInteger(record.bestScore) && record.bestScore > game.bestScore) {
      game.bestScore = record.bestScore;
    }
    if (typeof record.bestError === 'number' && Number.isFinite(record.bestError) && record.bestError >= 0 && record.bestError < game.bestErrorPct) {
      game.bestErrorPct = record.bestError;
    }
    if (Array.isArray(record.unlockedKnives)) {
      for (const id of record.unlockedKnives) {
        if (typeof id === 'string' && KNIFE_MAP[id]) game.unlockedKnives.add(id);
      }
    }
    invalidate();
  },
);

const store = {
  get score() { return game.score; },
  get best() { return game.bestScore; },
  get bestError() { return game.bestErrorPct; },
  recordCut(points, errorPct, hitObstacle) {
    let dirty = false;
    if (points > 0) {
      game.score += points;
      if (game.score > game.bestScore) {
        game.bestScore = game.score;
        dirty = true;
      }
    }
    if (!hitObstacle && typeof errorPct === 'number' && errorPct < game.bestErrorPct) {
      game.bestErrorPct = Number(errorPct.toFixed(1));
      dirty = true;
    }
    if (dirty) cloud.changed();
  },
  saveProgress() {
    cloud.changed();
  },
};

let lastVibrateAt = 0;

const app = {
  title: TITLE,
  W,
  H,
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
    return placeCenteredHitbox({ minHeight: MIN_HIT, ...spec, hardMinWidth: spec.hardMinWidth ?? spec.minWidth ?? MIN_HIT }, regions || computeRegions(wanted));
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
    ctx.fillStyle = '#261811';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (wanted !== 'detail' || activeName === wanted || !box) return;
  app.applyDesignTransform(ctx);
  ctx.fillStyle = '#3a2419';
  ctx.fillRect(box.left, box.bottom - MIN_HIT, box.right - box.left, MIN_HIT);
  ctx.fillStyle = '#fef3c7';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '28px ' + font;
  ctx.fillText(loadFailed ? '道场加载失败，点此重试' : '正在擦亮主厨刀…', (box.left + box.right) / 2, box.bottom - MIN_HIT / 2);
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
  if (sceneChanged || !regions) {
    regions = computeRegions(wanted);
    box = layoutBox(regions, wanted);
  }
  if (switching || name === activeName || loadFailed) return;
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
  const sameBox = nextBox === box || (nextBox && box &&
    nextBox.left === box.left && nextBox.top === box.top &&
    nextBox.right === box.right && nextBox.bottom === box.bottom);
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
  const sizeChanged = applyCanvasSize();
  if (!safeAreaSub?.supportsChanges) snapshot = dy.refreshSafeArea();
  relayout(sizeChanged);
}

let enteringDetail = false;
['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach((type) => {
  canvas.addEventListener(type, (e) => {
    const point = pointerToDesign(e);
    if (paused || !point) return;
    if (type === 'pointerdown') audio.unlock();
    if (loadFailed && wanted === 'detail' && box && type === 'pointerup' &&
        point.x >= box.left && point.x <= box.right && point.y >= box.bottom - MIN_HIT && point.y <= box.bottom) {
      loadFailed = false;
      switchScene(wanted);
      invalidate();
    } else if (active && activeName === wanted) {
      const action = active.onPointer(type, point, e);
      if (activeName === 'feed' && action === 'enter-detail' && requestDetail && !enteringDetail) {
        enteringDetail = true;
        requestDetail().catch((err) => {
          console.warn('[scene] 进入详情失败', err);
        }).finally(() => {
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
  relayout(applyCanvasSize());
});
window.addEventListener('pagehide', (event) => {
  if (event && event.persisted) return;
  audio.setVisible(false);
  safeAreaSub?.unsubscribe();
});
function scheduleFrame() {
  invalidate();
}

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
  scheduleFrame();
});
