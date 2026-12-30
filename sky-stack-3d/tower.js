import {
  AmbientLight,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  FogExp2,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
} from 'three';

const DEFAULT_THEMES = [
  {
    id: 'cyber',
    name: '赛博霓虹塔',
    shortName: '赛博霓虹',
    tagline: '霓虹天际线 · 穿透平流层',
    skyStages: ['#1b2448', '#29235c', '#1a325c', '#101b3b'],
    fogColor: '#232a57',
    ambientColor: '#9eb8ff',
    keyLightColor: '#fff1dc',
    rimLightColor: '#4ef2ff',
    cloudColor: '#4d619c',
    cloudEmissive: '#243163',
    baseColor: '#273566',
    baseTrimColor: '#3cf2ff',
    windowColor: '#63f5ff',
    accentGold: '#ffd55e',
    palette: ['#ff4d94', '#ff785a', '#ffb84d', '#38e8c6', '#36b6ff', '#7d6bff', '#d45cff'],
    ctaBg: '#ff5488',
    ctaBgPressed: '#c93664',
    ctaBorder: '#ffe08a',
    chipActive: '#36b6ff',
    satelliteColor: '#52f3ff',
  },
];

const DEFAULT_SPECIAL_FLOORS = [
  { type: 'widen', name: '扩宽金层', hint: '金层加持 · 落稳自动扩宽', interval: 5, offset: 0, color: '#ffcf4a', windowColor: '#fff7c7', speedScale: 0.94, widenAmount: 0.28, bonusScore: 80 },
  { type: 'slow', name: '减速稳层', hint: '稳速气场 · 轻松瞄准完美对齐', interval: 6, offset: 3, color: '#4ce8d6', windowColor: '#d6fff9', speedScale: 0.72, widenAmount: 0, bonusScore: 40 },
  { type: 'wind', name: '侧风挑战', hint: '高空侧风 · 留意飘移节奏', interval: 7, offset: 4, color: '#a87aff', windowColor: '#f0d4ff', speedScale: 1.06, windStrength: 0.55, bonusScore: 100 },
];

const DEFAULT_TITLES = [
  { minFloor: 0, title: '云端筑梦师' },
  { minFloor: 6, title: '平流层建筑家' },
  { minFloor: 15, title: '微缩城主' },
];

export const BASE_SIZE = 2.6;
export const SLAB_HEIGHT = 0.52;
const SWING_RANGE = 2.75;
const PERFECT_TOLERANCE = 0.17;
const MIN_OVERLAP = 0.12;
const MAX_VISIBLE_STACK = 46;

function mixHex(hexA, hexB, t, out) {
  const ca = new Color(hexA);
  const cb = new Color(hexB);
  return (out || new Color()).copy(ca).lerp(cb, Math.max(0, Math.min(1, t)));
}

function disposeObjectMaterials(obj) {
  obj.traverse((node) => {
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (mat && typeof mat.dispose === 'function') mat.dispose();
    }
  });
}

