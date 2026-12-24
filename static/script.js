// ============================================================
//  螺旋登山 — 3D 前端（Three.js）
//  與 app.py 的 /get_state 輪詢同步，含鏡頭聚焦、逐格移動動畫、
//  高度分層裝飾（森林 → 岩壁 → 雲線 → Snow Summit）。
// ============================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';

// ---------- 常量（與後端 app.py 同步） ----------
const PATH_LENGTH = 84;
const CELLS_PER_LOOP = 14;          // 每圈 14 格，共 6 圈
const BASE_RADIUS = 34;
const TOP_RADIUS = 9;
const MOUNTAIN_HEIGHT = 58;
const START_ANGLE = -Math.PI / 2;
const TRAIL_OFFSET = 1.4;           // 步道貼在山體外側
const PLAYER_COLORS = [0xe74c3c, 0x3498db, 0x2ecc71, 0xf1c40f, 0x9b59b6, 0xe67e22, 0x1abc9c, 0xfd79a8, 0x7f8c8d, 0x34495e];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ---------- 路徑數學 ----------
const progress = i => i / (PATH_LENGTH - 1);
const smooth = t => t * t * (3 - 2 * t);
const pathRadiusAt = t => BASE_RADIUS + (TOP_RADIUS - BASE_RADIUS) * smooth(t);
const pathHeightAt = t => MOUNTAIN_HEIGHT * Math.pow(t, 1.12);

function pathPoint(i, out) {
    const t = progress(clamp(i, 0, PATH_LENGTH - 1));
    const a = START_ANGLE + (i / CELLS_PER_LOOP) * Math.PI * 2;
    const r = pathRadiusAt(t);
    out = out || new THREE.Vector3();
    out.set(Math.cos(a) * r, pathHeightAt(t), Math.sin(a) * r);
    return out;
}

function trailPoint(i, out) {
    const p = pathPoint(i, out);
    const r = Math.hypot(p.x, p.z) || 1;
    const s = (r + TRAIL_OFFSET) / r;
    out.set(p.x * s, p.y, p.z * s);
    return out;
}

function zoneOf(i) {
    const t = progress(i);
    if (t < 0.30) return '森林帶';
    if (t < 0.58) return '岩壁帶';
    if (t < 0.80) return '雲線帶';
    return '登顶雪带';
}

const lateralOffset = pid => (((pid - 1) % 6) - 2.5) * 0.06; // 同格站位錯開

// ---------- DOM ----------
const $ = id => document.getElementById(id);
const dom = {
    container: $('scene-container'),
    turnBanner: $('turn-banner'),
    playerList: $('player-list'),
    messageLog: $('message-log'),
    elevMarkers: $('elevation-markers'),
    diceValue: $('dice-value'),
    rollBtn: $('roll-dice-btn'),
    resetBtn: $('reset-game-btn'),
    resetSection: $('reset-request-section'),
    agreeBtn: $('agree-reset-btn'),
    disagreeBtn: $('disagree-reset-btn'),
    selfStatus: $('self-status'),
    banner: $('zone-banner'),
    modal: $('player-info-modal'),
    modalPlayerId: $('player-id'),
    nameInput: $('player-name-input'),
    joinBtn: $('join-game-btn'),
    playerInfo: $('player-info'),
};

// ---------- Three.js 基礎 ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
dom.container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xd7ecfa, 170, 470);

function gradientTexture() {
    const c = document.createElement('canvas');
    c.width = 16; c.height = 512;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#3f7fd0');
    grad.addColorStop(0.55, '#9fd0f0');
    grad.addColorStop(0.82, '#e4f2fb');
    grad.addColorStop(1.0, '#f8fcff');
    g.fillStyle = grad;
    g.fillRect(0, 0, 16, 512);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
scene.background = gradientTexture();

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 1200);
const OVERVIEW_POS = new THREE.Vector3(80, 68, 80);
const OVERVIEW_TARGET = new THREE.Vector3(0, MOUNTAIN_HEIGHT * 0.42, 0);
camera.position.copy(OVERVIEW_POS);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(OVERVIEW_TARGET);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 8;
controls.maxDistance = 260;

scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x44603f, 0.9));
const sun = new THREE.DirectionalLight(0xfff1cf, 1.8);
sun.position.set(95, 150, 60);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 130, bottom: -40, far: 420 });
scene.add(sun);

