/// <reference path="./.dy/dy.d.ts" />

import { createAudio } from './audio.js';
import { createCloudProgress } from './cloud-progress.js';
import { createFeed } from './scenes/feed.js';
import { createTowerWorld } from './tower.js';
import { createView } from './view.js';

const ready = dy.deferFeedReady();
const requestDetail = () => dy.enterDetail();
if (typeof dy.setPreferredFramesPerSecond === 'function') dy.setPreferredFramesPerSecond(60);

const audio = createAudio({
  bgm: 'assets/bgm.mp3',
  drop: 'assets/drop.mp3',
  perfect: 'assets/perfect.mp3',
  trim: 'assets/trim.mp3',
  fail: 'assets/fail.mp3',
});

// 云存档：保存 bestFloor / bestScore / unlockedThemes / activeTheme
const cloudState = {
  bestFloor: 0,
  bestScore: 0,
  unlockedThemes: ['cyber', 'guofeng', 'candy'],
  activeTheme: 'cyber',
  record(floor, score, themeId) {
    let changed = false;
    if (Number.isSafeInteger(floor) && floor > this.bestFloor) {
      this.bestFloor = floor;
      changed = true;
    }
    if (Number.isSafeInteger(score) && score > this.bestScore) {
      this.bestScore = score;
      changed = true;
    }
    if (typeof themeId === 'string' && themeId) {
      if (!this.unlockedThemes.includes(themeId)) {
        this.unlockedThemes.push(themeId);
        changed = true;
      }
      if (this.activeTheme !== themeId) {
        this.activeTheme = themeId;
        changed = true;
      }
    }
    if (changed) cloudProgress.changed();
  },
};

let refreshHudRef = () => {};
const cloudProgress = createCloudProgress(
  () => ({
    bestFloor: cloudState.bestFloor,
    bestScore: cloudState.bestScore,
    unlockedThemes: cloudState.unlockedThemes,
    activeTheme: cloudState.activeTheme,
  }),
  (record) => {
    if (!record || typeof record !== 'object') throw new Error('无效存档格式');
    if (Number.isSafeInteger(record.bestFloor) && record.bestFloor > cloudState.bestFloor) {
      cloudState.bestFloor = record.bestFloor;
    }
    if (Number.isSafeInteger(record.bestScore) && record.bestScore > cloudState.bestScore) {
      cloudState.bestScore = record.bestScore;
    }
    if (Array.isArray(record.unlockedThemes)) {
      for (const id of record.unlockedThemes) {
        if (typeof id === 'string' && id && !cloudState.unlockedThemes.includes(id)) {
          cloudState.unlockedThemes.push(id);
        }
      }
    }
    if (typeof record.activeTheme === 'string' && record.activeTheme) {
      cloudState.activeTheme = record.activeTheme;
      tower.setTheme(record.activeTheme);
    }
    refreshHudRef({ immediate: true });
  },
);

const canvas = document.getElementById('game');
const view = createView(canvas);
const tower = createTowerWorld(view.scene, audio, cloudState);

let snapshot = null;
let safeAreaSub = null;
let wanted;
let active;
let activeName = '';
let detail = null;
let detailRequest = null;
let loadFailed = false;
let loadProgress = 0;
let readySent = false;
let detailPreloaded = false;
let paused = true;
let last = performance.now();
let animationTime = last / 1000;
let frameId = null;

function prefetchDetailIfFeed() {
  if (detailPreloaded || paused || activeName !== 'feed' || wanted !== 'feed') return;
  detailPreloaded = true;
  loadDetailModule().catch((error) => {
    detailPreloaded = false;
    console.warn('[重力叠叠塔] 详情分包预加载失败', error);
  });
}

function buildHudModel() {
  const isLoading = activeName !== wanted;
  const entry = requestDetail && wanted === 'feed' && activeName === 'feed' ? active?.detailEntry : null;
  const headerTitle = !isLoading && active?.headerTitle ? active.headerTitle() : '重力叠叠塔 · 云端微缩城';
  let message = '';
  if (!isLoading && active?.message) {
    message = active.message();
  } else if (loadFailed) {
    message = '详情分包加载失败 · 请点击重试';
  } else if (isLoading) {
    message = `正在升空进入平流层 · ${Math.round(loadProgress * 100)}%`;
  }

  return {
    sceneName: wanted || 'feed',
    headerTitle,
    floorCount: tower.floorCount,
    score: tower.score,
    bestFloor: tower.bestFloor,
    bestScore: tower.bestScore,
    combo: tower.combo,
    gameOver: tower.gameOver,
    rankTitle: tower.getRankTitle(),
    specialLabel: tower.currentSpecial ? tower.currentSpecial.name : (tower.activeWind !== 0 ? '高空侧风' : ''),
    message,
    eventTone: isLoading ? 'normal' : tower.lastEventTone,
    theme: tower.getTheme(),
    themes: tower.getThemes(),
    activeThemeId: tower.activeThemeId,
    entry,
    loading: isLoading,
    loadFailed,
    progress: isLoading && !loadFailed ? loadProgress : null,
  };
}

function refreshHud(options) {
  if (paused) return;
  view.drawHud(buildHudModel(), options);
}
refreshHudRef = refreshHud;

const feed = createFeed(tower, audio, refreshHud);

function layout({ deferHud = false } = {}) {
  active?.cancel?.();
  view.layout(snapshot, wanted || 'feed');
  tower.updateCamera(view.camera, view.width / Math.max(1, view.height));
  if (!deferHud) refreshHud({ immediate: true });
}

