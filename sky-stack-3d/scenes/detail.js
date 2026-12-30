import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  RingGeometry,
} from 'three';
import { SLAB_HEIGHT } from '../tower.js';

function disposeChildren(root) {
  while (root.children.length > 0) {
    const child = root.children[0];
    root.remove(child);
    child.traverse((obj) => {
      obj.geometry?.dispose?.();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (mat && typeof mat.dispose === 'function') mat.dispose();
      }
    });
  }
}

export async function createDetail(tower, audio, refreshHud) {
  // prepareScene: 从详情分包目录加载主题与特殊楼层配置
  const response = await fetch('detail/assets/themes.json');
  if (!response.ok) throw new Error('详情主题配置加载失败');
  const catalog = await response.json();
  tower.setThemeCatalog(catalog);

  const group = new Group();
  group.name = 'DetailSceneGroup';

  // 详情页临时 3D 装饰网格（高度里程碑环 + 高空侧风流线 + 主题绕飞光星），unmount()/dispose() 时全量释放
  let milestoneRings = [];
  let windStreaks = [];
  let satellites = [];
  let windMat = null;
  let satMat = null;

  function buildTemporaryDetailMeshes() {
    disposeChildren(group);
    milestoneRings = [];
    windStreaks = [];
    satellites = [];

    const theme = tower.getTheme();

    // 1) 每 5 层高度里程碑光环
    const ringGeo = new RingGeometry(2.62, 2.69, 40);
    for (let i = 1; i <= 5; i++) {
      const mat = new MeshBasicMaterial({
        name: 'MilestoneRingMat',
        color: i % 2 === 0 ? (theme.accentGold || '#ffd55e') : (theme.baseTrimColor || '#3cf2ff'),
        transparent: true,
        opacity: 0.16,
        side: 2,
      });
      const ring = new Mesh(ringGeo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = i * 5 * SLAB_HEIGHT - SLAB_HEIGHT * 0.5;
      group.add(ring);
      milestoneRings.push({ mesh: ring, mat, floorMark: i * 5 });
    }

    // 2) 高空侧风流线粒子
    const streakGeo = new BoxGeometry(1.1, 0.035, 0.035);
    windMat = new MeshBasicMaterial({
      name: 'WindStreakMat',
      color: '#d9ecff',
      transparent: true,
      opacity: 0,
    });
    for (let i = 0; i < 10; i++) {
      const m = new Mesh(streakGeo, windMat);
      m.position.set(-4 + (i % 5) * 2, i * 0.65, -2.5 + (i % 4) * 1.6);
      group.add(m);
      windStreaks.push({ mesh: m, offset: i * 1.37, yRel: -2.2 + (i % 6) * 0.95, z: -2.6 + (i % 5) * 1.3 });
    }

    // 3) 主题绕飞光星（环绕塔尖飞舞）
    const satGeo = new OctahedronGeometry(0.14, 0);
    satMat = new MeshBasicMaterial({
      name: 'DetailSatMat',
      color: theme.satelliteColor || '#52f3ff',
      transparent: true,
      opacity: 0.88,
    });
    for (let i = 0; i < 4; i++) {
      const m = new Mesh(satGeo, satMat);
      group.add(m);
      satellites.push({ mesh: m, phase: (i * Math.PI) / 2, radius: 3.1 + (i % 2) * 0.45 });
    }
  }

  function syncDetailMeshColors() {
    const theme = tower.getTheme();
    if (satMat) satMat.color.set(theme.satelliteColor || '#52f3ff');
    for (let i = 0; i < milestoneRings.length; i++) {
      milestoneRings[i].mat.color.set(
        i % 2 === 1 ? (theme.accentGold || '#ffd55e') : (theme.baseTrimColor || '#3cf2ff'),
      );
    }
  }

  let gesture = null;
  let lastPointerTapAt = -Infinity;
  const DRAG_THRESHOLD = 10;

  function handleRestart() {
    audio?.unlock?.();
    tower.resetRound();
    refreshHud({ immediate: true });
  }

  function handleThemeSwitch(themeId) {
    audio?.unlock?.();
    if (tower.setTheme(themeId)) {
      syncDetailMeshColors();
      audio?.playSfx('drop', 0.4);
      refreshHud({ immediate: true });
    }
  }

  function handleDrop() {
    audio?.unlock?.();
    tower.drop();
    refreshHud({ immediate: true });
  }

  function cancel() {
    gesture = null;
  }

  function unmount() {
    cancel();
    milestoneRings = [];
    windStreaks = [];
    satellites = [];
    windMat = null;
    satMat = null;
    disposeChildren(group);
  }

  return {
    group,
    headerTitle() {
      const theme = tower.getTheme();
      return `${theme.name} · 3D 环视建塔`;
    },
    message() {
      if (tower.gameOver) return '';
      if (tower.currentSpecial) return `${tower.currentSpecial.name} · ${tower.currentSpecial.hint}`;
      if (tower.activeWind !== 0) return '高空侧风来袭 · 轻触落塔 · 左右拖动旋转视角';
      if (tower.lastEvent) return `${tower.lastEvent} · 左右拖动旋转视角`;
      return '轻触落塔 · 左右拖动旋转 3D 视角';
    },
    mount() {
      tower.setDetailMode(true);
      buildTemporaryDetailMeshes();
    },
    unmount,
    cancel,
    dispose: unmount,
    update(time, dt) {
      const topY = tower.cameraTargetY;

      for (const r of milestoneRings) {
        r.mesh.rotation.z = time * 0.18;
        const reached = tower.floorCount >= r.floorMark;
        r.mat.opacity = reached ? 0.42 : 0.14;
      }

      if (windMat) {
        const wind = tower.activeWind;
        const targetOpacity = wind !== 0 ? 0.58 : 0;
        windMat.opacity += (targetOpacity - windMat.opacity) * Math.min(1, dt * 6);
        if (windMat.opacity > 0.02) {
          const dir = wind >= 0 ? 1 : -1;
          for (const s of windStreaks) {
            const x = (((time * 6.5 * dir + s.offset) % 10) + 10) % 10 - 5;
            s.mesh.position.set(x, topY + s.yRel, s.z);
          }
        }
      }

      for (const s of satellites) {
        const a = time * 0.72 + s.phase;
        s.mesh.position.set(
          Math.cos(a) * s.radius,
          topY + Math.sin(time * 1.4 + s.phase) * 0.55,
          Math.sin(a) * s.radius,
        );
        s.mesh.rotation.y = time * 1.8;
        s.mesh.rotation.x = time * 1.1;
      }
    },
    input(type, hit, event) {
      const now = performance.now();

      if (type === 'pointerdown') {
        lastPointerTapAt = now;
        if (gesture) cancel();

        if (hit.themeHit) {
          gesture = { id: event.pointerId, kind: 'theme', themeId: hit.themeHit, startX: event.clientX, startY: event.clientY, moved: false };
          return null;
        }
        if (tower.gameOver && hit.restartHit) {
          gesture = { id: event.pointerId, kind: 'restart', startX: event.clientX, startY: event.clientY, moved: false };
          return null;
        }
        if (hit.inside && !tower.gameOver) {
          gesture = {
            id: event.pointerId,
            kind: 'stage',
            startX: event.clientX,
            startY: event.clientY,
            lastX: event.clientX,
            lastTime: now,
            dragging: false,
          };
        }
        return null;
      }

      if (type === 'pointermove') {
        if (!gesture || gesture.id !== event.pointerId) return null;
        const dxTotal = event.clientX - gesture.startX;
        const dyTotal = event.clientY - gesture.startY;
        if (gesture.kind === 'theme' || gesture.kind === 'restart') {
          if (Math.hypot(dxTotal, dyTotal) > 20) gesture.moved = true;
          return null;
        }
        if (gesture.kind === 'stage') {
          if (!gesture.dragging && Math.abs(dxTotal) > DRAG_THRESHOLD) {
            gesture.dragging = true;
          }
          if (gesture.dragging) {
            const dx = event.clientX - gesture.lastX;
            const dtSec = Math.max(0.008, (now - gesture.lastTime) / 1000);
            const deltaRad = -dx * 0.0115;
            const vel = Math.max(-4.5, Math.min(4.5, deltaRad / dtSec));
            tower.addOrbitDelta(deltaRad, vel * 0.55);
          }
          gesture.lastX = event.clientX;
          gesture.lastTime = now;
        }
        return null;
      }

      if (type === 'pointerup' || type === 'pointercancel') {
        lastPointerTapAt = now;
        if (!gesture || gesture.id !== event.pointerId) return null;
        const current = gesture;
        gesture = null;
        if (type === 'pointercancel') return null;

        if (current.kind === 'theme') {
          if (!current.moved && hit.themeHit === current.themeId) {
            handleThemeSwitch(current.themeId);
          }
          return null;
        }
        if (current.kind === 'restart') {
          if (!current.moved && hit.restartHit) {
            handleRestart();
          }
          return null;
        }
        if (current.kind === 'stage') {
          if (!current.dragging && hit.inside && !hit.themeHit) {
            handleDrop();
          }
        }
        return null;
      }

      // 合成 click 兜底（严格按 BC-09 去重）
      if (type === 'click' && !gesture && now - lastPointerTapAt > 350) {
        if (hit.themeHit) {
          handleThemeSwitch(hit.themeHit);
          return null;
        }
        if (tower.gameOver && hit.restartHit) {
          handleRestart();
          return null;
        }
        if (!tower.gameOver && hit.inside) {
          handleDrop();
        }
      }
      return null;
    },
  };
}