// ---------- 山體（低多邊形 + 分層VERTEX COLOR） ----------
function mountainColor(t, out) {
    const c = out || new THREE.Color();
    const forestA = new THREE.Color(0x2f5d33), forestB = new THREE.Color(0x5f8f4a);
    const rockA = new THREE.Color(0x8a7357), rockB = new THREE.Color(0x9aa0a8);
    const snowA = new THREE.Color(0xdde3e8), snowB = new THREE.Color(0xf5f8fb);
    if (t < 0.30) c.copy(forestA).lerp(forestB, t / 0.30);
    else if (t < 0.58) c.copy(rockA).lerp(rockB, (t - 0.30) / 0.28);
    else if (t < 0.80) c.copy(rockB).lerp(snowA, (t - 0.58) / 0.22);
    else c.copy(snowA).lerp(snowB, (t - 0.80) / 0.20);
    return c;
}

function buildMountain() {
    const RINGS = 110, SEGS = 120;
    const positions = [], colors = [], indices = [];
    const col = new THREE.Color();
    for (let j = 0; j < RINGS; j++) {
        const t = j / (RINGS - 1);
        const baseR = pathRadiusAt(t) + TRAIL_OFFSET + 0.6;
        for (let k = 0; k <= SEGS; k++) {
            const a = (k / SEGS) * Math.PI * 2;
            const jitter = 1
                + 0.050 * Math.sin(3 * a + t * 18)
                + 0.035 * Math.sin(7 * a - t * 29)
                + 0.020 * Math.sin(11 * a + t * 7);
            const r = baseR * jitter;
            const y = pathHeightAt(t) + 0.6 * Math.sin(5 * a + t * 40);
            positions.push(Math.cos(a) * r, y, Math.sin(a) * r);
            mountainColor(t, col);
            const shade = 0.92 + 0.08 * Math.sin(a * 13 + t * 50); // 細微明暗
            colors.push(col.r * shade, col.g * shade, col.b * shade);
        }
    }
    for (let j = 0; j < RINGS - 1; j++) {
        for (let k = 0; k < SEGS; k++) {
            const a = j * (SEGS + 1) + k;
            const b = a + SEGS + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    // 山底圓盤
    const centerIdx = positions.length / 3;
    positions.push(0, 0, 0);
    colors.push(0.16, 0.30, 0.18);
    const firstRing = 0;
    for (let k = 0; k < SEGS; k++) indices.push(centerIdx, k + 1, firstRing + k);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.95, flatShading: true,
    }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
}
scene.add(buildMountain());

const ground = new THREE.Mesh(
    new THREE.CircleGeometry(240, 64),
    new THREE.MeshStandardMaterial({ color: 0x5d9a52, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.25;
ground.receiveShadow = true;
scene.add(ground);

// ---------- 登山步道 ----------
const trailPts = [];
for (let i = 0; i < PATH_LENGTH; i++) trailPts.push(trailPoint(i));
const trailCurve = new THREE.CatmullRomCurve3(trailPts);
const trailMesh = new THREE.Mesh(
    new THREE.TubeGeometry(trailCurve, 720, 0.5, 8, false),
    new THREE.MeshStandardMaterial({ color: 0xc9a06a, roughness: 0.9 })
);
trailMesh.castShadow = true;
trailMesh.receiveShadow = true;
scene.add(trailMesh);

const padGeo = new THREE.CylinderGeometry(1.15, 1.35, 0.35, 10);
const padMats = {
    normalA: new THREE.MeshStandardMaterial({ color: 0xe8d9b0, roughness: 0.9 }),
    normalB: new THREE.MeshStandardMaterial({ color: 0xd6c294, roughness: 0.9 }),
    trap: new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.7 }),
    start: new THREE.MeshStandardMaterial({ color: 0x2e9e4f, roughness: 0.8 }),
    finish: new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.5, metalness: 0.3 }),
};
const padMeshes = [];
const spikeGeo = new THREE.ConeGeometry(0.22, 1.1, 6);
const spikeMat = new THREE.MeshStandardMaterial({ color: 0x7a1f14, roughness: 0.6 });
for (let i = 0; i < PATH_LENGTH; i++) {
    const pad = new THREE.Mesh(padGeo, padMats.normalA);
    const p = trailPoint(i);
    pad.position.set(p.x, p.y + 0.1, p.z);
    pad.castShadow = true;
    pad.receiveShadow = true;
    scene.add(pad);
    padMeshes.push(pad);
    if (i > 0 && i < PATH_LENGTH - 1) {
        for (let s = 0; s < 3; s++) {
            const spike = new THREE.Mesh(spikeGeo, spikeMat);
            const ang = (s / 3) * Math.PI * 2;
            spike.position.set(p.x + Math.cos(ang) * 0.55, p.y + 0.7, p.z + Math.sin(ang) * 0.55);
            spike.castShadow = true;
            spike.visible = false;
            spike.name = 'spike';
            pad.userData.spikes = pad.userData.spikes || [];
            pad.userData.spikes.push(spike);
            scene.add(spike);
        }
    }
}