function unmountActive() {
  const prev = active;
  if (!prev) return;
  prev.cancel?.();
  prev.unmount?.();
  view.scene.remove(prev.group);
  // 切离详情场景时触发平台级场景临时资源清理，共享塔体由 tower 持有不受影响
  if (prev === detail && typeof dy !== 'undefined') {
    dy.disposePlatform?.({ sceneOnly: true });
  }
  active = null;
  activeName = '';
}

function mount(scene) {
  if (active === scene) return;
  unmountActive();
  active = scene;
  activeName = wanted;
  view.scene.add(scene.group);
  active.mount?.();
  refreshHud({ immediate: true });
}

function loadDetailModule() {
  return import('./scenes/detail.js');
}

function syncScene() {
  if (wanted === 'feed') {
    mount(feed);
    return;
  }
  if (detail) {
    mount(detail);
    return;
  }
  if (active && activeName !== wanted) {
    unmountActive();
  }
  loadProgress = Math.max(loadProgress, 0.2);
  refreshHud({ immediate: true });
  if (!paused) {
    tower.updateCamera(view.camera, view.width / Math.max(1, view.height));
    view.render();
  }
  if (detail || detailRequest || loadFailed) return;

  detailRequest = loadDetailModule()
    .then((module) => {
      loadProgress = 0.65;
      refreshHud({ immediate: true });
      return module.createDetail(tower, audio, refreshHud);
    })
    .then((scene) => {
      loadProgress = 1;
      detail = scene;
    })
    .catch((error) => {
      console.warn('[重力叠叠塔] 详情加载失败', error);
      loadFailed = wanted === 'detail';
    })
    .finally(() => {
      detailRequest = null;
      if (wanted === 'detail') syncScene();
    });
}

let enteringDetail = false;
for (const type of ['click', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
  canvas.addEventListener(type, (event) => {
    if (paused) return;
    const hit = view.input(event);
    if (wanted === 'detail' && loadFailed && (type === 'click' || type === 'pointerup') && hit.retryHit) {
      loadFailed = false;
      syncScene();
      return;
    }
    if (activeName !== wanted) return;
    const action = active.input(type, hit, event);
    if (wanted === 'feed' && action === 'enter-detail' && requestDetail && !enteringDetail) {
      enteringDetail = true;
      requestDetail()
        .catch((error) => {
          console.warn('[重力叠叠塔] 进入详情失败', error);
        })
        .finally(() => {
          enteringDetail = false;
        });
    }
  });
}

safeAreaSub = dy.watchSafeArea((next) => {
  snapshot = next;
  if (wanted) layout();
});

dy.onLifecycleChange((state) => {
  const wasPaused = paused;
  paused = !state.visible;
  audio.setVisible(state.visible);

  const next = state.scene ?? 'feed';
  const sceneChanged = next !== wanted;
  if (sceneChanged) {
    wanted = next;
    loadFailed = false;
    loadProgress = 0;
  }

  if (paused) {
    active?.cancel?.();
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    return;
  }

  if (wasPaused) last = performance.now();
  if (sceneChanged || activeName !== wanted) {
    layout({ deferHud: true });
    syncScene();
  } else if (wasPaused) {
    refreshHud({ immediate: true });
  }
  if (readySent && state.type === 'show') {
    setTimeout(prefetchDetailIfFeed, 0);
  }
  scheduleFrame();
});

window.addEventListener('resize', () => {
  if (!safeAreaSub?.supportsChanges) snapshot = dy.refreshSafeArea();
  if (wanted) layout();
});

async function loadFont() {
  const path = 'fonts/NotoSansSC-Subset.ttf';
  let family = dy.loadFont?.(path);
  if (!family && typeof FontFace === 'function' && document.fonts) {
    const face = await new FontFace('SkyStackUI', `url(${path})`).load();
    document.fonts.add(face);
    family = face.family;
  }
  if (family) {
    view.setFont(`${JSON.stringify(family)}, sans-serif`);
    refreshHud({ immediate: true });
  }
}

function scheduleFrame() {
  if (!paused && frameId === null) frameId = requestAnimationFrame(frame);
}

function frame(now) {
  frameId = null;
  if (paused) return;
  const elapsed = Math.max(0, (now - last) / 1000);
  const dt = Math.min(0.05, elapsed);
  last = now;
  animationTime += dt;

  tower.update(animationTime, dt);
  active?.update?.(animationTime, dt);
  tower.updateCamera(view.camera, view.width / Math.max(1, view.height));
  view.render();

  if (!readySent && active && activeName === wanted) {
    readySent = true;
    ready();
    setTimeout(() => {
      loadFont().catch((error) => console.warn('[font] 中文字体加载失败', error));
      cloudProgress.start();
      prefetchDetailIfFeed();
    }, 0);
  }
  scheduleFrame();
}

let disposed = false;

function dispose() {
  if (disposed) return;
  disposed = true;
  if (frameId !== null) {
    cancelAnimationFrame(frameId);
    frameId = null;
  }
  paused = true;
  audio.setVisible(false);
  safeAreaSub?.unsubscribe();
  safeAreaSub = null;
  active?.cancel?.();
  active?.unmount?.();
  if (detail) {
    view.scene.remove(detail.group);
    detail.dispose?.();
    detail = null;
  }
  view.scene.remove(feed.group);
  feed.dispose?.();
  tower.dispose();
  view.dispose();
  if (typeof dy !== 'undefined') dy.disposePlatform?.({ sceneOnly: false });
}

// 切后台/切页隐藏只暂停不销毁；仅真实卸载页面时销毁 WebGLRenderer（BC-01）
window.addEventListener('pagehide', (event) => {
  if (event && event.persisted) return;
  dispose();
});
window.addEventListener('pageshow', (event) => {
  if (!event || !event.persisted || disposed) return;
  paused = false;
  last = performance.now();
  refreshHud({ immediate: true });
  scheduleFrame();
});
