import * as T from 'three';
import { chooseActionSlot } from '../action-slots';
import { GARDEN_STAGE_LABELS, gardenStageAt } from '../garden';
import { DEFAULT_MAT, MAT_SEAT_OFFSETS, matSeats } from '../mat';
import {
  DEFAULT_ATTENDANCE,
  attendanceExitSlot,
  attendanceLineSlots,
  formatVietnamTime,
  getAttendanceMachines,
} from '../attendance';

// The original renderer is kept as a JavaScript module during the gradual TypeScript migration.
// Its public boundary is typed by OfficeWorld.ts; networking and permissions live outside it.
export function createScene(options) {
  const $ = (id) => document.getElementById(id);
  const toast = options.toast;
  let me = { id: 'guest', name: 'Khách' },
    peers = [],
    tags = {},
    names = {},
    seat = null,
    entered = false,
    admin = false;
  const chatBubbles = new Map();
  let destroyed = false,
    frame = 0,
    published = null,
    serverVersion = 0,
    editBaseVersion = 0,
    suppressChanges = false;
  const undoStack = [],
    redoStack = [];
  const abort = new AbortController();
  const listen = (target, type, handler, settings = {}) =>
    target.addEventListener(type, handler, { ...settings, signal: abort.signal });
  function disposeObject(root, disposeMaps = false) {
    root.traverse((node) => {
      node.geometry?.dispose();
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (!material) continue;
        if (disposeMaps) material.map?.dispose();
        material.dispose();
      }
    });
  }
  function canEdit() {
    return entered && admin && editing;
  }
  function getLayout() {
    return {
      version: editing ? editBaseVersion : serverVersion,
      schemaVersion: 6,
      room: [RW, RD],
      items: structuredClone(LY),
    };
  }
  function remember() {
    if (!canEdit()) return;
    const value = getLayout();
    if (JSON.stringify(undoStack.at(-1)) !== JSON.stringify(value)) undoStack.push(value);
    if (undoStack.length > 60) undoStack.shift();
    redoStack.length = 0;
  }
  function applyDirect(layout) {
    suppressChanges = true;
    try {
      LY = structuredClone(layout.items);
      if ((layout.schemaVersion || 1) < 2) {
        if (!LY.some((item) => item.t === 'water'))
          LY.push({ id: 'default-water', t: 'water', x: 6, z: 0, r: 0 });
        if (!LY.some((item) => item.t === 'garden'))
          LY.push({ id: 'default-garden', t: 'garden', x: -3.7, z: 5.55, r: 0 });
      }
      if ((layout.schemaVersion || 1) < 3) {
        if (!LY.some((item) => item.t === 'spot' && item.k === 'smoke'))
          LY.push({ id: 'default-smoke-spot', t: 'spot', k: 'smoke', x: -1.2, z: 5.7, r: 0 });
        if (!LY.some((item) => item.t === 'spot' && item.k === 'call'))
          LY.push({ id: 'default-call-spot', t: 'spot', k: 'call', x: 5.6, z: 5.5, r: 3 });
      }
      if ((layout.schemaVersion || 1) < 4 && !LY.some((item) => item.t === 'mat'))
        LY.push({ ...DEFAULT_MAT });
      if ((layout.schemaVersion || 1) < 5 && !LY.some((item) => item.t === 'attendance'))
        LY.push({ ...DEFAULT_ATTENDANCE });
      setRoom(...layout.room);
      sel = null;
      build();
      unstick();
      $('rInfo').textContent = RW + ' × ' + RD + ' m';
    } finally {
      suppressChanges = false;
    }
  }

  /* ---------- scene ---------- */
  const sc = new T.Scene();
  sc.background = new T.Color(0xdde4ee);
  const cam = new T.PerspectiveCamera(55, 1, 0.1, 100);
  const R = new T.WebGLRenderer({ canvas: $('c'), antialias: true });
  R.shadowMap.enabled = true;
  R.setPixelRatio(Math.min(devicePixelRatio, 2));
  sc.add(new T.HemisphereLight(0xffffff, 0x8899aa, 0.85));
  const sun = new T.DirectionalLight(0xffffff, 0.7);
  sun.position.set(8, 16, 10);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 14, bottom: -14 });
  sun.shadow.mapSize.set(1024, 1024);
  sc.add(sun);
  function box(w, h, d, c, x, y, z, p = sc, tr = 0) {
    const m = new T.Mesh(
      new T.BoxGeometry(w, h, d),
      new T.MeshStandardMaterial({ color: c, transparent: !!tr, opacity: tr || 1 }),
    );
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    p.add(m);
    return m;
  }
  function cyl(r, h, c, x, y, z, p = sc) {
    const m = new T.Mesh(
      new T.CylinderGeometry(r, r, h, 24),
      new T.MeshStandardMaterial({ color: c }),
    );
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    p.add(m);
    return m;
  }
  const OB0 = [],
    OB = [],
    SEATS = [],
    CH = [],
    INT = [],
    GARDEN_HITS = [],
    ATTENDANCE_HITS = [],
    IM = [],
    W = 0xf4f2ee,
    WOOD = 0xc9833f;
  let FL,
    RW = 14,
    RD = 14;
  const blk = (x, z, w, d) => OB.push([x - w / 2, x + w / 2, z - d / 2, z + d / 2]);
  {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#3d3f46';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#8d9098';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(32, 4);
    g.lineTo(60, 32);
    g.lineTo(32, 60);
    g.lineTo(4, 32);
    g.closePath();
    g.stroke();
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.repeat.set(10, 10);
    FL = new T.Mesh(new T.BoxGeometry(1, 0.2, 1), new T.MeshStandardMaterial({ map: t }));
    FL.receiveShadow = true;
    sc.add(FL);
  }
  sc.background = new T.Color(0x2a2d3a);
  const WLG = new T.Group();
  sc.add(WLG);
  function setRoom(w, d) {
    RW = w;
    RD = d;
    const cx = -7 + w / 2,
      cz = -7 + d / 2,
      m = Math.max(w, d) * 1.1;
    FL.scale.set(w, 1, d);
    FL.position.set(cx, -0.1, cz);
    FL.material.map.repeat.set(w * 0.7, d * 0.7);
    while (WLG.children.length) {
      const child = WLG.children[0];
      WLG.remove(child);
      disposeObject(child);
    }
    const b = (x, y, z, p, q, r) => box(x, y, z, W, p, q, r, WLG);
    b(w + 0.3, 3.5, 0.3, cx, 1.75, -7.15);
    b(0.3, 3.5, d + 0.3, -7.15, 1.75, cz);
    b(w + 0.3, 0.35, 0.3, cx, 0.17, -7 + d + 0.15);
    b(0.3, 0.35, d + 0.3, -7 + w + 0.15, 0.17, cz);
    Object.assign(sun.shadow.camera, { left: -m, right: m, top: m, bottom: -m });
    sun.shadow.camera.updateProjectionMatrix();
    sun.position.set(cx + 8, 16, cz + 10);
    sun.target.position.set(cx, 0, cz);
    sun.target.updateMatrixWorld();
  }

  /* ---------- community garden ---------- */
  let gardenState = { plantedAt: null, plantedBy: null },
    gardenStage = -2,
    gardenViews = [];
  function setGardenLabel(view, text) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 112;
    const context = canvas.getContext('2d');
    context.fillStyle = '#142236dd';
    context.beginPath();
    context.roundRect(4, 4, 504, 104, 18);
    context.fill();
    context.fillStyle = '#ffffff';
    context.font = 'bold 32px system-ui,sans-serif';
    context.textAlign = 'center';
    context.fillText(text, 256, 68, 480);
    const material = view.label.material;
    material.map?.dispose();
    material.map = new T.CanvasTexture(canvas);
    material.needsUpdate = true;
  }
  function renderGarden(view, stage) {
    while (view.tree.children.length) {
      const child = view.tree.children[0];
      view.tree.remove(child);
      disposeObject(child);
    }
    if (stage >= 0) {
      const stem = (height, color, x = 0, z = 0) =>
        cyl(0.07, height, color, x, 0.18 + height / 2, z, view.tree);
      const leaf = (x, y, z, size, color) => {
        const mesh = new T.Mesh(
          new T.SphereGeometry(size, 12, 10),
          new T.MeshStandardMaterial({ color }),
        );
        mesh.position.set(x, y, z);
        mesh.scale.set(1, 0.72, 0.82);
        mesh.castShadow = true;
        view.tree.add(mesh);
      };
      if (stage === 0) {
        const seed = new T.Mesh(
          new T.SphereGeometry(0.1, 10, 8),
          new T.MeshStandardMaterial({ color: 0xc99045 }),
        );
        seed.position.set(0, 0.25, 0);
        view.tree.add(seed);
      } else if (stage === 1) {
        stem(0.48, 0x4d8b43);
        leaf(-0.16, 0.55, 0, 0.18, 0x57a85b);
        leaf(0.16, 0.66, 0, 0.2, 0x67b75c);
      } else {
        const dying = stage >= 3;
        const trunkColor = dying ? 0x795334 : 0x805133;
        stem(dying ? 1.35 : 1.65, trunkColor);
        const left = stem(0.9, trunkColor, -0.3, 0);
        const right = stem(0.8, trunkColor, 0.3, 0);
        left.rotation.z = -0.65;
        right.rotation.z = 0.65;
        if (stage < 4) {
          const color = dying ? 0xb18a43 : 0x3f9b5a;
          leaf(0, 1.8, 0, 0.46, color);
          if (!dying) {
            leaf(-0.34, 1.55, 0.02, 0.38, 0x4ba95c);
            leaf(0.34, 1.55, -0.02, 0.38, 0x368b4d);
          }
        }
      }
    }
    const label =
      stage === -1
        ? 'Khu vườn · Gieo hạt'
        : `${GARDEN_STAGE_LABELS[stage]}${gardenState.plantedBy ? ` · ${gardenState.plantedBy}` : ''}`;
    setGardenLabel(view, label);
  }
  function createGardenView(parent) {
    const view = { group: new T.Group(), tree: new T.Group(), label: null, soil: null };
    const soil = box(1.5, 0.12, 1.1, 0x795334, 0, 0.08, 0, view.group);
    box(1.6, 0.18, 0.08, 0xb77b45, 0, 0.12, -0.55, view.group);
    box(1.6, 0.18, 0.08, 0xb77b45, 0, 0.12, 0.55, view.group);
    box(0.08, 0.18, 1.1, 0xb77b45, -0.76, 0.12, 0, view.group);
    box(0.08, 0.18, 1.1, 0xb77b45, 0.76, 0.12, 0, view.group);
    view.soil = soil;
    view.tree.position.y = 0;
    view.group.add(view.tree);
    view.label = new T.Sprite(new T.SpriteMaterial({ depthTest: false }));
    view.label.position.set(0, 2.9, 0);
    view.label.scale.set(2.8, 0.7, 1);
    view.label.renderOrder = 10;
    view.group.add(view.label);
    parent.add(view.group);
    gardenViews.push(view);
    renderGarden(view, gardenStageAt(gardenState.plantedAt));
    return view;
  }
  function updateGarden() {
    if (!gardenViews.length) return;
    const next = gardenStageAt(gardenState.plantedAt);
    if (next !== gardenStage) {
      gardenStage = next;
      gardenViews.forEach((view) => renderGarden(view, next));
    }
  }
  setRoom(14, 14);

  const TPC = {};
  function tp(w, h, x, y, z, ry, bg, L) {
    const k = JSON.stringify([w, h, bg, L]);
    if (!TPC[k]) {
      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = Math.round((512 * h) / w);
      const g = cv.getContext('2d');
      if (bg) {
        g.fillStyle = bg;
        g.fillRect(0, 0, 512, cv.height);
      }
      g.textAlign = 'center';
      L.forEach((l) => {
        g.fillStyle = l[2];
        g.font = 'bold ' + l[1] + 'px system-ui,sans-serif';
        g.fillText(l[0], 256, l[3], 490);
      });
      TPC[k] = new T.CanvasTexture(cv);
    }
    const m = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map: TPC[k], transparent: true }),
    );
    m.position.set(x, y, z);
    m.rotation.y = ry;
    return m;
  }
  const H = Math.PI / 2;
  function plant(x, z, s = 1) {
    cyl(0.28 * s, 0.5 * s, 0xf2f2f2, x, 0.25 * s, z);
    const g = new T.Mesh(
      new T.SphereGeometry(0.55 * s, 12, 10),
      new T.MeshStandardMaterial({ color: 0x3f9b5a }),
    );
    g.position.set(x, 0.95 * s, z);
    g.scale.y = 1.3;
    g.castShadow = true;
    sc.add(g);
  }
  let fg = new T.Group(),
    LY = [],
    sel = null,
    editing = false,
    saved = '[]',
    drag = null,
    savedRoom = [14, 14];
  let act = null,
    actEnd = 0,
    PATH = [],
    pend = null;
  let attendance = null,
    darts = null,
    localSessionId = '',
    attendanceClockText = '',
    lastDartBubbleAt = 0;
  const partyLights = [];
  sc.add(fg);
  const SZ = {
    desk: (l) => [l, 1.4],
    partyBackdrop: () => [6.2, 1.1],
    table: (l) => [l, 1.4],
    cabinet: () => [2.8, 0.8],
    attendance: () => [0.7, 0.5],
    shelf: () => [2.2, 0.6],
    fan: () => [0.7, 0.7],
    water: () => [0.9, 0.8],
    mat: () => [3.8, 3.2],
    garden: () => [1.6, 1.2],
    sofa: () => [2.4, 0.9],
    altar: () => [1.2, 0.8],
    wall: (l) => [l, 0.2],
    glass: (l) => [l, 0.1],
    pillar: () => [0.7, 0.7],
  };
  const LB = {
    desk: 'Bàn làm việc',
    chair: 'Ghế',
    table: 'Bàn họp',
    plant: 'Cây',
    garden: 'Vườn ươm',
    water: 'Bình nước',
    attendance: 'Máy chấm công',
    mat: 'Chiếu nhậu',
    cabinet: 'Tủ',
    shelf: 'Kệ',
    fan: 'Quạt',
    sofa: 'Sofa',
    altar: 'Bàn thờ Ông Địa',
    wall: 'Tường / vách',
    glass: 'Vách kính',
    door: 'Cửa đi',
    logo: 'Logo AIBAT',
    poster: 'Poster',
    wcsign: 'Biển WC',
    win: 'Cửa sổ',
    ac: 'Máy lạnh',
    dart: 'Bia phi tiêu',
    partyBackdrop: '✨ Backdrop Year End Party',
    pillar: 'Cột',
    potty: 'Cái bô',
  };
  const bxg = (g) => (w, h, d, c, x, y, z) => box(w, h, d, c, x, y, z, g);
  const AL = {
      dance: '💃 Nhảy',
      pray: '🙏 Xin vía',
      poo: '🚽 Đi vệ sinh',
      smoke: '🚬 Hút thuốc',
      call: '📞 Gọi khách chốt đơn',
    },
    BUB = {
      pray: 'Xin vía 🙏',
      dance: '🎵 Nhảy nào 🎶',
      poo: '💩 …',
      drink: '💧 Uống nước',
      smoke: '🚬 Hút thuốc',
      call: '📞 Đang gọi khách chốt đơn',
      cheers: '🍻 Cụng ly!',
      fight: '🥊 Đánh vui!',
      attend: '🪪 Đang chấm công',
      darts: '🎯 Ném phi tiêu!',
    };
  const B = {
    desk: (g, it) => {
      const l = it.l || 3,
        b = bxg(g);
      b(l, 0.06, 1.4, WOOD, 0, 0.75, 0);
      [-1, 1].forEach((a) =>
        [-1, 1].forEach((c) => b(0.05, 0.75, 0.05, 0xeeeeee, a * (l / 2 - 0.05), 0.37, c * 0.65)),
      );
      b(0.45, 0.5, 0.25, 0x222, l / 2 - 0.5, 0.25, -0.3);
      for (let x = -l / 2 + 0.9; x < l / 2 - 0.5; x += 1.5) {
        b(0.7, 0.45, 0.05, 0x1a1a1a, x, 1.05, -0.4);
        b(0.1, 0.3, 0.1, 0x333, x, 0.9, -0.4);
        b(0.5, 0.02, 0.3, 0x111, x, 0.79, -0.05);
      }
      b(0.5, 0.45, 0.3, 0x1f5fd0, -l / 2 + 0.4, 1, -0.4);
    },
    chair: (g) => {
      box(0.9, 1.3, 0.9, 0xffffff, 0, 0.65, 0, g).visible = false;
      box(0.55, 0.1, 0.55, 0x222, 0, 0.45, 0, g);
      box(0.5, 0.6, 0.08, 0x222, 0, 0.85, -0.28, g);
      cyl(0.04, 0.45, 0x333, 0, 0.22, 0, g);
      cyl(0.28, 0.04, 0x222, 0, 0.03, 0, g);
    },
    table: (g, it) => {
      const l = it.l || 4,
        b = bxg(g);
      b(l, 0.07, 1.4, WOOD, 0, 0.78, 0);
      [-1, 1].forEach((a) =>
        [-1, 1].forEach((c) => b(0.06, 0.78, 0.06, 0x222, a * (l / 2 - 0.1), 0.39, c * 0.6)),
      );
      if (l >= 4) {
        [-1, 1].forEach((a) => {
          b(0.7, 0.35, 0.55, 0xf5f5f5, a * l * 0.25, 0.98, 0);
          b(0.4, 0.02, 0.3, 0x333, a * l * 0.12, 0.83, 0.3);
          b(0.3, 0.45, 0.25, 0x1f5fd0, a * l * 0.4, 1.02, 0);
        });
      }
    },
    plant: (g) => {
      cyl(0.28, 0.5, 0xf2f2f2, 0, 0.25, 0, g);
      const s = new T.Mesh(
        new T.SphereGeometry(0.55, 12, 10),
        new T.MeshStandardMaterial({ color: 0x3f9b5a }),
      );
      s.position.y = 0.95;
      s.scale.y = 1.3;
      s.castShadow = true;
      g.add(s);
    },
    garden: (g) => {
      createGardenView(g);
    },
    water: (g) => {
      const b = bxg(g);
      b(0.62, 1.25, 0.52, 0xe8eef3, 0, 0.625, 0);
      b(0.52, 0.42, 0.42, 0x50b7e8, 0, 1.43, 0);
      b(0.13, 0.1, 0.05, 0x354354, 0, 1.28, 0.32);
      b(0.2, 0.08, 0.1, 0x34495e, 0, 0.15, 0.31);
    },
    attendance: (g) => {
      const b = bxg(g);
      b(0.6, 1.35, 0.25, 0x2c374a, 0, 0.675, 0);
      b(0.49, 0.36, 0.03, 0x152033, 0, 1.02, 0.145);
      b(0.33, 0.075, 0.04, 0x51d28a, 0, 1.05, 0.17);
      b(0.12, 0.11, 0.05, 0xf4c542, 0, 0.68, 0.17);
      b(0.44, 0.08, 0.34, 0x283447, 0, 0.08, 0);
      const clock = tp(0.41, 0.13, 0, 1.03, 0.166, 0, '#0c1725', [['--:--:--', 46, '#65efaa', 58]]);
      clock.name = 'attendance-clock';
      g.add(clock);
      g.add(tp(0.45, 0.14, 0, 1.34, 0.166, 0, '#eaf1f6', [['CHẤM CÔNG', 25, '#203148', 48]]));
    },
    mat: (g) => {
      const b = bxg(g);
      b(3.8, 0.08, 3.2, 0x28754a, 0, 0.06, 0);
      for (let x = -1.65; x <= 1.65; x += 0.3) b(0.025, 0.012, 3.12, 0xb6a36a, x, 0.108, 0);
      [-1.53, 1.53].forEach((z) => b(3.72, 0.035, 0.08, 0xb58b4e, 0, 0.11, z));

      MAT_SEAT_OFFSETS.forEach(([x, z], index) => {
        const cushion = box(
          0.72,
          0.14,
          0.62,
          [0xc94f40, 0x315b9a, 0xe0a33a][index % 3],
          x,
          0.09,
          z,
          g,
        );
        cushion.rotation.y = index % 2 ? 0.12 : -0.12;
      });

      const plate = (x, z, radius, color) => {
        cyl(radius, 0.055, 0xe9e1cf, x, 0.15, z, g);
        cyl(radius * 0.78, 0.035, color, x, 0.19, z, g);
      };
      plate(0, 0, 0.67, 0x713b2d);
      plate(-1.15, -0.55, 0.38, 0xd6a344);
      plate(1.08, 0.55, 0.4, 0x65904c);
      plate(0.95, -0.85, 0.35, 0xc95736);
      plate(-1.05, 0.85, 0.35, 0xe1bd58);

      const snack = (x, z, color, scale = 1) => {
        const piece = new T.Mesh(
          new T.SphereGeometry(0.12 * scale, 10, 8),
          new T.MeshStandardMaterial({ color }),
        );
        piece.position.set(x, 0.26, z);
        piece.scale.set(1.25, 0.7, 0.8);
        piece.castShadow = true;
        g.add(piece);
      };
      for (let index = 0; index < 7; index++) {
        const angle = (index / 7) * Math.PI * 2;
        snack(Math.cos(angle) * 0.42, Math.sin(angle) * 0.42, 0xd88642, 0.9);
      }
      [
        [-1.15, -0.55],
        [-0.95, -0.55],
        [-1.05, -0.4],
        [1.08, 0.55],
        [1.23, 0.55],
        [0.98, 0.68],
      ].forEach(([x, z], index) => snack(x, z, index < 3 ? 0xb88742 : 0x55a455, 0.6));

      [-0.8, 0.8].forEach((x, index) => {
        cyl(0.12, 0.42, index ? 0x2f7547 : 0x28623e, x, 0.33, 0.65, g);
        cyl(0.08, 0.025, 0xd7b451, x, 0.55, 0.65, g);
      });
      [-0.2, 0.25].forEach((x) => {
        cyl(0.11, 0.2, 0xe6d9b6, x, 0.22, 1.05, g);
        cyl(0.075, 0.11, 0xc88b32, x, 0.37, 1.05, g);
      });

      const larueLabel = () =>
        tp(0.14, 0.095, 0, -0.04, 0.083, 0, '#f7f3df', [
          ['LARUE', 38, '#c1282d', 40],
          ['BEER', 18, '#176b45', 72],
        ]);
      const beerBottle = (x, z, rotation = 0) => {
        const bottle = new T.Group();
        bottle.position.set(x, 0.18, z);
        bottle.rotation.y = rotation;
        const body = new T.Mesh(
          new T.CylinderGeometry(0.07, 0.08, 0.38, 10),
          new T.MeshStandardMaterial({ color: 0x225d32, roughness: 0.3 }),
        );
        body.castShadow = true;
        bottle.add(body);
        const neck = new T.Mesh(
          new T.CylinderGeometry(0.035, 0.04, 0.16, 10),
          new T.MeshStandardMaterial({ color: 0x286c3a, roughness: 0.25 }),
        );
        neck.position.y = 0.27;
        bottle.add(neck);
        const cap = new T.Mesh(
          new T.CylinderGeometry(0.04, 0.04, 0.025, 10),
          new T.MeshStandardMaterial({ color: 0xd7b451, metalness: 0.45 }),
        );
        cap.position.y = 0.365;
        bottle.add(cap);
        bottle.add(larueLabel());
        g.add(bottle);
      };
      const beerCan = (x, z) => {
        const can = cyl(0.075, 0.28, 0x176b45, x, 0.2, z, g);
        const top = cyl(0.062, 0.008, 0xe9ecef, x, 0.344, z, g);
        top.castShadow = can.castShadow = true;
        const label = tp(0.14, 0.12, x, 0.2, z + 0.077, 0, '#f7f3df', [
          ['LARUE', 34, '#c1282d', 43],
          ['BEER', 16, '#176b45', 80],
        ]);
        g.add(label);
      };

      // Thùng bia Larue cạnh chiếu: khung gỗ và 12 chai xếp 3 × 4.
      b(1.05, 0.1, 0.82, 0x7c4828, -2.58, 0.08, 0);
      b(1.05, 0.38, 0.06, 0x93562e, -2.58, 0.26, -0.38);
      b(1.05, 0.38, 0.06, 0x93562e, -2.58, 0.26, 0.38);
      b(0.06, 0.38, 0.82, 0x93562e, -3.08, 0.26, 0);
      b(0.06, 0.38, 0.82, 0x93562e, -2.08, 0.26, 0);
      for (let row = 0; row < 3; row++)
        for (let column = 0; column < 4; column++)
          beerBottle(-2.91 + column * 0.22, -0.22 + row * 0.22);
      const crateLabel = tp(0.78, 0.18, -2.58, 0.28, -0.415, Math.PI, '#f7f3df', [
        ['LARUE', 65, '#c1282d', 75],
        ['BEER', 25, '#176b45', 130],
      ]);
      g.add(crateLabel);

      // Chai/lon bia quanh mép chiếu, tránh sáu đệm ngồi.
      [
        [-1.72, -1.1, 0.35],
        [-1.72, 1.1, -0.35],
        [1.72, -1.05, -0.28],
        [1.72, 1.08, 0.28],
      ].forEach(([x, z, rotation]) => beerBottle(x, z, rotation));
      [
        [-0.68, -1.42],
        [0.68, -1.42],
        [-0.68, 1.42],
        [0.68, 1.42],
      ].forEach(([x, z]) => beerCan(x, z));
    },
    cabinet: (g) => {
      const b = bxg(g);
      b(2.8, 0.9, 0.8, 0xb8763a, 0, 0.45, 0);
      b(0.35, 0.4, 0.3, 0x1f5fd0, 0.6, 1.1, 0);
      b(0.5, 0.02, 0.35, 0x333, -0.5, 0.92, 0);
    },
    shelf: (g) => {
      const b = bxg(g);
      b(2.2, 1.6, 0.6, 0xc88a4a, 0, 0.8, 0);
      for (let i = 0; i < 5; i++)
        b(
          0.4,
          0.3,
          0.3,
          [0xe8641b, 0xd32f2f, 0xf2b01e][i % 3],
          -0.8 + i * 0.4,
          0.5 + (i % 3) * 0.5,
          0.2,
        );
    },
    fan: (g) => {
      cyl(0.03, 1.2, 0x222, 0, 0.6, 0, g);
      cyl(0.35, 0.06, 0xd32f2f, 0, 1.35, 0, g).rotation.x = H;
      cyl(0.25, 0.04, 0x222, 0, 0.02, 0, g);
    },
    sofa: (g) => {
      const b = bxg(g);
      b(2.4, 0.45, 0.9, 0x8a6fb0, 0, 0.25, 0);
      b(2.4, 0.5, 0.25, 0x8a6fb0, 0, 0.7, -0.32);
    },
    potty: (g) => {
      cyl(0.25, 0.3, 0xf4f4f4, 0, 0.15, 0, g);
      cyl(0.3, 0.05, 0xe0e0e0, 0, 0.32, 0, g);
      cyl(0.17, 0.06, 0x777, 0, 0.355, 0, g);
    },
    spot: (g, it) => {
      if (!editing) return;
      cyl(
        0.5,
        0.04,
        {
          dance: 0xe91e63,
          pray: 0xf5b800,
          poo: 0x795548,
          smoke: 0x607d8b,
          call: 0x2f80ed,
        }[it.k] || 0x2196f3,
        0,
        0.03,
        0,
        g,
      );
      box(0.1, 0.04, 0.5, 0xffffff, 0, 0.07, 0.3, g);
      const m = tp(1.6, 0.35, 0, 0, 0, 0, '#222c', [[AL[it.k] || '?', 52, '#fff', 58]]),
        l = new T.Sprite(new T.SpriteMaterial({ map: m.material.map, depthTest: false }));
      l.scale.set(1.6, 0.35, 1);
      l.position.y = 0.9;
      g.add(l);
    },
    logo: (g) =>
      g.add(
        tp(2.6, 1.5, 0, 2.1, 0.03, 0, null, [
          ['AB', 130, '#1f8a3c', 125],
          ['AIBAT', 66, '#1b5e35', 200],
          ['Easy To Growth', 34, '#1f8a3c', 250],
        ]),
      ),
    poster: (g, it) =>
      g.add(
        it.k === 2
          ? tp(1.2, 1.6, 0, 2.1, 0.03, 0, '#fff7e8', [
              ['CỐ GẮNG', 62, '#d9531e', 120],
              ['HẾT MÌNH', 62, '#d9531e', 200],
              ['THÀNH CÔNG', 46, '#1f8a3c', 300],
              ['SẼ ĐẾN!', 56, '#1f8a3c', 380],
            ])
          : tp(1.2, 1.6, 0, 2.1, 0.03, 0, '#ffffff', [
              ['VIỆC HÔM NAY', 50, '#2e6b3a', 110],
              ['CHỚ ĐỂ', 64, '#2e6b3a', 200],
              ['NGÀY MAI', 60, '#e8641b', 300],
            ]),
      ),
    wcsign: (g) => g.add(tp(0.6, 0.7, 0, 1.6, 0.03, 0, '#ffffff', [['WC', 70, '#222', 150]])),
    win: (g, it) => {
      const l = it.l || 5,
        n = Math.max(1, Math.round(l / 1.7)),
        pw = l / n - 0.1,
        b = bxg(g);
      b(l + 0.2, 1.8, 0.06, 0x2b2f33, 0, 2.1, 0.03);
      for (let i = 0; i < n; i++) {
        const x = -l / 2 + ((i + 0.5) * l) / n,
          e = i === n - 1;
        b(pw, 1.6, 0.04, 0x6fae6a, x, 2.1, 0.07);
        b(pw, e ? 0.6 : 1, 0.05, 0xb4b8bf, x, e ? 2.6 : 2.4, 0.1);
      }
    },
    ac: (g) => bxg(g)(1.3, 0.4, 0.3, 0xf2f2f2, 0, 3.1, 0.15),
    dart: (g) => {
      cyl(0.4, 0.08, 0x222, 0, 2.4, 0.04, g).rotation.x = H;
      cyl(0.25, 0.1, 0xc62828, 0, 2.4, 0.06, g).rotation.x = H;
      [0.12, 0.2, 0.31].forEach((radius, index) => {
        const ring = new T.Mesh(
          new T.TorusGeometry(radius, 0.012, 6, 32),
          new T.MeshStandardMaterial({ color: index === 1 ? 0xf4f0e5 : 0xe6bd36 }),
        );
        ring.position.set(0, 2.4, 0.115);
        ring.rotation.x = H;
        g.add(ring);
      });
    },
    partyBackdrop: (g) => {
      const width = 5.8,
        height = 3.25,
        b = bxg(g);
      b(width + 0.18, height + 0.18, 0.1, 0xf4ead5, 0, 1.85, 0);
      b(width, height, 0.045, 0x10217e, 0, 1.85, 0.066);

      const key = 'party-backdrop-v1';
      if (!TPC[key]) {
        const canvas = document.createElement('canvas');
        canvas.width = 1024;
        canvas.height = 574;
        const context = canvas.getContext('2d');
        const gradient = context.createLinearGradient(0, 0, 1024, 574);
        gradient.addColorStop(0, '#09227f');
        gradient.addColorStop(0.52, '#1a208c');
        gradient.addColorStop(1, '#5e1eb5');
        context.fillStyle = gradient;
        context.fillRect(0, 0, canvas.width, canvas.height);
        const glow = context.createRadialGradient(512, 430, 20, 512, 430, 540);
        glow.addColorStop(0, 'rgba(250,121,34,.92)');
        glow.addColorStop(0.34, 'rgba(184,76,235,.46)');
        glow.addColorStop(1, 'rgba(10,24,111,0)');
        context.fillStyle = glow;
        context.fillRect(0, 0, canvas.width, canvas.height);
        for (let index = 0; index < 32; index++) {
          const x = ((index * 157 + 67) % 980) + 22;
          const y = ((index * 71 + 43) % 390) + 20;
          context.fillStyle = index % 4 === 0 ? '#ffd95a' : '#ffffff';
          context.beginPath();
          context.arc(x, y, 2 + (index % 3) * 2, 0, Math.PI * 2);
          context.fill();
        }
        context.textAlign = 'left';
        context.font = 'bold 42px system-ui,sans-serif';
        context.fillStyle = '#ffffff';
        context.fillText('▲ AIBAT', 72, 83);
        context.textAlign = 'center';
        context.font = 'bold 76px system-ui,sans-serif';
        context.fillStyle = '#ffffff';
        context.fillText('YEAR END', 512, 244);
        context.font = 'bold 112px system-ui,sans-serif';
        context.lineWidth = 10;
        context.strokeStyle = '#99500d';
        context.strokeText('PARTY', 512, 362);
        const gold = context.createLinearGradient(0, 285, 0, 385);
        gold.addColorStop(0, '#fff2a2');
        gold.addColorStop(0.48, '#ffc843');
        gold.addColorStop(1, '#df7f19');
        context.fillStyle = gold;
        context.fillText('PARTY', 512, 362);
        context.font = 'bold 76px system-ui,sans-serif';
        context.fillStyle = '#ffd451';
        context.fillText('🏆', 512, 142);
        TPC[key] = new T.CanvasTexture(canvas);
      }
      const banner = new T.Mesh(
        new T.PlaneGeometry(width - 0.12, height - 0.12),
        new T.MeshBasicMaterial({ map: TPC[key] }),
      );
      banner.position.set(0, 1.85, 0.092);
      g.add(banner);

      const balloon = (x, y, color, scale = 1) => {
        const mesh = new T.Mesh(
          new T.SphereGeometry(0.18 * scale, 14, 10),
          new T.MeshStandardMaterial({ color, metalness: 0.25, roughness: 0.27 }),
        );
        mesh.position.set(x, y, 0.18);
        mesh.scale.set(0.86, 1.18, 0.75);
        mesh.castShadow = true;
        g.add(mesh);
        const string = new T.Mesh(
          new T.CylinderGeometry(0.006, 0.006, 0.42 * scale, 5),
          new T.MeshBasicMaterial({ color: 0xf2dfbd }),
        );
        string.position.set(x, y - 0.29 * scale, 0.16);
        string.rotation.z = x < 0 ? 0.09 : -0.09;
        g.add(string);
      };
      [-2.55, -2.25, -1.98, 1.98, 2.25, 2.55].forEach((x, index) =>
        balloon(x, 2.1 + (index % 3) * 0.32, [0x1a51c8, 0xffffff, 0xd39c28][index % 3], 1.1),
      );
      [-2.42, 2.42].forEach((x) => {
        balloon(x, 0.68, 0x1b57c7, 0.8);
        balloon(x + (x < 0 ? 0.2 : -0.2), 0.97, 0xd19d2e, 0.7);
      });

      b(3.25, 0.28, 0.85, 0xb51d17, 0, 0.19, 0.63);
      b(2.9, 0.12, 0.75, 0xe13d1f, 0, 0.37, 0.58);
      b(3.65, 0.05, 0.98, 0xd62a1d, 0, 0.05, 0.67);
      b(1.05, 0.85, 0.55, 0xf7f7f2, 2.1, 0.43, 0.52);
      b(1.18, 0.07, 0.65, 0xffffff, 2.1, 0.89, 0.52);
      [-0.32, 0, 0.32].forEach((offset, index) => {
        b(
          0.2,
          0.24 + index * 0.06,
          0.22,
          [0x2b69db, 0xe4b52c, 0xc43036][index],
          2.1 + offset,
          1.06,
          0.5,
        );
        b(0.04, 0.28 + index * 0.06, 0.23, 0xffdf6e, 2.1 + offset, 1.09, 0.38);
      });
      [-2.57, 2.57, -1.55, 1.55, 0].forEach((x, index) => {
        const light = new T.Mesh(
          new T.SphereGeometry(0.05, 10, 8),
          new T.MeshStandardMaterial({
            color: 0xffd25c,
            emissive: 0xff9f1c,
            emissiveIntensity: 1.7,
          }),
        );
        light.position.set(x, 3.46, 0.18);
        light.userData.partyPhase = index * 0.8;
        partyLights.push(light);
        g.add(light);
      });
      for (let index = 0; index < 12; index++) {
        const sparkle = new T.Mesh(
          new T.SphereGeometry(0.026 + (index % 2) * 0.014, 6, 5),
          new T.MeshBasicMaterial({ color: index % 2 ? 0xffe16a : 0xffffff }),
        );
        sparkle.position.set(-2.1 + ((index * 1.27) % 4.25), 0.85 + ((index * 0.61) % 2.25), 0.16);
        sparkle.userData.partyPhase = index * 0.65;
        partyLights.push(sparkle);
        g.add(sparkle);
      }
    },
    pillar: (g) => bxg(g)(0.7, 3.5, 0.7, W, 0, 1.75, 0),
    wall: (g, it) => {
      const h = it.h || 3;
      box(it.l || 4, h, 0.2, W, 0, h / 2, 0, g);
    },
    glass: (g, it) => {
      const h = it.h || 3,
        l = it.l || 4;
      box(l, h, 0.05, 0x9fd0ff, 0, h / 2, 0, g, 0.35);
      box(l, 0.06, 0.1, 0x555, 0, 0.03, 0, g);
      box(l, 0.06, 0.1, 0x555, 0, h, 0, g);
    },
    door: (g) => {
      const b = bxg(g);
      [-1, 1].forEach((a) => b(0.08, 2.2, 0.22, 0x7a4420, a * 0.56, 1.1, 0));
      b(1.2, 0.8, 0.22, W, 0, 2.6, 0);
      const p = new T.Group();
      p.position.set(-0.5, 0, 0);
      p.rotation.y = -1.2;
      g.add(p);
      box(0.9, 2.1, 0.05, 0xa5612f, 0.45, 1.05, 0, p);
    },
    altar: (g) => {
      const b = bxg(g),
        G = 0xd4a017,
        R = 0x7a1f12,
        s = (r, c, x, y, z, sy = 1) => {
          const m = new T.Mesh(
            new T.SphereGeometry(r, 14, 10),
            new T.MeshStandardMaterial({ color: c }),
          );
          m.position.set(x, y, z);
          m.scale.y = sy;
          m.castShadow = true;
          g.add(m);
          return m;
        };
      b(1.1, 0.7, 0.7, 0x5a1f12, 0, 0.35, 0);
      b(1.16, 0.04, 0.76, G, 0, 0.72, 0);
      b(1.1, 0.95, 0.08, R, 0, 1.2, -0.3);
      [-1, 1].forEach((a) => b(0.06, 0.95, 0.6, R, a * 0.52, 1.2, -0.02));
      b(1.2, 0.08, 0.7, R, 0, 1.7, -0.02);
      b(1.24, 0.03, 0.74, G, 0, 1.75, -0.02);
      s(0.17, 0xe8b923, 0, 0.93, -0.05, 1.1);
      s(0.1, 0xf2c9a5, 0, 1.17, -0.02);
      b(0.3, 0.04, 0.28, 0xd32f2f, 0, 0.97, -0.04);
      cyl(0.09, 0.01, 0xd32f2f, 0.22, 1, 0.06, g).rotation.x = H;
      cyl(0.07, 0.08, 0xb8860b, -0.3, 0.78, 0.18, g);
      [-0.03, 0, 0.03].forEach((x) => cyl(0.008, 0.2, 0xd32f2f, -0.3 + x, 0.92, 0.18, g));
      cyl(0.13, 0.02, 0xffffff, 0.3, 0.74, 0.18, g);
      [
        [0.25, 0.17],
        [0.35, 0.17],
        [0.3, 0.25],
      ].forEach((p) => s(0.055, 0xf57c00, p[0], 0.82, p[1]));
      [-1, 1].forEach((a) => {
        cyl(0.03, 0.16, 0xd32f2f, a * 0.46, 0.82, 0.18, g);
        const f = new T.Mesh(
          new T.SphereGeometry(0.03, 8, 6),
          new T.MeshBasicMaterial({ color: 0xffd54f }),
        );
        f.position.set(a * 0.46, 0.94, 0.18);
        g.add(f);
      });
    },
  };
  function build() {
    sc.remove(fg);
    gardenViews.forEach((view) => view.label.material.map?.dispose());
    disposeObject(fg);
    fg = new T.Group();
    sc.add(fg);
    OB.length = SEATS.length = CH.length = INT.length = IM.length = partyLights.length = 0;
    GARDEN_HITS.length = ATTENDANCE_HITS.length = gardenViews.length = 0;
    OB0.forEach((o) => OB.push(o));
    LY.forEach((it) => {
      const g = new T.Group();
      g.userData.item = it.id;
      g.position.set(it.x, 0, it.z);
      g.rotation.y = it.r * H;
      fg.add(g);
      B[it.t] && B[it.t](g, it);
      g.traverse((m) => {
        if (m.isMesh) {
          m.userData.item = it.id;
          IM.push(m);
          if (it.t === 'chair') {
            m.userData.seat = it.id;
            CH.push(m);
          }
          if (it.t === 'water') INT.push(m);
          if (it.t === 'garden') GARDEN_HITS.push(m);
          if (it.t === 'attendance') ATTENDANCE_HITS.push(m);
          if (it.id === sel && m.material.emissive) m.material.emissive.setHex(0x2a4a9a);
        }
      });
      if (it.t === 'chair') SEATS.push({ id: it.id, x: it.x, z: it.z, ry: it.r * H });
      if (it.t === 'mat') SEATS.push(...matSeats(it).map((seat) => ({ ...seat, mat: it.id })));
      const f = SZ[it.t];
      if (f) {
        let [w, d] = f(it.l || 2);
        if (it.r % 2) [w, d] = [d, w];
        blk(it.x, it.z, w, d);
      }
    });
    if (seat) {
      const activeSeat = SEATS.find((s) => s.id === seat);
      if (!activeSeat) {
        seat = null;
        if (act === 'cheers') {
          act = null;
          actEnd = 0;
        }
        $('bStand').hidden = true;
      } else if (activeSeat.mat) {
        P.x = activeSeat.x;
        P.z = activeSeat.z;
        P.ry = activeSeat.ry;
      }
    }
    if (pend?.k === 'cheers' && !SEATS.some((s) => s.id === pend.matSeat?.id)) {
      options.onReleaseMatSeat?.(pend.matSeat?.id);
      cancelAct();
    }
    if (editing && !suppressChanges) options.onChange?.(getLayout());
  }
  const DEF = [
    { t: 'desk', x: -6.2, z: 0, r: 1, l: 3.6 },
    { t: 'desk', x: -6.2, z: -4.2, r: 1, l: 3.4 },
    { t: 'chair', x: -5, z: 0, r: 3 },
    { t: 'chair', x: -5, z: -3.4, r: 3 },
    { t: 'chair', x: -5, z: -5, r: 3 },
    { t: 'cabinet', x: -3.6, z: -6.5, r: 0 },
    { t: 'shelf', x: 5.2, z: -6.65, r: 0 },
    { t: 'fan', x: -0.6, z: -6, r: 0 },
    { t: 'table', x: 3.6, z: 0.4, r: 1, l: 8.6 },
    { t: 'table', x: 1.9, z: 5.4, r: 0, l: 2 },
    { t: 'plant', x: -6.3, z: -6.3, r: 0 },
    { t: 'plant', x: 6.2, z: -3, r: 0 },
    { t: 'plant', x: 0.2, z: 5.4, r: 0 },
    { t: 'garden', x: -3.7, z: 5.55, r: 0 },
    { t: 'altar', x: -6.5, z: 6.2, r: 1 },
    { t: 'water', x: 6, z: 0, r: 0 },
    { ...DEFAULT_ATTENDANCE },
    { ...DEFAULT_MAT },
  ];
  [-3, -1.4, 0.2, 1.8, 3.4].forEach((z) =>
    DEF.push({ t: 'chair', x: 2.35, z, r: 1 }, { t: 'chair', x: 4.85, z, r: 3 }),
  );
  const SH = [
    { t: 'logo', x: -7, z: 0.9, r: 1 },
    { t: 'poster', x: -7, z: -2.3, r: 1, k: 1 },
    { t: 'poster', x: -7, z: -3.8, r: 1, k: 2 },
    { t: 'wcsign', x: -7, z: 4.5, r: 1 },
    { t: 'dart', x: -7, z: 2.9, r: 1 },
    { t: 'pillar', x: -6.65, z: 3.6, r: 0 },
    { t: 'door', x: -7, z: 5.6, r: 1 },
    { t: 'win', x: -2.6, z: -7, r: 0, l: 5.2 },
    { t: 'ac', x: -6.1, z: -7, r: 0 },
    { t: 'ac', x: 4.2, z: -7, r: 0 },
  ];
  const shellItems = () => SH.map((o, i) => ({ id: 's' + i, ...o }));
  const XT = [
    { t: 'potty', x: 6.3, z: -5.2, r: 0 },
    { t: 'spot', k: 'poo', x: 6.3, z: -5.2, r: 0 },
    { t: 'spot', k: 'pray', x: -5.5, z: 6.2, r: 3 },
    { t: 'spot', k: 'dance', x: 0, z: 0, r: 0 },
    { t: 'spot', k: 'smoke', x: -1.2, z: 5.7, r: 0 },
    { t: 'spot', k: 'call', x: 5.6, z: 5.5, r: 3 },
  ];
  const extraItems = () => XT.map((o, i) => ({ id: 'x' + i, ...o }));
  const defLayout = () =>
    DEF.map((o, i) => ({ id: 'i' + i, ...o })).concat(shellItems(), extraItems());
  LY = defLayout();
  saved = JSON.stringify(LY);
  build();

  /* ---------- avatars ---------- */
  function avatar(appearance) {
    const look = appearance || {
      shirt: '#4f7cff',
      pants: '#2a3350',
      skin: '#f2c9a5',
      hair: '#27222b',
      accessory: 'none',
    };
    const g = new T.Group(),
      R = new T.Group(),
      bodyMat = new T.MeshStandardMaterial({ color: look.shirt }),
      pantsMat = new T.MeshStandardMaterial({ color: look.pants }),
      skinMat = new T.MeshStandardMaterial({ color: look.skin }),
      hairMat = new T.MeshStandardMaterial({ color: look.hair }),
      eyeMat = new T.MeshStandardMaterial({ color: 0x222222 }),
      accentMat = new T.MeshStandardMaterial({ color: 0xd32f2f }),
      glassesMat = new T.MeshStandardMaterial({ color: 0x263247 }),
      lensMat = new T.MeshStandardMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.5 }),
      crownMat = new T.MeshStandardMaterial({ color: 0xf2c94c, metalness: 0.35, roughness: 0.35 }),
      M = (geo, material, x, y, z, p) => {
        const m = new T.Mesh(geo, material);
        m.position.set(x, y, z);
        m.castShadow = true;
        (p || R).add(m);
        return m;
      },
      cy = (a, b, h) => new T.CylinderGeometry(a, b, h, 10),
      so = (r) => new T.SphereGeometry(r, 12, 10),
      limb = (x, y, len, material, w) => {
        const p = new T.Group();
        p.position.set(x, y, 0);
        R.add(p);
        M(cy(w, w * 0.9, len), material, 0, -len / 2, 0, p);
        return p;
      };
    M(cy(0.2, 0.22, 0.5), bodyMat, 0, 0.88, 0);
    M(so(0.17), skinMat, 0, 1.3, 0);
    M(new T.SphereGeometry(0.18, 12, 8, 0, 6.3, 0, 1.5), hairMat, 0, 1.32, -0.01);
    const eyes = new T.Group();
    [-0.06, 0.06].forEach((x) => M(so(0.02), eyeMat, x, 1.33, 0.155, eyes));
    R.add(eyes);
    const la = limb(-0.3, 1.08, 0.5, bodyMat, 0.07),
      ra = limb(0.3, 1.08, 0.5, bodyMat, 0.07),
      ll = limb(-0.1, 0.65, 0.65, pantsMat, 0.09),
      rl = limb(0.1, 0.65, 0.65, pantsMat, 0.09);
    [la, ra].forEach((a) => M(so(0.07), skinMat, 0, -0.52, 0, a));
    [ll, rl].forEach((l) => M(new T.BoxGeometry(0.16, 0.08, 0.26), eyeMat, 0, -0.66, 0.05, l));

    const cigarette = new T.Group();
    cigarette.position.set(0.06, -0.49, 0.04);
    cigarette.rotation.z = Math.PI / 2;
    const cigarettePaper = new T.Mesh(
      new T.CylinderGeometry(0.018, 0.018, 0.22, 8),
      new T.MeshStandardMaterial({ color: 0xf5eee2 }),
    );
    cigarettePaper.castShadow = true;
    cigarette.add(cigarettePaper);
    const filter = new T.Mesh(
      new T.CylinderGeometry(0.019, 0.019, 0.045, 8),
      new T.MeshStandardMaterial({ color: 0xd19a63 }),
    );
    filter.position.y = -0.085;
    cigarette.add(filter);
    const ember = new T.Mesh(
      new T.SphereGeometry(0.022, 8, 6),
      new T.MeshBasicMaterial({ color: 0xff5b2e }),
    );
    ember.position.y = 0.112;
    cigarette.add(ember);
    const smoke = [];
    for (let index = 0; index < 3; index++) {
      const material = new T.MeshBasicMaterial({
        color: 0xe8edf1,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const puff = new T.Mesh(new T.SphereGeometry(0.07, 10, 8), material);
      cigarette.add(puff);
      smoke.push(puff);
    }
    cigarette.visible = false;
    ra.add(cigarette);
    const mug = new T.Group();
    mug.position.set(0, -0.58, 0.05);
    const mugBody = new T.Mesh(
      new T.CylinderGeometry(0.065, 0.052, 0.15, 10),
      new T.MeshStandardMaterial({ color: 0xf1e7cc, roughness: 0.4 }),
    );
    mugBody.castShadow = true;
    mug.add(mugBody);
    const beer = new T.Mesh(
      new T.CylinderGeometry(0.052, 0.044, 0.085, 10),
      new T.MeshStandardMaterial({ color: 0xe2a52d, roughness: 0.25 }),
    );
    beer.position.y = 0.022;
    mug.add(beer);
    const handle = new T.Mesh(
      new T.TorusGeometry(0.045, 0.012, 6, 12),
      new T.MeshStandardMaterial({ color: 0xf1e7cc, roughness: 0.4 }),
    );
    handle.position.set(0.065, 0, 0);
    mug.add(handle);
    mug.visible = false;
    ra.add(mug);

    const cap = new T.Group();
    M(cy(0.21, 0.21, 0.08), bodyMat, 0, 1.46, 0, cap);
    M(new T.BoxGeometry(0.38, 0.05, 0.2), bodyMat, 0, 1.43, 0.12, cap);
    R.add(cap);

    const glasses = new T.Group();
    [-0.07, 0.07].forEach((x) =>
      M(new T.BoxGeometry(0.13, 0.08, 0.025), lensMat, x, 1.33, 0.17, glasses),
    );
    M(new T.BoxGeometry(0.05, 0.025, 0.025), glassesMat, 0, 1.33, 0.17, glasses);
    R.add(glasses);

    const crown = new T.Group();
    M(new T.BoxGeometry(0.3, 0.05, 0.2), crownMat, 0, 1.48, 0, crown);
    [-0.12, 0, 0.12].forEach((x) => {
      const spike = new T.Mesh(new T.ConeGeometry(0.055, 0.2, 4), crownMat);
      spike.position.set(x, 1.59, 0);
      spike.castShadow = true;
      crown.add(spike);
    });
    R.add(crown);
    const inc = new T.Group();
    inc.position.set(0, 1.05, 0.4);
    inc.visible = false;
    R.add(inc);
    [-0.05, 0, 0.05].forEach((x) => {
      M(cy(0.008, 0.008, 0.3), accentMat, x, 0.15, 0, inc);
      M(so(0.02), crownMat, x, 0.31, 0, inc);
    });
    const sp = new T.Sprite(new T.SpriteMaterial({ depthTest: false })),
      bb = new T.Sprite(new T.SpriteMaterial({ depthTest: false }));
    sp.position.y = 1.95;
    sp.scale.set(2.4, 0.6, 1);
    sp.renderOrder = 9;
    bb.position.y = 2.5;
    bb.scale.set(2.4, 0.6, 1);
    bb.renderOrder = 9;
    bb.visible = false;
    g.add(R, sp, bb);
    g.userData = {
      sp,
      bb,
      R,
      la,
      ra,
      ll,
      rl,
      inc,
      cigarette,
      ember,
      smoke,
      mug,
      key: '',
      appearance: look,
      applyAppearance(next) {
        const value = next && typeof next === 'object' ? next : look;
        const appearanceKey = `${value.shirt}|${value.pants}|${value.skin}|${value.hair}|${value.accessory}`;
        if (g.userData.appearanceKey === appearanceKey) return;
        bodyMat.color.set(value.shirt || look.shirt);
        pantsMat.color.set(value.pants || look.pants);
        skinMat.color.set(value.skin || look.skin);
        hairMat.color.set(value.hair || look.hair);
        cap.visible = value.accessory === 'cap';
        glasses.visible = value.accessory === 'glasses';
        crown.visible = value.accessory === 'crown';
        g.userData.appearance = value;
        g.userData.appearanceKey = appearanceKey;
      },
    };
    g.userData.applyAppearance(look);
    sc.add(g);
    return g;
  }
  function setBubble(g, t) {
    const u = g.userData;
    if (u.bk === t) return;
    u.bk = t;
    u.bb.visible = !!t;
    if (!t) return;
    const cv = document.createElement('canvas');
    cv.width = 384;
    const x = cv.getContext('2d'),
      F = 'bold 30px system-ui,sans-serif';
    x.font = F;
    const L = [];
    let cu = '';
    t.split(' ').forEach((w) => {
      const n = cu ? cu + ' ' + w : w;
      if (x.measureText(n).width > 340 && cu) {
        L.push(cu);
        cu = w;
      } else cu = n;
    });
    L.push(cu);
    const ls = L.slice(0, 4),
      h = 24 + ls.length * 38;
    cv.height = h;
    x.font = F;
    x.fillStyle = '#fff';
    x.fillRect(4, 4, 376, h - 16);
    x.strokeStyle = '#4f7cff';
    x.lineWidth = 4;
    x.strokeRect(4, 4, 376, h - 16);
    x.fillStyle = '#222';
    x.textAlign = 'center';
    ls.forEach((l, i) => x.fillText(l, 192, 42 + i * 38, 350));
    const m = u.bb.material;
    if (m.map) m.map.dispose();
    m.map = new T.CanvasTexture(cv);
    m.needsUpdate = true;
    u.bb.scale.set(2.4, (2.4 * h) / 384, 1);
    u.bb.position.y = 2.25 + u.bb.scale.y / 2;
  }
  function anim(g, t, mv, act, sit) {
    const u = g.userData;
    let la = 0,
      ra = 0,
      ll = 0,
      rl = 0,
      y = 0,
      rx = 0,
      ry = 0;
    if (act === 'dance') {
      const s = Math.sin(t * 9);
      la = -2.6 + s * 0.6;
      ra = -2.6 - s * 0.6;
      ll = s * 0.6;
      rl = -s * 0.6;
      y = Math.abs(s) * 0.12;
      ry = Math.sin(t * 4.5) * 0.6;
    } else if (act === 'pray') {
      la = ra = -1.4;
      y = -0.25;
      ll = rl = -1.1;
      rx = 0.15 + Math.sin(t * 2.2) * 0.35;
    } else if (act === 'poo') {
      la = ra = -0.4;
      y = -0.3;
      ll = rl = -1.2;
      rx = 0.35;
      ry = Math.sin(t * 25) * 0.04;
    } else if (act === 'drink') {
      la = -0.55;
      ra = -1.65 + Math.sin(t * 5) * 0.12;
      rx = 0.12;
    } else if (act === 'smoke') {
      la = -0.35;
      ra = -1.65 + Math.sin(t * 2.5) * 0.12;
      rx = 0.06;
    } else if (act === 'call') {
      la = -0.25;
      ra = -1.95;
      ry = Math.sin(t * 2.5) * 0.08;
    } else if (act === 'cheers') {
      const clink = Math.max(0, Math.sin(t * 4.5));
      la = -0.9 - clink * 0.4;
      ra = -1.25 - clink * 0.65;
      ll = rl = -1.45;
      y = -0.2;
    } else if (act === 'attend') {
      la = -0.35;
      ra = -1.45 + Math.max(0, Math.sin(t * 5)) * 0.65;
      rx = 0.08;
    } else if (act === 'darts') {
      la = -0.55;
      ra = -0.8 - Math.max(0, Math.sin(t * 7)) * 1.1;
      rx = -0.08;
    } else if (act === 'fight') {
      la = -0.4 + Math.sin(t * 14) * 1.1;
      ra = -0.4 - Math.sin(t * 14) * 1.1;
      rx = Math.sin(t * 14) * 0.1;
    } else if (sit) {
      ll = rl = -1.45;
      la = ra = -0.7;
    } else if (mv) {
      const s = Math.sin(t * 10);
      ll = s * 0.7;
      rl = -s * 0.7;
      la = -s * 0.6;
      ra = s * 0.6;
    }
    u.R.position.y = y;
    u.R.rotation.set(rx, ry, 0);
    u.la.rotation.x = la;
    u.ra.rotation.x = ra;
    u.ll.rotation.x = ll;
    u.rl.rotation.x = rl;
    u.inc.visible = act === 'pray';
    u.mug.visible = act === 'cheers';
    u.mug.rotation.x = -ra;
    u.cigarette.visible = act === 'smoke';
    if (act === 'smoke') {
      u.ember.scale.setScalar(0.8 + Math.sin(t * 12) * 0.16);
      u.smoke.forEach((puff, index) => {
        const age = (t * 0.48 + index / u.smoke.length) % 1;
        puff.position.set(
          Math.sin(t * 2.4 + index * 2) * (0.025 + age * 0.08),
          0.14 + age * 0.62,
          0,
        );
        puff.scale.setScalar(0.45 + age * 1.7);
        puff.material.opacity = (1 - age) * 0.36;
      });
    }
  }
  function setLabel(g, name, tag) {
    const k = name + '|' + tag;
    if (g.userData.key === k) return;
    g.userData.key = k;
    const cv = document.createElement('canvas');
    cv.width = 384;
    cv.height = 96;
    const x = cv.getContext('2d');
    x.textAlign = 'center';
    if (tag) {
      x.font = 'bold 24px system-ui,sans-serif';
      const w = x.measureText(tag).width + 24;
      x.fillStyle = '#4f7cff';
      x.fillRect(192 - w / 2, 4, w, 36);
      x.fillStyle = '#fff';
      x.fillText(tag, 192, 31);
    }
    x.font = 'bold 28px system-ui,sans-serif';
    const w = Math.min(370, x.measureText(name).width + 24);
    x.fillStyle = 'rgba(20,24,32,.78)';
    x.fillRect(192 - w / 2, 48, w, 42);
    x.fillStyle = '#fff';
    x.fillText(name, 192, 80, 350);
    const m = g.userData.sp.material;
    if (m.map) m.map.dispose();
    m.map = new T.CanvasTexture(cv);
    m.needsUpdate = true;
  }
  function attendanceMachine() {
    return LY.find((item) => item.t === 'attendance') || getAttendanceMachines(null)[0];
  }
  function attendanceTarget(sessionId) {
    if (!attendance || attendance.phase !== 'checking') return null;
    const index = attendance.participants.findIndex(
      (participant) => participant.sessionId === sessionId,
    );
    if (index < 0) return null;
    const machine = LY.find((item) => item.id === attendance.machineId) || attendanceMachine();
    if (!machine) return null;
    const currentIndex = attendance.currentIndex ?? attendance.participants.length;
    if (index < currentIndex) return attendanceExitSlot(machine, currentIndex - index - 1);
    const slotIndex = index - currentIndex;
    const slot = attendanceLineSlots(machine, attendance.participants.length)[slotIndex];
    if (!slot) return null;
    const current = attendance.participants[currentIndex];
    return {
      ...slot,
      action: current?.sessionId === sessionId && !current.checkedAt ? 'attend' : null,
    };
  }
  function dartsTarget(sessionId) {
    if (!darts || darts.phase !== 'throwing' || !darts.currentSessionId) return null;
    const board = LY.find((item) => item.id === darts.boardId || item.t === 'dart');
    if (!board) return null;
    const angle = board.r * H;
    const x = board.x + Math.sin(angle) * 2;
    const z = board.z + Math.cos(angle) * 2;
    return sessionId === darts.currentSessionId
      ? { x, z, ry: Math.atan2(board.x - x, board.z - z), action: 'darts' }
      : null;
  }
  function specialTarget(sessionId) {
    return attendanceTarget(sessionId) || dartsTarget(sessionId);
  }
  const P = { x: 0, z: 2.5, ry: Math.PI },
    meG = avatar({
      shirt: '#4f7cff',
      pants: '#2a3350',
      skin: '#f2c9a5',
      hair: '#27222b',
      accessory: 'none',
    }),
    rem = {},
    fights = new Map();

  /* ---------- input ---------- */
  const keys = {};
  let yaw = Math.PI / 4,
    D = 9,
    jx = 0,
    jy = 0,
    jid = null;
  listen(window, 'keydown', (e) => {
    if (
      !entered ||
      editing ||
      document.activeElement?.matches('input,textarea,button') ||
      !$('adminModal').hidden
    )
      return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key))
      e.preventDefault();
    keys[e.key.toLowerCase()] = 1;
  });
  listen(window, 'blur', () => {
    for (const k in keys) delete keys[k];
    jx = jy = 0;
  });
  listen(window, 'keyup', (e) => (keys[e.key.toLowerCase()] = 0));
  listen(
    $('c'),
    'wheel',
    (e) => {
      D = Math.max(4, Math.min(26, D + e.deltaY * 0.01));
    },
    { passive: true },
  );
  const joy = $('joy'),
    kn = $('kn');
  function mv(e) {
    const r = joy.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2),
      dy = e.clientY - (r.top + r.height / 2);
    const l = Math.hypot(dx, dy),
      M = 40;
    if (l > M) {
      dx *= M / l;
      dy *= M / l;
    }
    kn.style.transform = `translate(${dx}px,${dy}px)`;
    jx = dx / M;
    jy = -dy / M;
  }
  joy.onpointerdown = (e) => {
    jid = e.pointerId;
    joy.setPointerCapture(jid);
    mv(e);
  };
  joy.onpointermove = (e) => {
    if (e.pointerId === jid) mv(e);
  };
  joy.onpointerup = joy.onpointercancel = () => {
    jid = null;
    jx = jy = 0;
    kn.style.transform = '';
  };
  let pd = null;
  const cv = $('c'),
    ray = new T.Raycaster();
  cv.onpointerdown = (e) => {
    if (!entered) return;
    cv.setPointerCapture(e.pointerId);
    if (editing) remember();
    pd = { x: e.clientX, y: e.clientY, m: 0 };
    if (!editing) return;
    const h = hit(e, IM);
    sel = h ? h.object.userData.item : null;
    const it = cur();
    if (it) {
      const g = ground(e);
      pd.d = it;
      pd.o = [g.x - it.x, g.z - it.z];
    }
    build();
  };
  cv.onpointermove = (e) => {
    if (!pd) return;
    pd.m += Math.abs(e.clientX - pd.x) + Math.abs(e.clientY - pd.y);
    if (pd.d) {
      const g = ground(e),
        q = (v, M) => Math.max(-6.6, Math.min(M, Math.round(v * 4) / 4));
      pd.d.x = q(g.x - pd.o[0], RW - 7.4);
      pd.d.z = q(g.z - pd.o[1], RD - 7.4);
      snapW(pd.d);
      const group = fg.children.find((g) => g.userData.item === pd.d.id);
      if (group) {
        group.position.set(pd.d.x, 0, pd.d.z);
        group.rotation.y = pd.d.r * H;
      }
      return;
    }
    yaw = Math.max(-0.3, Math.min(1.9, yaw - (e.clientX - pd.x) * 0.006));
    pd.x = e.clientX;
    pd.y = e.clientY;
  };
  cv.onpointerup = (e) => {
    if (editing && pd?.d) build();
    if (pd && pd.m < 14 && !editing) {
      const h = hit(e, CH);
      if (h) goSit(h.object.userData.seat);
      else if (hit(e, INT)) doDrink();
      else if (hit(e, GARDEN_HITS)) plantGarden();
      else if (hit(e, ATTENDANCE_HITS)) {
        if (attendance) $('attendance').hidden = false;
        else toast('Máy sẽ tự mở hàng chấm công lúc 17:30.');
      } else if (e.button === 0) clickGround(e);
    }
    pd = null;
  };
  cv.onpointercancel = () => {
    if (editing && pd?.d) build();
    pd = null;
  };
  function sitAt(id) {
    cancelAct();
    if (peers.some((p) => !p.isMe && p.presence && p.presence.seat === id))
      return toast('Ghế này đã có người ngồi');
    const s = SEATS.find((s) => s.id === id);
    if (!s) return;
    seat = id;
    P.x = s.x;
    P.z = s.z;
    P.ry = s.ry;
    $('bStand').hidden = false;
    toast('Đã ngồi · bấm di chuyển để đứng dậy');
  }
  function stand() {
    const leavingSeat = seat;
    cancelAct();
    const s = SEATS.find((s) => s.id === seat);
    if (s) {
      P.x = s.x - Math.sin(s.ry);
      P.z = s.z - Math.cos(s.ry);
    }
    if (leavingSeat?.includes(':mat:')) options.onReleaseMatSeat?.(leavingSeat);
    seat = null;
    $('bStand').hidden = true;
  }
  $('bStand').onclick = stand;
  function blocked(x, z) {
    if (x < -6.6 || x > RW - 7.4 || z < -6.6 || z > RD - 7.4) return true;
    return OB.some((o) => x > o[0] - 0.3 && x < o[1] + 0.3 && z > o[2] - 0.3 && z < o[3] + 0.3);
  }

  /* ---------- loop ---------- */
  let last = performance.now(),
    lastP = 0,
    lastK = '',
    lastN = -1;
  function loop(t) {
    if (destroyed) return;
    frame = requestAnimationFrame(loop);
    const dt = Math.min((t - last) / 1000, 0.1);
    last = t;
    for (const [uid, bubble] of chatBubbles) if (bubble.until <= t) chatBubbles.delete(uid);
    let ix = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0) + jx,
      iz = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0) + jy;
    const ownSpecial = specialTarget(localSessionId);
    if (!entered || editing || ownSpecial) ix = iz = 0;
    const m = Math.hypot(ix, iz);
    if (m > 0.15) {
      if (seat) stand();
      cancelAct();
      const s = Math.min(1, m) * 4.2 * dt;
      ix /= m;
      iz /= m;
      const dx = (-Math.sin(yaw) * iz + Math.cos(yaw) * ix) * s,
        dz = (-Math.cos(yaw) * iz - Math.sin(yaw) * ix) * s;
      if (!blocked(P.x + dx, P.z)) P.x += dx;
      if (!blocked(P.x, P.z + dz)) P.z += dz;
      P.ry = Math.atan2(dx, dz);
    }
    let mvg = m > 0.15;
    if (!mvg && PATH.length) {
      const w = PATH[0],
        ex = w[0] - P.x,
        ez = w[1] - P.z,
        dd = Math.hypot(ex, ez),
        st = 4.2 * dt;
      mvg = true;
      if (dd <= st) {
        P.x = w[0];
        P.z = w[1];
        PATH.shift();
        if (!PATH.length) {
          MK.visible = false;
          startAct();
        }
      } else {
        P.x += (ex / dd) * st;
        P.z += (ez / dd) * st;
        P.ry = Math.atan2(ex, ez);
      }
    }
    if (act && actEnd && t > actEnd) cancelAct();
    for (const [sessionId, until] of fights)
      if (until <= performance.now()) fights.delete(sessionId);
    if (ownSpecial) {
      P.x += (ownSpecial.x - P.x) * 0.16;
      P.z += (ownSpecial.z - P.z) * 0.16;
      P.ry = ownSpecial.ry;
      act = ownSpecial.action;
    }
    meG.position.set(P.x, seat ? -0.12 : 0, P.z);
    meG.rotation.y = P.ry;
    anim(meG, t / 1000, mvg, fights.has('self') ? 'fight' : ownSpecial?.action || act, !!seat);
    const ownChat = chatBubbles.get(me.id);
    if (ownChat && ownChat.until <= t) chatBubbles.delete(me.id);
    setBubble(
      meG,
      chatBubbles.get(me.id)?.text ||
        (fights.has('self')
          ? BUB.fight
          : ownSpecial?.action
            ? BUB[ownSpecial.action]
            : act
              ? BUB[act]
              : ''),
    );
    setLabel(meG, me.name, tags[me.id] || '');
    const seen = {};
    peers.forEach((p) => {
      if (p.isMe || !p.presence || p.presence.x == null) return;
      seen[p.peer] = 1;
      const q = p.presence;
      const special = specialTarget(p.peer);
      let r = rem[p.peer];
      if (!r) {
        r = rem[p.peer] = avatar(q.ap);
        r.position.set(special?.x ?? q.x, 0, special?.z ?? q.z);
      }
      if (q.ap) r.userData.applyAppearance(q.ap);
      const targetX = special?.x ?? q.x,
        targetZ = special?.z ?? q.z;
      const rm = Math.hypot(targetX - r.position.x, targetZ - r.position.z) > 0.05;
      r.position.x += (targetX - r.position.x) * 0.2;
      r.position.z += (targetZ - r.position.z) * 0.2;
      r.position.y = q.seat ? -0.12 : 0;
      anim(r, t / 1000, rm, fights.has(p.peer) ? 'fight' : special?.action || q.a, !!q.seat);
      const peerChat = chatBubbles.get(p.by);
      if (peerChat && peerChat.until <= t) chatBubbles.delete(p.by);
      setBubble(
        r,
        chatBubbles.get(p.by)?.text ||
          (fights.has(p.peer)
            ? BUB.fight
            : special?.action
              ? BUB[special.action]
              : q.a
                ? BUB[q.a]
                : ''),
      );
      let d = (special?.ry ?? q.ry) - r.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      r.rotation.y += d * 0.2;
      setLabel(r, q.n || names[p.by] || (p.guest ? 'Khách' : '…'), tags[p.by] || '');
    });
    for (const k in rem)
      if (!seen[k]) {
        sc.remove(rem[k]);
        disposeObject(rem[k], true);
        delete rem[k];
      }
    if (entered && t - lastP > 100) {
      const value = {
        x: +P.x.toFixed(2),
        z: +P.z.toFixed(2),
        ry: +P.ry.toFixed(2),
        seat: seat || (pend?.k === 'cheers' ? pend.matSeat?.id : null),
        action: ownSpecial?.action || act,
      };
      const key = JSON.stringify(value);
      if (key !== lastK) {
        lastK = key;
        lastP = t;
        options.onPresence?.(value);
      }
    }
    const clockText = formatVietnamTime();
    fg.traverse((node) => {
      if (node.name !== 'attendance-clock') return;
      const material = node.material;
      const texture = material?.map;
      if (!texture?.image) return;
      const canvas = texture.image;
      const context = canvas.getContext?.('2d');
      if (!context) return;
      if (attendanceClockText === clockText) return;
      context.fillStyle = '#0c1725';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#65efaa';
      context.font = 'bold 46px system-ui,sans-serif';
      context.textAlign = 'center';
      context.fillText(clockText, canvas.width / 2, canvas.height * 0.72);
      texture.needsUpdate = true;
    });
    attendanceClockText = clockText;
    for (const light of partyLights) {
      const pulse = 0.62 + Math.max(0, Math.sin(t * 0.0045 + light.userData.partyPhase)) * 0.75;
      if (light.material?.emissive) light.material.emissiveIntensity = pulse * 1.8;
      else if (light.material) light.material.opacity = 0.45 + pulse * 0.55;
      light.scale.setScalar(0.75 + pulse * 0.45);
    }
    const pc = Math.cos(0.6),
      ps = Math.sin(0.6);
    cam.position.set(P.x + Math.sin(yaw) * pc * D, 1.4 + ps * D, P.z + Math.cos(yaw) * pc * D);
    cam.lookAt(P.x, 1.1, P.z);
    R.render(sc, cam);
  }
  function rs() {
    R.setSize(innerWidth, innerHeight, false);
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
  }
  listen(window, 'resize', rs);
  rs();
  frame = requestAnimationFrame(loop);

  /* ---------- design mode ---------- */
  const hit = (e, a) => {
    ray.setFromCamera(
      { x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 },
      cam,
    );
    return ray.intersectObjects(a)[0];
  };
  const ground = (e) => {
    ray.setFromCamera(
      { x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 },
      cam,
    );
    const v = new T.Vector3();
    ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), v);
    return v || { x: 0, z: 0 };
  };
  const cur = () => LY.find((i) => i.id === sel);
  Object.keys(LB).forEach((k) => {
    const b = document.createElement('button');
    b.textContent = '+ ' + LB[k];
    b.style.whiteSpace = 'nowrap';
    b.onclick = () => {
      if (!canEdit()) return;
      remember();
      const it = {
        id: Math.random().toString(36).slice(2, 8),
        t: k,
        x: Math.round((P.x - Math.sin(yaw) * 3) * 4) / 4,
        z: Math.round((P.z - Math.cos(yaw) * 3) * 4) / 4,
        r: 0,
      };
      if (k === 'desk') it.l = 3;
      if (k === 'table' || k === 'wall' || k === 'glass') it.l = 4;
      if (k === 'win') it.l = 5;
      if (k === 'poster') it.k = 1;
      LY.push(it);
      sel = it.id;
      build();
      toast('Kéo vật thể để di chuyển');
    };
    $('pal').appendChild(b);
  });
  $('eRot').onclick = () => {
    if (!canEdit()) return;
    remember();
    const i = cur();
    if (i) {
      i.r = (i.r + 1) % 4;
      build();
    }
  };
  $('eDup').onclick = () => {
    if (!canEdit()) return;
    remember();
    const i = cur();
    if (i) {
      const c = { ...i, id: Math.random().toString(36).slice(2, 8), x: i.x + 0.5, z: i.z + 0.5 };
      LY.push(c);
      sel = c.id;
      build();
    }
  };
  $('eDel').onclick = () => {
    if (!canEdit()) return;
    remember();
    LY = LY.filter((i) => i.id !== sel);
    sel = null;
    build();
  };
  $('eLen').onclick = () => {
    if (!canEdit()) return;
    remember();
    const i = cur();
    if (i && i.l) {
      i.l = Math.min(40, i.l + (i.l >= 6 ? 1 : 0.5));
      build();
    }
  };
  $('eLen2').onclick = () => {
    if (!canEdit()) return;
    remember();
    const i = cur();
    if (i && i.l) {
      i.l = Math.max(1, i.l - (i.l > 6 ? 1 : 0.5));
      build();
    }
  };
  $('eReset').onclick = () => {
    if (!canEdit() || !confirm('Khôi phục bố cục mặc định? Bạn vẫn có thể hoàn tác.')) return;
    remember();
    setRoom(14, 14);
    LY = defLayout();
    sel = null;
    build();
  };

  $('eH').onclick = () => {
    if (!canEdit()) return;
    remember();
    const i = cur();
    if (i && i.t === 'poster') {
      i.k = i.k === 2 ? 1 : 2;
      build();
      return;
    }
    if (i && (i.t === 'wall' || i.t === 'glass')) {
      i.h = (i.h || 3) > 2 ? 1.1 : 3;
      build();
    }
  };
  function snapW(i) {
    if (
      ![
        'poster',
        'logo',
        'wcsign',
        'win',
        'ac',
        'dart',
        'attendance',
        'partyBackdrop',
        'door',
      ].includes(i.t)
    )
      return;
    if (i.z < -6.1) {
      i.z = -7;
      i.r = 0;
    } else if (i.x < -6.1) {
      i.x = -7;
      i.r = 1;
    } else if (i.z > RD - 7.9) {
      i.z = RD - 7;
      i.r = 2;
    } else if (i.x > RW - 7.9) {
      i.x = RW - 7;
      i.r = 3;
    }
  }
  function unstick() {
    if (!blocked(P.x, P.z)) return;
    for (let r = 0.5; r < 10; r += 0.5)
      for (let a = 0; a < 6.3; a += 0.5) {
        const x = P.x + Math.cos(a) * r,
          z = P.z + Math.sin(a) * r;
        if (!blocked(x, z)) {
          P.x = x;
          P.z = z;
          return;
        }
      }
  }
  const rsz = (a, b) => () => {
    if (!canEdit()) return;
    remember();
    setRoom(Math.max(8, Math.min(40, RW + a)), Math.max(8, Math.min(40, RD + b)));
    P.x = Math.min(P.x, RW - 7.4);
    P.z = Math.min(P.z, RD - 7.4);
    $('rInfo').textContent = RW + '×' + RD + ' m';
    options.onChange?.(getLayout());
  };
  $('rwm').onclick = rsz(-1, 0);
  $('rwp').onclick = rsz(1, 0);
  $('rdm').onclick = rsz(0, -1);
  $('rdp').onclick = rsz(0, 1);
  $('zi').onclick = () => {
    D = Math.max(4, D - 2);
  };
  $('zo').onclick = () => {
    D = Math.min(26, D + 2);
  };
  /* ---------- actions ---------- */
  function cancelAct(releasePendingMat = true) {
    const pendingSeat = pend?.k === 'cheers' ? pend.matSeat?.id : null;
    if (releasePendingMat && pendingSeat) options.onReleaseMatSeat?.(pendingSeat);
    act = null;
    actEnd = 0;
    PATH = [];
    pend = null;
    MK.visible = false;
    $('bStand').hidden = !seat;
  }
  function startAct() {
    if (!pend) return;
    if (pend.k === 'cheers') {
      const matSeat = pend.matSeat;
      cancelAct(false);
      if (!matSeat) return;
      P.x = matSeat.x;
      P.z = matSeat.z;
      P.ry = matSeat.ry;
      seat = matSeat.id;
      act = 'cheers';
      actEnd = 0;
      $('bStand').hidden = false;
      return;
    }
    if (pend.k === 'sit') {
      const i = pend.id;
      cancelAct();
      sitAt(i);
      return;
    }
    if (pend.k === 'fight') {
      const targetSessionId = pend.targetSessionId;
      P.ry = pend.ry;
      pend = null;
      if (typeof targetSessionId === 'string') options.onFight?.(targetSessionId);
      return;
    }
    if (pend.k === 'darts') {
      act = 'darts';
      P.ry = pend.ry;
      actEnd = 0;
      pend = null;
      $('bStand').hidden = false;
      return;
    }
    act = pend.k;
    P.ry = pend.ry;
    actEnd = pend.k === 'dance' ? 0 : performance.now() + (pend.k === 'pray' ? 9000 : 12000);
    pend = null;
    $('bStand').hidden = false;
  }
  function leaveMat() {
    const matSeat = seat;
    if (matSeat?.includes(':mat:')) options.onReleaseMatSeat?.(matSeat);
    cancelAct(false);
    seat = null;
    $('bStand').hidden = true;
  }
  function findPath(tx, tz) {
    const S = 0.5,
      x0 = -6.6,
      z0 = -6.6,
      nx = Math.ceil((RW - 0.8) / S) + 1,
      nz = Math.ceil((RD - 0.8) / S) + 1,
      cx = (v) => Math.max(0, Math.min(nx - 1, Math.round((v - x0) / S))),
      cz = (v) => Math.max(0, Math.min(nz - 1, Math.round((v - z0) / S)));
    const sx = cx(P.x),
      sz = cz(P.z),
      gx = cx(tx),
      gz = cz(tz),
      prev = new Map(),
      key = (a, b) => a * 1000 + b,
      q = [[sx, sz]];
    prev.set(key(sx, sz), null);
    let qi = 0;
    while (qi < q.length) {
      const [a, b] = q[qi++];
      if (a === gx && b === gz) break;
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].forEach(([i, j]) => {
        const u = a + i,
          v = b + j;
        if (u < 0 || v < 0 || u >= nx || v >= nz || prev.has(key(u, v))) return;
        if (blocked(x0 + u * S, z0 + v * S) && !(u === gx && v === gz)) return;
        prev.set(key(u, v), [a, b]);
        q.push([u, v]);
      });
    }
    if (!prev.has(key(gx, gz))) return null;
    const path = [];
    let c = [gx, gz];
    while (c) {
      path.unshift([x0 + c[0] * S, z0 + c[1] * S]);
      c = prev.get(key(c[0], c[1]));
    }
    path.push([tx, tz]);
    return smooth(path.slice(1));
  }
  const MK = new T.Mesh(
    new T.RingGeometry(0.25, 0.35, 24).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0x4f7cff }),
  );
  MK.visible = false;
  MK.position.y = 0.04;
  sc.add(MK);
  const clr = (a, b, c, d) => {
    const n = Math.ceil(Math.hypot(c - a, d - b) / 0.25);
    for (let k = 1; k <= n; k++)
      if (blocked(a + ((c - a) * k) / n, b + ((d - b) * k) / n)) return false;
    return true;
  };
  function smooth(pa) {
    const o = [];
    let cx = P.x,
      cz = P.z,
      i = 0;
    while (i < pa.length) {
      let j = pa.length - 1;
      while (j > i && !clr(cx, cz, pa[j][0], pa[j][1])) j--;
      o.push(pa[j]);
      cx = pa[j][0];
      cz = pa[j][1];
      i = j + 1;
    }
    return o;
  }
  function nearFree(x, z) {
    if (!blocked(x, z)) return [x, z];
    for (let r = 0.5; r < 6; r += 0.5)
      for (let a = 0; a < 6.3; a += 0.4) {
        const u = x + Math.cos(a) * r,
          v = z + Math.sin(a) * r;
        if (!blocked(u, v)) return [u, v];
      }
    return null;
  }
  function goTo(x, z) {
    x = Math.max(-6.6, Math.min(RW - 7.4, x));
    z = Math.max(-6.6, Math.min(RD - 7.4, z));
    const f = nearFree(x, z);
    if (!f) return;
    if (seat) stand();
    cancelAct();
    const p = findPath(f[0], f[1]);
    if (!p) return toast('Không đi tới được chỗ đó');
    PATH = p;
    MK.position.x = f[0];
    MK.position.z = f[1];
    MK.visible = true;
  }
  function clickGround(e) {
    ray.setFromCamera(
      { x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 },
      cam,
    );
    const v = new T.Vector3();
    if (ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), v)) goTo(v.x, v.z);
  }
  function doAct(kind) {
    $('act').hidden = true;
    const spots = LY.filter((i) => i.t === 'spot' && i.k === kind).sort(
      (a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z),
    );
    if (!spots.length) return toast('Chưa có điểm “' + AL[kind] + '”. Admin đặt trong 🛠️ Thiết kế');
    const occupied = peers
      .filter((peer) => peer.presence?.x != null && peer.presence?.z != null)
      .map((peer) => ({ x: peer.presence.x, z: peer.presence.z }));
    let selected = null;
    for (const spot of spots) {
      const slot = chooseActionSlot(spot, occupied, me.id, (candidate) => {
        return !blocked(candidate.x, candidate.z);
      });
      if (slot) {
        selected = slot;
        break;
      }
    }
    if (!selected) return toast('Các điểm “' + AL[kind] + '” đang đông. Thử lại sau nhé.');
    if (seat) stand();
    cancelAct();
    pend = { k: kind, ry: selected.ry };
    const p = findPath(selected.x, selected.z);
    if (p) PATH = p;
    else {
      P.x = selected.x;
      P.z = selected.z;
      startAct();
    }
  }
  function goToAction(x, z, kind, ry = P.ry, details = {}) {
    if (seat) stand();
    cancelAct();
    pend = { k: kind, ry, ...details };
    const p = findPath(x, z);
    if (p) PATH = p;
    else {
      P.x = x;
      P.z = z;
      startAct();
    }
  }
  function doDrink() {
    $('act').hidden = true;
    const dispenser = LY.filter((item) => item.t === 'water').sort(
      (a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z),
    )[0];
    if (!dispenser) return toast('Chưa có bình nước. Admin có thể thêm trong 🛠 Thiết kế.');
    const dx = P.x - dispenser.x,
      dz = P.z - dispenser.z,
      distance = Math.hypot(dx, dz) || 1;
    const targetX = dispenser.x + (dx / distance) * 0.8,
      targetZ = dispenser.z + (dz / distance) * 0.8;
    goToAction(targetX, targetZ, 'drink', Math.atan2(dispenser.x - targetX, dispenser.z - targetZ));
  }
  function chooseMatSeat() {
    $('act').hidden = true;
    const mats = LY.filter((item) => item.t === 'mat').sort(
      (a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z),
    );
    if (!mats.length) return toast('Chưa có chiếu nhậu. Admin có thể thêm trong 🛠 Thiết kế.');
    for (const mat of mats) {
      const candidates = SEATS.filter((item) => item.mat === mat.id && !blocked(item.x, item.z))
        .filter((item) => findPath(item.x, item.z) !== null)
        .sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z));
      if (!candidates.length) continue;
      void reserveMat(
        mat,
        candidates.map((item) => item.id),
      );
      return;
    }
    toast('Chiếu nhậu đã hết chỗ. Thử lại khi có người đứng dậy nhé.');
  }
  async function reserveMat(mat, seatIds) {
    try {
      const reply = await options.onReserveMatSeat?.(mat.id, seatIds);
      if (!reply?.ok || !reply.seat) return toast(reply?.error || 'Không thể giữ chỗ trên chiếu.');
      if (seat && !seat.includes(':mat:')) stand();
      else if (seat?.includes(':mat:')) {
        options.onReleaseMatSeat?.(seat);
        seat = null;
        cancelAct(false);
      }
      cancelAct();
      pend = { k: 'cheers', ry: reply.seat.ry, matSeat: reply.seat };
      const path = findPath(reply.seat.x, reply.seat.z);
      if (path?.length) PATH = path;
      else {
        P.x = reply.seat.x;
        P.z = reply.seat.z;
        startAct();
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Mất kết nối server.');
    }
  }
  function plantGarden() {
    $('act').hidden = true;
    if (!gardenViews.length) return toast('Chưa có vườn ươm. Hãy nhờ admin thêm trong 🛠 Thiết kế.');
    if (gardenStage !== -1 && gardenStage !== 4)
      return toast('Cây đang trong vòng đời 3 ngày. Hãy quay lại quan sát cây lớn lên.');
    options.onPlantGarden?.();
  }
  function doDarts() {
    $('act').hidden = true;
    const board = LY.filter((item) => item.t === 'dart').sort(
      (left, right) =>
        Math.hypot(left.x - P.x, left.z - P.z) - Math.hypot(right.x - P.x, right.z - P.z),
    )[0];
    if (!board) return toast('Chưa có bia phi tiêu. Admin có thể thêm trong 🛠 Thiết kế.');
    const angle = board.r * H;
    const x = board.x + Math.sin(angle) * 2;
    const z = board.z + Math.cos(angle) * 2;
    if (seat) stand();
    cancelAct();
    pend = { k: 'darts', ry: Math.atan2(board.x - x, board.z - z) };
    const path = findPath(x, z);
    if (path) PATH = path;
    else {
      P.x = x;
      P.z = z;
      startAct();
    }
    void options.onStartDarts?.(board.id).then((reply) => {
      if (!reply?.ok) toast(reply?.error || 'Không thể bắt đầu ném phi tiêu.');
    });
  }
  function renderFightTargets() {
    const list = $('fightTargetList');
    list.replaceChildren();
    const targets = peers.filter((peer) => peer.peer && peer.presence?.x != null);
    if (!targets.length) {
      list.textContent = 'Chưa có ai khác trong văn phòng.';
      return;
    }
    targets.forEach((peer) => {
      const button = document.createElement('button');
      button.textContent = `🥊 ${peer.presence.n || names[peer.by] || 'Khách'}`;
      button.onclick = () => {
        $('fightTargets').hidden = true;
        const dx = P.x - peer.presence.x,
          dz = P.z - peer.presence.z,
          distance = Math.hypot(dx, dz) || 1,
          targetX = peer.presence.x + (dx / distance) * 1.15,
          targetZ = peer.presence.z + (dz / distance) * 1.15;
        goToAction(
          targetX,
          targetZ,
          'fight',
          Math.atan2(peer.presence.x - targetX, peer.presence.z - targetZ),
          { targetSessionId: peer.peer },
        );
      };
      list.append(button);
    });
  }
  function chooseFight() {
    $('act').hidden = true;
    renderFightTargets();
    $('fightTargets').hidden = false;
  }
  Object.keys(AL).forEach((k) => {
    const b = document.createElement('button');
    b.textContent = AL[k];
    b.onclick = () => doAct(k);
    $('act').appendChild(b);
    const d = document.createElement('button');
    d.textContent = '+ Điểm ' + AL[k];
    d.style.whiteSpace = 'nowrap';
    d.onclick = () => {
      if (!canEdit()) return;
      remember();
      const it = {
        id: Math.random().toString(36).slice(2, 8),
        t: 'spot',
        k,
        x: Math.round((P.x - Math.sin(yaw) * 3) * 4) / 4,
        z: Math.round((P.z - Math.cos(yaw) * 3) * 4) / 4,
        r: 0,
      };
      LY.push(it);
      sel = it.id;
      build();
      toast('Kéo điểm đến chỗ cần, ⟳ xoay hướng mặt nhân vật');
    };
    $('pal').appendChild(d);
  });
  {
    const drink = document.createElement('button');
    drink.textContent = '💧 Rót nước uống';
    drink.onclick = doDrink;
    $('act').appendChild(drink);
    const plant = document.createElement('button');
    plant.textContent = '🌱 Cây / Gieo hạt';
    plant.onclick = plantGarden;
    $('act').appendChild(plant);
    const fight = document.createElement('button');
    fight.textContent = '🥊 Đánh vui';
    fight.onclick = chooseFight;
    $('act').appendChild(fight);
    const cheers = document.createElement('button');
    cheers.textContent = '🍻 Ngồi chiếu & cụng ly';
    cheers.onclick = chooseMatSeat;
    $('act').appendChild(cheers);
    const darts = document.createElement('button');
    darts.textContent = '🎯 Ném phi tiêu';
    darts.onclick = doDarts;
    $('act').appendChild(darts);
  }
  function goSit(id) {
    const s = SEATS.find((s) => s.id === id);
    if (!s) return;
    if (peers.some((p) => !p.isMe && p.presence && p.presence.seat === id))
      return toast('Ghế này đã có người ngồi');
    if (seat) stand();
    cancelAct();
    pend = { k: 'sit', id };
    const p = findPath(s.x, s.z);
    if (p) PATH = p;
    else sitAt(id);
  }
  {
    const b = document.createElement('button');
    b.textContent = '🪑 Ngồi ghế gần nhất';
    b.onclick = () => {
      $('act').hidden = true;
      const f = SEATS.filter(
        (s) => !peers.some((p) => !p.isMe && p.presence && p.presence.seat === s.id),
      ).sort((a, c) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(c.x - P.x, c.z - P.z))[0];
      f ? goSit(f.id) : toast('Hết ghế trống');
    };
    $('act').prepend(b);
  }
  $('bAct').onclick = () => {
    if (!entered || editing) return;
    $('fightTargets').hidden = true;
    $('act').hidden = !$('act').hidden;
  };
  $('xFight').onclick = () => {
    $('fightTargets').hidden = true;
  };

  published = getLayout();
  meG.visible = false;
  $('eUndo').onclick = () => {
    if (!canEdit() || !undoStack.length) return;
    redoStack.push(getLayout());
    applyDirect(undoStack.pop());
  };
  $('eRedo').onclick = () => {
    if (!canEdit() || !redoStack.length) return;
    undoStack.push(getLayout());
    applyDirect(redoStack.pop());
  };
  return {
    enter(name, uid, appearance) {
      me = { id: uid, name, appearance };
      if (appearance) meG.userData.applyAppearance(appearance);
      entered = true;
      meG.visible = true;
      lastK = '';
      unstick();
    },
    setAdmin(value) {
      admin = value;
      if (!admin && editing) this.stopEditing();
    },
    setPeers(values) {
      peers = values.map((p) => ({
        peer: p.sessionId,
        by: p.uid,
        isMe: false,
        presence: {
          x: p.x,
          z: p.z,
          ry: p.ry,
          seat: p.seat,
          a: p.action,
          n: p.name,
          ap: p.appearance,
        },
      }));
      names = Object.fromEntries(values.map((p) => [p.uid, p.name]));
    },
    setAppearance(value) {
      me.appearance = value;
      meG.userData.applyAppearance(value);
    },
    setTags(value) {
      tags = { ...value };
    },
    setGarden(value) {
      gardenState = value || { plantedAt: null, plantedBy: null };
      gardenStage = -2;
      updateGarden();
    },
    startFight(event, localSessionId) {
      const until = performance.now() + Math.max(0, event.at + event.duration - Date.now());
      if (event.attackerSessionId === localSessionId || event.targetSessionId === localSessionId)
        fights.set('self', until);
      else {
        fights.set(event.attackerSessionId, until);
        fights.set(event.targetSessionId, until);
      }
    },
    setAttendance(value, sessionId) {
      const started = value?.id !== attendance?.id;
      attendance = value;
      localSessionId = sessionId || localSessionId;
      if (started && value?.phase === 'checking') {
        if (seat) stand();
        else cancelAct(false);
        PATH = [];
      }
      if ((!value || value.phase === 'finished') && act === 'attend') cancelAct();
    },
    setDarts(value, sessionId) {
      const started = value?.id !== darts?.id;
      darts = value;
      localSessionId = sessionId || localSessionId;
      if (
        value?.phase === 'throwing' &&
        value.currentSessionId !== localSessionId &&
        act === 'darts'
      )
        cancelAct();
      if ((!value || value.phase === 'finished') && act === 'darts') cancelAct();
      if (
        value?.lastThrow?.at &&
        value.lastThrow.sessionId &&
        value.lastThrow.at !== lastDartBubbleAt
      ) {
        lastDartBubbleAt = value.lastThrow.at;
        const participant = value.participants.find(
          (item) => item.sessionId === value.lastThrow?.sessionId,
        );
        if (participant)
          chatBubbles.set(participant.uid, {
            text: `🎯 ${value.lastThrow.score} điểm!`,
            until: performance.now() + 2500,
          });
      }
    },
    leaveMat,
    showChatBubble(message) {
      if (!message?.uid || !message.text) return;
      chatBubbles.set(message.uid, {
        text: String(message.text).slice(0, 300),
        until: performance.now() + 5000,
      });
    },
    receiveLayout(layout) {
      serverVersion = layout.version || 0;
      published = structuredClone(layout);
      if (!editing) applyDirect(layout);
    },
    commit(layout) {
      serverVersion = layout.version || 0;
      editBaseVersion = serverVersion;
      published = structuredClone(layout);
      applyDirect(layout);
    },
    getLayout,
    isEditing() {
      return editing;
    },
    startEditing() {
      if (!admin || !entered) return false;
      editing = true;
      editBaseVersion = serverVersion;
      cancelAct();
      if (seat) stand();
      undoStack.length = redoStack.length = 0;
      build();
      $('ed').hidden = false;
      $('chat').hidden = $('adm').hidden = true;
      $('stylePanel').hidden = true;
      $('act').hidden = true;
      $('fightTargets').hidden = true;
      document.body.classList.add('panel-open');
      $('rInfo').textContent = RW + ' × ' + RD + ' m';
      return true;
    },
    stopEditing() {
      editing = false;
      applyDirect(published);
      $('ed').hidden = true;
      document.body.classList.remove('panel-open');
    },
    loadDraft(layout) {
      if (!canEdit()) return;
      remember();
      applyDirect(layout);
      options.onChange?.(getLayout());
    },
    loadPublished() {
      if (!published) return;
      editBaseVersion = serverVersion;
      undoStack.length = redoStack.length = 0;
      applyDirect(published);
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frame);
      abort.abort();
      for (const id of ['c', 'joy']) {
        const node = $(id);
        node.onpointerdown = node.onpointermove = node.onpointerup = node.onpointercancel = null;
      }
      disposeObject(sc, true);
      Object.values(TPC).forEach((texture) => texture.dispose());
      R.dispose();
    },
  };
}