function updateTrapPads(traps) {
    const trapSet = new Set(traps);
    for (let i = 0; i < PATH_LENGTH; i++) {
        const pad = padMeshes[i];
        let mat = padMats.normalA;
        if (i === 0) mat = padMats.start;
        else if (i === PATH_LENGTH - 1) mat = padMats.finish;
        else if (trapSet.has(i)) mat = padMats.trap;
        else if (i % 2 === 0) mat = padMats.normalB;
        pad.material = mat;
        (pad.userData.spikes || []).forEach(s => { s.visible = trapSet.has(i); });
    }
}

// ---------- 文字標籤 sprite ----------
function makeLabelSprite(text, scale = 1) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(10,28,44,0.72)';
    const r = 28;
    g.beginPath();
    g.roundRect(6, 14, 500, 100, r);
    g.fill();
    g.font = 'bold 58px "Microsoft JhengHei", "Noto TC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(text, 256, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.set(8 * scale, 2 * scale, 1);
    return sp;
}

const startLabel = makeLabelSprite('登山起點', 0.7);
startLabel.position.copy(trailPoint(0)).add(new THREE.Vector3(0, 4.5, 0));
scene.add(startLabel);

// 山頂旗幟
const summitP = trailPoint(PATH_LENGTH - 1);
const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 7, 8),
    new THREE.MeshStandardMaterial({ color: 0xdddddd })
);
pole.position.set(summitP.x, summitP.y + 3.5, summitP.z);
pole.castShadow = true;
scene.add(pole);
const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(3.0, 1.8),
    new THREE.MeshStandardMaterial({ color: 0xe74c3c, side: THREE.DoubleSide })
);
flag.position.set(summitP.x + 1.5, summitP.y + 6.0, summitP.z);
scene.add(flag);
const summitLabel = makeLabelSprite('山頂 🏁', 0.7);
summitLabel.position.set(summitP.x, summitP.y + 9, summitP.z);
scene.add(summitLabel);

// ---------- 分層裝飾 ----------
const decoGroup = new THREE.Group();
scene.add(decoGroup);

function makeTree(scale) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.3, 1.3, 6),
        new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1 })
    );
    trunk.position.y = 0.65;
    const leaf = new THREE.Mesh(
        new THREE.ConeGeometry(1.05, 2.8, 7),
        new THREE.MeshStandardMaterial({ color: 0x2f6e33, roughness: 0.95, flatShading: true })
    );
    leaf.position.y = 2.6;
    trunk.castShadow = leaf.castShadow = true;
    g.add(trunk, leaf);
    g.scale.setScalar(scale);
    return g;
}

function makeRock(scale) {
    const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.85, 0),
        new THREE.MeshStandardMaterial({ color: 0x8d8f94, roughness: 1, flatShading: true })
    );
    rock.scale.set(scale * (0.7 + Math.random() * 0.6), scale * 0.7, scale);
    rock.rotation.set(Math.random(), Math.random() * 6, Math.random());
    rock.castShadow = true;
    return rock;
}