export function createTowerWorld(scene, audio, cloud) {
  const root = new Group();
  root.name = 'TowerWorldRoot';
  scene.add(root);

  // 共享基础几何体，避免每层重复创建 BufferGeometry
  const unitBoxGeo = new BoxGeometry(1, 1, 1);
  const plinthCylGeo = new CylinderGeometry(1, 1.12, 1, 8);
  const cloudGeo = new IcosahedronGeometry(1, 1);
  const starGeo = new OctahedronGeometry(0.085, 0);

  let themes = DEFAULT_THEMES.slice();
  let specialFloors = DEFAULT_SPECIAL_FLOORS.slice();
  let titles = DEFAULT_TITLES.slice();
  let activeThemeId = cloud?.activeTheme || 'cyber';
  let detailFeaturesEnabled = false;

  function getTheme() {
    return themes.find((t) => t.id === activeThemeId) || themes[0];
  }

  // 灯光与大气雾
  const ambientLight = new AmbientLight('#9eb8ff', 1.65);
  const keyLight = new DirectionalLight('#fff1dc', 2.45);
  keyLight.position.set(7, 15, 9);
  const rimLight = new DirectionalLight('#4ef2ff', 1.25);
  rimLight.position.set(-9, 6, -7);
  root.add(ambientLight, keyLight, rimLight);

  const skyColor = new Color('#1b2448');
  const targetSkyColor = new Color('#1b2448');
  const fog = new FogExp2('#232a57', 0.0145);
  scene.background = skyColor;
  scene.fog = fog;

  // 底座与云海群组
  const baseGroup = new Group();
  const stackGroup = new Group();
  const debrisGroup = new Group();
  const fxGroup = new Group();
  const cloudsGroup = new Group();
  const starsGroup = new Group();
  root.add(cloudsGroup, starsGroup, baseGroup, stackGroup, debrisGroup, fxGroup);

  // 悬浮底座（多级微缩城基座 + 发光大厅窗带）
  const baseBodyMat = new MeshStandardMaterial({ name: 'BaseBodyMat', color: '#273566', roughness: 0.45, metalness: 0.16 });
  const baseTrimMat = new MeshStandardMaterial({ name: 'BaseTrimMat', color: '#3cf2ff', emissive: '#3cf2ff', emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.1 });
  const basePlinthMat = new MeshStandardMaterial({ name: 'BasePlinthMat', color: '#1b264c', roughness: 0.52, metalness: 0.18 });

  const foundationTower = new Mesh(unitBoxGeo, baseBodyMat);
  foundationTower.scale.set(BASE_SIZE, 2.4, BASE_SIZE);
  foundationTower.position.set(0, -1.2, 0);
  baseGroup.add(foundationTower);

  for (let i = 0; i < 3; i++) {
    const band = new Mesh(unitBoxGeo, baseTrimMat);
    band.scale.set(BASE_SIZE + 0.04, 0.11, BASE_SIZE + 0.04);
    band.position.set(0, -0.35 - i * 0.65, 0);
    baseGroup.add(band);
  }

  const upperPlinth = new Mesh(plinthCylGeo, basePlinthMat);
  upperPlinth.scale.set(2.45, 0.42, 2.45);
  upperPlinth.position.set(0, -2.55, 0);
  upperPlinth.rotation.y = Math.PI / 8;
  baseGroup.add(upperPlinth);

  const lowerPlinth = new Mesh(plinthCylGeo, baseBodyMat);
  lowerPlinth.scale.set(1.75, 0.55, 1.75);
  lowerPlinth.position.set(0, -2.98, 0);
  lowerPlinth.rotation.y = Math.PI / 8;
  baseGroup.add(lowerPlinth);

  const baseRing = new Mesh(unitBoxGeo, baseTrimMat);
  baseRing.scale.set(BASE_SIZE + 0.22, 0.07, BASE_SIZE + 0.22);
  baseRing.position.set(0, -2.36, 0);
  baseGroup.add(baseRing);

  // 风格化低多边形发光云层
  const cloudMat = new MeshStandardMaterial({
    name: 'CloudMat',
    color: '#4d619c',
    emissive: '#243163',
    emissiveIntensity: 0.45,
    roughness: 0.85,
    metalness: 0.02,
    flatShading: true,
  });

  const clouds = [];
  const cloudSeeds = [
    { angle: 0.3, r: 5.4, y: -2.2, s: 1.05, speed: 0.08 },
    { angle: 1.4, r: 6.2, y: -1.4, s: 1.25, speed: 0.06 },
    { angle: 2.5, r: 5.1, y: -2.8, s: 0.95, speed: 0.09 },
    { angle: 3.7, r: 6.5, y: -0.9, s: 1.15, speed: 0.05 },
    { angle: 4.8, r: 5.6, y: -2.4, s: 1.1, speed: 0.07 },
    { angle: 5.7, r: 6.0, y: -1.7, s: 0.9, speed: 0.08 },
    { angle: 0.9, r: 7.4, y: 2.2, s: 0.88, speed: 0.045 },
    { angle: 2.9, r: 7.8, y: 4.6, s: 0.92, speed: 0.05 },
    { angle: 4.3, r: 7.2, y: 7.2, s: 0.84, speed: 0.055 },
    { angle: 5.5, r: 8.0, y: 10.4, s: 0.96, speed: 0.04 },
  ];
  for (let i = 0; i < cloudSeeds.length; i++) {
    const seed = cloudSeeds[i];
    const cluster = new Group();
    const puffOffsets = [
      [0, 0, 0, 1.0, 0.56, 0.85],
      [0.82, -0.08, 0.16, 0.72, 0.44, 0.66],
      [-0.78, -0.06, -0.14, 0.78, 0.46, 0.7],
      [0.12, 0.22, -0.25, 0.62, 0.38, 0.58],
    ];
    for (const [px, py, pz, sx, sy, sz] of puffOffsets) {
      const puff = new Mesh(cloudGeo, cloudMat);
      puff.position.set(px, py, pz);
      puff.scale.set(sx, sy, sz);
      cluster.add(puff);
    }
    cluster.scale.setScalar(seed.s);
    cloudsGroup.add(cluster);
    clouds.push({ group: cluster, ...seed, phase: i * 1.1 });
  }

  // 高空星光微粒（随塔升高逐渐显现）
  const starMat = new MeshBasicMaterial({ name: 'StarMat', color: '#fff3c4', transparent: true, opacity: 0.78 });
  const stars = [];
  for (let i = 0; i < 26; i++) {
    const m = new Mesh(starGeo, starMat);
    const angle = (i / 26) * Math.PI * 2 + (i % 3) * 0.23;
    const radius = 6.2 + (i % 5) * 1.15;
    const yOffset = -1.5 + (i % 13) * 1.35;
    m.position.set(Math.cos(angle) * radius, yOffset, Math.sin(angle) * radius);
    starsGroup.add(m);
    stars.push({ mesh: m, angle, radius, yOffset, phase: i * 0.73 });
  }

  // 游戏状态
  const stacked = [];
  const debris = [];
  const flashRings = [];
  let moving = null;
  let floorCount = 0;
  let score = 0;
  let combo = 0;
  let maxCombo = 0;
  let gameOver = false;
  let lastEvent = '';
  let lastEventTone = 'normal';
  let currentSpecial = null;
  let activeWind = 0;

  // 相机状态
  let baseAzimuth = Math.PI * 0.25;
  let orbitAngle = 0;
  let orbitVelocity = 0;
  let cameraTargetY = 0.8;
  let desiredTargetY = 0.8;
  let shakeTime = 0;
  let shakeIntensity = 0;

  function slabColorsForFloor(index, special) {
    const theme = getTheme();
    if (special) {
      return {
        body: special.color,
        window: special.windowColor,
        cap: '#ffffff',
      };
    }
    const pal = theme.palette;
    const c1 = pal[index % pal.length];
    const c2 = pal[(index + 1) % pal.length];
    const body = mixHex(c1, c2, (index % 3) * 0.22).getStyle();
    const cap = mixHex(body, '#ffffff', 0.28).getStyle();
    return {
      body,
      window: theme.windowColor,
      cap,
    };
  }

  function createSlabVisual(w, h, d, colors) {
    const g = new Group();
    const bodyMat = new MeshStandardMaterial({
      name: 'SlabBodyMat',
      color: colors.body,
      roughness: 0.36,
      metalness: 0.14,
    });
    const winMat = new MeshStandardMaterial({
      name: 'SlabWinMat',
      color: colors.window,
      emissive: colors.window,
      emissiveIntensity: 0.78,
      roughness: 0.22,
      metalness: 0.08,
    });
    const capMat = new MeshStandardMaterial({
      name: 'SlabCapMat',
      color: colors.cap,
      roughness: 0.28,
      metalness: 0.16,
    });

    const body = new Mesh(unitBoxGeo, bodyMat);
    body.scale.set(w, h, d);
    g.add(body);

    const win = new Mesh(unitBoxGeo, winMat);
    win.scale.set(w + 0.036, h * 0.26, d + 0.036);
    win.position.y = 0.02;
    g.add(win);

    const cap = new Mesh(unitBoxGeo, capMat);
    cap.scale.set(w + 0.014, h * 0.12, d + 0.014);
    cap.position.y = h * 0.44;
    g.add(cap);

    g.userData.mats = { bodyMat, winMat, capMat };
    return g;
  }

  function spawnPerfectRing(x, y, z, w, d, hexColor) {
    const ringGroup = new Group();
    ringGroup.position.set(x, y, z);
    const mat = new MeshBasicMaterial({
      name: 'PerfectRingMat',
      color: hexColor,
      transparent: true,
      opacity: 0.95,
    });
    const thickness = 0.085;
    const h = 0.09;
    const north = new Mesh(unitBoxGeo, mat);
    north.scale.set(w + thickness * 2, h, thickness);
    north.position.z = d / 2 + thickness / 2;
    const south = new Mesh(unitBoxGeo, mat);
    south.scale.set(w + thickness * 2, h, thickness);
    south.position.z = -d / 2 - thickness / 2;
    const east = new Mesh(unitBoxGeo, mat);
    east.scale.set(thickness, h, d);
    east.position.x = w / 2 + thickness / 2;
    const west = new Mesh(unitBoxGeo, mat);
    west.scale.set(thickness, h, d);
    west.position.x = -w / 2 - thickness / 2;
    ringGroup.add(north, south, east, west);
    fxGroup.add(ringGroup);
    flashRings.push({ group: ringGroup, mat, age: 0, duration: 0.52 });
  }

  function spawnDebris(x, y, z, w, d, colors, pushX, pushZ) {
    const g = createSlabVisual(w, SLAB_HEIGHT, d, colors);
    g.position.set(x, y, z);
    debrisGroup.add(g);
    debris.push({
      group: g,
      vx: pushX,
      vy: -0.6,
      vz: pushZ,
      rx: pushZ * 1.4 + (Math.random() - 0.5) * 1.2,
      rz: -pushX * 1.4 + (Math.random() - 0.5) * 1.2,
      age: 0,
    });
  }

  function resolveSpecialForFloor(nextFloorNum) {
    if (!detailFeaturesEnabled || nextFloorNum < 3) return null;
    for (const sp of specialFloors) {
      if (sp.interval > 0 && ((nextFloorNum - (sp.offset || 0)) % sp.interval === 0) && nextFloorNum >= (sp.offset || 0)) {
        return sp;
      }
    }
    return null;
  }

  function getTopSlab() {
    if (stacked.length > 0) return stacked[stacked.length - 1];
    return { x: 0, y: -SLAB_HEIGHT / 2, z: 0, w: BASE_SIZE, d: BASE_SIZE, index: -1 };
  }

  function spawnNextMoving() {
    if (moving) {
      stackGroup.remove(moving.group);
      disposeObjectMaterials(moving.group);
      moving = null;
    }
    const top = getTopSlab();
    const nextFloorNum = floorCount + 1;
    const axis = floorCount % 2 === 0 ? 'x' : 'z';
    currentSpecial = resolveSpecialForFloor(nextFloorNum);
    activeWind = currentSpecial && currentSpecial.type === 'wind'
      ? (Math.random() < 0.5 ? -1 : 1) * (currentSpecial.windStrength || 0.55)
      : (detailFeaturesEnabled && floorCount >= 8 && floorCount % 4 === 0 ? (floorCount % 8 === 0 ? 0.32 : -0.32) : 0);

    const colors = slabColorsForFloor(floorCount, currentSpecial);
    const y = top.y + SLAB_HEIGHT;
    const baseSpeed = Math.min(4.2, 2.05 + floorCount * 0.085);
    const speed = baseSpeed * (currentSpecial ? (currentSpecial.speedScale || 1) : 1);

    // 前两层摇摆幅略小于底座宽，确保首次轻触必有落稳/裁切/完美连击的正向爽感；第 3 层起放开全幅挑战
    const topAxisSize = axis === 'x' ? top.w : top.d;
    const swingLimit = floorCount === 0
      ? 2.02
      : floorCount === 1
        ? Math.min(2.15, Math.max(1.55, topAxisSize * 0.84))
        : Math.min(SWING_RANGE, Math.max(2.25, topAxisSize + 0.65));

    const startOffset = floorCount === 0 ? -1.05 : (floorCount % 4 < 2 ? -swingLimit * 0.86 : swingLimit * 0.86);
    const dir = startOffset < 0 ? 1 : -1;
    const x = axis === 'x' ? startOffset : top.x;
    const z = axis === 'z' ? startOffset : top.z;

    const group = createSlabVisual(top.w, SLAB_HEIGHT, top.d, colors);
    group.position.set(x, y, z);
    stackGroup.add(group);

    moving = {
      group,
      axis,
      x,
      y,
      z,
      w: top.w,
      d: top.d,
      dir,
      speed,
      swingLimit,
      colors,
      special: currentSpecial,
      index: floorCount,
    };

    desiredTargetY = Math.max(0.8, y + 0.25);
  }

  function clearDynamicGroups() {
    while (stacked.length) {
      const item = stacked.pop();
      stackGroup.remove(item.group);
      disposeObjectMaterials(item.group);
    }
    if (moving) {
      stackGroup.remove(moving.group);
      disposeObjectMaterials(moving.group);
      moving = null;
    }
    while (debris.length) {
      const item = debris.pop();
      debrisGroup.remove(item.group);
      disposeObjectMaterials(item.group);
    }
    while (flashRings.length) {
      const item = flashRings.pop();
      fxGroup.remove(item.group);
      item.mat.dispose();
    }
  }

  function applyThemeVisuals(immediateSky = false) {
    const theme = getTheme();
    ambientLight.color.set(theme.ambientColor);
    keyLight.color.set(theme.keyLightColor);
    rimLight.color.set(theme.rimLightColor);
    cloudMat.color.set(theme.cloudColor);
    cloudMat.emissive.set(theme.cloudEmissive);
    baseBodyMat.color.set(theme.baseColor);
    baseTrimMat.color.set(theme.baseTrimColor);
    baseTrimMat.emissive.set(theme.baseTrimColor);
    basePlinthMat.color.set(mixHex(theme.baseColor, '#0d1326', 0.35));

    // 重绘已有楼层配色，切换主题立刻呈现整座微缩城换装效果
    for (const item of stacked) {
      const colors = slabColorsForFloor(item.index, item.special);
      item.colors = colors;
      const mats = item.group.userData.mats;
      if (mats) {
        mats.bodyMat.color.set(colors.body);
        mats.winMat.color.set(colors.window);
        mats.winMat.emissive.set(colors.window);
        mats.capMat.color.set(colors.cap);
      }
    }
    if (moving) {
      const colors = slabColorsForFloor(moving.index, moving.special);
      moving.colors = colors;
      const mats = moving.group.userData.mats;
      if (mats) {
        mats.bodyMat.color.set(colors.body);
        mats.winMat.color.set(colors.window);
        mats.winMat.emissive.set(colors.window);
        mats.capMat.color.set(colors.cap);
      }
    }

    updateTargetSkyColor();
    if (immediateSky) {
      skyColor.copy(targetSkyColor);
      fog.color.copy(targetSkyColor);
    }
  }

  function updateTargetSkyColor() {
    const theme = getTheme();
    const stages = theme.skyStages && theme.skyStages.length ? theme.skyStages : ['#1b2448', '#29235c'];
    const progress = Math.min(1, floorCount / 22);
    const scaled = progress * (stages.length - 1);
    const idx = Math.min(stages.length - 2, Math.floor(scaled));
    const frac = scaled - idx;
    mixHex(stages[idx], stages[Math.min(stages.length - 1, idx + 1)], frac, targetSkyColor);
  }

  function getRankTitle(floors = floorCount) {
    let label = titles[0]?.title || '云端筑梦师';
    for (const item of titles) {
      if (floors >= item.minFloor) label = item.title;
    }
    return label;
  }

  function resetRound() {
    clearDynamicGroups();
    floorCount = 0;
    score = 0;
    combo = 0;
    maxCombo = 0;
    gameOver = false;
    lastEvent = '';
    lastEventTone = 'normal';
    activeWind = 0;
    currentSpecial = null;
    desiredTargetY = 0.8;
    cameraTargetY = 0.8;
    spawnNextMoving();
    updateTargetSkyColor();
  }

  function drop() {
    if (gameOver) {
      resetRound();
      return { result: 'restart', floorCount, score, combo };
    }
    if (!moving) return { result: 'noop', floorCount, score, combo };

    const top = getTopSlab();
    const cur = moving;
    moving = null;

    const isX = cur.axis === 'x';
    const delta = isX ? (cur.x - top.x) : (cur.z - top.z);
    const curSize = isX ? cur.w : cur.d;
    const absDelta = Math.abs(delta);
    const theme = getTheme();

    // 1) 完美对齐判定
    if (absDelta <= PERFECT_TOLERANCE) {
      combo += 1;
      if (combo > maxCombo) maxCombo = combo;

      let nextW = cur.w;
      let nextD = cur.d;
      const widenExtra = (cur.special?.widenAmount || 0) + (combo >= 3 ? 0.14 : 0);
      if (widenExtra > 0) {
        nextW = Math.min(BASE_SIZE, nextW + widenExtra);
        nextD = Math.min(BASE_SIZE, nextD + widenExtra);
      }

      stackGroup.remove(cur.group);
      disposeObjectMaterials(cur.group);

      const placedGroup = createSlabVisual(nextW, SLAB_HEIGHT, nextD, cur.colors);
      placedGroup.position.set(top.x, cur.y, top.z);
      stackGroup.add(placedGroup);
      stacked.push({
        group: placedGroup,
        x: top.x,
        y: cur.y,
        z: top.z,
        w: nextW,
        d: nextD,
        index: cur.index,
        special: cur.special,
        colors: cur.colors,
      });

      const bonus = (cur.special?.bonusScore || 0) + combo * 25;
      score += 100 + bonus;
      floorCount += 1;

      spawnPerfectRing(top.x, cur.y, top.z, nextW, nextD, theme.accentGold || '#ffd55e');
      shakeTime = 0.14;
      shakeIntensity = 0.08;
      audio?.playSfx('perfect', 0.78);

      if (cur.special?.type === 'widen') {
        lastEvent = `金层扩宽！完美连击 ×${combo}`;
      } else if (combo >= 3) {
        lastEvent = `完美落位 ×${combo} · 塔身微扩宽`;
      } else {
        lastEvent = `完美落位！+${100 + bonus}`;
      }
      lastEventTone = 'perfect';
    } else {
      // 2) 重叠裁剪判定
      const overlap = curSize - absDelta;
      if (overlap <= MIN_OVERLAP) {
        // 完全错失：整块坠落
        stackGroup.remove(cur.group);
        disposeObjectMaterials(cur.group);
        const pushSign = delta >= 0 ? 1 : -1;
        spawnDebris(
          cur.x, cur.y, cur.z,
          cur.w, cur.d, cur.colors,
          isX ? pushSign * 2.1 : 0.3,
          isX ? 0.3 : pushSign * 2.1,
        );
        gameOver = true;
        combo = 0;
        activeWind = 0;
        shakeTime = 0.28;
        shakeIntensity = 0.18;
        audio?.playSfx('fail', 0.8);
        lastEvent = `重心失衡 · 竣工 ${floorCount} 层`;
        lastEventTone = 'fail';
        cloud?.record?.(floorCount, score, activeThemeId);
        return { result: 'fail', floorCount, score, combo, title: getRankTitle(floorCount) };
      }

      combo = 0;
      const newCenter = (isX ? top.x : top.z) + delta / 2;
      const placedX = isX ? newCenter : top.x;
      const placedZ = isX ? top.z : newCenter;
      const placedW = isX ? overlap : cur.w;
      const placedD = isX ? cur.d : overlap;

      // 特殊金层即便略有偏离，只要落稳也能小幅扩宽一点
      const bonusWiden = cur.special?.type === 'widen' ? 0.16 : 0;
      const finalW = Math.min(BASE_SIZE, placedW + (isX ? bonusWiden : 0));
      const finalD = Math.min(BASE_SIZE, placedD + (isX ? 0 : bonusWiden));

      stackGroup.remove(cur.group);
      disposeObjectMaterials(cur.group);

      const placedGroup = createSlabVisual(finalW, SLAB_HEIGHT, finalD, cur.colors);
      placedGroup.position.set(placedX, cur.y, placedZ);
      stackGroup.add(placedGroup);
      stacked.push({
        group: placedGroup,
        x: placedX,
        y: cur.y,
        z: placedZ,
        w: finalW,
        d: finalD,
        index: cur.index,
        special: cur.special,
        colors: cur.colors,
      });

      // 真实 3D 切落碎片
      const trimSize = absDelta;
      const sign = delta >= 0 ? 1 : -1;
      const debrisCenter = (isX ? placedX : placedZ) + sign * (overlap / 2 + trimSize / 2);
      const debrisX = isX ? debrisCenter : cur.x;
      const debrisZ = isX ? cur.z : debrisCenter;
      const debrisW = isX ? trimSize : cur.w;
      const debrisD = isX ? cur.d : trimSize;
      spawnDebris(
        debrisX, cur.y, debrisZ,
        debrisW, debrisD, cur.colors,
        isX ? sign * 1.9 : 0,
        isX ? 0 : sign * 1.9,
      );

      const gain = 50 + (cur.special?.bonusScore || 0);
      score += gain;
      floorCount += 1;
      shakeTime = 0.09;
      shakeIntensity = 0.05;
      audio?.playSfx('trim', 0.72);
      audio?.playSfx('drop', 0.44);
      lastEvent = cur.special ? `${cur.special.name}落稳 +${gain}` : `稳稳叠上第 ${floorCount} 层`;
      lastEventTone = 'normal';
    }

    // 限制太旧的不可见底层网格数量，防止超高层长局内存增长
    if (stacked.length > MAX_VISIBLE_STACK) {
      const oldest = stacked.shift();
      stackGroup.remove(oldest.group);
      disposeObjectMaterials(oldest.group);
    }

    cloud?.record?.(floorCount, score, activeThemeId);
    updateTargetSkyColor();
    spawnNextMoving();
    return { result: lastEventTone === 'perfect' ? 'perfect' : 'placed', floorCount, score, combo };
  }

  function update(time, dt) {
    // 1) 移动顶层滑块
    if (moving && !gameOver) {
      const limit = moving.swingLimit || SWING_RANGE;
      const windPush = activeWind ? Math.sin(time * 2.4) * activeWind : 0;
      const deltaMove = (moving.dir * moving.speed + windPush) * dt;
      if (moving.axis === 'x') {
        moving.x += deltaMove;
        if (moving.x >= limit) {
          moving.x = limit;
          moving.dir = -1;
        } else if (moving.x <= -limit) {
          moving.x = -limit;
          moving.dir = 1;
        }
      } else {
        moving.z += deltaMove;
        if (moving.z >= limit) {
          moving.z = limit;
          moving.dir = -1;
        } else if (moving.z <= -limit) {
          moving.z = -limit;
          moving.dir = 1;
        }
      }
      moving.group.position.set(moving.x, moving.y, moving.z);
    }

    // 2) 坠落碎片重力与旋转物理
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.age += dt;
      d.vy -= 17.5 * dt;
      d.group.position.x += d.vx * dt;
      d.group.position.y += d.vy * dt;
      d.group.position.z += d.vz * dt;
      d.group.rotation.x += d.rx * dt;
      d.group.rotation.z += d.rz * dt;
      if (d.age > 2.4 || d.group.position.y < cameraTargetY - 16) {
        debrisGroup.remove(d.group);
        disposeObjectMaterials(d.group);
        debris.splice(i, 1);
      }
    }

    // 3) 完美落位光环扩散淡出
    for (let i = flashRings.length - 1; i >= 0; i--) {
      const r = flashRings[i];
      r.age += dt;
      const t = Math.min(1, r.age / r.duration);
      const scale = 1 + t * 0.45;
      r.group.scale.set(scale, 1 + t * 0.6, scale);
      r.mat.opacity = (1 - t) * 0.92;
      if (r.age >= r.duration) {
        fxGroup.remove(r.group);
        r.mat.dispose();
        flashRings.splice(i, 1);
      }
    }

    // 4) 天空渐变平滑过渡
    skyColor.lerp(targetSkyColor, Math.min(1, dt * 2.4));
    fog.color.copy(skyColor);

    // 5) 风格化云层环绕飘动
    for (const c of clouds) {
      const a = c.angle + time * c.speed;
      const bob = Math.sin(time * 0.75 + c.phase) * 0.18;
      // 云层随塔高缓慢陪跑，保持云端氛围不断层
      const yBase = c.y + Math.max(0, cameraTargetY - 4) * 0.42;
      c.group.position.set(Math.cos(a) * c.r, yBase + bob, Math.sin(a) * c.r);
      c.group.rotation.y = -a;
    }

    // 6) 高空星光闪烁
    const starAlpha = Math.min(0.95, 0.35 + floorCount * 0.045);
    starMat.opacity = starAlpha;
    for (const s of stars) {
      const a = s.angle + time * 0.025;
      const pulse = 0.72 + Math.sin(time * 2.2 + s.phase) * 0.35;
      s.mesh.position.set(Math.cos(a) * s.radius, cameraTargetY + s.yOffset - 2.5, Math.sin(a) * s.radius);
      s.mesh.scale.setScalar(pulse);
    }

    // 7) 相机目标高度与惯性旋转平滑
    cameraTargetY += (desiredTargetY - cameraTargetY) * Math.min(1, dt * 6.5);
    if (!detailFeaturesEnabled) {
      // Feed 模式优雅回正到经典等轴视角
      orbitAngle += (0 - orbitAngle) * Math.min(1, dt * 5.0);
      orbitVelocity = 0;
    } else if (Math.abs(orbitVelocity) > 0.0005) {
      orbitAngle += orbitVelocity * dt;
      orbitVelocity *= Math.pow(0.08, dt);
    }

    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
    }
  }

  function updateCamera(camera, aspect) {
    const safeAspect = Math.min(0.75, Math.max(0.42, aspect || 0.5));
    const fovRad = (camera.fov * Math.PI) / 180;
    const halfTan = Math.tan(fovRad / 2);
    // 保证移动滑块与塔身在竖屏窄比例下完整居中，左右留足安全区呼吸感
    const distance = 3.75 / (halfTan * safeAspect);
    const elevation = 0.43; // ~24.6° 俯视微缩城角度
    const horiz = distance * Math.cos(elevation);
    const vert = distance * Math.sin(elevation);
    const angle = baseAzimuth + orbitAngle;

    let sx = 0;
    let sy = 0;
    if (shakeTime > 0) {
      const amp = shakeIntensity * (shakeTime / 0.25);
      sx = (Math.random() - 0.5) * amp;
      sy = (Math.random() - 0.5) * amp;
    }

    camera.position.set(
      Math.cos(angle) * horiz + sx,
      cameraTargetY + vert + sy,
      Math.sin(angle) * horiz,
    );
    camera.lookAt(0, cameraTargetY - 0.55, 0);
  }

  function setThemeCatalog(data) {
    if (Array.isArray(data?.themes) && data.themes.length) {
      themes = data.themes;
      if (!themes.some((t) => t.id === activeThemeId)) {
        activeThemeId = themes[0].id;
      }
    }
    if (Array.isArray(data?.specialFloors) && data.specialFloors.length) {
      specialFloors = data.specialFloors;
    }
    if (Array.isArray(data?.titles) && data.titles.length) {
      titles = data.titles;
    }
    applyThemeVisuals(false);
  }

  function setTheme(themeId) {
    if (!themes.some((t) => t.id === themeId)) return false;
    activeThemeId = themeId;
    applyThemeVisuals(false);
    cloud?.record?.(floorCount, score, activeThemeId);
    return true;
  }

  function setDetailMode(enabled) {
    detailFeaturesEnabled = Boolean(enabled);
    if (!detailFeaturesEnabled) {
      activeWind = 0;
    }
  }

  function addOrbitDelta(deltaRadians, velocityHint = 0) {
    orbitAngle += deltaRadians;
    orbitVelocity = velocityHint;
  }

  function dispose() {
    clearDynamicGroups();
    root.remove(ambientLight, keyLight, rimLight, cloudsGroup, starsGroup, baseGroup, stackGroup, debrisGroup, fxGroup);
    scene.remove(root);
    unitBoxGeo.dispose();
    plinthCylGeo.dispose();
    cloudGeo.dispose();
    starGeo.dispose();
    baseBodyMat.dispose();
    baseTrimMat.dispose();
    basePlinthMat.dispose();
    cloudMat.dispose();
    starMat.dispose();
  }

  // 初始化第一局
  applyThemeVisuals(true);
  resetRound();

  return {
    root,
    drop,
    resetRound,
    update,
    updateCamera,
    setThemeCatalog,
    setTheme,
    setDetailMode,
    addOrbitDelta,
    getTheme,
    getThemes: () => themes,
    getRankTitle,
    dispose,
    get floorCount() { return floorCount; },
    get score() { return score; },
    get combo() { return combo; },
    get maxCombo() { return maxCombo; },
    get gameOver() { return gameOver; },
    get lastEvent() { return lastEvent; },
    get lastEventTone() { return lastEventTone; },
    get currentSpecial() { return currentSpecial; },
    get activeWind() { return activeWind; },
    get cameraTargetY() { return cameraTargetY; },
    get orbitAngle() { return orbitAngle; },
    get activeThemeId() { return activeThemeId; },
    get bestFloor() { return Math.max(floorCount, cloud?.bestFloor || 0); },
    get bestScore() { return Math.max(score, cloud?.bestScore || 0); },
  };
}
