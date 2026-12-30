import { Group, Mesh, MeshBasicMaterial, RingGeometry } from 'three';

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

export function createFeed(tower, audio, refreshHud) {
  const group = new Group();
  group.name = 'FeedSceneGroup';

  // Feed 专属轻量浮空光环装饰（仅在 Feed 挂载，退出时清理，不触碰共享塔体）
  let haloMesh = null;
  let haloMat = null;

  function buildFeedAccents() {
    if (haloMesh) return;
    const geo = new RingGeometry(2.55, 2.74, 36);
    haloMat = new MeshBasicMaterial({
      name: 'FeedHaloMat',
      color: '#52f3ff',
      transparent: true,
      opacity: 0.42,
      side: 2,
    });
    haloMesh = new Mesh(geo, haloMat);
    haloMesh.rotation.x = -Math.PI / 2;
    haloMesh.position.y = -2.32;
    group.add(haloMesh);
  }

  let press = null;
  let lastPointerTapAt = -Infinity;
  const TAP_SLOP = 22;
  const TAP_TIME = 750;

  const detailEntry = {
    get pressed() {
      return Boolean(press && press.entry && !press.moved);
    },
    draw(ctx, rect, font, fitText, theme, helpers) {
      const { x, y, width, height } = rect;
      const radius = height / 2;
      const pressed = this.pressed;
      const grad = ctx.createLinearGradient(x, y, x + width, y + height);
      if (pressed) {
        grad.addColorStop(0, theme?.ctaBgPressed || '#c93664');
        grad.addColorStop(1, '#2669b8');
      } else {
        grad.addColorStop(0, theme?.ctaBg || '#ff5488');
        grad.addColorStop(1, theme?.chipActive || '#36b6ff');
      }
      helpers.fillRoundedRect(ctx, x, y, width, height, radius, grad);
      helpers.strokeRoundedRect(
        ctx,
        x + 1.2,
        y + 1.2,
        width - 2.4,
        height - 2.4,
        radius,
        pressed ? '#ffffff' : (theme?.ctaBorder || '#ffe08a'),
        2,
      );

      // 顶部高光条增加立体质感
      helpers.fillRoundedRect(ctx, x + 14, y + 4, Math.max(20, width - 28), 4, 2, 'rgba(255, 255, 255, 0.28)');

      ctx.fillStyle = '#ffffff';
      fitText(ctx, '冲上平流层', x + width / 2, y + height / 2 + 1, Math.max(24, width - 24), Math.max(18, height - 10), {
        fontSize: 18,
        minFontSize: 13,
        fontWeight: '700',
        fontFamily: font,
        lineHeight: 1.15,
        maxLines: 1,
      });
    },
  };

  function triggerDrop() {
    audio?.unlock?.();
    tower.drop();
    refreshHud({ immediate: true });
  }

  return {
    group,
    detailEntry,
    headerTitle() {
      return '重力叠叠塔 · 云端微缩城';
    },
    message() {
      if (tower.gameOver) {
        return `竣工 ${tower.floorCount} 层 · ${tower.getRankTitle()} · 轻触重开`;
      }
      if (tower.lastEvent) {
        return tower.lastEvent;
      }
      return '轻触屏幕落塔 · 完美对齐不裁边';
    },
    mount() {
      tower.setDetailMode(false);
      buildFeedAccents();
    },
    unmount() {
      press = null;
      haloMesh = null;
      haloMat = null;
      disposeChildren(group);
    },
    cancel() {
      press = null;
    },
    dispose() {
      press = null;
      haloMesh = null;
      haloMat = null;
      disposeChildren(group);
    },
    update(time) {
      if (haloMesh && haloMat) {
        const pulse = 1 + Math.sin(time * 2.1) * 0.045;
        haloMesh.scale.set(pulse, pulse, 1);
        haloMesh.rotation.z = time * 0.28;
        haloMat.opacity = 0.34 + Math.sin(time * 2.1) * 0.12;
      }
    },
    input(type, hit, event) {
      const now = performance.now();
      if (type === 'pointerdown') {
        lastPointerTapAt = now;
        if ((hit.inside || hit.entryHit) && (!press || now - press.time > TAP_TIME)) {
          press = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            time: now,
            moved: false,
            entry: hit.entryHit,
          };
          if (hit.entryHit) refreshHud({ immediate: true });
        }
        return null;
      }

      if (type === 'pointermove' || type === 'pointerup' || type === 'pointercancel') {
        if (type === 'pointerup' || type === 'pointercancel') {
          lastPointerTapAt = now;
        }
        if (!press || event.pointerId !== press.id) return null;
        if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP) {
          press.moved = true;
          if (press.entry) refreshHud({ immediate: true });
        }
        if (press.entry) {
          const activate = type === 'pointerup' && hit.entryHit && !press.moved && now - press.time <= TAP_TIME;
          if (type === 'pointerup' || type === 'pointercancel') {
            press = null;
            refreshHud({ immediate: true });
          }
          if (activate) {
            audio?.unlock?.();
            return 'enter-detail';
          }
          return null;
        }
        if (type === 'pointerup') {
          const shouldDrop = !press.moved && now - press.time <= TAP_TIME && hit.inside && !hit.entryHit;
          press = null;
          if (shouldDrop) triggerDrop();
          return null;
        }
        if (type === 'pointercancel') {
          press = null;
        }
        return null;
      }

      // 合成 click 兜底（严格按 BC-09 去重，防止与 pointerup 双触发）
      if (type === 'click' && !press && now - lastPointerTapAt > 350) {
        if (hit.entryHit) {
          audio?.unlock?.();
          return 'enter-detail';
        }
        if (hit.inside) {
          triggerDrop();
        }
      }
      return null;
    },
  };
}