function scatterDecorations() {
    const rng = mulberry32(20261224);
    for (let n = 0; n < 190; n++) {
        const t = 0.02 + rng() * 0.94;
        const cell = t * (PATH_LENGTH - 1);
        const pathA = START_ANGLE + (cell / CELLS_PER_LOOP) * Math.PI * 2;
        const a = rng() * Math.PI * 2;
        // 避開步道：與最近路徑角距離太近就跳過
        let d = Math.abs(((a - pathA) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
        if (d < 0.30) continue;
        const r = (pathRadiusAt(t) + TRAIL_OFFSET + 0.6) * (1.0 + (rng() - 0.5) * 0.08);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        const y = pathHeightAt(t);
        let obj = null;
        if (t < 0.30) obj = makeTree(0.8 + rng() * 1.3);
        else if (t < 0.58) obj = rng() < 0.75 ? makeRock(0.7 + rng() * 1.2) : makeTree(0.5 + rng() * 0.7);
        else if (t < 0.80) obj = makeRock(0.6 + rng() * 1.0);
        else obj = rng() < 0.5 ? makeTree(0.5 + rng() * 0.8) : makeRock(0.5 + rng() * 0.9);
        if (!obj) continue;
        obj.position.set(x, y, z);
        obj.rotation.y = rng() * Math.PI * 2;
        decoGroup.add(obj);
    }
}
scatterDecorations();

// ---------- 雲朵 ----------
const cloudGroup = new THREE.Group();
scene.add(cloudGroup);
{
    const rng = mulberry32(777);
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.88, flatShading: true });
    for (let c = 0; c < 9; c++) {
        const cluster = new THREE.Group();
        const a = rng() * Math.PI * 2;
        const r = 48 + rng() * 26;
        cluster.position.set(Math.cos(a) * r, MOUNTAIN_HEIGHT * (0.5 + rng() * 0.14), Math.sin(a) * r);
        const puffs = 3 + Math.floor(rng() * 3);
        for (let p = 0; p < puffs; p++) {
            const puff = new THREE.Mesh(new THREE.SphereGeometry(2.4 + rng() * 3.2, 8, 6), cloudMat);
            puff.position.set((rng() - 0.5) * 9, (rng() - 0.5) * 2.4, (rng() - 0.5) * 6);
            cluster.add(puff);
        }
        cloudGroup.add(cluster);
    }
}

// ---------- Snow 粒子 ----------
const SNOW_N = 700;
const snowGeo = new THREE.BufferGeometry();
const snowPos = new Float32Array(SNOW_N * 3);
const snowSpeed = new Float32Array(SNOW_N);
{
    const rng = mulberry32(4242);
    for (let i = 0; i < SNOW_N; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * 55;
        snowPos[i * 3] = Math.cos(a) * r;
        snowPos[i * 3 + 1] = MOUNTAIN_HEIGHT * 0.45 + rng() * (MOUNTAIN_HEIGHT * 0.6);
        snowPos[i * 3 + 2] = Math.sin(a) * r;
        snowSpeed[i] = 2.5 + rng() * 4;
    }
}
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
    color: 0xffffff, size: 0.4, transparent: true, opacity: 0.9, depthWrite: false,
}));
scene.add(snow);

// ---------- 粒子爆發（陷阱塵土 / 山頂煙火） ----------
const bursts = [];
function particleBurst(at, colorHex, count, spread, life, size) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const vel = [];
    for (let i = 0; i < count; i++) {
        pos[i * 3] = at.x; pos[i * 3 + 1] = at.y; pos[i * 3 + 2] = at.z;
        const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).normalize();
        vel.push(dir.multiplyScalar(spread * (0.4 + Math.random())));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: colorHex, size, transparent: true, opacity: 1, depthWrite: false });
    const pts = new THREE.Points(geo, mat);
    scene.add(pts);
    bursts.push({ pts, geo, mat, vel, age: 0, life });
}

function stepBursts(dt) {
    for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.age += dt;
        const arr = b.geo.attributes.position.array;
        for (let p = 0; p < b.vel.length; p++) {
            b.vel[p].y -= 6.5 * dt;
            arr[p * 3] += b.vel[p].x * dt * 10;
            arr[p * 3 + 1] += b.vel[p].y * dt * 10;
            arr[p * 3 + 2] += b.vel[p].z * dt * 10;
        }
        b.geo.attributes.position.needsUpdate = true;
        b.mat.opacity = Math.max(0, 1 - b.age / b.life);
        if (b.age >= b.life) {
            scene.remove(b.pts);
            b.geo.dispose(); b.mat.dispose();
            bursts.splice(i, 1);
        }
    }
}

// ---------- 玩家棋子 ----------
const pieces = new Map(); // pid -> { group, baseY }

function pieceTarget(pid, pos) {
    return trailPoint(pos + lateralOffset(pid));
}

