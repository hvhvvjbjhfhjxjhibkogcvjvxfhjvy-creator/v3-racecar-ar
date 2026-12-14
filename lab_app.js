/* V3 Racecar Real-Time 3D ANSYS Stress Lab + AR Showroom (100% self-hosted) */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  // ==================== Dual-Mode Tab Switcher ====================
  const tabLab = $("tab-lab");
  const tabAr = $("tab-ar");
  const labView = $("lab-view");
  const arView = $("ar-view");
  const arCar = $("ar-car");
  const arNote = $("ar-note");
  const arLegend = $("ar-legend");

  const AR_FILES = {
    stress: {
      src: "./V3_Racecar_StressPeak_AR.glb",
      alt: "V3 赛车左倾 1° 全过程 0–350 ms 峰值应力包络（346.7 MPa）",
      legend: true,
    },
    full: {
      src: "./V3_Racecar_Full_AR.glb",
      alt: "含斜挂备胎的 V3 裸露管架越野赛车（完整赛用版）",
      legend: false,
    },
    bare: {
      src: "./V3_Racecar_Bare_FEA_AR.glb",
      alt: "V3 有限元管架与主要质量总成（裸车总布置）",
      legend: false,
    },
  };
  let arKey = "stress";
  let arLoadedOnce = false;

  function chooseArModel(k) {
    arKey = AR_FILES[k] ? k : "stress";
    for (const id of Object.keys(AR_FILES)) {
      $("ar-" + id).setAttribute("aria-pressed", String(id === arKey));
    }
    const cfg = AR_FILES[arKey];
    arCar.alt = cfg.alt;
    arLegend.classList.toggle("show", cfg.legend);
    if (arCar.getAttribute("src") !== cfg.src) {
      arNote.textContent = "正在加载 3D AR 模型…";
      arCar.setAttribute("src", cfg.src);
    }
  }
  $("ar-stress").onclick = () => chooseArModel("stress");
  $("ar-full").onclick = () => chooseArModel("full");
  $("ar-bare").onclick = () => chooseArModel("bare");
  arCar.addEventListener("load", () => {
    arNote.textContent = "拖动旋转、双指缩放；点击右下角“在空间中查看 (AR)”即可投放到桌面。";
  });
  arCar.addEventListener("error", () => {
    arNote.textContent = "AR 模型加载失败，请检查网络连接后重试。";
  });

  let activeMode = "lab";
  function setMode(m) {
    activeMode = m === "ar" ? "ar" : "lab";
    tabLab.setAttribute("aria-pressed", String(activeMode === "lab"));
    tabAr.setAttribute("aria-pressed", String(activeMode === "ar"));
    labView.classList.toggle("active", activeMode === "lab");
    arView.classList.toggle("active", activeMode === "ar");
    if (activeMode === "ar" && !arLoadedOnce) {
      arLoadedOnce = true;
      chooseArModel(arKey);
    }
    if (activeMode === "lab") {
      onResize();
    }
  }
  tabLab.onclick = () => setMode("lab");
  tabAr.onclick = () => setMode("ar");

  // ==================== V2.1 Scientific Colormap LUT ====================
  const LUT_S_MPA = [0, 2, 5, 10, 15, 35, 75, 150, 260, 345];
  const LUT_S_POS = [0, 0.1, 0.2, 0.31, 0.42, 0.55, 0.68, 0.8, 0.91, 1.0];
  const LUT_RGB = [
    [38, 43, 51],
    [27, 62, 140],
    [0, 149, 217],
    [0, 200, 160],
    [50, 217, 88],
    [184, 230, 30],
    [255, 208, 20],
    [255, 106, 0],
    [240, 20, 36],
    [255, 84, 136],
  ];
  const LUT_EMIT = [0.02, 0.08, 0.16, 0.24, 0.32, 0.45, 0.62, 0.86, 1.15, 1.48];

  // Precompute dense 1024-entry lookup table for ultra-fast 60fps per-vertex coloring (0..350 MPa)
  const LUT_N = 1024;
  const lutR = new Float32Array(LUT_N);
  const lutG = new Float32Array(LUT_N);
  const lutB = new Float32Array(LUT_N);
  const lutE = new Float32Array(LUT_N);
  for (let i = 0; i < LUT_N; i++) {
    const mpa = (i / (LUT_N - 1)) * 350.0;
    let seg = LUT_S_MPA.length - 2;
    for (let k = 0; k < LUT_S_MPA.length - 1; k++) {
      if (mpa <= LUT_S_MPA[k + 1]) {
        seg = k;
        break;
      }
    }
    const f = Math.max(0, Math.min(1, (mpa - LUT_S_MPA[seg]) / (LUT_S_MPA[seg + 1] - LUT_S_MPA[seg])));
    lutR[i] = (LUT_RGB[seg][0] + (LUT_RGB[seg + 1][0] - LUT_RGB[seg][0]) * f) / 255.0;
    lutG[i] = (LUT_RGB[seg][1] + (LUT_RGB[seg + 1][1] - LUT_RGB[seg][1]) * f) / 255.0;
    lutB[i] = (LUT_RGB[seg][2] + (LUT_RGB[seg + 1][2] - LUT_RGB[seg][2]) * f) / 255.0;
    lutE[i] = LUT_EMIT[seg] + (LUT_EMIT[seg + 1] - LUT_EMIT[seg]) * f;
  }

  function sampleLutIdx(mpa) {
    if (mpa <= 0) return 0;
    if (mpa >= 350) return LUT_N - 1;
    return (mpa * ((LUT_N - 1) / 350.0)) | 0;
  }

  // ==================== Three.js Scene & Custom Stress Shader ====================
  const canvas = $("lab-canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 60);

  // Studio Lights
  scene.add(new THREE.HemisphereLight(0xdce9f8, 0x1a222d, 0.95));
  const keyLight = new THREE.DirectionalLight(0xfff8ef, 1.35);
  keyLight.position.set(5.0, 7.5, 4.5);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x7cc8ff, 0.65);
  rimLight.position.set(-5.0, 4.0, -5.0);
  scene.add(rimLight);

  // Ground floor grid + dark reflective pad at Y = 0
  const floorGeo = new THREE.CircleGeometry(7.2, 64);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x141b24, roughness: 0.72, metalness: 0.18 });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.y = -0.002;
  scene.add(floorMesh);

  const grid = new THREE.GridHelper(10, 20, 0x2d435a, 0x1b2735);
  grid.position.y = 0.0005;
  scene.add(grid);

  // 4 Dynamic Tire Contact Force Glow Rings on Y = 0.003
  const contactRings = [];
  for (let i = 0; i < 4; i++) {
    const g = new THREE.RingGeometry(0.11, 0.27, 28);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshBasicMaterial({ color: 0xff8b3d, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.y = 0.003;
    scene.add(mesh);
    contactRings.push(mesh);
  }

  // Custom WebGL1-compatible metallic + incandescent stress tube shader (zero alpha sort bugs!)
  const beamShaderMat = new THREE.ShaderMaterial({
    uniforms: {
      uLight1: { value: new THREE.Vector3(0.55, 0.75, 0.36).normalize() },
      uLight2: { value: new THREE.Vector3(-0.6, 0.45, -0.66).normalize() },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aEmit;
      attribute float aVis;
      varying vec3 vColor;
      varying float vEmit;
      varying float vVis;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      void main() {
        vColor = aColor;
        vEmit = aEmit;
        vVis = aVis;
        vNormalW = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 uLight1;
      uniform vec3 uLight2;
      varying vec3 vColor;
      varying float vEmit;
      varying float vVis;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(vViewPos);
        float d1 = max(dot(N, uLight1), 0.0);
        float d2 = max(dot(N, uLight2), 0.0);
        vec3 H1 = normalize(uLight1 + V);
        float spec = pow(max(dot(N, H1), 0.0), 28.0) * 0.42;
        float rim = pow(1.0 - max(dot(N, V), 0.0), 2.4) * 0.20;
        vec3 lit = vColor * (0.34 + 0.68 * d1 + 0.24 * d2) + vec3(spec + rim * 0.6);
        vec3 activeCol = lit + vColor * (vEmit * 0.46);
        vec3 ghostCol = vec3(0.11, 0.145, 0.19) * (0.55 + 0.45 * d1) + vec3(spec * 0.18);
        vec3 finalCol = mix(ghostCol, activeCol, vVis);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });

  // Materials for chassis non-beam context (dim cleanly during X-ray mode!)
  const wheelRubberMat = new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.85, metalness: 0.05, transparent: true, opacity: 0.94 });
  const wheelRimMat = new THREE.MeshStandardMaterial({ color: 0x7c8692, roughness: 0.35, metalness: 0.72, transparent: true, opacity: 0.95 });
  const wheelGoldRingMat = new THREE.MeshStandardMaterial({ color: 0xd4a44a, roughness: 0.3, metalness: 0.78, transparent: true, opacity: 0.95 });
  const shockGoldMat = new THREE.MeshStandardMaterial({ color: 0xdfa73c, roughness: 0.28, metalness: 0.75, transparent: true, opacity: 0.96 });
  const shockRodMat = new THREE.MeshStandardMaterial({ color: 0xd6dee6, roughness: 0.16, metalness: 0.92, transparent: true, opacity: 0.96 });
  const linkSteelMat = new THREE.MeshStandardMaterial({ color: 0x8d9aa8, roughness: 0.32, metalness: 0.68, transparent: true, opacity: 0.9 });
  const silhouetteMat = new THREE.MeshStandardMaterial({ color: 0x26313d, roughness: 0.65, metalness: 0.25, transparent: true, opacity: 0.34, depthWrite: false });

  // ==================== Orbit + Zoom + Tap Camera Controller ====================
  const camState = {
    theta: 0.64,
    phi: 1.18,
    radius: 4.55,
    target: new THREE.Vector3(0.0, 0.62, 0.0),
    goalTheta: null,
    goalPhi: null,
    goalRadius: null,
    goalTarget: null,
  };

  function updateCamera() {
    if (camState.goalTarget) {
      camState.target.lerp(camState.goalTarget, 0.14);
      camState.theta += (camState.goalTheta - camState.theta) * 0.14;
      camState.phi += (camState.goalPhi - camState.phi) * 0.14;
      camState.radius += (camState.goalRadius - camState.radius) * 0.14;
      if (
        camState.target.distanceTo(camState.goalTarget) < 0.008 &&
        Math.abs(camState.radius - camState.goalRadius) < 0.015
      ) {
        camState.goalTarget = null;
      }
    }
    const sinP = Math.sin(camState.phi);
    camera.position.set(
      camState.target.x + camState.radius * sinP * Math.cos(camState.theta),
      camState.target.y + camState.radius * Math.cos(camState.phi),
      camState.target.z + camState.radius * sinP * Math.sin(camState.theta)
    );
    camera.lookAt(camState.target);
  }

  function defaultRadius() {
    const stage = $("lab-stage");
    const asp = stage.clientWidth / Math.max(1, stage.clientHeight);
    return asp < 0.8 ? 6.0 : 4.55;
  }

  function resetCamera() {
    camState.goalTheta = 0.64;
    camState.goalPhi = 1.18;
    camState.goalRadius = defaultRadius();
    camState.goalTarget = new THREE.Vector3(0.0, 0.62, 0.0);
  }

  // Pointer & Multi-touch Gesture Handling
  const pointers = new Map();
  let dragStart = null;
  let movedDist = 0;
  let lastPinchDist = 0;

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    camState.goalTarget = null;
    if (pointers.size === 1) {
      dragStart = { x: e.clientX, y: e.clientY, t: performance.now(), btn: e.button };
      movedDist = 0;
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      dragStart = null;
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;

    if (pointers.size === 1) {
      movedDist += Math.hypot(dx, dy);
      if (dragStart && dragStart.btn === 2) {
        // Right-button pan
        const right = new THREE.Vector3().subVectors(camera.position, camState.target).cross(new THREE.Vector3(0, 1, 0)).normalize();
        const panScale = camState.radius * 0.0014;
        camState.target.addScaledVector(right, dx * panScale);
        camState.target.y = Math.max(0.08, camState.target.y + dy * panScale);
      } else {
        camState.theta += dx * 0.0085;
        camState.phi = Math.max(0.14, Math.min(Math.PI * 0.492, camState.phi - dy * 0.0075));
      }
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDist > 4) {
        camState.radius = Math.max(1.25, Math.min(9.5, camState.radius * (lastPinchDist / Math.max(4, d))));
      }
      lastPinchDist = d;
    }
  });

  function onPointerEnd(e) {
    const wasTap = pointers.size === 1 && dragStart && movedDist < 9 && performance.now() - dragStart.t < 360;
    const tapX = e.clientX;
    const tapY = e.clientY;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) lastPinchDist = 0;
    if (wasTap) {
      handleTapPick(tapX, tapY);
    }
  }
  canvas.addEventListener("pointerup", onPointerEnd);
  canvas.addEventListener("pointercancel", onPointerEnd);
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      camState.goalTarget = null;
      const factor = Math.exp(e.deltaY * 0.0011);
      camState.radius = Math.max(1.25, Math.min(9.5, camState.radius * factor));
    },
    { passive: false }
  );

  // ==================== Vehicle Geometry Construction ====================
  let geomData = null;
  const postureCache = {};
  let currentTag = "left1";
  let curBin = null;

  // 9 rigid beam groups + 4 wheel groups + link cylinders
  const bodyGroups = []; // 0..8
  const beamMeshes = []; // 0..8 (raycast targets)
  const wheelGroups = []; // 0..3
  const beamVertRefs = []; // length 1103: { bIdx, vStart, vCount }
  const linkCyls = []; // per corner: { coil, rod, upA, upB, tie, half }
  let selectionSheath = null;
  let selectedBi = -1;

  const UP_Y = new THREE.Vector3(0, 1, 0);
  const TMP_A = new THREE.Vector3();
  const TMP_B = new THREE.Vector3();
  const TMP_MID = new THREE.Vector3();
  const TMP_DIR = new THREE.Vector3();
  const TMP_Q = new THREE.Quaternion();

  function buildWheelMesh() {
    const g = new THREE.Group();
    // Wheel spin axis is local Y (calc space axle = +/-Y)
    const tireGeo = new THREE.CylinderGeometry(0.388, 0.388, 0.25, 24, 1, false);
    const tire = new THREE.Mesh(tireGeo, wheelRubberMat);
    g.add(tire);
    const rimGeo = new THREE.CylinderGeometry(0.225, 0.225, 0.258, 18);
    const rim = new THREE.Mesh(rimGeo, wheelRimMat);
    g.add(rim);
    const ringGeo = new THREE.CylinderGeometry(0.242, 0.242, 0.261, 18, 1, true);
    const ring = new THREE.Mesh(ringGeo, wheelGoldRingMat);
    g.add(ring);
    return g;
  }

  function makeUnitCyl(radius, mat, segs) {
    const geo = new THREE.CylinderGeometry(radius, radius, 1.0, segs || 8);
    return new THREE.Mesh(geo, mat);
  }

  function orientCyl(mesh, ax, ay, az, bx, by, bz) {
    TMP_A.set(ax, ay, az);
    TMP_B.set(bx, by, bz);
    TMP_DIR.subVectors(TMP_B, TMP_A);
    const len = TMP_DIR.length();
    if (len < 1e-5) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    TMP_MID.addVectors(TMP_A, TMP_B).multiplyScalar(0.5);
    mesh.position.copy(TMP_MID);
    mesh.quaternion.setFromUnitVectors(UP_Y, TMP_DIR.divideScalar(len));
    mesh.scale.set(1, len, 1);
  }

  function buildVehicleFromGeometry(data) {
    geomData = data;
    const beams = data.beams;
    const SEGS = 8; // 8-sided smooth-shaded tubes: ultra-crisp & fast on mobile!

    for (let b = 0; b < 9; b++) {
      const grp = new THREE.Group();
      scene.add(grp);
      bodyGroups.push(grp);
    }

    // Subtle translucent chassis context silhouettes inside body group (seats, engine, radiator, spare wheel)
    const seatGeo = new THREE.BoxGeometry(0.46, 0.38, 0.72);
    for (const sy of [-0.28, 0.28]) {
      const seat = new THREE.Mesh(seatGeo, silhouetteMat);
      seat.position.set(-0.08, sy, 0.68);
      bodyGroups[0].add(seat);
    }
    const eng = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.44, 0.46), silhouetteMat);
    eng.position.set(-1.12, 0.0, 0.56);
    bodyGroups[0].add(eng);
    const rad = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.54, 0.34), silhouetteMat);
    rad.position.set(1.06, 0.0, 0.64);
    bodyGroups[0].add(rad);

    // Group beam indices by rigid body 0..8
    const byBody = Array.from({ length: 9 }, () => []);
    for (let bi = 0; bi < beams.length; bi++) {
      byBody[beams[bi].b].push(bi);
    }

    for (let b = 0; b < 9; b++) {
      const list = byBody[b];
      const vertsPerBeam = SEGS * 2;
      const trisPerBeam = SEGS * 2;
      const pos = new Float32Array(list.length * vertsPerBeam * 3);
      const nrm = new Float32Array(list.length * vertsPerBeam * 3);
      const col = new Float32Array(list.length * vertsPerBeam * 3);
      const emit = new Float32Array(list.length * vertsPerBeam);
      const vis = new Float32Array(list.length * vertsPerBeam);
      const idx = new Uint32Array(list.length * trisPerBeam * 3);
      const faceToBeam = new Int32Array(list.length * trisPerBeam);

      let vOff = 0;
      let fOff = 0;
      const vI = new THREE.Vector3();
      const vJ = new THREE.Vector3();
      const ax = new THREE.Vector3();
      const ref = new THREE.Vector3();
      const uVec = new THREE.Vector3();
      const wVec = new THREE.Vector3();

      for (const bi of list) {
        const bm = beams[bi];
        vI.set(bm.i[0], bm.i[1], bm.i[2]);
        vJ.set(bm.j[0], bm.j[1], bm.j[2]);
        ax.subVectors(vJ, vI);
        const L = ax.length();
        if (L > 1e-6) ax.divideScalar(L);
        else ax.set(0, 0, 1);
        ref.set(Math.abs(ax.z) < 0.9 ? 0 : 1, 0, Math.abs(ax.z) < 0.9 ? 1 : 0);
        uVec.crossVectors(ax, ref).normalize();
        wVec.crossVectors(ax, uVec).normalize();

        const r = Math.max(0.0085, bm.r);
        beamVertRefs[bi] = { bIdx: b, vStart: vOff, segs: SEGS };

        for (let s = 0; s < SEGS; s++) {
          const ang = (s / SEGS) * Math.PI * 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const nx = uVec.x * ca + wVec.x * sa;
          const ny = uVec.y * ca + wVec.y * sa;
          const nz = uVec.z * ca + wVec.z * sa;

          const vi0 = vOff + s;
          const vi1 = vOff + SEGS + s;
          pos[vi0 * 3] = vI.x + nx * r;
          pos[vi0 * 3 + 1] = vI.y + ny * r;
          pos[vi0 * 3 + 2] = vI.z + nz * r;
          nrm[vi0 * 3] = nx;
          nrm[vi0 * 3 + 1] = ny;
          nrm[vi0 * 3 + 2] = nz;

          pos[vi1 * 3] = vJ.x + nx * r;
          pos[vi1 * 3 + 1] = vJ.y + ny * r;
          pos[vi1 * 3 + 2] = vJ.z + nz * r;
          nrm[vi1 * 3] = nx;
          nrm[vi1 * 3 + 1] = ny;
          nrm[vi1 * 3 + 2] = nz;

          vis[vi0] = 1.0;
          vis[vi1] = 1.0;
        }

        for (let s = 0; s < SEGS; s++) {
          const sn = (s + 1) % SEGS;
          const a0 = vOff + s;
          const a1 = vOff + sn;
          const b0 = vOff + SEGS + s;
          const b1 = vOff + SEGS + sn;
          idx[fOff * 3] = a0;
          idx[fOff * 3 + 1] = a1;
          idx[fOff * 3 + 2] = b1;
          faceToBeam[fOff++] = bi;
          idx[fOff * 3] = a0;
          idx[fOff * 3 + 1] = b1;
          idx[fOff * 3 + 2] = b0;
          faceToBeam[fOff++] = bi;
        }
        vOff += vertsPerBeam;
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
      geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
      geo.setAttribute("aEmit", new THREE.BufferAttribute(emit, 1));
      geo.setAttribute("aVis", new THREE.BufferAttribute(vis, 1));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, beamShaderMat);
      mesh.userData.faceToBeam = faceToBeam;
      bodyGroups[b].add(mesh);
      beamMeshes.push(mesh);
    }

    // 4 wheels & dynamic articulated suspension links/shocks
    for (let k = 0; k < 4; k++) {
      const wg = buildWheelMesh();
      scene.add(wg);
      wheelGroups.push(wg);

      const coil = makeUnitCyl(0.036, shockGoldMat, 12);
      const rod = makeUnitCyl(0.014, shockRodMat, 8);
      const upA = makeUnitCyl(0.012, linkSteelMat, 8);
      const upB = makeUnitCyl(0.012, linkSteelMat, 8);
      const tie = makeUnitCyl(0.010, linkSteelMat, 8);
      const half = makeUnitCyl(0.015, wheelRimMat, 8);
      scene.add(coil, rod, upA, upB, tie, half);
      linkCyls.push({ coil, rod, upA, upB, tie, half });
    }

    // Glowing highlight sheath for selected tube
    const shGeo = new THREE.CylinderGeometry(1.0, 1.0, 1.0, 14, 1, true);
    const shMat = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.92, depthTest: false });
    selectionSheath = new THREE.Mesh(shGeo, shMat);
    selectionSheath.visible = false;
    selectionSheath.renderOrder = 10;
    scene.add(selectionSheath);
  }

  // ==================== Binary Timeline Parser ====================
  function parseBinaryTimeline(buf) {
    const dv = new DataView(buf);
    const nFrames = dv.getUint16(6, true);
    const nBeams = dv.getUint16(8, true);
    const nTf = dv.getUint16(10, true); // 13
    const nLinkPts = dv.getUint16(12, true); // 36

    let off = 16;
    const envU16 = new Uint16Array(buf, off, nBeams * 2);
    off += nBeams * 2 * 2;

    const frameStride = 8 * 4 + nTf * 7 * 4 + nLinkPts * 3 * 4 + nBeams * 2 * 2;
    const frames = new Array(nFrames);
    for (let f = 0; f < nFrames; f++) {
      const fOff = off + f * frameStride;
      const metrics = new Float32Array(buf, fOff, 8);
      const tfs = new Float32Array(buf, fOff + 32, nTf * 7);
      const links = new Float32Array(buf, fOff + 32 + nTf * 7 * 4, nLinkPts * 3);
      const stressU16 = new Uint16Array(buf, fOff + 32 + nTf * 7 * 4 + nLinkPts * 3 * 4, nBeams * 2);
      frames[f] = { tMs: metrics[0], metrics, tfs, links, stressU16 };
    }
    return { nFrames, nBeams, envU16, frames };
  }

  async function loadPosture(tag) {
    currentTag = tag;
    for (const btn of document.querySelectorAll(".posture-pills .pill")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.posture === tag));
    }

    if (!postureCache[tag]) {
      $("loading-text").textContent = `正在加载 ${geomData.postures[tag].short} 全程 350 ms 应力数据…`;
      $("loading-mask").classList.remove("hide");
      const resp = await fetch(geomData.postures[tag].bin);
      const buf = await resp.arrayBuffer();
      postureCache[tag] = parseBinaryTimeline(buf);
      $("loading-mask").classList.add("hide");
    }
    curBin = postureCache[tag];
    $("time-slider").max = String(curBin.nFrames - 1);
    renderEventChips(tag);

    // Start smoothly near peak or t=0 (start at t=0 if playing, or refresh current frame)
    if (playState.frameFloat > curBin.nFrames - 1) playState.frameFloat = 0;
    applyFrame(playState.frameFloat);
    if (selectedBi >= 0) updateInspectorContent(selectedBi);
  }

  function renderEventChips(tag) {
    const row = $("events-row");
    row.innerHTML = "";
    const meta = geomData.postures[tag];
    meta.events.forEach((ev) => {
      const btn = document.createElement("button");
      btn.className = "ev-chip";
      btn.textContent = `${ev.t.toFixed(1)}ms · ${ev.name}`;
      btn.onclick = () => {
        jumpToTimeMs(ev.t);
        setPlaying(false);
      };
      row.appendChild(btn);
    });
  }

  function findClosestFrameForMs(tMs) {
    if (!curBin) return 0;
    let best = 0;
    let bestD = 1e9;
    for (let i = 0; i < curBin.nFrames; i++) {
      const d = Math.abs(curBin.frames[i].tMs - tMs);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  function jumpToTimeMs(tMs) {
    const idx = findClosestFrameForMs(tMs);
    playState.frameFloat = idx;
    $("time-slider").value = String(idx);
    applyFrame(idx);
  }

  // ==================== Playback & State Application ====================
  const playState = {
    playing: true,
    speed: 0.5, // 1.0x = 350ms takes ~6s (cinematic engineering replay), 0.5x = 12s, 0.25x = 24s
    frameFloat: 0.0,
    envelopeMode: false,
    xrayThreshold: 0.0,
    lastTs: performance.now(),
  };

  function setPlaying(p) {
    playState.playing = p;
    $("btn-play").textContent = p ? "⏸" : "▶";
  }

  const Q0 = new THREE.Quaternion();
  const Q1 = new THREE.Quaternion();

  function applyFrame(fFloat) {
    if (!curBin || !geomData) return;
    const maxF = curBin.nFrames - 1;
    const clamped = Math.max(0, Math.min(maxF, fFloat));
    const i0 = Math.floor(clamped);
    const i1 = Math.min(maxF, i0 + 1);
    const alpha = clamped - i0;

    const F0 = curBin.frames[i0];
    const F1 = curBin.frames[i1];

    // 1. Update 9 beam rigid-body groups + 4 wheel groups (smooth lerp + slerp)
    for (let k = 0; k < 13; k++) {
      const o = k * 7;
      const tx = F0.tfs[o] + (F1.tfs[o] - F0.tfs[o]) * alpha;
      const ty = F0.tfs[o + 1] + (F1.tfs[o + 1] - F0.tfs[o + 1]) * alpha;
      const tz = F0.tfs[o + 2] + (F1.tfs[o + 2] - F0.tfs[o + 2]) * alpha;
      Q0.set(F0.tfs[o + 3], F0.tfs[o + 4], F0.tfs[o + 5], F0.tfs[o + 6]);
      Q1.set(F1.tfs[o + 3], F1.tfs[o + 4], F1.tfs[o + 5], F1.tfs[o + 6]);
      Q0.slerp(Q1, alpha);
      const targetGrp = k < 9 ? bodyGroups[k] : wheelGroups[k - 9];
      targetGrp.position.set(tx, ty, tz);
      targetGrp.quaternion.copy(Q0);
    }

    // 2. Update 4 corners articulated shocks / upper arms / tie rods / halfshafts
    for (let k = 0; k < 4; k++) {
      const base = k * 27; // 9 points * 3 floats
      const pt = (pIdx) => {
        const j = base + pIdx * 3;
        return [
          F0.links[j] + (F1.links[j] - F0.links[j]) * alpha,
          F0.links[j + 1] + (F1.links[j + 1] - F0.links[j + 1]) * alpha,
          F0.links[j + 2] + (F1.links[j + 2] - F0.links[j + 2]) * alpha,
        ];
      };
      const eye = pt(0), top = pt(1), u11 = pt(2), u12 = pt(3), u13 = pt(4), tie6 = pt(5), tie17 = pt(6), diff = pt(7), hub = pt(8);
      const lc = linkCyls[k];
      // Coil covers upper 68% of shock span; piston rod spans full eye->top
      const cx0 = eye[0] + (top[0] - eye[0]) * 0.24;
      const cy0 = eye[1] + (top[1] - eye[1]) * 0.24;
      const cz0 = eye[2] + (top[2] - eye[2]) * 0.24;
      const cx1 = eye[0] + (top[0] - eye[0]) * 0.88;
      const cy1 = eye[1] + (top[1] - eye[1]) * 0.88;
      const cz1 = eye[2] + (top[2] - eye[2]) * 0.88;
      orientCyl(lc.coil, cx0, cy0, cz0, cx1, cy1, cz1);
      orientCyl(lc.rod, eye[0], eye[1], eye[2], top[0], top[1], top[2]);
      orientCyl(lc.upA, u11[0], u11[1], u11[2], u12[0], u12[1], u12[2]);
      orientCyl(lc.upB, u11[0], u11[1], u11[2], u13[0], u13[1], u13[2]);
      orientCyl(lc.tie, tie6[0], tie6[1], tie6[2], tie17[0], tie17[1], tie17[2]);
      orientCyl(lc.half, diff[0], diff[1], diff[2], hub[0], hub[1], hub[2]);

      // Update floor contact glow ring under each wheel
      const wPos = wheelGroups[k].position;
      const fz = F0.metrics[1 + k] + (F1.metrics[1 + k] - F0.metrics[1 + k]) * alpha;
      const ring = contactRings[k];
      ring.position.set(wPos.x, 0.003, wPos.z);
      const intensity = Math.min(1.0, Math.max(0.0, fz / 5.2));
      ring.material.opacity = playState.envelopeMode ? 0.14 : intensity * 0.72;
      const sc = 0.72 + intensity * 0.65;
      ring.scale.set(sc, 1, sc);
      ring.material.color.setHex(fz > 4.2 ? 0xff4c75 : 0xffa03a);
      $("fz-" + k).textContent = fz.toFixed(1);
    }

    // 3. Update V2.1 continuous I->J vertex colors + X-Ray visibility across all 1,103 beams
    const useEnv = playState.envelopeMode;
    const thr = playState.xrayThreshold;
    const s0 = F0.stressU16;
    const s1 = F1.stressU16;
    const env = curBin.envU16;
    const nBeams = curBin.nBeams;

    for (let bi = 0; bi < nBeams; bi++) {
      let mI, mJ;
      if (useEnv) {
        mI = env[bi * 2] * 0.02;
        mJ = env[bi * 2 + 1] * 0.02;
      } else {
        mI = (s0[bi * 2] + (s1[bi * 2] - s0[bi * 2]) * alpha) * 0.02;
        mJ = (s0[bi * 2 + 1] + (s1[bi * 2 + 1] - s0[bi * 2 + 1]) * alpha) * 0.02;
      }
      const ref = beamVertRefs[bi];
      const geo = beamMeshes[ref.bIdx].geometry;
      const colArr = geo.attributes.aColor.array;
      const emArr = geo.attributes.aEmit.array;
      const visArr = geo.attributes.aVis.array;

      const idxI = sampleLutIdx(mI);
      const idxJ = sampleLutIdx(mJ);
      const rI = lutR[idxI], gI = lutG[idxI], bI = lutB[idxI], eI = lutE[idxI];
      const rJ = lutR[idxJ], gJ = lutG[idxJ], bJ = lutB[idxJ], eJ = lutE[idxJ];
      const vFlag = thr <= 0 || Math.max(mI, mJ) >= thr || bi === selectedBi ? 1.0 : 0.0;

      const segs = ref.segs;
      const v0 = ref.vStart;
      for (let s = 0; s < segs; s++) {
        const a = v0 + s;
        const b = v0 + segs + s;
        colArr[a * 3] = rI;
        colArr[a * 3 + 1] = gI;
        colArr[a * 3 + 2] = bI;
        emArr[a] = eI;
        visArr[a] = vFlag;

        colArr[b * 3] = rJ;
        colArr[b * 3 + 1] = gJ;
        colArr[b * 3 + 2] = bJ;
        emArr[b] = eJ;
        visArr[b] = vFlag;
      }
    }
    for (let b = 0; b < 9; b++) {
      const geo = beamMeshes[b].geometry;
      geo.attributes.aColor.needsUpdate = true;
      geo.attributes.aEmit.needsUpdate = true;
      geo.attributes.aVis.needsUpdate = true;
    }

    // Dim tires/shocks/silhouettes smoothly when X-ray filter is active!
    const xrayFade = thr > 0 ? 0.2 : 0.94;
    wheelRubberMat.opacity = xrayFade;
    wheelRimMat.opacity = xrayFade;
    wheelGoldRingMat.opacity = xrayFade;
    shockGoldMat.opacity = thr > 0 ? 0.28 : 0.96;
    shockRodMat.opacity = thr > 0 ? 0.25 : 0.96;
    linkSteelMat.opacity = thr > 0 ? 0.22 : 0.9;
    silhouetteMat.opacity = thr > 0 ? 0.08 : 0.34;

    // 4. Update Live HUD Readouts
    const tNow = F0.tMs + (F1.tMs - F0.tMs) * alpha;
    const pMeta = geomData.postures[currentTag];
    const armNow = useEnv ? pMeta.peak_arm_mpa : F0.metrics[5] + (F1.metrics[5] - F0.metrics[5]) * alpha;
    const frmNow = useEnv ? pMeta.peak_frame_mpa : F0.metrics[6] + (F1.metrics[6] - F0.metrics[6]) * alpha;

    $("hud-clock").textContent = useEnv ? "0–350 ms 峰值包络" : `t = ${tNow.toFixed(1).padStart(5, "0")} ms`;
    $("hud-arm").textContent = armNow.toFixed(1);
    $("hud-frame").textContent = frmNow.toFixed(1);
    $("hud-alert").classList.toggle("show", armNow >= 345.0);

    if (selectedBi >= 0) updateInspectorLiveStress(selectedBi, F0, F1, alpha);
  }

  // ==================== Raycast Tap Inspector ====================
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function handleTapPick(clientX, clientY) {
    if (!geomData) return;
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(beamMeshes, false);
    if (hits.length > 0) {
      const hit = hits[0];
      const bi = hit.object.userData.faceToBeam[hit.faceIndex];
      selectBeam(bi, false);
    }
  }

  function selectBeam(bi, focusCam) {
    selectedBi = bi;
    const bm = geomData.beams[bi];
    // Attach selection sheath directly to bm's rigid-body group in local calc coordinates!
    const vI = new THREE.Vector3(bm.i[0], bm.i[1], bm.i[2]);
    const vJ = new THREE.Vector3(bm.j[0], bm.j[1], bm.j[2]);
    const dir = new THREE.Vector3().subVectors(vJ, vI);
    const len = dir.length();
    const r = Math.max(0.011, bm.r) * 1.48;
    bodyGroups[bm.b].add(selectionSheath);
    selectionSheath.position.addVectors(vI, vJ).multiplyScalar(0.5);
    selectionSheath.quaternion.setFromUnitVectors(UP_Y, dir.normalize());
    selectionSheath.scale.set(r, Math.max(0.02, len), r);
    selectionSheath.visible = true;

    updateInspectorContent(bi);
    $("inspector").classList.add("show");
    applyFrame(playState.frameFloat);

    if (focusCam) {
      bodyGroups[bm.b].updateMatrixWorld(true);
      const worldMid = selectionSheath.position.clone().applyMatrix4(bodyGroups[bm.b].matrixWorld);
      const stage = $("lab-stage");
      const asp = stage.clientWidth / Math.max(1, stage.clientHeight);
      camState.goalTarget = worldMid.clone().lerp(new THREE.Vector3(0.4, 0.55, 0.0), 0.35);
      camState.goalRadius = asp < 0.8 ? 3.55 : 2.65;
      // Frame cleanly from front-3/4 angle looking straight into the glowing lower A-arm!
      camState.goalTheta = worldMid.z >= 0 ? 0.32 : -0.32;
      camState.goalPhi = 1.32;
    }
  }

  const TAG_INDEX = { horiz: 0, front1: 1, left1: 2 };

  function updateInspectorContent(bi) {
    const bm = geomData.beams[bi];
    const ti = TAG_INDEX[currentTag];
    $("ins-eid").textContent = `ANSYS BEAM188 · EID ${bm.eid}`;
    $("ins-name").textContent = bm.g;
    $("ins-spec").textContent = `${bm.s} · Q345B 钢材（屈服门槛 345 MPa）`;
    const pkMpa = bm.pk[ti];
    const pkMs = bm.pt[ti];
    $("ins-pk").textContent = `${pkMpa.toFixed(1)} MPa @ ${pkMs.toFixed(1)} ms`;
    $("ins-pk").style.color = pkMpa >= 345 ? "#ff688c" : "#f2f7fc";
    $("ins-jump").onclick = () => {
      playState.envelopeMode = false;
      $("btn-env").setAttribute("aria-pressed", "false");
      jumpToTimeMs(pkMs);
      setPlaying(false);
    };
  }

  function updateInspectorLiveStress(bi, F0, F1, alpha) {
    let mI, mJ;
    if (playState.envelopeMode) {
      mI = curBin.envU16[bi * 2] * 0.02;
      mJ = curBin.envU16[bi * 2 + 1] * 0.02;
    } else {
      mI = (F0.stressU16[bi * 2] + (F1.stressU16[bi * 2] - F0.stressU16[bi * 2]) * alpha) * 0.02;
      mJ = (F0.stressU16[bi * 2 + 1] + (F1.stressU16[bi * 2 + 1] - F0.stressU16[bi * 2 + 1]) * alpha) * 0.02;
    }
    const mx = Math.max(mI, mJ);
    $("ins-cur").textContent = `${mx.toFixed(1)} MPa (${mI.toFixed(0)}/${mJ.toFixed(0)})`;
    $("ins-cur").style.color = mx >= 345 ? "#ff688c" : mx >= 150 ? "#ff9838" : "#eef4fa";
  }

  // ==================== UI Controls Wiring ====================
  for (const btn of document.querySelectorAll(".posture-pills .pill")) {
    btn.onclick = () => loadPosture(btn.dataset.posture);
  }

  $("btn-env").onclick = () => {
    playState.envelopeMode = !playState.envelopeMode;
    $("btn-env").setAttribute("aria-pressed", String(playState.envelopeMode));
    if (playState.envelopeMode) setPlaying(false);
    applyFrame(playState.frameFloat);
  };

  $("btn-focus").onclick = () => {
    if (!geomData) return;
    const pMeta = geomData.postures[currentTag];
    playState.envelopeMode = false;
    $("btn-env").setAttribute("aria-pressed", "false");
    jumpToTimeMs(pMeta.peak_arm_ms);
    setPlaying(false);
    selectBeam(pMeta.peak_arm_bi, true);
  };

  $("btn-reset").onclick = () => resetCamera();

  $("ins-close").onclick = () => {
    selectedBi = -1;
    selectionSheath.visible = false;
    $("inspector").classList.remove("show");
    applyFrame(playState.frameFloat);
  };

  $("btn-play").onclick = () => {
    if (playState.envelopeMode) {
      playState.envelopeMode = false;
      $("btn-env").setAttribute("aria-pressed", "false");
    }
    setPlaying(!playState.playing);
  };

  const SPEEDS = [0.25, 0.5, 1.0];
  let speedIdx = 1;
  $("btn-speed").onclick = () => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    playState.speed = SPEEDS[speedIdx];
    $("btn-speed").textContent = `${playState.speed}×`;
  };

  $("time-slider").addEventListener("input", (e) => {
    if (playState.envelopeMode) {
      playState.envelopeMode = false;
      $("btn-env").setAttribute("aria-pressed", "false");
    }
    setPlaying(false);
    playState.frameFloat = parseFloat(e.target.value);
    applyFrame(playState.frameFloat);
  });

  $("xray-slider").addEventListener("input", (e) => {
    playState.xrayThreshold = parseFloat(e.target.value);
    $("xray-val").textContent = playState.xrayThreshold <= 0 ? "全部显示" : `≥ ${playState.xrayThreshold} MPa`;
    applyFrame(playState.frameFloat);
  });

  // ==================== Resize & Animation Loop ====================
  function onResize() {
    const stage = $("lab-stage");
    const w = Math.max(1, stage.clientWidth);
    const h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", onResize);

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - playState.lastTs) * 0.001);
    playState.lastTs = now;
    if (activeMode !== "lab") return;

    if (curBin && playState.playing && !playState.envelopeMode) {
      // 140 frames @ 24 fps * speed (so 0.5x takes ~11.7s, 1.0x takes ~5.8s)
      playState.frameFloat += dt * 24.0 * playState.speed;
      if (playState.frameFloat >= curBin.nFrames - 1) {
        playState.frameFloat = 0;
      }
      $("time-slider").value = playState.frameFloat.toFixed(2);
      applyFrame(playState.frameFloat);
    }

    updateCamera();
    renderer.render(scene, camera);
  }

  // ==================== Bootstrap ====================
  async function init() {
    onResize();
    camState.radius = defaultRadius();
    updateCamera();
    requestAnimationFrame(tick);

    const params = new URLSearchParams(location.search);
    if (params.get("model") === "bare") {
      arKey = "bare";
      setMode("ar");
    } else if (params.get("model") === "full") {
      arKey = "full";
      setMode("ar");
    } else if (params.get("mode") === "ar") {
      setMode("ar");
    }

    try {
      const res = await fetch("./lab_geometry.json");
      const data = await res.json();
      buildVehicleFromGeometry(data);
      const startTag = params.get("posture");
      await loadPosture(startTag && data.postures[startTag] ? startTag : "left1");
      // Land initially on the dramatic 86.5 ms peak instant if paused, or start smooth playback from t=0!
      if (params.get("at") === "peak") {
        const pm = data.postures[currentTag];
        jumpToTimeMs(pm.peak_arm_ms);
        setPlaying(false);
        selectBeam(pm.peak_arm_bi, true);
      }
    } catch (err) {
      $("loading-text").textContent = "数据加载失败：" + (err && err.message ? err.message : String(err));
    }
  }

  init();
})();