function placePiece(pid, pos) {
    const piece = pieces.get(pid);
    if (!piece) return;
    const p = pieceTarget(pid, pos);
    piece.group.position.copy(p);
    piece.baseY = p.y;
}

function makePiece(pid) {
    const color = PLAYER_COLORS[(pid - 1) % PLAYER_COLORS.length];
    const g = new THREE.Group();
    const body = new THREE.Mesh(
        new THREE.ConeGeometry(0.75, 2.1, 10),
        new THREE.MeshStandardMaterial({ color, roughness: 0.6 })
    );
    body.position.y = 1.05;
    body.castShadow = true;
    const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.52, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xffe0c4, roughness: 0.8 })
    );
    head.position.y = 2.4;
    head.castShadow = true;
    const hat = new THREE.Mesh(
        new THREE.ConeGeometry(0.55, 0.8, 10),
        new THREE.MeshStandardMaterial({ color, roughness: 0.6 })
    );
    hat.position.y = 3.0;
    g.add(body, head, hat);
    g.userData.pid = pid;
    scene.add(g);
    pieces.set(pid, { group: g, baseY: 0 });
    return pieces.get(pid);
}

// ---------- Tween 系統 ----------
const tweens = [];
function addTween(dur, update, done) {
    tweens.push({ t: 0, dur, update, done });
}
function stepTweens(dt) {
    for (let i = tweens.length - 1; i >= 0; i--) {
        const tw = tweens[i];
        tw.t += dt;
        const k = Math.min(1, tw.t / tw.dur);
        tw.update(easeInOut(k), dt);
        if (k >= 1) {
            tweens.splice(i, 1);
            if (tw.done) tw.done();
        }
    }
}

// ---------- 鏡頭 ----------
let cameraBusy = false;
function flyCamera(toPos, toTarget, dur, done) {
    cameraBusy = true;
    controls.enabled = false;
    controls.autoRotate = false;
    const fp = camera.position.clone();
    const ft = controls.target.clone();
    addTween(dur, k => {
        camera.position.lerpVectors(fp, toPos, k);
        controls.target.lerpVectors(ft, toTarget, k);
    }, () => {
        cameraBusy = false;
        controls.enabled = true;
        if (done) done();
    });
}

function focusPlayer(pid) {
    const piece = pieces.get(pid);
    if (!piece) return;
    const p = piece.group.position.clone();
    const dir = new THREE.Vector3(p.x, 0, p.z).normalize();
    if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
    const camPos = p.clone().add(dir.multiplyScalar(15)).add(new THREE.Vector3(0, 8, 0));
    const target = p.clone().add(new THREE.Vector3(0, 2.2, 0));
    flyCamera(camPos, target, 1.4, () => {
        controls.target.copy(target);
        controls.autoRotate = true;
        controls.autoRotateSpeed = 1.1;
    });
}

function backToOverview() {
    controls.autoRotate = false;
    flyCamera(OVERVIEW_POS.clone(), OVERVIEW_TARGET.clone(), 1.6);
}

// ---------- 移動動畫 ----------
const animating = new Set();

function animateMove(pid, from, to, trapHit, done) {
    const piece = pieces.get(pid);
    if (!piece) { if (done) done(); return; }
    animating.add(pid);
    const dir = to >= from ? 1 : -1;
    const cells = Math.abs(to - from);
    const dur = Math.max(0.5, cells * (trapHit ? 0.055 : 0.14));
    const spin = trapHit ? 10 : 0;
    addTween(dur, k => {
        const fi = from + dir * cells * k;
        const p = pieceTarget(pid, fi);
        const hop = trapHit ? 0.25 : 1.3;
        piece.group.position.set(p.x, p.y + hop * Math.abs(Math.sin(fi * Math.PI)), p.z);
        if (spin) piece.group.rotation.y += 0.25;
    }, () => {
        piece.group.rotation.y = 0;
        placePiece(pid, to);
        animating.delete(pid);
        if (done) done();
    });
}

// ---------- 音效 ----------
const sounds = {
    turn: new Audio('/static/sounds/turn.wav'),
    trap: new Audio('/static/sounds/trap.wav'),
};
function playSound(key) {
    try {
        const s = sounds[key];
        s.currentTime = 0;
        s.volume = 0.5;
        s.play().catch(() => {});
    } catch (e) { /* 忽略 */ }
}

// ---------- HUD ----------
let bannerTimer = null;
function showBanner(text, ms = 2600) {
    dom.banner.textContent = text;
    dom.banner.classList.remove('show');
    void dom.banner.offsetWidth;
    dom.banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => dom.banner.classList.remove('show'), ms);
}

function showDice(dice) {
    dom.diceValue.classList.add('rolling');
    setTimeout(() => {
        dom.diceValue.classList.remove('rolling');
        dom.diceValue.textContent = String(dice);
    }, 650);
}

function renderPlayerList(data) {
    dom.playerList.innerHTML = '';
    const players = data.players || {};
    Object.keys(players).map(Number).sort((a, b) => a - b).forEach(pid => {
        const p = players[pid];
        const li = document.createElement('li');
        li.className =
            (pid === data.current_player_id && data.game_started && !data.game_over ? 'current ' : '') +
            (p.finished ? 'finished' : '');
        const sw = document.createElement('span');
        sw.className = 'swatch';
        const hex = '#' + PLAYER_COLORS[(pid - 1) % PLAYER_COLORS.length].toString(16).padStart(6, '0');
        sw.style.background = hex;
        sw.style.color = hex;
        const nm = document.createElement('span');
        nm.textContent = `${p.name}${pid === playerId ? '（你）' : ''}`;
        const meta = document.createElement('span');
        meta.className = 'meta';
        meta.textContent = p.finished
            ? `🏁 第${p.finish_turn ?? '?'}趟`
            : `❤${p.lives} 📍${p.position}`;
        li.append(sw, nm, meta);
        dom.playerList.appendChild(li);
    });
}

function renderMessages(data) {
    dom.messageLog.innerHTML = '';
    (data.message_log || []).slice(-8).forEach(msg => {
        const li = document.createElement('li');
        li.textContent = msg;
        dom.messageLog.appendChild(li);
    });
}

function renderElevation(data) {
    dom.elevMarkers.innerHTML = '';
    const players = data.players || {};
    Object.keys(players).map(Number).sort((a, b) => a - b).forEach(pid => {
        const p = players[pid];
        const pct = (p.position / (PATH_LENGTH - 1)) * 100;
        const m = document.createElement('div');
        m.className = 'elev-marker';
        m.style.bottom = pct + '%';
        const hex = '#' + PLAYER_COLORS[(pid - 1) % PLAYER_COLORS.length].toString(16).padStart(6, '0');
        m.innerHTML = `<span class="dot" style="background:${hex}"></span><span class="tag">${p.name}</span>`;
        dom.elevMarkers.appendChild(m);
    });
}

function updateButtons(data) {
    const isCurrent = data.current_player_id === playerId;
    const started = data.game_started;
    const over = data.game_over;
    const finished = data.players && data.players[playerId] && data.players[playerId].finished;
    let enabled = false, title = '';
    if (over) title = '遊戲已結束';
    else if (finished) title = '你已完成登山';
    else if (!started) title = '等待所有玩家準備';
    else if (!isCurrent) title = '等待其他玩家';
    else { enabled = true; title = '擲骰子'; }
    dom.rollBtn.disabled = !enabled;
    dom.rollBtn.title = title;
}

function renderSelfInfo(data) {
    const p = data.players && data.players[playerId];
    if (!p) { dom.selfStatus.textContent = ''; return; }
    dom.selfStatus.textContent =
        `位置 ${p.position}/${PATH_LENGTH - 1}｜❤ ${p.lives}｜${zoneOf(p.position)}｜${p.finished ? '已完成' : p.is_ready ? '已準備' : '未準備'}`;
}

function renderTurnBanner(data) {
    if (!data.game_started) {
        dom.turnBanner.textContent = '等待玩家準備…';
    } else if (data.game_over) {
        dom.turnBanner.textContent = '遊戲結束';
    } else if (data.current_player_id) {
        const p = data.players[data.current_player_id];
        const who = data.current_player_id === playerId ? '輪到你！' : `${p.name} 中`;
        dom.turnBanner.textContent = `▶ ${who} — ${zoneOf(p.position)}`;
    }
}

// ---------- 狀態同步 ----------
let playerId = null;
let joinStep = 0;
let lastEventSeq = -1;
let lastCurrentPlayerId = null;
let lastPositions = {};
let firstState = true;
let latestState = null;
let resetRequested = false;
let wasGameOver = false;

function winnerText(data) {
    const players = Object.values(data.players || {})
        .filter(p => p.finished)
        .sort((a, b) => (a.finish_turn ?? 999) - (b.finish_turn ?? 999));
    if (!players.length) return '遊戲結束！';
    return `🏆 ${players[0].name} 登頂獲勝！`;
}

function processEvent(ev) {
    showDice(ev.dice);
    if (ev.trap_hit) {
        playSound('trap');
        const p = trailPoint(ev.from);
        particleBurst(p, 0xb0563a, 90, 0.5, 1.1, 0.5);
    }
    const zoneFrom = zoneOf(ev.from);
    const zoneTo = zoneOf(ev.to);
    animateMove(ev.player_id, ev.from, ev.to, ev.trap_hit, () => {
        if (ev.trap_hit) {
            showBanner(`😱 ${ev.name} 摔回山腳！`);
        } else if (zoneFrom !== zoneTo) {
            showBanner(`⛰️ ${ev.name} 進入 ${zoneTo}`);
        }
        if (ev.reached_summit) {
            const sp = trailPoint(PATH_LENGTH - 1);
            for (let f = 0; f < 3; f++) {
                setTimeout(() => {
                    particleBurst(
                        sp.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, 3 + Math.random() * 5, (Math.random() - 0.5) * 6)),
                        [0xffd166, 0xef476f, 0x06d6a0][f % 3],
                        130, 0.9, 1.7, 0.55
                    );
                }, f * 350);
            }
            showBanner(`🏁 ${ev.name} 登頂！`, 3200);
        }
        if (ev.game_over) {
            setTimeout(() => showBanner(winnerText(latestState), 5000), 1200);
            setTimeout(backToOverview, 1500);
        } else if (latestState && latestState.current_player_id) {
            setTimeout(() => focusPlayer(latestState.current_player_id), 900);
        }
    });
}

function applyState(data) {
    latestState = data;
    const players = data.players || {};

    // 棋子建立與補位
    Object.keys(players).map(Number).forEach(pid => {
        const p = players[pid];
        if (!pieces.has(pid)) makePiece(pid);
        if (!animating.has(pid) && lastPositions[pid] !== p.position) {
            placePiece(pid, p.position);
        }
        lastPositions[pid] = p.position;
    });
    if (firstState) {
        lastEventSeq = data.event_seq;
        lastCurrentPlayerId = data.current_player_id;
        wasGameOver = data.game_over;
        firstState = false;
    }

    updateTrapPads(data.traps || []);
    renderPlayerList(data);
    renderMessages(data);
    renderElevation(data);
    renderTurnBanner(data);
    updateButtons(data);
    renderSelfInfo(data);
    dom.resetSection.classList.toggle('hidden', !resetRequested);
    dom.modal.classList.toggle('hidden', !!data.game_started);

    // 新事件 → 動畫
    if (data.event_seq > lastEventSeq) {
        lastEventSeq = data.event_seq;
        if (data.last_event) processEvent(data.last_event);
    }

    // 回合切換 → 鏡頭聚焦（自己擲骰時由 processEvent 接手）
    if (data.game_started && !data.game_over &&
        data.current_player_id !== lastCurrentPlayerId &&
        data.current_player_id !== null) {
        lastCurrentPlayerId = data.current_player_id;
        if (!animating.size) {
            if (data.current_player_id === playerId) playSound('turn');
            focusPlayer(data.current_player_id);
        }
    }

    if (data.game_over && !wasGameOver) {
        wasGameOver = true;
        setTimeout(() => showBanner(winnerText(data), 5000), 600);
        setTimeout(backToOverview, 800);
    }
}

async function fetchJSON(url, options) {
    const res = await fetch(url, options);
    return res.json();
}

async function updateGameState() {
    try {
        const data = await fetchJSON('/get_state');
        if (data && !data.error) applyState(data);
    } catch (e) {
        console.error('更新狀態失敗:', e);
    }
}

// ---------- 加入流程 ----------
dom.joinBtn.addEventListener('click', async () => {
    try {
        if (joinStep === 0) {
            const d = await fetchJSON('/join_game', { method: 'POST' });
            if (d.player_id) {
                playerId = d.player_id;
                dom.modalPlayerId.textContent = `玩家 ID: ${playerId}`;
                dom.nameInput.disabled = false;
                dom.joinBtn.textContent = '確認名稱';
                joinStep = 1;
            }
        } else if (joinStep === 1) {
            const name = dom.nameInput.value.trim();
            if (!name) return;
            const d = await fetchJSON('/set_player_name', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name }),
            });
            if (d.players && d.players[playerId]) {
                dom.nameInput.disabled = true;
                dom.joinBtn.textContent = '準備';
                joinStep = 2;
                applyState(d);
            }
        } else {
            const d = await fetchJSON('/set_ready', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({}),
            });
            if (d.players && d.players[playerId]) {
                const ready = d.players[playerId].is_ready;
                dom.joinBtn.textContent = ready ? '取消準備' : '準備';
                joinStep = ready ? 3 : 2;
                applyState(d);
                if (d.game_started) showBanner('🏔️ 登山開始！', 3000);
            }
        }
    } catch (e) {
        console.error('加入流程失敗:', e);
    }
});

// ---------- 遊戲操作 ----------
dom.rollBtn.addEventListener('click', async () => {
    try {
        await fetchJSON('/roll_dice', { method: 'POST' });
        updateGameState();
    } catch (e) {
        console.error('擲骰失敗:', e);
    }
});

dom.resetBtn.addEventListener('click', async () => {
    try {
        const d = await fetchJSON('/request_reset', { method: 'POST' });
        resetRequested = true;
        applyState(d);
    } catch (e) { console.error(e); }
});

dom.agreeBtn.addEventListener('click', async () => {
    try {
        const d = await fetchJSON('/agree_reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ agree: true }),
        });
        if (d.reset_complete) {
            resetRequested = false;
            pieces.forEach(p => scene.remove(p.group));
            pieces.clear();
            lastPositions = {};
            lastEventSeq = -1;
            lastCurrentPlayerId = null;
            wasGameOver = false;
            firstState = true;
            joinStep = 0;
            dom.joinBtn.textContent = '開始';
            dom.nameInput.disabled = true;
            dom.nameInput.value = '';
            dom.modalPlayerId.textContent = '';
            showBanner('遊戲已重置', 2500);
        }
        applyState(d);
    } catch (e) { console.error(e); }
});

dom.disagreeBtn.addEventListener('click', async () => {
    try {
        const d = await fetchJSON('/agree_reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ agree: false }),
        });
        resetRequested = false;
        applyState(d);
    } catch (e) { console.error(e); }
});

// ---------- 渲染循環 ----------
const clock = new THREE.Clock();
let lowSpec = false;

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());
    const time = clock.elapsedTime;

    stepTweens(dt);
    stepBursts(dt);
    controls.update();

    cloudGroup.rotation.y += dt * 0.02;

    // 雪粒子下落
    if (!lowSpec) {
        const arr = snowGeo.attributes.position.array;
        for (let i = 0; i < SNOW_N; i++) {
            arr[i * 3 + 1] -= snowSpeed[i] * dt;
            arr[i * 3] += Math.sin(time + i) * dt * 0.4;
            if (arr[i * 3 + 1] < MOUNTAIN_HEIGHT * 0.45) {
                arr[i * 3 + 1] = MOUNTAIN_HEIGHT * 1.05;
            }
        }
        snowGeo.attributes.position.needsUpdate = true;
    }

    // 棋子Idle浮動 + 旗幟飄動
    pieces.forEach(piece => {
        const pid = piece.group.userData.pid;
        if (pid !== undefined && !animating.has(pid)) {
            piece.group.position.y = piece.baseY + 0.07 * Math.sin(time * 2 + pid * 1.7);
        }
    });
    flag.rotation.y = Math.sin(time * 2) * 0.25;

    renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// 低階模式：關陰影、減粒子（供投影機舊筆電）
document.addEventListener('keydown', e => {
    if (e.key !== 'l') return;
    lowSpec = !lowSpec;
    renderer.shadowMap.enabled = !lowSpec;
    renderer.setPixelRatio(lowSpec ? 1 : Math.min(window.devicePixelRatio, 2));
    snow.visible = !lowSpec;
    cloudGroup.visible = !lowSpec;
    scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
});

// ---------- 啟動 ----------
animate();
setInterval(updateGameState, 1000);
updateGameState();
