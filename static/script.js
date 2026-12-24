// ============================================================
//  聖誕樹大冒險 — 純前端單人 + AI 對手 3D 遊戲（Three.js）
//  - 4 圈下多上少（29 + 23 + 18 + 14 = 84 顆）且具高低波浪起伏的裝飾球路徑
//  - 裝飾球之間以「一顆一顆小鋼珠（波珠鍊）」串連
//  - 預先定義全格下層落點對應表 CELL_DROP_MAP，每局隨機生成冰刺陷阱球
//  - 踩中陷阱會「坐在聖誕樹枝上」滑落到正下方那圈對應的裝飾球
//  - 統一標準節奏：換人時鏡頭先沿著聖誕樹旋轉到位停穩，擲骰後人物才開始走
//  - 玩家登頂即結束：前方的 AI 顯示第幾輪完成，後方的 AI 顯示最後跑了幾格
// ============================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';

// ---------- 遊戲與 4 圈分層起伏路徑常數 ----------
const PATH_LENGTH = 84;
const END_POSITION = PATH_LENGTH - 1;   // 第 83 格：樹頂聖誕星
const TOTAL_LOOPS = 4;                  // 共繞樹 4 圈（下圈步數多、上圈步數少）
// 第 1 圈：0..28（29 格，樹底禮物盒層）
// 第 2 圈：29..51（23 格，多形狀垂掛裝飾球 + 間歇小鋼珠鍊）
// 第 3 圈：52..69（18 格，多形狀垂掛裝飾球 + 間歇小鋼珠鍊）
// 第 4 圈：70..83（14 格，懸浮靜止雪花平臺 + 頂層飄落雪花）
const FOLIAGE_BOT_Y = 14.5;             // 樹葉抬高至 14.5，底下留出空間給樹幹與禮物盒
const TREE_HEIGHT = 65.0;               // 樹葉頂部高度
const FOLIAGE_BASE_R = 27.2;
const FOLIAGE_TOP_R = 4.6;
const START_ANGLE = -Math.PI / 2;

// 裝飾球與裝飾球之間有小鋼珠鍊條連接的區段（未列出的區段用跳躍動作，有連線的區段用滑行動作）
const CHAIN_SEGMENTS = new Set([
    29, 30,         // 3 顆串連 (29-30-31)，31->32 跳躍
    32, 33, 34,     // 4 顆串連 (32-33-34-35)，35->36、36->37 跳躍
    37, 38,         // 3 顆串連，39->40 跳躍
    40, 41, 42,     // 4 顆串連，43->44、44->45 跳躍
    45, 46,         // 3 顆串連，47->48 跳躍
    48, 49, 50,     // 4 顆串連，51->52 換圈跳躍
    52, 53,         // 第 3 圈串連，54->55、55->56 跳躍
    56, 57, 58,     // 串連，59->60 跳躍
    60, 61,         // 串連，62->63、63->64 跳躍
    64, 65, 66,     // 串連，67->68 跳躍
    68,             // 68-69 串連，69->70 跳上頂層雪花平臺！
]);
const hasChainSegment = m => CHAIN_SEGMENTS.has(m);

// 每一格對應正下方那一圈最近裝飾球的完整對照表（由於下圈球多、上圈球少，預先建立每格一對一落點關係）
// 第 1 圈（1..28）已是樹底最下圈故對應 0；第 2~4 圈（29..82）皆精確對應正下方樹坡那圈最近的球號：
const CELL_DROP_MAP = Object.freeze({
    // 第 1 圈（樹底圈，下方無更低路徑）
    1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0,
    11: 0, 12: 0, 13: 0, 14: 0, 15: 0, 16: 0, 17: 0, 18: 0, 19: 0, 20: 0,
    21: 0, 22: 0, 23: 0, 24: 0, 25: 0, 26: 0, 27: 0, 28: 0,
    // 第 2 圈（23 格：29..51） → 滑落至第 1 圈（29 格：0..28）正下方對應球
    29: 0,  30: 1,  31: 3,  32: 4,  33: 5,  34: 6,  35: 8,  36: 9,
    37: 10, 38: 11, 39: 13, 40: 14, 41: 15, 42: 16, 43: 18, 44: 19,
    45: 20, 46: 21, 47: 23, 48: 24, 49: 25, 50: 26, 51: 28,
    // 第 3 圈（18 格：52..69） → 滑落至第 2 圈（23 格：29..51）正下方對應球
    52: 29, 53: 30, 54: 32, 55: 33, 56: 34, 57: 35, 58: 37, 59: 38,
    60: 39, 61: 40, 62: 42, 63: 43, 64: 44, 65: 46, 66: 47, 67: 48,
    68: 49, 69: 51,
    // 第 4 圈（14 格：70..82，83 為終點星） → 滑落至第 3 圈（18 格：52..69）正下方對應球
    70: 52, 71: 53, 72: 55, 73: 56, 74: 58, 75: 59, 76: 60, 77: 62,
    78: 63, 79: 64, 80: 66, 81: 67, 82: 69,
});

// 連線大廳亂入玩家暱稱池（每位玩家與使用者自己都會強制加上隨機 #4位數 編號）
const PARTY_SIZE = 4;
const CHAOTIC_NAME_POOL = [
    '香菜加芋頭火鍋', '半夜三點還在餓', '大冰奶微冰去冰', '期末考要完蛋了',
    '我是誰我在哪', '阿嬤覺得你很冷', 'asdfghjkl', '煞氣a小明',
    '不要香菜謝謝', '薯條加大不加鹽', '早八起不來', '昨天忘記存檔',
    '貓咪踩到鍵盤qwq', 'WiFi只有一格', '滷肉飯加半熟蛋', '這遊戲怎麼玩',
    '路過打醬油的', '珍奶無糖少冰', '老闆在你後面', '三色豆捍衛者',
    '睡醒再說zzZ', '別撞我拜託', '我的滑鼠沒電了', '火鍋必加科學麵',
    '熬夜冠軍候選人', '404NotFound', '只會按空白鍵', '卡比獸本獸',
    '隔壁老王的狗', '台南無糖全糖', 'AAA建材批發王哥', '純愛戰士應聲倒地',
    '魔法阿嬤的阿嬤', '台北暴龍戰士', '忘記關麥克風', '電腦快沒電了',
];

function stripHashTag(raw) {
    return (raw || '').trim().replace(/#\d+$/, '').trim();
}

function makeTaggedName(rawInput, usedTags) {
    const base = stripHashTag(rawInput) || '神秘路人';
    let num;
    do {
        num = 1000 + Math.floor(Math.random() * 9000);
    } while (usedTags.has(num));
    usedTags.add(num);
    return `${base}#${num}`;
}

function shuffleArray(arr) {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

// 角色冬裝大衣配色
const PLAYER_COLORS = [
    0x2b7de9, // 玩家：皇家藍
    0x22a861, // AI 1：聖誕翠綠
    0xf4b41a, // AI 2：璀璨金
    0x9b5de5, // AI 3：星夜紫
    0xf3722c, // AI 4：暖薑橘
    0x00bbf9, // AI 5：冰晶青
];

// 一般裝飾球經典金屬配色
const BAUBLE_PALETTE = [
    0xd62828, // 蔓越莓紅
    0xf5be38, // 香檳金
    0x1d6fd8, // 寶石藍
    0x199a52, // 祖母綠
    0x9b4dca, // 紫水晶
    0xdce5f2, // 珍珠銀
    0xe06d53, // 玫瑰銅
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth01 = x => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const easeInOut = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

function shortestAngleDelta(fromA, toA) {
    let d = (toA - fromA) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
}

function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function drawRoundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
}

// ---------- 4 圈下多上少 + 分層風格起伏路徑數學 ----------
// 將格號 i (0..83，支援小數) 轉換為連續圈數 turn (0.0 .. 4.0)
function loopTurn(i) {
    const idx = clamp(i, 0, END_POSITION);
    if (idx <= 29) return idx / 29;               // 第 1 圈：29 格
    if (idx <= 52) return 1 + (idx - 29) / 23;    // 第 2 圈：23 格
    if (idx <= 70) return 2 + (idx - 52) / 18;    // 第 3 圈：18 格
    return 3 + (idx - 70) / 13;                   // 第 4 圈：14 格（抵達 83 = 4.0 圈）
}

const heightFraction = i => loopTurn(i) / TOTAL_LOOPS; // 0.0 -> 1.0
const foliageRadiusAtY = y => {
    const sf = clamp((y - FOLIAGE_BOT_Y) / (TREE_HEIGHT - FOLIAGE_BOT_Y), 0, 1);
    return lerp(FOLIAGE_BASE_R, FOLIAGE_TOP_R, Math.pow(sf, 0.90));
};
const coreRadiusAt = s => lerp(FOLIAGE_BASE_R, FOLIAGE_TOP_R, Math.pow(clamp(s, 0, 1), 0.90));
const angleAt = i => START_ANGLE + loopTurn(i) * Math.PI * 2;

function giftTrailPoint(idx, out) {
    const turn = loopTurn(idx);
    const theta = START_ANGLE + turn * Math.PI * 2;
    const u = clamp(idx / 28, 0, 1);
    const stair = smooth01((idx - 21) / 7.5); // 21..28 疊高階梯銜接第 2 圈裝飾球
    const waveY = (idx < 0.5 ? 0 : 1.35 * Math.sin(idx * 1.7) + 0.85 * Math.cos(idx * 2.9)) * (1 - stair * 0.5);
    const y = lerp(3.0, 6.2, u * 0.7) + stair * 8.4 + Math.max(-1.1, waveY);
    const r = lerp(30.8, 28.6, stair) + (idx < 0.5 ? 0 : 1.6 * Math.sin(theta * 5.0 + 0.6));
    out = out || new THREE.Vector3();
    return out.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
}

function upperTrailPoint(idx, out) {
    const turn = loopTurn(idx);
    const theta = START_ANGLE + turn * Math.PI * 2;
    const sFoliage = clamp((turn - 1.0) / 3.0, 0, 1); // 0.0 (29) -> 1.0 (83)
    const taper = smooth01((idx - 28.5) / 2.0) * smooth01((END_POSITION - idx) / 2.0);
    const baseY = lerp(16.8, 62.2, sFoliage);
    const ampY = lerp(2.8, 1.5, sFoliage) * taper;
    const waveY = ampY * (0.62 * Math.sin(theta * 4.0 + sFoliage * 1.4) + 0.38 * Math.cos(theta * 7.0 - sFoliage * 1.1));
    const y = baseY + waveY;

    // 第 4 圈（70..83）雪花平臺懸浮於樹冠較外側，第 2~3 圈裝飾球貼近松枝下緣垂直垂掛
    const snowBlend = smooth01((idx - 69.0) / 1.2);
    const outset = lerp(1.55, 3.75, snowBlend);
    const waveR = lerp(1.15, 0.55, sFoliage) * taper * (0.5 + 0.5 * Math.sin(theta * 5.0 + 0.8));
    const r = foliageRadiusAtY(y) + outset + waveR;

    out = out || new THREE.Vector3();
    return out.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
}

function trailPoint(i, out) {
    const idx = clamp(i, 0, END_POSITION);
    out = out || new THREE.Vector3();
    if (idx <= 28) return giftTrailPoint(idx, out);
    if (idx >= 29) return upperTrailPoint(idx, out);
    const a = giftTrailPoint(28);
    const b = upperTrailPoint(29);
    return out.lerpVectors(a, b, smooth01(idx - 28));
}

function trailTangent(i, out) {
    const p1 = trailPoint(clamp(i - 0.08, 0, END_POSITION));
    const p2 = trailPoint(clamp(i + 0.08, 0, END_POSITION));
    out = out || new THREE.Vector3();
    out.subVectors(p2, p1);
    if (out.lengthSq() < 1e-6) return out.set(1, 0, 0);
    return out.normalize();
}

// 第 m 與 m+1 顆裝飾球之間小鋼珠鍊條的垂墜曲線（u: 0 -> 1）
function chainCurvePoint(m, u, out) {
    const pA = trailPoint(m);
    const pB = trailPoint(m + 1);
    const tA = trailTangent(m);
    const tB = trailTangent(m + 1);

    const anchorA = pA.clone().addScaledVector(tA, 0.48).add(new THREE.Vector3(0, -0.13, 0));
    const anchorB = pB.clone().addScaledVector(tB, -0.48).add(new THREE.Vector3(0, -0.13, 0));

    const rA = Math.hypot(anchorA.x, anchorA.z);
    const rB = Math.hypot(anchorB.x, anchorB.z);
    const angA = Math.atan2(anchorA.z, anchorA.x);
    const angB = Math.atan2(anchorB.z, anchorB.x);
    const dAng = shortestAngleDelta(angA, angB);

    const ang = angA + dAng * u;
    const r = lerp(rA, rB, u);
    const chord = anchorA.distanceTo(anchorB);
    const sag = Math.min(1.18, chord * 0.145) * 4 * u * (1 - u);
    const y = lerp(anchorA.y, anchorB.y, u) - sag;

    out = out || new THREE.Vector3();
    return out.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
}

// 角色沿著有連線的小鋼珠鍊滑過去時的軌跡（頭尾精準銜接裝飾球頂部站立點，中段貼合垂墜鍊條）
function glideChainPoint(m, u, out) {
    const pA = trailPoint(m);
    const pB = trailPoint(m + 1);
    const cPt = chainCurvePoint(m, u);
    const lin = new THREE.Vector3().lerpVectors(pA, pB, u);
    const endPin = Math.pow(Math.sin(Math.PI * clamp(u, 0, 1)), 0.45);
    out = out || new THREE.Vector3();
    return out.lerpVectors(lin, cPt.add(new THREE.Vector3(0, 0.13, 0)), endPin);
}

// 陷阱滑樹軌跡：從上方陷阱球/雪花往內坐上積雪松枝，順著樹坡滑落到 CELL_DROP_MAP 對應的下圈格子
function treeSlidePoint(fromCell, toCell, u, withTierBounce = true, out) {
    const pStart = trailPoint(fromCell);
    const pEnd = trailPoint(toCell);
    const angStart = Math.atan2(pStart.z, pStart.x);
    const angEnd = Math.atan2(pEnd.z, pEnd.x);
    const ang = angStart + shortestAngleDelta(angStart, angEnd) * u;

    const onBranchEnvelope = Math.sin(Math.PI * clamp(u, 0, 1));
    const yLinear = lerp(pStart.y, pEnd.y, u);
    const ballR = lerp(Math.hypot(pStart.x, pStart.z), Math.hypot(pEnd.x, pEnd.z), u);
    const branchR = foliageRadiusAtY(Math.max(yLinear, FOLIAGE_BOT_Y)) + 0.95;
    const tierBump = withTierBounce
        ? Math.abs(Math.sin(u * Math.PI * 3)) * 0.38 * onBranchEnvelope
        : 0;

    const r = lerp(ballR, branchR, Math.pow(onBranchEnvelope, 0.55)) + tierBump * 0.35;
    const y = yLinear + tierBump;

    out = out || new THREE.Vector3();
    return out.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
}

function zoneOf(i) {
    if (i < 29) return '🎁 第1圈・樹底禮物層';
    if (i < 52) return '🎄 第2圈・彩球吊飾層';
    if (i < 70) return '✨ 第3圈・珠鍊吊飾層';
    return '❄️ 第4圈・冰晶雪花層';
}

// 每局隨機生成 14～21 顆陷阱（利用 CELL_DROP_MAP 查詢每一格對應的下層落點）
function generateRandomTraps() {
    const targetTotal = 14 + Math.floor(Math.random() * 8); // 14 .. 21（含頭尾）

    // 依第 2～4 圈格數比例（22 : 17 : 11）分配各圈陷阱數
    const loop2Quota = Math.round(targetTotal * 0.44);
    const loop3Quota = Math.round(targetTotal * 0.34);
    const loop4Quota = Math.max(1, targetTotal - loop2Quota - loop3Quota);
    const buckets = [
        { min: 30, max: 51, quota: loop2Quota }, // 第 2 圈（滑回第 1 圈對應球）
        { min: 53, max: 69, quota: loop3Quota }, // 第 3 圈（滑回第 2 圈對應球）
        { min: 71, max: 81, quota: loop4Quota }, // 第 4 圈（滑回第 3 圈對應球）
    ];

    const picked = new Set();
    const dropTargets = new Set();
    const shuffle = arr => {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    };

    const canPick = (c, minGap) => {
        const target = CELL_DROP_MAP[c];
        if (target === undefined) return false;
        if (picked.has(c) || picked.has(target) || dropTargets.has(c)) return false;
        return ![...picked].some(existing => Math.abs(existing - c) < minGap);
    };

    // 第一輪：優先各圈均衡配置且避免相鄰（間隔 ≥ 2）
    buckets.forEach(({ min, max, quota }) => {
        const candidates = [];
        for (let c = min; c <= max; c++) candidates.push(c);
        shuffle(candidates);

        let count = 0;
        for (const c of candidates) {
            if (count >= quota) break;
            if (!canPick(c, 2)) continue;
            picked.add(c);
            dropTargets.add(CELL_DROP_MAP[c]);
            count += 1;
        }
    });

    // 若因避開落點而略少於目標數，從全部候選格放寬間隔補足至 targetTotal
    if (picked.size < targetTotal) {
        const allCandidates = [];
        for (let c = 30; c <= 51; c++) allCandidates.push(c);
        for (let c = 53; c <= 69; c++) allCandidates.push(c);
        for (let c = 71; c <= 81; c++) allCandidates.push(c);
        shuffle(allCandidates);

        for (const minGap of [2, 1]) {
            for (const c of allCandidates) {
                if (picked.size >= targetTotal) break;
                if (!canPick(c, minGap)) continue;
                picked.add(c);
                dropTargets.add(CELL_DROP_MAP[c]);
            }
            if (picked.size >= targetTotal) break;
        }
    }

    const activeMap = {};
    [...picked].sort((a, b) => a - b).forEach(cell => {
        activeMap[cell] = CELL_DROP_MAP[cell];
    });
    return activeMap;
}

// ---------- DOM ----------
const $ = id => document.getElementById(id);
const dom = {
    container: $('scene-container'),
    turnBanner: $('turn-banner'),
    cameraToggleBtn: $('camera-toggle-btn'),
    qualityToggleBtn: $('quality-toggle-btn'),
    playerList: $('player-list'),
    messageLog: $('message-log'),
    elevMarkers: $('elevation-markers'),
    activeActorTag: $('active-actor-tag'),
    diceValue: $('dice-value'),
    rollBtn: $('roll-dice-btn'),
    restartBtn: $('restart-game-btn'),
    showPodiumBtn: $('show-podium-btn'),
    selfStatus: $('self-status'),
    banner: $('zone-banner'),
    yourTurnVignette: $('your-turn-vignette'),
    centerTurnOverlay: $('center-turn-overlay'),
    centerDiceCard: $('center-dice-card'),
    centerDiceValue: $('center-dice-value'),
    centerTurnSub: $('center-turn-sub'),
    startModal: $('start-modal'),
    lobbyStepEntry: $('lobby-step-entry'),
    lobbyStepMatching: $('lobby-step-matching'),
    lobbyStepConfirm: $('lobby-step-confirm'),
    nameInput: $('player-name-input'),
    startMatchBtn: $('start-match-btn'),
    matchStatusTitle: $('match-status-title'),
    matchStatusSub: $('match-status-sub'),
    matchFoundList: $('match-found-list'),
    confirmCount: $('confirm-count'),
    confirmPlayerList: $('confirm-player-list'),
    confirmReadyBtn: $('confirm-ready-btn'),
    podiumModal: $('podium-modal'),
    podiumSubtitle: $('podium-subtitle'),
    podiumList: $('podium-list'),
    podiumRestartBtn: $('podium-restart-btn'),
    podiumCloseBtn: $('podium-close-btn'),
};

// ---------- Three.js 基礎與聖誕夜環境反射 ----------
function getOptimalPixelRatio(isLow = false) {
    if (isLow) return 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const maxDim = Math.max(1, window.innerWidth, window.innerHeight);
    return Math.min(dpr, 2400 / maxDim);
}

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(getOptimalPixelRatio(false));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;
dom.container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x081529, 0.0034);

// 程序化環境光反射貼圖（讓小鋼珠與亮面裝飾球閃耀真實金屬高光）
{
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x132847);
    const addLightPanel = (color, x, y, z, s) => {
        const m = new THREE.Mesh(
            new THREE.SphereGeometry(s, 10, 8),
            new THREE.MeshBasicMaterial({ color })
        );
        m.position.set(x, y, z);
        envScene.add(m);
    };
    addLightPanel(0xffffff, 28, 38, 26, 11);
    addLightPanel(0xffe6a3, -30, 20, 24, 9);
    addLightPanel(0x9ad1ff, 0, 44, -32, 13);
    addLightPanel(0xff6b7a, 24, -10, -20, 6);
    addLightPanel(0x63d497, -22, -12, -18, 7);
    scene.environment = pmrem.fromScene(envScene, 0.035).texture;
    pmrem.dispose();
}

function nightSkyTexture() {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 512;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#030814');
    grad.addColorStop(0.42, '#0a1931');
    grad.addColorStop(0.78, '#132a4a');
    grad.addColorStop(1.0, '#1e3c63');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);

    const rng = mulberry32(1225);
    for (let s = 0; s < 260; s++) {
        const x = rng() * 512;
        const y = rng() * 370;
        const rad = 0.5 + rng() * 1.4;
        g.fillStyle = `rgba(255, ${240 + Math.floor(rng() * 15)}, ${210 + Math.floor(rng() * 45)}, ${0.35 + rng() * 0.65})`;
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
scene.background = nightSkyTexture();

function softCircleTexture() {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(16, 16, 1, 16, 16, 15);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(240,248,255,0.8)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
}
const snowflakeSpriteTex = softCircleTexture();

function snowflakeCrystalTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    g.translate(32, 32);
    g.strokeStyle = 'rgba(235, 248, 255, 0.96)';
    g.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
        g.save();
        g.rotate((i * Math.PI) / 3);
        g.lineWidth = 3.2;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(0, -25);
        g.stroke();

        g.lineWidth = 2.1;
        g.beginPath();
        g.moveTo(0, -11); g.lineTo(-6, -17);
        g.moveTo(0, -11); g.lineTo(6, -17);
        g.moveTo(0, -18); g.lineTo(-4.5, -22.5);
        g.moveTo(0, -18); g.lineTo(4.5, -22.5);
        g.stroke();
        g.restore();
    }
    g.fillStyle = 'rgba(255, 255, 255, 0.95)';
    g.beginPath();
    g.arc(0, 0, 3.2, 0, Math.PI * 2);
    g.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}
const snowflakeCrystalTex = snowflakeCrystalTexture();

const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 1200);
function syncCameraAspectAndFov() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.aspect = aspect;
    if (aspect >= 1) {
        camera.fov = 52;
    } else {
        const baseRad = (52 * Math.PI) / 180;
        const adapted = 2 * Math.atan(Math.tan(baseRad / 2) / Math.pow(aspect, 0.55));
        camera.fov = clamp((adapted * 180) / Math.PI, 52, 76);
    }
    camera.updateProjectionMatrix();
}
syncCameraAspectAndFov();
const OVERVIEW_POS = new THREE.Vector3(88, 56, 94);
const OVERVIEW_TARGET = new THREE.Vector3(0, TREE_HEIGHT * 0.49, 0);
camera.position.copy(OVERVIEW_POS);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(OVERVIEW_TARGET);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 8;
controls.maxDistance = 245;

// 燈光配置
scene.add(new THREE.HemisphereLight(0xaad0ff, 0x2a4732, 0.96));

const moonLight = new THREE.DirectionalLight(0xdbeafe, 1.40);
moonLight.position.set(85, 138, 70);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(2048, 2048);
Object.assign(moonLight.shadow.camera, { left: -92, right: 92, top: 124, bottom: -30, far: 390 });
moonLight.shadow.bias = -0.0005;
scene.add(moonLight);

const warmFill = new THREE.DirectionalLight(0xffcb77, 0.82);
warmFill.position.set(-70, 56, -65);
scene.add(warmFill);

const treeWarmLights = [];
[8, 23, 39, 55].forEach((y, idx) => {
    const ang = idx * 1.6;
    const rad = foliageRadiusAtY(y) + 9.0;
    const pl = new THREE.PointLight(0xffb74d, 48, 62, 1.45);
    pl.position.set(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
    scene.add(pl);
    treeWarmLights.push(pl);
});

{
    const moon = new THREE.Mesh(
        new THREE.SphereGeometry(9, 20, 16),
        new THREE.MeshBasicMaterial({ color: 0xfff8dc })
    );
    moon.position.set(-140, 155, -180);
    scene.add(moon);
}

// ---------- 雪地地面與紅金樹裙 ----------
const ground = new THREE.Mesh(
    new THREE.CircleGeometry(250, 64),
    new THREE.MeshStandardMaterial({ color: 0xdce8f5, roughness: 0.92, metalness: 0.02 })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.05;
ground.receiveShadow = true;
scene.add(ground);

{
    const skirtGroup = new THREE.Group();
    const redSkirt = new THREE.Mesh(
        new THREE.CylinderGeometry(33.5, 38.0, 0.35, 48),
        new THREE.MeshStandardMaterial({ color: 0x9e1b24, roughness: 0.85 })
    );
    redSkirt.position.y = 0.14;
    redSkirt.receiveShadow = true;
    const goldTrim = new THREE.Mesh(
        new THREE.TorusGeometry(37.7, 0.45, 10, 64),
        new THREE.MeshStandardMaterial({ color: 0xf4c44e, metalness: 0.75, roughness: 0.28 })
    );
    goldTrim.rotation.x = Math.PI / 2;
    goldTrim.position.y = 0.22;
    skirtGroup.add(redSkirt, goldTrim);
    scene.add(skirtGroup);
}

// ---------- 多層積雪松枝聖誕樹（已修正外側面三角繞序 + 抬高樹冠留出禮物層空間） ----------
function buildPineTierGeometry(rTop, rBot, yTop, yBot, scallops, radialSegs = 120, ringSegs = 18) {
    const positions = [];
    const colors = [];
    const indices = [];

    const deepPine = new THREE.Color(0x134a25);
    const midPine = new THREE.Color(0x1f6e37);
    const tipPine = new THREE.Color(0x2f8f4b);
    const snowCol = new THREE.Color(0xeaf4fc);
    const c = new THREE.Color();

    for (let j = 0; j <= ringSegs; j++) {
        const v = j / ringSegs;
        const flare = Math.pow(v, 0.86);
        const baseR = lerp(rTop, rBot, flare);

        for (let k = 0; k <= radialSegs; k++) {
            const a = (k / radialSegs) * Math.PI * 2;
            const branchWave = Math.cos(a * scallops);
            const subTwig = Math.sin(a * scallops * 3 + v * 5) * 0.25;

            const r = baseR + v * (0.85 * branchWave + subTwig) + 0.18 * Math.sin(7 * a + yBot);
            const droop = Math.pow(v, 1.7) * (0.82 * Math.max(0, branchWave) + 0.24 * subTwig);
            const y = lerp(yTop, yBot, v) - droop;

            positions.push(Math.cos(a) * r, y, Math.sin(a) * r);

            if (v < 0.55) {
                c.copy(deepPine).lerp(midPine, v / 0.55);
            } else {
                c.copy(midPine).lerp(tipPine, (v - 0.55) / 0.45);
            }
            const snowFactor = clamp((v - 0.73) * 3.0 + branchWave * 0.20, 0, 0.85);
            if (v > 0.70) c.lerp(snowCol, snowFactor * 0.62);

            const shade = 0.93 + 0.07 * Math.sin(a * 11 + v * 14);
            colors.push(c.r * shade, c.g * shade, c.b * shade);
        }
    }

    // 修正繞序：外表面法線朝外（a -> a+1 -> b，b -> a+1 -> b+1），避免從外側看變透明
    for (let j = 0; j < ringSegs; j++) {
        for (let k = 0; k < radialSegs; k++) {
            const a = j * (radialSegs + 1) + k;
            const b = a + radialSegs + 1;
            indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
    }

    // 底部封蓋法線朝下（由樹下仰視可見深綠樹底）
    const bottomStart = ringSegs * (radialSegs + 1);
    const centerIdx = positions.length / 3;
    positions.push(0, yBot + (yTop - yBot) * 0.28, 0);
    colors.push(0.05, 0.18, 0.09);
    for (let k = 0; k < radialSegs; k++) {
        indices.push(centerIdx, bottomStart + k, bottomStart + k + 1);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

function buildChristmasTree() {
    const treeGroup = new THREE.Group();

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x56351e, roughness: 0.94, flatShading: true });
    // 露出一大截樹幹，底部留出空間放置禮物盒
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 6.6, 22, 18), trunkMat);
    trunk.position.y = 11.0;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    treeGroup.add(trunk);

    const rootBase = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 8.2, 1.6, 14), trunkMat);
    rootBase.position.y = 0.8;
    rootBase.receiveShadow = true;
    treeGroup.add(rootBase);

    const canopyH = TREE_HEIGHT - FOLIAGE_BOT_Y;
    const innerCone = new THREE.Mesh(
        new THREE.ConeGeometry(FOLIAGE_BASE_R * 0.78, canopyH, 24),
        new THREE.MeshStandardMaterial({ color: 0x0e381b, roughness: 0.95 })
    );
    innerCone.position.y = FOLIAGE_BOT_Y + 0.6 + canopyH * 0.5;
    treeGroup.add(innerCone);

    const TIER_COUNT = 7;
    const pineMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        emissive: 0x05180b,
        roughness: 0.85,
        metalness: 0.04,
        flatShading: true,
    });

    for (let m = 0; m < TIER_COUNT; m++) {
        const sBot = Math.max(0, (m - 0.06) / TIER_COUNT);
        const sTop = Math.min(1.03, (m + 1.28) / TIER_COUNT);
        const yBot = FOLIAGE_BOT_Y + canopyH * sBot;
        const yTop = m === TIER_COUNT - 1
            ? TREE_HEIGHT + 3.2
            : FOLIAGE_BOT_Y + canopyH * sTop;

        const rBot = foliageRadiusAtY(yBot) + 0.45;
        const rTop = m === TIER_COUNT - 1
            ? 0.25
            : foliageRadiusAtY(yTop) * 0.48;

        const scallops = Math.max(10, 22 - m * 2);
        const tierGeo = buildPineTierGeometry(rTop, rBot, yTop, yBot, scallops);
        const tierMesh = new THREE.Mesh(tierGeo, pineMat);
        tierMesh.castShadow = true;
        tierMesh.receiveShadow = true;
        treeGroup.add(tierMesh);
    }

    return treeGroup;
}
scene.add(buildChristmasTree());

// ---------- 樹頂 3D 五角聖誕星 ----------
const starGroup = new THREE.Group();
{
    const starShape = new THREE.Shape();
    const outerR = 3.3, innerR = 1.42;
    for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outerR : innerR;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const x = Math.cos(a) * r;
        const y = -Math.sin(a) * r;
        if (i === 0) starShape.moveTo(x, y);
        else starShape.lineTo(x, y);
    }
    starShape.closePath();

    const starGeo = new THREE.ExtrudeGeometry(starShape, {
        depth: 0.7,
        bevelEnabled: true,
        bevelThickness: 0.35,
        bevelSize: 0.28,
        bevelSegments: 2,
    });
    starGeo.center();

    const starMesh = new THREE.Mesh(starGeo, new THREE.MeshStandardMaterial({
        color: 0xffe066,
        emissive: 0xffaa00,
        emissiveIntensity: 0.88,
        metalness: 0.85,
        roughness: 0.16,
    }));
    starGroup.add(starMesh);

    const socket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.75, 2.2, 12),
        new THREE.MeshStandardMaterial({ color: 0xf4c44e, metalness: 0.88, roughness: 0.2 })
    );
    socket.position.y = -3.1;
    starGroup.add(socket);

    const hc = document.createElement('canvas');
    hc.width = 128; hc.height = 128;
    const hg = hc.getContext('2d');
    const hgrad = hg.createRadialGradient(64, 64, 4, 64, 64, 62);
    hgrad.addColorStop(0.0, 'rgba(255, 248, 200, 0.95)');
    hgrad.addColorStop(0.35, 'rgba(255, 205, 70, 0.45)');
    hgrad.addColorStop(1.0, 'rgba(255, 180, 30, 0)');
    hg.fillStyle = hgrad;
    hg.fillRect(0, 0, 128, 128);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(hc),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    }));
    halo.scale.set(14.5, 14.5, 1);
    starGroup.add(halo);

    starGroup.add(new THREE.PointLight(0xffd166, 62, 48, 1.4));
    starGroup.position.set(0, TREE_HEIGHT + 5.8, 0);
    scene.add(starGroup);
}

// ---------- 四層風格節點：禮物盒 (0..28) → 多形狀垂掛吊飾 (29..69) → 靜止雪花平臺 (70..83) ----------
const ornamentNodes = [];

const capMatSteel = new THREE.MeshStandardMaterial({
    color: 0xe6eef8, metalness: 0.93, roughness: 0.14,
});
const capMatGold = new THREE.MeshStandardMaterial({
    color: 0xf7d06b, metalness: 0.90, roughness: 0.20,
});
const bandMatGold = new THREE.MeshStandardMaterial({
    color: 0xffe299, metalness: 0.88, roughness: 0.24,
});
const bandMatTrap = new THREE.MeshStandardMaterial({
    color: 0x9ef0ff, emissive: 0x00b4d8, emissiveIntensity: 0.65, metalness: 0.6, roughness: 0.25,
});

const baubleNormalMats = BAUBLE_PALETTE.map(hex => new THREE.MeshStandardMaterial({
    color: hex, metalness: 0.78, roughness: 0.17,
}));
const baubleStartMat = new THREE.MeshStandardMaterial({
    color: 0x16a34a, emissive: 0x0a3d1c, emissiveIntensity: 0.5, metalness: 0.76, roughness: 0.18,
});
const baubleFinishMat = new THREE.MeshStandardMaterial({
    color: 0xffd166, emissive: 0xe08e00, emissiveIntensity: 0.55, metalness: 0.92, roughness: 0.12,
});
const baubleTrapMat = new THREE.MeshStandardMaterial({
    color: 0x1d1135, emissive: 0xc9184a, emissiveIntensity: 0.55, metalness: 0.60, roughness: 0.26,
});
const trapSpikeMat = new THREE.MeshStandardMaterial({
    color: 0xb8f3ff, emissive: 0xff2a55, emissiveIntensity: 0.45, metalness: 0.45, roughness: 0.18,
});

// 樹枝懸掛用的小松枝材質（搭配垂直吊繩）
const twigPineMat = new THREE.MeshStandardMaterial({
    color: 0x1d6a34, roughness: 0.88, flatShading: true,
});
const twigSnowMat = new THREE.MeshStandardMaterial({
    color: 0xeaf4fc, roughness: 0.9, flatShading: true,
});

// 頂層雪花平臺材質
const snowflakeMatNormal = new THREE.MeshStandardMaterial({
    color: 0xd9f2ff, emissive: 0x4cc9f0, emissiveIntensity: 0.34,
    metalness: 0.35, roughness: 0.18,
});
const snowflakeMatFinish = new THREE.MeshStandardMaterial({
    color: 0xfff3b0, emissive: 0xffb703, emissiveIntensity: 0.65,
    metalness: 0.78, roughness: 0.14,
});
const snowflakeMatRim = new THREE.MeshStandardMaterial({
    color: 0xf4fcff, emissive: 0x90e0ef, emissiveIntensity: 0.28,
    metalness: 0.5, roughness: 0.15,
});

// 禮物盒層配色
const GIFT_BOX_COLORS = [0xd62828, 0x1d6fd8, 0x228b4e, 0x8e44ad, 0xe76f51, 0xf4a261, 0xc2185b];
const GIFT_RIBBON_COLORS = [0xffd166, 0xffffff, 0xffe5b4];
const giftBoxMats = GIFT_BOX_COLORS.map(hex => new THREE.MeshStandardMaterial({
    color: hex, roughness: 0.42, metalness: 0.16,
}));
const giftRibbonMats = GIFT_RIBBON_COLORS.map(hex => new THREE.MeshStandardMaterial({
    color: hex, roughness: 0.26, metalness: 0.66,
}));

// 建立 5 種共享裝飾吊飾幾何（圓球 / 水滴錐墜 / 菱形鑽石 / 聖誕鈴鐺 / 羅紋洋蔥燈籠）
function createOrnamentGeometries() {
    const roundGeo = new THREE.SphereGeometry(1.16, 22, 18);

    // 水滴錐墜 (Teardrop Finial)
    const teardropPts = [
        new THREE.Vector2(0.01, -1.55),
        new THREE.Vector2(0.32, -1.05),
        new THREE.Vector2(0.82, -0.45),
        new THREE.Vector2(1.02, 0.05),
        new THREE.Vector2(0.92, 0.58),
        new THREE.Vector2(0.55, 0.92),
        new THREE.Vector2(0.24, 1.05),
    ];
    const teardropGeo = new THREE.LatheGeometry(teardropPts, 20);

    // 菱形多面寶石 (Diamond Octahedron)
    const diamondGeo = new THREE.OctahedronGeometry(1.18, 0);
    diamondGeo.scale(0.96, 1.24, 0.96);

    // 聖誕鈴鐺 (Christmas Bell)
    const bellPts = [
        new THREE.Vector2(1.08, -0.95),
        new THREE.Vector2(0.92, -0.68),
        new THREE.Vector2(0.76, -0.22),
        new THREE.Vector2(0.72, 0.26),
        new THREE.Vector2(0.60, 0.68),
        new THREE.Vector2(0.32, 0.92),
        new THREE.Vector2(0.01, 0.98),
    ];
    const bellGeo = new THREE.LatheGeometry(bellPts, 20);

    // 羅紋洋蔥燈籠 (Onion Lantern)
    const onionPts = [
        new THREE.Vector2(0.01, -1.06),
        new THREE.Vector2(0.58, -0.82),
        new THREE.Vector2(1.24, -0.28),
        new THREE.Vector2(1.30, 0.14),
        new THREE.Vector2(0.98, 0.62),
        new THREE.Vector2(0.45, 0.94),
        new THREE.Vector2(0.18, 1.02),
    ];
    const onionGeo = new THREE.LatheGeometry(onionPts, 22);

    return { roundGeo, teardropGeo, diamondGeo, bellGeo, onionGeo };
}
const ORN_GEOS = createOrnamentGeometries();

const capGeoNormal = new THREE.CylinderGeometry(0.45, 0.54, 0.30, 14);
const eyeletGeo = new THREE.TorusGeometry(0.14, 0.042, 8, 14);
const spikeGeo = new THREE.ConeGeometry(0.20, 0.86, 6);
const hangerRodGeo = new THREE.CylinderGeometry(0.036, 0.036, 3.25, 8);
const hangerHookGeo = new THREE.TorusGeometry(0.12, 0.032, 6, 12);

// 在裝飾球正上方伸出積雪松枝，讓吊線從松枝「垂直往下吊」
function buildOverhangingTwig(inward, stepPos, twigLenOverride = null) {
    const twigGrp = new THREE.Group();
    const rCurrent = Math.hypot(stepPos.x, stepPos.z);
    const rFoliage = foliageRadiusAtY(stepPos.y + 3.2);
    const span = twigLenOverride ?? Math.max(1.4, rCurrent - rFoliage + 1.15);

    const outDir = inward.clone().negate();
    const yaw = Math.atan2(outDir.x, outDir.z);

    // 主松枝小枝條（由樹葉內部微斜向下伸到吊線正上方）
    const branch = new THREE.Mesh(
        new THREE.ConeGeometry(0.46, span + 1.1, 7),
        twigPineMat
    );
    branch.rotation.x = Math.PI / 2 + 0.14;
    branch.position.set(0, 0.14, (span - 0.7) * 0.5);

    const branchSnow = new THREE.Mesh(
        new THREE.ConeGeometry(0.32, span * 0.85, 6),
        twigSnowMat
    );
    branchSnow.rotation.x = Math.PI / 2 + 0.14;
    branchSnow.position.set(0, 0.30, (span - 0.5) * 0.5);

    twigGrp.add(branch, branchSnow);
    twigGrp.rotation.y = yaw;
    twigGrp.position.set(
        inward.x * (span - 0.25),
        3.22,
        inward.z * (span - 0.25)
    );
    return twigGrp;
}

// 組裝單一形狀的裝飾吊飾本體 + 金屬腰帶/經線 + 垂直吊線與上方松枝
function assembleHangingOrnament(shapeType, defaultMat, stepPos, options = {}) {
    const {
        scale = 1.0,
        hasLeftChain = false,
        hasRightChain = false,
        tangent = new THREE.Vector3(1, 0, 0),
        includeTrapSpikes = false,
        isFinish = false,
        twigLen = null,
    } = options;

    const g = new THREE.Group();
    g.position.copy(stepPos);
    g.scale.setScalar(scale);

    // 1. 頂部金屬蒂頭圓台（玩家站立處位於 local y = 0）
    const cap = new THREE.Mesh(capGeoNormal, capMatGold);
    cap.position.y = -0.14;
    cap.castShadow = true;
    cap.receiveShadow = true;
    g.add(cap);

    // 2. 只有實際有連線的那一側才加小鋼珠鍊掛環
    const yaw = Math.atan2(tangent.x, tangent.z);
    if (hasLeftChain) {
        const leftRing = new THREE.Mesh(eyeletGeo, capMatSteel);
        leftRing.position.set(-tangent.x * 0.48, -0.13, -tangent.z * 0.48);
        leftRing.rotation.y = yaw;
        g.add(leftRing);
    }
    if (hasRightChain) {
        const rightRing = new THREE.Mesh(eyeletGeo, capMatSteel);
        rightRing.position.set(tangent.x * 0.48, -0.13, tangent.z * 0.48);
        rightRing.rotation.y = yaw;
        g.add(rightRing);
    }

    // 3. 垂直向下的金屬吊線（從上方松枝垂到球蒂內緣，不刺穿角色站立中央）
    const inward = new THREE.Vector3(-stepPos.x, 0, -stepPos.z).normalize();
    const rodX = inward.x * 0.40;
    const rodZ = inward.z * 0.40;
    const rod = new THREE.Mesh(hangerRodGeo, capMatGold);
    rod.position.set(rodX, 1.60, rodZ); // 純垂直 Y 軸！
    g.add(rod);

    const tieRing = new THREE.Mesh(hangerHookGeo, capMatGold);
    tieRing.position.set(rodX, -0.02, rodZ);
    tieRing.rotation.y = Math.atan2(inward.x, inward.z);
    g.add(tieRing);

    g.add(buildOverhangingTwig(inward, stepPos, twigLen));

    // 4. 依形狀類別建置不同輪廓的裝飾吊飾
    const primaryMeshes = [];
    const accentMeshes = [];
    let bodyGeo = ORN_GEOS.roundGeo;
    let bodyCenterY = -1.26;
    let spikeRadius = 1.18;

    if (shapeType === 1) { // 水滴錐墜
        bodyGeo = ORN_GEOS.teardropGeo;
        bodyCenterY = -1.28;
        spikeRadius = 1.02;
    } else if (shapeType === 2) { // 菱形多面寶石
        bodyGeo = ORN_GEOS.diamondGeo;
        bodyCenterY = -1.48;
        spikeRadius = 1.05;
    } else if (shapeType === 3) { // 聖誕鈴鐺
        bodyGeo = ORN_GEOS.bellGeo;
        bodyCenterY = -1.20;
        spikeRadius = 0.96;
    } else if (shapeType === 4) { // 羅紋洋蔥燈籠
        bodyGeo = ORN_GEOS.onionGeo;
        bodyCenterY = -1.20;
        spikeRadius = 1.24;
    }

    const bodyMat = isFinish ? baubleFinishMat : defaultMat;
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.position.y = bodyCenterY;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    g.add(bodyMesh);
    primaryMeshes.push(bodyMesh);

    if (shapeType === 0) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.165, 0.048, 8, 26), bandMatGold);
        ring.position.y = bodyCenterY;
        ring.rotation.x = Math.PI / 2;
        g.add(ring);
        accentMeshes.push(ring);
    } else if (shapeType === 1) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.01, 0.046, 8, 22), bandMatGold);
        ring.position.y = bodyCenterY + 0.06;
        ring.rotation.x = Math.PI / 2;
        g.add(ring);
        accentMeshes.push(ring);
    } else if (shapeType === 2) {
        const girdle = new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.048, 6, 4), bandMatGold);
        girdle.position.y = bodyCenterY;
        girdle.rotation.x = Math.PI / 2;
        girdle.rotation.z = Math.PI / 4;
        g.add(girdle);
        accentMeshes.push(girdle);
    } else if (shapeType === 3) {
        const lip = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.062, 8, 24), bandMatGold);
        lip.position.y = bodyCenterY - 0.90;
        lip.rotation.x = Math.PI / 2;
        const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), capMatGold);
        clapper.position.y = bodyCenterY - 1.06;
        g.add(lip, clapper);
        accentMeshes.push(lip, clapper);
    } else if (shapeType === 4) {
        for (let r = 0; r < 3; r++) {
            const meridian = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.036, 6, 20), bandMatGold);
            meridian.scale.set(1.10, 0.88, 1.0);
            meridian.position.y = bodyCenterY;
            meridian.rotation.y = (r / 3) * Math.PI;
            g.add(meridian);
            accentMeshes.push(meridian);
        }
    }

    // 5. 陷阱冰刺（預設隱藏）
    const spikes = [];
    if (includeTrapSpikes) {
        const spikeCount = 8;
        for (let sc = 0; sc < spikeCount; sc++) {
            const az = (sc / spikeCount) * Math.PI * 2 + (sc % 2) * 0.2;
            const elev = sc % 2 === 0 ? 0.20 : -0.26;
            const dir = new THREE.Vector3(
                Math.cos(az) * Math.cos(elev),
                Math.sin(elev),
                Math.sin(az) * Math.cos(elev)
            ).normalize();
            const sp = new THREE.Mesh(spikeGeo, trapSpikeMat);
            sp.position.set(
                dir.x * (spikeRadius + 0.22),
                bodyCenterY + dir.y * (spikeRadius + 0.22),
                dir.z * (spikeRadius + 0.22)
            );
            sp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
            sp.visible = false;
            g.add(sp);
            spikes.push(sp);
        }
    }

    return { group: g, primaryMeshes, accentMeshes, spikes };
}

// 第 1 圈（0..28）：堆疊在樹底紅金樹裙上的聖誕禮物盒平臺
function buildGiftNode(i, stepPos, tangent) {
    const g = new THREE.Group();
    g.position.copy(stepPos);
    const yaw = Math.atan2(tangent.x, tangent.z);
    g.rotation.y = yaw;

    const totalH = Math.max(2.2, stepPos.y - 0.22);
    const tiers = totalH > 9.0 ? 3 : totalH > 4.6 ? 2 : 1;
    const baseW = i === 0 ? 3.2 : 2.28 + (i % 3) * 0.18;
    const baseD = i === 0 ? 3.2 : 2.28 + ((i + 1) % 3) * 0.18;
    const segH = totalH / tiers;

    for (let t = 0; t < tiers; t++) {
        // t = 0 為頂層（角色站立盒），t 越大越往下且越寬
        const scaleW = 1 + t * 0.20;
        const w = baseW * scaleW;
        const d = baseD * scaleW;
        const h = t === 0 ? segH - 0.04 : segH + 0.06;
        const topY = -t * segH;

        const boxMat = i === 0 && t === 0
            ? baubleStartMat
            : giftBoxMats[(i + t * 2) % giftBoxMats.length];
        const ribMat = giftRibbonMats[(i + t) % giftRibbonMats.length];

        const tierGrp = new THREE.Group();
        if (t > 0) tierGrp.rotation.y = (t % 2 === 1 ? 0.26 : -0.20);

        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h - 0.24, d), boxMat);
        body.position.y = topY - 0.24 - (h - 0.24) * 0.5;
        body.castShadow = true;
        body.receiveShadow = true;

        const lid = new THREE.Mesh(new THREE.BoxGeometry(w * 1.06, 0.24, d * 1.06), boxMat);
        lid.position.y = topY - 0.12;
        lid.castShadow = true;
        lid.receiveShadow = true;

        const rib1 = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, h * 1.005, d * 0.16), ribMat);
        rib1.position.y = topY - h * 0.5;
        const rib2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.16, h * 1.005, d * 1.08), ribMat);
        rib2.position.y = topY - h * 0.5;

        tierGrp.add(body, lid, rib1, rib2);

        // 頂層緞帶蝴蝶結小裝飾放角落邊緣，確保中央站立區平坦
        if (t === 0) {
            const bowL = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.075, 6, 12), ribMat);
            bowL.position.set(w * 0.34, 0.06, d * 0.34);
            bowL.rotation.z = 0.5;
            const bowR = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.075, 6, 12), ribMat);
            bowR.position.set(w * 0.34, 0.06, -d * 0.34);
            bowR.rotation.z = -0.5;
            tierGrp.add(bowL, bowR);
        }

        g.add(tierGrp);
    }

    scene.add(g);
    ornamentNodes.push({
        index: i,
        kind: 'gift',
        isStaticPlatform: false,
        group: g,
        primaryMeshes: [],
        accentMeshes: [],
        defaultPrimaryMat: null,
        defaultAccentMat: null,
        spikes: [],
        stepPos: stepPos.clone(),
        baseY: stepPos.y,
        bounce: 0,
    });
}

// 第 4 圈（70..83）：完全靜止的 3D 六角冰晶雪花平臺
function buildSnowflakeNode(i, stepPos) {
    const isFinish = i === END_POSITION;
    const g = new THREE.Group();
    g.position.copy(stepPos);
    g.scale.setScalar(isFinish ? 1.28 : 1.0);

    const primaryMat = isFinish ? snowflakeMatFinish : snowflakeMatNormal;
    const primaryMeshes = [];
    const accentMeshes = [];

    // 中央六角冰晶平臺（頂面 local y = 0）
    const centerHex = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 0.82, 0.24, 6),
        primaryMat
    );
    centerHex.position.y = -0.12;
    centerHex.castShadow = true;
    centerHex.receiveShadow = true;
    g.add(centerHex);
    primaryMeshes.push(centerHex);

    // 3 條交叉主冰晶臂形成六芒雪花
    const armGeo = new THREE.BoxGeometry(0.24, 0.18, 3.55);
    const branchGeo = new THREE.BoxGeometry(0.14, 0.15, 0.80);
    for (let k = 0; k < 3; k++) {
        const arm = new THREE.Mesh(armGeo, primaryMat);
        arm.position.y = -0.12;
        arm.rotation.y = (k * Math.PI) / 3;
        arm.castShadow = true;
        arm.receiveShadow = true;
        g.add(arm);
        primaryMeshes.push(arm);
    }

    // 每支晶臂外側一對 V 型分支冰羽
    for (let a = 0; a < 6; a++) {
        const ang = (a * Math.PI) / 3;
        const bx = Math.sin(ang) * 1.15;
        const bz = Math.cos(ang) * 1.15;
        [-0.78, 0.78].forEach(tilt => {
            const twig = new THREE.Mesh(branchGeo, snowflakeMatRim);
            twig.position.set(bx, -0.12, bz);
            twig.rotation.y = ang + tilt;
            g.add(twig);
            accentMeshes.push(twig);
        });
    }

    const innerRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.76, 0.048, 6, 6),
        isFinish ? bandMatGold : snowflakeMatRim
    );
    innerRim.rotation.x = Math.PI / 2;
    innerRim.position.y = -0.02;
    g.add(innerRim);
    accentMeshes.push(innerRim);

    // 若隨機選為陷阱，在六個外端點長出冰刺（平臺本體依然 100% 靜止不動）
    const spikes = [];
    if (!isFinish) {
        for (let a = 0; a < 6; a++) {
            const ang = (a * Math.PI) / 3;
            const sp = new THREE.Mesh(spikeGeo, trapSpikeMat);
            sp.position.set(Math.sin(ang) * 1.66, 0.24, Math.cos(ang) * 1.66);
            sp.rotation.z = -Math.sin(ang) * 0.25;
            sp.rotation.x = Math.cos(ang) * 0.25;
            sp.visible = false;
            g.add(sp);
            spikes.push(sp);
        }
    }

    scene.add(g);
    ornamentNodes.push({
        index: i,
        kind: 'snowflake',
        isStaticPlatform: true, // 嚴格靜止：不跳動、不晃動、不回彈
        group: g,
        primaryMeshes,
        accentMeshes,
        defaultPrimaryMat: primaryMat,
        defaultAccentMat: isFinish ? bandMatGold : snowflakeMatRim,
        spikes,
        stepPos: stepPos.clone(),
        baseY: stepPos.y,
        bounce: 0,
    });
}

function buildPathNodes() {
    const shapeOrder = [0, 2, 1, 4, 3, 0, 3, 2, 4, 1];
    for (let i = 0; i < PATH_LENGTH; i++) {
        const stepPos = trailPoint(i);
        const tangent = trailTangent(i);

        if (i < 29) {
            buildGiftNode(i, stepPos, tangent);
        } else if (i < 70) {
            const shapeType = shapeOrder[(i - 29) % shapeOrder.length];
            const defaultMat = baubleNormalMats[i % baubleNormalMats.length];
            const built = assembleHangingOrnament(shapeType, defaultMat, stepPos, {
                scale: 1.0,
                hasLeftChain: hasChainSegment(i - 1),
                hasRightChain: hasChainSegment(i),
                tangent,
                includeTrapSpikes: true,
                isFinish: false,
            });
            scene.add(built.group);
            ornamentNodes.push({
                index: i,
                kind: 'ornament',
                isStaticPlatform: false,
                group: built.group,
                primaryMeshes: built.primaryMeshes,
                accentMeshes: built.accentMeshes,
                defaultPrimaryMat: defaultMat,
                defaultAccentMat: bandMatGold,
                spikes: built.spikes,
                stepPos: stepPos.clone(),
                baseY: stepPos.y,
                bounce: 0,
            });
        } else {
            buildSnowflakeNode(i, stepPos);
        }
    }
}
buildPathNodes();

// 頂層樹冠本身依然垂掛著一樣的多形狀裝飾吊飾（但不作為行走路線，角色走外圈雪花平臺）
function buildUpperDecorativeOrnaments() {
    const rng = mulberry32(20261228);
    const decoCount = 16;
    for (let d = 0; d < decoCount; d++) {
        const u = d / decoCount;
        const y = lerp(47.2, 61.5, u) + (rng() - 0.5) * 1.4;
        const ang = START_ANGLE + d * 1.95 + (rng() - 0.5) * 0.4;
        const r = foliageRadiusAtY(y) + 0.95;
        const pos = new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r);
        const built = assembleHangingOrnament(
            d % 5,
            baubleNormalMats[(d + 2) % baubleNormalMats.length],
            pos,
            {
                scale: 0.78 + (d % 3) * 0.08,
                hasLeftChain: false,
                hasRightChain: false,
                includeTrapSpikes: false,
                twigLen: 1.5,
            }
        );
        scene.add(built.group);
    }
}
buildUpperDecorativeOrnaments();

// 只在 CHAIN_SEGMENTS 指定的裝飾球區段建立「一顆一顆小鋼珠連結」的波珠鍊條
function buildSteelBeadChains() {
    const beadPositions = [];
    const wireMaterial = new THREE.MeshStandardMaterial({
        color: 0xcfd9e6,
        metalness: 0.94,
        roughness: 0.16,
    });
    const wireGroup = new THREE.Group();
    const pt = new THREE.Vector3();
    const pPrev = new THREE.Vector3();

    for (let m = 0; m < PATH_LENGTH - 1; m++) {
        if (!hasChainSegment(m)) continue;

        const curvePts = [];
        let approxLen = 0;
        const STEPS = 18;
        for (let s = 0; s <= STEPS; s++) {
            const cPt = chainCurvePoint(m, s / STEPS);
            if (s > 0) approxLen += cPt.distanceTo(pPrev);
            pPrev.copy(cPt);
            curvePts.push(cPt);
        }
        const segCurve = new THREE.CatmullRomCurve3(curvePts);
        const wireMesh = new THREE.Mesh(
            new THREE.TubeGeometry(segCurve, 18, 0.046, 6, false),
            wireMaterial
        );
        wireGroup.add(wireMesh);

        const beadSpacing = 0.44;
        const beadCount = Math.max(4, Math.round(approxLen / beadSpacing));
        for (let k = 1; k < beadCount; k++) {
            const pos = segCurve.getPointAt(k / beadCount, pt).clone();
            beadPositions.push(pos);
        }
    }
    scene.add(wireGroup);

    const beadGeo = new THREE.SphereGeometry(0.185, 16, 12);
    const beadMat = new THREE.MeshStandardMaterial({
        color: 0xf0f6fc,
        metalness: 0.96,
        roughness: 0.09,
    });

    const beadInst = new THREE.InstancedMesh(beadGeo, beadMat, beadPositions.length);
    beadInst.castShadow = true;
    beadInst.receiveShadow = true;

    const mat4 = new THREE.Matrix4();
    beadPositions.forEach((pos, idx) => {
        mat4.makeTranslation(pos.x, pos.y, pos.z);
        beadInst.setMatrixAt(idx, mat4);
    });
    beadInst.instanceMatrix.needsUpdate = true;
    scene.add(beadInst);
}
buildSteelBeadChains();

// 動態更新每局隨機陷阱外觀（支援多形狀吊飾與靜止雪花平臺）與對應樹坡結霜滑道
const trapChutesGroup = new THREE.Group();
scene.add(trapChutesGroup);
const trapChuteMat = new THREE.MeshStandardMaterial({
    color: 0xdff6ff,
    emissive: 0x3a86ff,
    emissiveIntensity: 0.22,
    roughness: 0.35,
    metalness: 0.15,
    transparent: true,
    opacity: 0.58,
});

function applyActiveTrapsToScene(trapMap) {
    while (trapChutesGroup.children.length > 0) {
        const child = trapChutesGroup.children.pop();
        if (child.geometry) child.geometry.dispose();
    }

    for (let i = 29; i < END_POSITION; i++) {
        const node = ornamentNodes[i];
        const isTrap = trapMap[i] !== undefined;
        node.primaryMeshes.forEach(mesh => {
            mesh.material = isTrap ? baubleTrapMat : node.defaultPrimaryMat;
        });
        node.accentMeshes.forEach(mesh => {
            mesh.material = isTrap ? bandMatTrap : node.defaultAccentMat;
        });
        node.spikes.forEach(sp => { sp.visible = isTrap; });
    }

    Object.keys(trapMap).map(Number).forEach(fromCell => {
        const toCell = trapMap[fromCell];
        const pts = [];
        for (let s = 0; s <= 18; s++) {
            const p = treeSlidePoint(fromCell, toCell, s / 18, false);
            p.y -= 0.12;
            pts.push(p);
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.28, 8, false), trapChuteMat);
        tube.scale.set(1, 0.45, 1);
        trapChutesGroup.add(tube);
    });
}

// ---------- 文字標籤 Sprite ----------
function makeLabelSprite(text, scale = 1, bg = 'rgba(12, 28, 48, 0.84)', border = '#ffd166') {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    drawRoundRect(g, 8, 16, 496, 96, 30);
    g.fillStyle = bg;
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = border;
    g.stroke();
    g.font = 'bold 50px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff9e6';
    g.fillText(text, 256, 65);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.set(7.4 * scale, 1.85 * scale, 1);
    return sp;
}

const startLabel = makeLabelSprite('🎁 樹底起點', 0.65, 'rgba(20, 72, 42, 0.88)', '#95f9c3');
startLabel.position.copy(trailPoint(0)).add(new THREE.Vector3(-2.4, 5.6, 0));
scene.add(startLabel);

const summitLabel = makeLabelSprite('⭐ 樹頂聖誕星', 0.70, 'rgba(128, 28, 36, 0.88)', '#ffe066');
summitLabel.position.copy(trailPoint(END_POSITION)).add(new THREE.Vector3(0, 5.3, 0));
scene.add(summitLabel);

// ---------- 樹身彩燈、樹下禮物盒、拐杖糖與遠景雪松 ----------
const decoGroup = new THREE.Group();
scene.add(decoGroup);

const fairyBulbMats = [
    new THREE.MeshBasicMaterial({ color: 0xffe484 }),
    new THREE.MeshBasicMaterial({ color: 0xff5c77 }),
    new THREE.MeshBasicMaterial({ color: 0x72efdd }),
    new THREE.MeshBasicMaterial({ color: 0xffb703 }),
];
const fairyBulbs = [];

function buildTreeFestiveDecor() {
    const rng = mulberry32(20261225);
    const bulbGeo = new THREE.SphereGeometry(0.25, 8, 6);

    for (let n = 0; n < 190; n++) {
        const sf = 0.03 + (n / 190) * 0.94;
        const y = lerp(FOLIAGE_BOT_Y + 1.0, TREE_HEIGHT + 0.8, sf) + (rng() - 0.5) * 1.4;
        const a = rng() * Math.PI * 2;
        const r = foliageRadiusAtY(y) * (0.96 + rng() * 0.07);
        const bulb = new THREE.Mesh(bulbGeo, fairyBulbMats[n % fairyBulbMats.length]);
        bulb.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
        bulb.userData.phase = rng() * Math.PI * 2;
        decoGroup.add(bulb);
        fairyBulbs.push(bulb);
    }

    const giftColors = [0xd62828, 0x1d6fd8, 0x228b4e, 0x8e44ad, 0xe76f51, 0xf4a261];
    const ribbonColors = [0xffd166, 0xffffff, 0xf8edeb];

    // 內圈裝飾性禮物盒放在抬高樹冠底下、圍繞樹幹周圍（r = 9..22），與第 1 圈可跳躍禮物環不重疊
    for (let gIdx = 0; gIdx < 16; gIdx++) {
        const ang = (gIdx / 16) * Math.PI * 2 + (rng() - 0.5) * 0.22;
        const dist = 9.2 + rng() * 12.6;
        const w = 2.4 + rng() * 2.4;
        const h = 2.0 + rng() * 2.8;
        const d = 2.4 + rng() * 2.4;

        const gift = new THREE.Group();
        const boxMat = new THREE.MeshStandardMaterial({
            color: giftColors[gIdx % giftColors.length], roughness: 0.42, metalness: 0.15,
        });
        const ribMat = new THREE.MeshStandardMaterial({
            color: ribbonColors[gIdx % ribbonColors.length], roughness: 0.26, metalness: 0.65,
        });

        const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), boxMat);
        box.position.y = h / 2;
        box.castShadow = true;
        box.receiveShadow = true;

        const rib1 = new THREE.Mesh(new THREE.BoxGeometry(w * 1.03, h * 1.02, d * 0.18), ribMat);
        rib1.position.y = h / 2;
        const rib2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.18, h * 1.02, d * 1.03), ribMat);
        rib2.position.y = h / 2;

        const bowL = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.11, 6, 12), ribMat);
        bowL.position.set(-0.28, h + 0.22, 0);
        bowL.rotation.z = 0.45;
        const bowR = new THREE.Mesh(new THREE.TorusGeometry(0.40, 0.11, 6, 12), ribMat);
        bowR.position.set(0.28, h + 0.22, 0);
        bowR.rotation.z = -0.45;

        gift.add(box, rib1, rib2, bowL, bowR);
        gift.position.set(Math.cos(ang) * dist, 0.22, Math.sin(ang) * dist);
        gift.rotation.y = rng() * Math.PI * 2;
        decoGroup.add(gift);
    }

    const caneWhite = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    const caneRed = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.4 });
    for (let cIdx = 0; cIdx < 8; cIdx++) {
        const ang = (cIdx / 8) * Math.PI * 2 + 0.35;
        const r = 39.5 + (cIdx % 2) * 2.2;
        const cane = new THREE.Group();
        for (let seg = 0; seg < 6; seg++) {
            const cyl = new THREE.Mesh(
                new THREE.CylinderGeometry(0.22, 0.22, 0.65, 10),
                seg % 2 === 0 ? caneRed : caneWhite
            );
            cyl.position.y = 0.32 + seg * 0.65;
            cyl.castShadow = true;
            cane.add(cyl);
        }
        const hook = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.22, 10, 16, Math.PI), caneRed);
        hook.position.set(0.62, 3.9, 0);
        cane.add(hook);
        cane.position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
        cane.rotation.y = -ang + Math.PI / 2;
        decoGroup.add(cane);
    }

    const bgTrunkMat = new THREE.MeshStandardMaterial({ color: 0x463020, roughness: 1 });
    const bgPineMat = new THREE.MeshStandardMaterial({ color: 0x174928, roughness: 0.92, flatShading: true });
    const bgSnowCapMat = new THREE.MeshStandardMaterial({ color: 0xdcebf7, roughness: 0.9, flatShading: true });
    for (let b = 0; b < 32; b++) {
        const ang = (b / 32) * Math.PI * 2 + (rng() - 0.5) * 0.16;
        const dist = 80 + rng() * 56;
        const sc = 1.6 + rng() * 2.2;
        const tGrp = new THREE.Group();
        const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 1.8, 6), bgTrunkMat);
        tr.position.y = 0.9;
        const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.7, 3.4, 7), bgPineMat);
        c1.position.y = 2.8;
        const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.8, 7), bgPineMat);
        c2.position.y = 4.6;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.5, 7), bgSnowCapMat);
        cap.position.y = 5.6;
        tGrp.add(tr, c1, c2, cap);
        tGrp.scale.setScalar(sc);
        tGrp.position.set(Math.cos(ang) * dist, 0, Math.sin(ang) * dist);
        decoGroup.add(tGrp);
    }
}
buildTreeFestiveDecor();

// ---------- 飄雪與爆發粒子 ----------
const SNOW_N = 900;
const snowGeo = new THREE.BufferGeometry();
const snowPos = new Float32Array(SNOW_N * 3);
const snowSpeed = new Float32Array(SNOW_N);
{
    const rng = mulberry32(4242);
    for (let i = 0; i < SNOW_N; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * 88;
        snowPos[i * 3] = Math.cos(a) * r;
        snowPos[i * 3 + 1] = rng() * (TREE_HEIGHT + 22);
        snowPos[i * 3 + 2] = Math.sin(a) * r;
        snowSpeed[i] = 2.0 + rng() * 3.4;
    }
}
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snow = new THREE.Points(snowGeo, new THREE.PointsMaterial({
    color: 0xffffff,
    map: snowflakeSpriteTex,
    size: 0.95,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
}));
scene.add(snow);

// 頂層雪花平臺周邊專屬飄落的六角冰晶雪花
const TOP_SNOW_N = 220;
const topSnowGeo = new THREE.BufferGeometry();
const topSnowPos = new Float32Array(TOP_SNOW_N * 3);
const topSnowSpeed = new Float32Array(TOP_SNOW_N);
{
    const rng = mulberry32(8848);
    for (let i = 0; i < TOP_SNOW_N; i++) {
        const a = rng() * Math.PI * 2;
        const r = 4.8 + rng() * 17.5;
        topSnowPos[i * 3] = Math.cos(a) * r;
        topSnowPos[i * 3 + 1] = 44 + rng() * 27;
        topSnowPos[i * 3 + 2] = Math.sin(a) * r;
        topSnowSpeed[i] = 1.8 + rng() * 1.6;
    }
}
topSnowGeo.setAttribute('position', new THREE.BufferAttribute(topSnowPos, 3));
const topSnow = new THREE.Points(topSnowGeo, new THREE.PointsMaterial({
    color: 0xe6f6ff,
    map: snowflakeCrystalTex,
    size: 1.55,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
}));
scene.add(topSnow);

const bursts = [];
function particleBurst(at, colorHex, count, spread, life, size) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const vel = [];
    for (let i = 0; i < count; i++) {
        pos[i * 3] = at.x; pos[i * 3 + 1] = at.y; pos[i * 3 + 2] = at.z;
        const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.85, Math.random() - 0.5).normalize();
        vel.push(dir.multiplyScalar(spread * (0.35 + Math.random())));
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
        color: colorHex,
        map: snowflakeSpriteTex,
        size: size * 1.4,
        transparent: true,
        opacity: 1,
        depthWrite: false,
    });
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
            b.vel[p].y -= 5.8 * dt;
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

// ---------- 聖誕帽角色與坐姿滑樹動作 ----------
const pieces = new Map();

function makePlayerNameTag(label, colorHex) {
    const c = document.createElement('canvas');
    c.width = 384; c.height = 72;
    const g = c.getContext('2d');
    drawRoundRect(g, 6, 8, 372, 56, 18);
    g.fillStyle = 'rgba(10, 22, 38, 0.86)';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = colorHex;
    g.stroke();
    let fontSize = 25;
    do {
        g.font = `bold ${fontSize}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
        fontSize--;
    } while (g.measureText(label).width > 344 && fontSize >= 15);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(label, 192, 37);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sp.scale.set(3.85, 0.75, 1);
    sp.position.y = 4.05;
    return sp;
}

function buildSantaHat() {
    const hatGroup = new THREE.Group();
    const redMat = new THREE.MeshStandardMaterial({ color: 0xd90429, roughness: 0.72 });
    const furMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });

    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.145, 10, 20), furMat);
    brim.rotation.x = Math.PI / 2 + 0.12;
    hatGroup.add(brim);

    const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, 0.50, 14), redMat);
    seg1.position.set(0, 0.23, -0.06);
    seg1.rotation.x = -0.24;
    seg1.castShadow = true;

    const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.33, 0.48, 14), redMat);
    seg2.position.set(0.04, 0.56, -0.24);
    seg2.rotation.x = -0.75;
    seg2.rotation.z = -0.15;
    seg2.castShadow = true;

    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.185, 0.54, 12), redMat);
    tip.position.set(0.10, 0.67, -0.58);
    tip.rotation.x = -1.78;
    tip.rotation.z = -0.22;
    tip.castShadow = true;

    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.185, 12, 10), furMat);
    pom.position.set(0.15, 0.58, -0.86);
    pom.castShadow = true;

    hatGroup.add(seg1, seg2, tip, pom);
    return { hatGroup, pom };
}

function makePiece(pid, label) {
    const color = PLAYER_COLORS[(pid - 1) % PLAYER_COLORS.length];
    const hexStr = '#' + color.toString(16).padStart(6, '0');

    const root = new THREE.Group();
    const poseGroup = new THREE.Group();
    root.add(poseGroup);

    const coatMat = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
    const furMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffe0c4, roughness: 0.78 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd166, metalness: 0.7, roughness: 0.25 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.4 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x3b2316, roughness: 0.8 });
    const blushMat = new THREE.MeshStandardMaterial({ color: 0xff8fa3, roughness: 0.8 });

    const body = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.78, 14), coatMat);
    body.position.y = 0.94;
    body.castShadow = true;
    poseGroup.add(body);

    const hem = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.11, 8, 18), furMat);
    hem.rotation.x = Math.PI / 2;
    hem.position.y = 0.13;
    poseGroup.add(hem);

    const boots = [];
    [-0.24, 0.24].forEach(bx => {
        const boot = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), bootMat);
        boot.scale.set(0.95, 0.75, 1.35);
        boot.position.set(bx, 0.10, 0.22);
        poseGroup.add(boot);
        boots.push(boot);
    });

    [0.75, 1.15].forEach(by => {
        const btn = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), goldMat);
        btn.position.set(0, by, 0.43 - (by - 0.75) * 0.35);
        poseGroup.add(btn);
    });

    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.105, 8, 16), goldMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.76;
    poseGroup.add(scarf);

    const mittens = [];
    [-0.56, 0.56].forEach(mx => {
        const mitten = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), furMat);
        mitten.position.set(mx, 1.12, 0.12);
        poseGroup.add(mitten);
        mittens.push(mitten);
    });

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.47, 16, 14), skinMat);
    head.position.y = 2.18;
    head.castShadow = true;
    poseGroup.add(head);

    [-0.16, 0.16].forEach(ex => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 8), darkMat);
        eye.position.set(ex, 2.22, 0.42);
        poseGroup.add(eye);
    });
    [-0.25, 0.25].forEach(cx => {
        const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), blushMat);
        cheek.scale.set(1.2, 0.7, 0.5);
        cheek.position.set(cx, 2.11, 0.39);
        poseGroup.add(cheek);
    });

    const { hatGroup, pom } = buildSantaHat();
    hatGroup.position.y = 2.48;
    poseGroup.add(hatGroup);

    const nameSprite = makePlayerNameTag(label, hexStr);
    root.add(nameSprite);

    root.userData.pid = pid;
    scene.add(root);
    const entry = {
        group: root,
        poseGroup,
        boots,
        mittens,
        hatPom: pom,
        nameSprite,
        baseY: 0,
        currentCell: 0,
        isSlidingPose: false,
    };
    pieces.set(pid, entry);
    return entry;
}

function resetCharacterPose(piece) {
    piece.isSlidingPose = false;
    piece.poseGroup.rotation.set(0, 0, 0);
    piece.poseGroup.position.set(0, 0, 0);
    piece.boots.forEach((boot, idx) => {
        const side = idx === 0 ? -1 : 1;
        boot.position.set(side * 0.24, 0.10, 0.22);
    });
    piece.mittens.forEach((mitten, idx) => {
        const side = idx === 0 ? -1 : 1;
        mitten.position.set(side * 0.56, 1.12, 0.12);
    });
}

function applyJumpPose(piece, jumpSin) {
    piece.isSlidingPose = true;
    piece.poseGroup.position.set(0, 0, 0);
    piece.poseGroup.rotation.set(0.14 * jumpSin, 0, 0);
    piece.boots.forEach((boot, idx) => {
        const side = idx === 0 ? -1 : 1;
        boot.position.set(side * 0.24, 0.10 + 0.09 * jumpSin, 0.22 - 0.08 * jumpSin);
    });
    piece.mittens.forEach((mitten, idx) => {
        const side = idx === 0 ? -1 : 1;
        mitten.position.set(side * (0.56 + 0.14 * jumpSin), 1.12 + 0.28 * jumpSin, 0.16);
    });
}

function applyChainGlidePose(piece, amount, phase = 0) {
    piece.isSlidingPose = amount > 0.01;
    // 壓低重心、雙手張開平衡、身體側傾滑行於小鋼珠鍊條上
    piece.poseGroup.position.set(0, -0.09 * amount, 0);
    piece.poseGroup.rotation.set(
        -0.14 * amount,
        0,
        (0.18 + Math.sin(phase * 1.4) * 0.05) * amount
    );
    piece.boots.forEach((boot, idx) => {
        const side = idx === 0 ? -1 : 1;
        boot.position.set(side * (0.24 + 0.06 * amount), 0.08, 0.22 + (idx === 0 ? 0.16 : -0.10) * amount);
    });
    piece.mittens.forEach((mitten, idx) => {
        const side = idx === 0 ? -1 : 1;
        mitten.position.set(
            side * lerp(0.56, 0.78, amount),
            lerp(1.12, 1.42, amount) + Math.sin(phase * 2.0 + idx * Math.PI) * 0.05 * amount,
            0.14
        );
    });
}

function applySittingSlidePose(piece, sitAmount, wigglePhase = 0) {
    if (sitAmount <= 0.01) {
        resetCharacterPose(piece);
        return;
    }
    piece.isSlidingPose = true;
    piece.poseGroup.rotation.x = -0.68 * sitAmount;
    piece.poseGroup.rotation.y = 0;
    piece.poseGroup.rotation.z = Math.sin(wigglePhase) * 0.14 * sitAmount;
    piece.poseGroup.position.y = -0.22 * sitAmount;

    piece.boots.forEach((boot, idx) => {
        const side = idx === 0 ? -1 : 1;
        boot.position.set(
            side * (0.24 + 0.06 * sitAmount),
            0.10 + 0.14 * sitAmount + Math.sin(wigglePhase * 1.5 + idx * Math.PI) * 0.04 * sitAmount,
            lerp(0.22, 0.72, sitAmount)
        );
    });

    piece.mittens.forEach((mitten, idx) => {
        const side = idx === 0 ? -1 : 1;
        mitten.position.set(
            side * lerp(0.56, 0.76, sitAmount),
            lerp(1.12, 1.58, sitAmount) + Math.sin(wigglePhase * 1.8 + idx) * 0.06 * sitAmount,
            lerp(0.12, 0.30, sitAmount)
        );
    });
}

function pieceStandingOffset(pid, pos) {
    const cell = Math.round(pos);
    const mates = game.players
        .filter(p => p.position === cell)
        .map(p => p.id);
    if (mates.length <= 1) return new THREE.Vector3(0, 0, 0);
    const idx = Math.max(0, mates.indexOf(pid));
    const ang = (idx / mates.length) * Math.PI * 2 + 0.3;
    const rad = cell === 0 ? 0.68 : 0.38;
    return new THREE.Vector3(Math.cos(ang) * rad, 0, Math.sin(ang) * rad);
}

function orientPieceAlongChain(group, pos) {
    const t = trailTangent(pos);
    group.rotation.y = Math.atan2(t.x, t.z);
}

function placePiece(pid, pos) {
    const piece = pieces.get(pid);
    if (!piece) return;
    const p = trailPoint(pos).add(pieceStandingOffset(pid, pos));
    piece.group.position.copy(p);
    piece.baseY = p.y;
    piece.currentCell = pos;
    applySittingSlidePose(piece, 0);
    orientPieceAlongChain(piece.group, pos);
}

function refreshCellOccupants(cell) {
    game.players
        .filter(p => p.position === cell && !animating.has(p.id))
        .forEach(p => placePiece(p.id, cell));
}

// ---------- Tween 系統 ----------
const tweens = [];
function addTween(dur, update, done) {
    tweens.push({ t: 0, dur: Math.max(0.01, dur), update, done });
}
function stepTweens(dt) {
    for (let i = tweens.length - 1; i >= 0; i--) {
        const tw = tweens[i];
        tw.t += dt;
        const k = Math.min(1, tw.t / tw.dur);
        tw.update(easeInOut(k), k);
        if (k >= 1) {
            tweens.splice(i, 1);
            if (tw.done) tw.done();
        }
    }
}

// ---------- 環繞聖誕樹旋轉鏡頭（鎖定同向圓弧旋轉、轉到位後人物才行動） ----------
let cameraMode = 'follow';     // 'follow' | 'overview'
let trackingPid = null;
let trackingActive = false;
let cameraOrbiting = false;
let slideCameraBoost = 0;

controls.addEventListener('start', () => {
    if (!animating.size && !cameraOrbiting) {
        trackingActive = false;
    }
});

function updateCameraButtonUI() {
    const isFollow = cameraMode === 'follow';
    dom.cameraToggleBtn.textContent = isFollow ? '🎯 跟隨鏡頭' : '🔭 全景視角';
    dom.cameraToggleBtn.classList.toggle('active-mode', isFollow);
}

// 以統一圓柱角（theta）鎖定攝影機與注視點同步繞著聖誕樹外圈旋轉，絕不橫切穿樹或甩頭
function computeClimberCylindricalFrame(pid, extraOut = 0) {
    const piece = pieces.get(pid);
    if (!piece) return null;
    const p = piece.group.position;
    const rTgt = Math.hypot(p.x, p.z);
    const thetaTgt = rTgt > 0.01 ? Math.atan2(p.z, p.x) : START_ANGLE;
    const yTgt = p.y + 1.85;

    const rCam = rTgt + 17.5 + extraOut * 3.0;
    // 稍微偏後 0.14 弧度，可同時看清角色正面側面與前方即將前往的小鋼珠鍊條
    const thetaCam = thetaTgt - 0.14 * (1 - extraOut * 0.6);
    const yCam = p.y + lerp(7.0, 4.8, extraOut);

    return {
        rCam, thetaCam, yCam,
        rTgt, thetaTgt, yTgt,
        camPos: new THREE.Vector3(Math.cos(thetaCam) * rCam, yCam, Math.sin(thetaCam) * rCam),
        target: new THREE.Vector3(Math.cos(thetaTgt) * rTgt, yTgt, Math.sin(thetaTgt) * rTgt),
    };
}

function orbitCameraAroundTreeToClimber(pid, done) {
    trackingPid = pid;
    if (cameraMode !== 'follow') {
        if (done) done();
        return;
    }
    const dest = computeClimberCylindricalFrame(pid, 0);
    if (!dest) {
        if (done) done();
        return;
    }

    const fromPos = camera.position.clone();
    const fromTgt = controls.target.clone();

    // 若鏡頭已經對準該角色，不需多餘等待即可直接就位
    if (fromPos.distanceTo(dest.camPos) < 1.8 && fromTgt.distanceTo(dest.target) < 1.2) {
        camera.position.copy(dest.camPos);
        controls.target.copy(dest.target);
        trackingActive = true;
        if (done) done();
        return;
    }

    cameraOrbiting = true;
    trackingActive = false;
    controls.enabled = false;
    controls.autoRotate = false;

    const rCam0 = Math.hypot(fromPos.x, fromPos.z);
    const thetaCam0 = Math.atan2(fromPos.z, fromPos.x);
    const yCam0 = fromPos.y;

    const rTgt0 = Math.hypot(fromTgt.x, fromTgt.z);
    const thetaTgt0 = rTgt0 > 0.5 ? Math.atan2(fromTgt.z, fromTgt.x) : thetaCam0;
    const yTgt0 = fromTgt.y;

    // 計算繞樹最短旋轉角度，並強制攝影機與注視點以同一方向同步繞著聖誕樹旋轉
    const dThetaCam = shortestAngleDelta(thetaCam0, dest.thetaCam);
    const lag0 = shortestAngleDelta(thetaCam0, thetaTgt0);
    const lag1 = shortestAngleDelta(dest.thetaCam, dest.thetaTgt);

    // 依繞樹角度與高度差決定沉穩舒適的標準旋轉時間（0.85s ~ 1.95s）
    const dy = Math.abs(dest.yCam - yCam0);
    const dur = clamp(0.85 + (Math.abs(dThetaCam) / Math.PI) * 1.05 + dy * 0.012, 0.85, 1.95);

    addTween(dur, k => {
        const thetaCam = thetaCam0 + dThetaCam * k;
        const yCam = lerp(yCam0, dest.yCam, k);
        const sSafe = clamp((yCam - 7.5 - FOLIAGE_BOT_Y) / (TREE_HEIGHT - FOLIAGE_BOT_Y), 0, 1);
        const minSafeR = coreRadiusAt(sSafe) + 18.0 + Math.abs(dThetaCam) * 2.2 * Math.sin(k * Math.PI);
        const rCam = Math.max(lerp(rCam0, dest.rCam, k), minSafeR);

        camera.position.set(Math.cos(thetaCam) * rCam, yCam, Math.sin(thetaCam) * rCam);

        const thetaTgt = thetaCam + lerp(lag0, lag1, k);
        const rTgt = lerp(rTgt0, dest.rTgt, k);
        const yTgt = lerp(yTgt0, dest.yTgt, k);
        controls.target.set(Math.cos(thetaTgt) * rTgt, yTgt, Math.sin(thetaTgt) * rTgt);
        camera.lookAt(controls.target);
    }, () => {
        cameraOrbiting = false;
        controls.enabled = true;
        trackingActive = true;
        if (done) done();
    });
}

function backToOverview(dur = 1.45) {
    trackingActive = false;
    cameraOrbiting = true;
    controls.enabled = false;
    controls.autoRotate = false;

    const fromPos = camera.position.clone();
    const fromTgt = controls.target.clone();
    const r0 = Math.hypot(fromPos.x, fromPos.z);
    const r1 = Math.hypot(OVERVIEW_POS.x, OVERVIEW_POS.z);
    const a0 = Math.atan2(fromPos.z, fromPos.x);
    const a1 = Math.atan2(OVERVIEW_POS.z, OVERVIEW_POS.x);
    const dA = shortestAngleDelta(a0, a1);

    addTween(dur, k => {
        const a = a0 + dA * k;
        const r = lerp(r0, r1, k);
        const y = lerp(fromPos.y, OVERVIEW_POS.y, k);
        camera.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
        controls.target.lerpVectors(fromTgt, OVERVIEW_TARGET, k);
        camera.lookAt(controls.target);
    }, () => {
        cameraOrbiting = false;
        controls.enabled = true;
    });
}

function stepTrackingCamera(dt) {
    if (cameraMode !== 'follow' || cameraOrbiting || !trackingActive || !trackingPid) return;
    const frame = computeClimberCylindricalFrame(trackingPid, slideCameraBoost);
    if (!frame) return;

    const smooth = 1 - Math.exp(-6.5 * dt);
    camera.position.lerp(frame.camPos, smooth);
    controls.target.lerp(frame.target, smooth);
}

// ---------- 跳躍前進 vs 有連線時滑行前進 + 坐在聖誕樹上滑落動畫 ----------
const animating = new Set();

function triggerOrnamentBounce(cellIdx, strength = 0.24) {
    const node = ornamentNodes[Math.round(clamp(cellIdx, 0, END_POSITION))];
    if (!node || node.isStaticPlatform) return; // 頂層雪花平臺嚴格靜止不動
    node.bounce = Math.max(node.bounce, strength);
}

function animateMoveAlongPath(pid, from, to, done) {
    const piece = pieces.get(pid);
    if (!piece || from === to) {
        if (piece) placePiece(pid, to);
        if (done) done();
        return;
    }
    animating.add(pid);
    trackingPid = pid;
    if (cameraMode === 'follow') trackingActive = true;

    const dir = to >= from ? 1 : -1;
    const stepsList = [];
    let totalDur = 0;
    for (let curr = from; curr !== to; curr += dir) {
        const next = curr + dir;
        const segIdx = Math.min(curr, next);
        const isSlide = hasChainSegment(segIdx);
        const dur = isSlide ? 0.24 : 0.34;
        stepsList.push({ curr, next, segIdx, isSlide, start: totalDur, dur });
        totalDur += dur;
    }

    let lastArrivedCell = from;
    let sparkTick = 0;

    addTween(totalDur, (_, rawK) => {
        const elapsed = rawK * totalDur;
        let st = stepsList[stepsList.length - 1];
        for (let i = 0; i < stepsList.length; i++) {
            if (elapsed <= stepsList[i].start + stepsList[i].dur || i === stepsList.length - 1) {
                st = stepsList[i];
                break;
            }
        }
        const u = clamp((elapsed - st.start) / st.dur, 0, 1);
        const fi = lerp(st.curr, st.next, u);
        piece.currentCell = fi;

        if (st.isSlide) {
            // 有小鋼珠鍊連線的區段：貼著珠鍊滑過去，雙手張開平衡 + 金屬光點火花
            const pos = glideChainPoint(st.segIdx, dir > 0 ? u : 1 - u);
            piece.group.position.copy(pos);
            orientPieceAlongChain(piece.group, fi);
            applyChainGlidePose(piece, Math.sin(u * Math.PI) * 0.35 + 0.65, elapsed * 5.0);
            sparkTick += 1;
            if (sparkTick % 3 === 0) {
                particleBurst(
                    pos.clone().add(new THREE.Vector3(0, 0.14, 0)),
                    0xeef7ff,
                    2,
                    0.18,
                    0.32,
                    0.26
                );
            }
        } else {
            // 沒有連線的區段（禮物層、斷開的吊飾間距、頂層雪花平臺）：高高拋物線跳躍
            const pA = trailPoint(st.curr);
            const pB = trailPoint(st.next);
            const rA = Math.hypot(pA.x, pA.z);
            const rB = Math.hypot(pB.x, pB.z);
            const aA = Math.atan2(pA.z, pA.x);
            const aB = Math.atan2(pB.z, pB.x);
            const r = lerp(rA, rB, u);
            const ang = aA + shortestAngleDelta(aA, aB) * u;
            const hopSin = Math.sin(u * Math.PI);
            const hopArc = 2.05 * hopSin;
            piece.group.position.set(
                Math.cos(ang) * r,
                lerp(pA.y, pB.y, u) + hopArc,
                Math.sin(ang) * r
            );
            orientPieceAlongChain(piece.group, fi);
            applyJumpPose(piece, hopSin);
        }

        if (u > 0.92 && st.next !== lastArrivedCell) {
            lastArrivedCell = st.next;
            triggerOrnamentBounce(st.next, st.next < 29 ? 0.10 : 0.24);
        }
    }, () => {
        triggerOrnamentBounce(to, to < 29 ? 0.12 : 0.30);
        animating.delete(pid);
        resetCharacterPose(piece);
        placePiece(pid, to);
        if (done) done();
    });
}

function animateTreeButtSlide(pid, fromCell, toCell, done) {
    const piece = pieces.get(pid);
    if (!piece) { if (done) done(); return; }
    animating.add(pid);
    trackingPid = pid;
    if (cameraMode === 'follow') trackingActive = true;

    const dur = 1.55;
    let snowSprayCarry = 0;

    addTween(dur, (_, rawK) => {
        const sitEnv = rawK < 0.15
            ? rawK / 0.15
            : rawK > 0.84
                ? (1 - rawK) / 0.16
                : 1;
        slideCameraBoost = sitEnv;

        const pos = treeSlidePoint(fromCell, toCell, easeInOut(rawK), true);
        piece.group.position.copy(pos);
        piece.currentCell = lerp(fromCell, toCell, rawK);

        const outYaw = Math.atan2(pos.x, pos.z);
        const chainYaw = Math.atan2(trailTangent(toCell).x, trailTangent(toCell).z);
        piece.group.rotation.y = outYaw + shortestAngleDelta(outYaw, chainYaw) * Math.pow(rawK, 4);
        applySittingSlidePose(piece, sitEnv, rawK * Math.PI * 10);

        snowSprayCarry += 1;
        if (sitEnv > 0.4 && snowSprayCarry % 3 === 0) {
            particleBurst(
                pos.clone().add(new THREE.Vector3(0, 0.25, 0)),
                0xf4faff,
                7,
                0.28,
                0.55,
                0.42
            );
        }
    }, () => {
        slideCameraBoost = 0;
        applySittingSlidePose(piece, 0);
        triggerOrnamentBounce(toCell, 0.36);
        animating.delete(pid);
        placePiece(pid, toCell);
        refreshCellOccupants(toCell);
        if (done) done();
    });
}

// ---------- 音效 ----------
const sounds = {
    turn: new Audio(new URL('./sounds/turn.wav', import.meta.url).href),
    trap: new Audio(new URL('./sounds/trap.wav', import.meta.url).href),
};
function playSound(key) {
    try {
        const s = sounds[key];
        s.currentTime = 0;
        s.volume = 0.48;
        s.play().catch(() => {});
    } catch (e) { /* 忽略自動播放限制 */ }
}

// ---------- 4 人連線派對狀態與嚴格「先轉鏡頭到位、再擲骰行走」回合引擎 ----------
const game = {
    sessionToken: 0,
    phase: 'setup',      // 'setup' | 'matching' | 'confirm' | 'camera_orbit' | 'human_input' | 'acting' | 'gameover'
    round: 1,
    activeIndex: 0,
    finishCount: 0,
    activeTraps: {},     // 本局隨機生成的 { trapCell: lowerTargetCell }（查自 CELL_DROP_MAP）
    players: [],
    messages: [],
};

let confirmEntries = [];
let confirmPendingName = '';
let confirmPendingOpps = [];
let lastHumanBaseName = '';

function addLog(msg) {
    game.messages.push(msg);
    if (game.messages.length > 14) game.messages.shift();
    renderMessages();
}

let bannerTimer = null;
function showBanner(text, ms = 2400) {
    dom.banner.textContent = text;
    dom.banner.classList.remove('hidden');
    dom.banner.classList.remove('show');
    void dom.banner.offsetWidth;
    dom.banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => dom.banner.classList.remove('show'), ms);
}

function hideCenterTurnUI() {
    dom.yourTurnVignette.classList.add('hidden');
    dom.centerTurnOverlay.classList.add('hidden');
    dom.centerDiceValue.classList.remove('rolling');
}

function showCenterTurnPrompt() {
    const human = game.players[0];
    if (!human) return;
    dom.centerDiceValue.classList.remove('rolling');
    dom.centerDiceValue.textContent = '🎲';
    dom.rollBtn.disabled = false;
    dom.centerTurnSub.textContent = `第 ${game.round} 輪｜目前位於第 ${human.position} 格（${zoneOf(human.position)}）`;
    dom.yourTurnVignette.classList.remove('hidden');
    dom.centerTurnOverlay.classList.remove('hidden');
}

function rollDiceVisual(dice, isHumanActor, token, onLanded) {
    dom.diceValue.textContent = '🎲';
    dom.diceValue.classList.add('rolling');

    if (isHumanActor) {
        dom.yourTurnVignette.classList.add('hidden');
        dom.rollBtn.disabled = true;
        dom.centerTurnOverlay.classList.remove('hidden');
        dom.centerDiceValue.textContent = '🎲';
        dom.centerDiceValue.classList.add('rolling');
        dom.centerTurnSub.textContent = `正在擲出第 ${game.round} 輪骰子…`;
    } else {
        hideCenterTurnUI();
    }

    setTimeout(() => {
        if (token !== game.sessionToken) return;
        dom.diceValue.classList.remove('rolling');
        dom.diceValue.textContent = String(dice);

        if (isHumanActor) {
            dom.centerDiceValue.classList.remove('rolling');
            dom.centerDiceValue.textContent = String(dice);
            dom.centerTurnSub.textContent = `🎉 你擲出了 ${dice} 點！準備前進…`;
            setTimeout(() => {
                if (token !== game.sessionToken) return;
                hideCenterTurnUI();
                if (onLanded) onLanded();
            }, 520);
        } else {
            if (onLanded) onLanded();
        }
    }, 480);
}

function launchStarFireworks() {
    const sp = new THREE.Vector3(0, TREE_HEIGHT + 5.9, 0);
    const colors = [0xffe066, 0xff4d6d, 0x06d6a0, 0x72efdd];
    for (let f = 0; f < 4; f++) {
        setTimeout(() => {
            particleBurst(
                sp.clone().add(new THREE.Vector3(
                    (Math.random() - 0.5) * 9,
                    (Math.random() - 0.3) * 6,
                    (Math.random() - 0.5) * 9
                )),
                colors[f % colors.length],
                130, 1.05, 1.8, 0.58
            );
        }, f * 300);
    }
}

// ---------- HUD 渲染 ----------
function renderHUD() {
    renderPlayerList();
    renderElevation();
    renderTurnBanner();
    renderSelfStatus();
    updateControlButtons();
}

function renderPlayerList() {
    dom.playerList.innerHTML = '';
    const activeActor = game.players[game.activeIndex];

    game.players.forEach(p => {
        const li = document.createElement('li');
        const cls = [];
        if (game.phase !== 'setup' && game.phase !== 'gameover' && activeActor && activeActor.id === p.id) {
            cls.push('current');
        }
        if (!p.isAI) cls.push('is-human');
        if (p.finished) cls.push('summit');
        li.className = cls.join(' ');

        const sw = document.createElement('span');
        sw.className = 'swatch';
        const hex = '#' + PLAYER_COLORS[(p.id - 1) % PLAYER_COLORS.length].toString(16).padStart(6, '0');
        sw.style.background = hex;
        sw.style.color = hex;

        const nm = document.createElement('span');
        nm.className = 'pname';
        nm.textContent = p.isAI ? p.name : `${p.name}（你）`;

        const meta = document.createElement('span');
        meta.className = 'meta';
        if (p.finished) {
            meta.textContent = `⭐ 第 ${p.finishRound} 輪完成`;
        } else if (game.phase === 'gameover') {
            meta.textContent = `最後跑了 ${p.position} 格`;
        } else {
            meta.textContent = `🔮 ${p.position} 格`;
        }

        li.append(sw, nm, meta);
        dom.playerList.appendChild(li);
    });
}

function renderMessages() {
    dom.messageLog.innerHTML = '';
    game.messages.slice(-10).forEach(msg => {
        const li = document.createElement('li');
        li.textContent = msg;
        dom.messageLog.appendChild(li);
    });
    dom.messageLog.scrollTop = dom.messageLog.scrollHeight;
}

function renderElevation() {
    dom.elevMarkers.innerHTML = '';
    const sorted = [...game.players].sort((a, b) => a.position - b.position || a.id - b.id);
    const labelPcts = [];
    const minGap = 11.5;

    sorted.forEach((p, i) => {
        const rawPct = (p.position / END_POSITION) * 100;
        const prev = i > 0 ? labelPcts[i - 1] : -999;
        labelPcts.push(Math.max(rawPct, prev + minGap));
    });
    for (let i = labelPcts.length - 1; i >= 0; i--) {
        const cap = 94 - (labelPcts.length - 1 - i) * minGap;
        if (labelPcts[i] > cap) labelPcts[i] = Math.max(0, cap);
    }

    sorted.forEach((p, i) => {
        const pct = (p.position / END_POSITION) * 100;
        const m = document.createElement('div');
        m.className = 'elev-marker';
        m.style.bottom = pct + '%';
        const hex = '#' + PLAYER_COLORS[(p.id - 1) % PLAYER_COLORS.length].toString(16).padStart(6, '0');

        const dot = document.createElement('span');
        dot.className = 'dot';
        dot.style.background = hex;
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = p.isAI ? p.name : `${p.name}（你）`;
        const offsetPx = ((labelPcts[i] - pct) / 100) * Math.max(76, dom.elevMarkers.clientHeight || 132);
        tag.style.transform = `translateY(${-offsetPx.toFixed(1)}px)`;
        m.append(dot, tag);
        dom.elevMarkers.appendChild(m);
    });
}

function renderTurnBanner() {
    if (game.phase === 'setup') {
        dom.turnBanner.textContent = '輸入暱稱即可連線配對！';
        dom.activeActorTag.textContent = '等待配對';
        return;
    }
    if (game.phase === 'matching') {
        dom.turnBanner.textContent = '🔍 正在搜尋聖誕派對房間…';
        dom.activeActorTag.textContent = '配對中';
        return;
    }
    if (game.phase === 'confirm') {
        dom.turnBanner.textContent = '🔔 已找到對局，等待全員確認準備…';
        dom.activeActorTag.textContent = '確認準備中';
        return;
    }
    if (game.phase === 'gameover') {
        const human = game.players[0];
        dom.turnBanner.textContent = `🏆 你在第 ${human.finishRound} 輪成功摘下樹頂聖誕星！`;
        dom.activeActorTag.textContent = '🎉 挑戰完成';
        return;
    }
    const actor = game.players[game.activeIndex];
    if (!actor) return;

    if (game.phase === 'camera_orbit') {
        dom.turnBanner.textContent = `▶ 第 ${game.round} 輪｜鏡頭正沿著聖誕樹轉向 ${actor.name}…`;
        dom.activeActorTag.textContent = `🎥 轉向 ${actor.name}`;
    } else if (!actor.isAI) {
        dom.turnBanner.textContent = `🔔 第 ${game.round} 輪｜輪到你的回合！（${zoneOf(actor.position)}）`;
        dom.activeActorTag.textContent = `🔔 輪到你擲骰（第 ${game.round} 輪）`;
    } else if (actor.waitingToRoll) {
        dom.turnBanner.textContent = `▶ 第 ${game.round} 輪｜等待 ${actor.name} 擲骰…（${zoneOf(actor.position)}）`;
        dom.activeActorTag.textContent = `⏳ 等待 ${actor.name} 擲骰…`;
    } else {
        dom.turnBanner.textContent = `▶ 第 ${game.round} 輪｜${actor.name} 行動中（${zoneOf(actor.position)}）`;
        dom.activeActorTag.textContent = `🎲 ${actor.name} 的回合（第 ${game.round} 輪）`;
    }
}

function renderSelfStatus() {
    const human = game.players[0];
    if (!human) {
        dom.selfStatus.textContent = '';
        return;
    }
    dom.selfStatus.textContent =
        `你的位置：第 ${human.position}/${END_POSITION} 格｜${zoneOf(human.position)}｜滑樹 ${human.trapSlides} 次`;
}

function updateControlButtons() {
    const canRoll = game.phase === 'human_input';
    dom.rollBtn.disabled = !canRoll;
    dom.showPodiumBtn.classList.toggle('hidden', game.phase !== 'gameover');
}

// ---------- 完賽排名結算 ----------
function buildFinalRankings() {
    const human = game.players[0];
    const aheadAIs = game.players
        .filter(p => p.isAI && p.finished && p.finishOrder < human.finishOrder)
        .sort((a, b) => a.finishOrder - b.finishOrder);

    const behindAIs = game.players
        .filter(p => p.isAI && (!p.finished || p.finishOrder > human.finishOrder))
        .sort((a, b) => b.position - a.position || a.id - b.id);

    return [...aheadAIs, human, ...behindAIs].map((p, idx) => ({
        rank: idx + 1,
        player: p,
    }));
}

function renderPodiumModal() {
    const human = game.players[0];
    const rows = buildFinalRankings();
    const humanRow = rows.find(r => !r.player.isAI);
    const medals = ['🥇', '🥈', '🥉'];

    dom.podiumSubtitle.textContent = humanRow.rank === 1
        ? `🎉 太強了！你在第 ${human.finishRound} 輪率先摘下樹頂聖誕星奪得第 1 名！`
        : `⭐ 你在第 ${human.finishRound} 輪順利登頂（總排名第 ${humanRow.rank} 名）！`;

    dom.podiumList.innerHTML = '';
    rows.forEach(r => {
        const p = r.player;
        const li = document.createElement('li');
        if (r.rank <= 3) li.classList.add(`rank-${r.rank}`);
        if (!p.isAI) li.classList.add('human-row');

        const medal = document.createElement('span');
        medal.className = 'podium-medal';
        medal.textContent = medals[r.rank - 1] || `#${r.rank}`;

        const nm = document.createElement('span');
        nm.className = 'podium-name';
        nm.textContent = p.isAI ? p.name : `${p.name}（你）`;

        const detail = document.createElement('span');
        detail.className = 'podium-detail';
        if (p.finished) {
            detail.textContent = `⭐ 第 ${p.finishRound} 輪完成`;
        } else {
            detail.textContent = `🎄 最後跑了 ${p.position} 格`;
        }

        li.append(medal, nm, detail);
        dom.podiumList.appendChild(li);
    });
}

// ---------- 開局與嚴格順序回合推進 ----------
function clearPieces() {
    pieces.forEach(p => {
        if (p.nameSprite && p.nameSprite.material.map) p.nameSprite.material.map.dispose();
        scene.remove(p.group);
    });
    pieces.clear();
    animating.clear();
    tweens.length = 0;
}

// 開局前在背景預先佈置一組隨機陷阱展示
applyActiveTrapsToScene(generateRandomTraps());

function showLobbyStep(step) {
    dom.lobbyStepEntry.classList.toggle('hidden', step !== 'entry');
    dom.lobbyStepMatching.classList.toggle('hidden', step !== 'matching');
    dom.lobbyStepConfirm.classList.toggle('hidden', step !== 'confirm');
}

function appendMatchFoundRow(name, isSelf) {
    const li = document.createElement('li');
    li.className = 'match-row';
    const left = document.createElement('span');
    left.textContent = isSelf ? `${name}（你）` : name;
    const right = document.createElement('span');
    right.className = 'match-row-tag';
    right.textContent = '已加入房間';
    li.append(left, right);
    dom.matchFoundList.appendChild(li);
}

function renderConfirmList() {
    dom.confirmPlayerList.innerHTML = '';
    let count = 0;
    confirmEntries.forEach(entry => {
        if (entry.confirmed) count += 1;
        const li = document.createElement('li');
        li.className = 'confirm-row' + (entry.confirmed ? ' is-confirmed' : '');

        const nm = document.createElement('span');
        nm.className = 'confirm-player-name';
        nm.textContent = entry.isSelf ? `${entry.name}（你）` : entry.name;

        const st = document.createElement('span');
        if (entry.confirmed) {
            st.className = 'confirm-status checked';
            st.innerHTML = '<span class="green-check-icon">✓</span>已確認';
        } else {
            st.className = 'confirm-status';
            st.textContent = '⏳ 等待確認…';
        }

        li.append(nm, st);
        dom.confirmPlayerList.appendChild(li);
    });
    dom.confirmCount.textContent = String(count);
}

function checkAllConfirmed(token) {
    if (token !== game.sessionToken || game.phase !== 'confirm') return;
    if (confirmEntries.every(e => e.confirmed)) {
        dom.confirmReadyBtn.disabled = true;
        dom.confirmReadyBtn.textContent = '🎄 全員確認完畢！正在進入賽場…';
        setTimeout(() => {
            if (token !== game.sessionToken) return;
            startNewGame(confirmPendingName, confirmPendingOpps, token);
        }, 700);
    }
}

function startMatchmakingFlow() {
    game.sessionToken += 1;
    const token = game.sessionToken;
    game.phase = 'matching';

    const rawBase = stripHashTag(dom.nameInput.value);
    lastHumanBaseName = rawBase;

    const usedTags = new Set();
    const humanTaggedName = makeTaggedName(rawBase, usedTags);
    const pool = shuffleArray(CHAOTIC_NAME_POOL);
    const oppNames = [
        makeTaggedName(pool[0], usedTags),
        makeTaggedName(pool[1], usedTags),
        makeTaggedName(pool[2], usedTags),
    ];

    showLobbyStep('matching');
    dom.matchFoundList.innerHTML = '';
    dom.matchStatusTitle.textContent = '正在搜尋聖誕派對房間…';
    dom.matchStatusSub.textContent = `已配對玩家 1 / ${PARTY_SIZE}，請稍候…`;
    appendMatchFoundRow(humanTaggedName, true);
    renderHUD();

    let elapsed = 0;
    oppNames.forEach((oppName, idx) => {
        elapsed += idx === 0
            ? 850 + Math.floor(Math.random() * 650)
            : 900 + Math.floor(Math.random() * 700);
        setTimeout(() => {
            if (token !== game.sessionToken) return;
            appendMatchFoundRow(oppName, false);
            const joinedCount = idx + 2;
            dom.matchStatusSub.textContent = joinedCount < PARTY_SIZE
                ? `已配對玩家 ${joinedCount} / ${PARTY_SIZE}，正在尋找更多玩家…`
                : `已配對玩家 ${PARTY_SIZE} / ${PARTY_SIZE}！正在建立房間…`;
            if (joinedCount === PARTY_SIZE) {
                dom.matchStatusTitle.textContent = '房間建立成功！';
                setTimeout(() => {
                    if (token !== game.sessionToken) return;
                    startReadyCheckPhase(humanTaggedName, oppNames, token);
                }, 550);
            }
        }, elapsed);
    });
}

function startReadyCheckPhase(humanTaggedName, oppNames, token) {
    game.phase = 'confirm';
    confirmPendingName = humanTaggedName;
    confirmPendingOpps = oppNames;

    confirmEntries = shuffleArray([
        { name: humanTaggedName, isSelf: true, confirmed: false },
        ...oppNames.map(name => ({ name, isSelf: false, confirmed: false })),
    ]);

    showLobbyStep('confirm');
    dom.confirmReadyBtn.disabled = false;
    dom.confirmReadyBtn.textContent = '✅ 確認準備';
    renderConfirmList();
    renderHUD();

    const rawDelays = [
        1000 + Math.random() * 9000,
        1000 + Math.random() * 9000,
        1000 + Math.random() * 9000,
    ].sort((a, b) => a - b);

    for (let i = 1; i < rawDelays.length; i++) {
        if (rawDelays[i] - rawDelays[i - 1] < 650) {
            rawDelays[i] = Math.min(10000, rawDelays[i - 1] + 650);
        }
    }
    for (let i = rawDelays.length - 2; i >= 0; i--) {
        if (rawDelays[i + 1] - rawDelays[i] < 650) {
            rawDelays[i] = Math.max(1000, rawDelays[i + 1] - 650);
        }
    }

    const oppEntries = shuffleArray(confirmEntries.filter(e => !e.isSelf));
    oppEntries.forEach((entry, idx) => {
        setTimeout(() => {
            if (token !== game.sessionToken || game.phase !== 'confirm') return;
            entry.confirmed = true;
            renderConfirmList();
            checkAllConfirmed(token);
        }, Math.round(rawDelays[idx]));
    });
}

function startNewGame(humanName, oppNames, token) {
    if (token !== game.sessionToken) return;

    clearPieces();
    hideCenterTurnUI();
    dom.startModal.classList.add('hidden');
    dom.podiumModal.classList.add('hidden');
    dom.diceValue.textContent = '🎲';

    // 本局重新隨機挑選 14～21 顆冰刺陷阱球並查詢 CELL_DROP_MAP 建立滑道
    game.activeTraps = generateRandomTraps();
    applyActiveTrapsToScene(game.activeTraps);

    game.round = 1;
    game.activeIndex = 0;
    game.finishCount = 0;
    game.messages = [];
    game.players = [];

    game.players.push({
        id: 1,
        name: humanName,
        isAI: false,
        waitingToRoll: false,
        position: 0,
        finished: false,
        finishRound: null,
        finishOrder: null,
        trapSlides: 0,
    });

    oppNames.forEach((name, i) => {
        game.players.push({
            id: i + 2,
            name,
            isAI: true,
            waitingToRoll: false,
            position: 0,
            finished: false,
            finishRound: null,
            finishOrder: null,
            trapSlides: 0,
        });
    });

    game.players.forEach(p => {
        makePiece(p.id, p.name);
    });
    game.players.forEach(p => placePiece(p.id, 0));

    const trapCount = Object.keys(game.activeTraps).length;
    addLog(`🎄 全員就位！本局樹上隨機生成了 ${trapCount} 顆冰刺壞球，小心別滑下樹囉！`);
    showBanner('🎄 聖誕樹攀爬開始！', 2200);
    renderHUD();

    beginTurnForCurrentActor(token);
}

function stepToNextIndex() {
    game.activeIndex += 1;
    if (game.activeIndex >= game.players.length) {
        game.activeIndex = 0;
        game.round += 1;
    }
}

function advanceTurn(token) {
    if (token !== game.sessionToken || game.phase === 'gameover') return;
    stepToNextIndex();
    beginTurnForCurrentActor(token);
}

function beginTurnForCurrentActor(token) {
    if (token !== game.sessionToken || game.phase === 'gameover') return;

    let safety = 0;
    while (game.players[game.activeIndex].finished && safety < game.players.length + 2) {
        stepToNextIndex();
        safety++;
    }

    const actor = game.players[game.activeIndex];
    actor.waitingToRoll = false;
    hideCenterTurnUI();
    // 第一步：先沿著聖誕樹旋轉鏡頭到該角色面前，角色原地等待不動！
    game.phase = 'camera_orbit';
    renderHUD();

    orbitCameraAroundTreeToClimber(actor.id, () => {
        if (token !== game.sessionToken || game.phase === 'gameover') return;

        if (!actor.isAI) {
            // 鏡頭完全轉到位停穩後，彈出醒目的畫面正中央擲骰提示與大骰子
            game.phase = 'human_input';
            playSound('turn');
            showCenterTurnPrompt();
            renderHUD();
        } else {
            // 其他玩家回合：既有停頓 420ms 再加上隨機 1～5 秒思考延遲
            actor.waitingToRoll = true;
            game.phase = 'acting';
            renderHUD();
            const thinkDelay = 420 + 1000 + Math.floor(Math.random() * 4001);
            setTimeout(() => {
                if (token !== game.sessionToken || game.phase === 'gameover') return;
                actor.waitingToRoll = false;
                executeActorTurn(actor, token);
            }, thinkDelay);
        }
    });
}

function executeActorTurn(actor, token) {
    if (token !== game.sessionToken || game.phase === 'gameover') return;
    game.phase = 'acting';
    actor.waitingToRoll = false;
    renderHUD();

    const dice = 1 + Math.floor(Math.random() * 6);
    const actorLabel = actor.name;

    // 第二步：先完成擲骰翻轉動畫並亮出點數，點數落地後人物才開始走！
    rollDiceVisual(dice, !actor.isAI, token, () => {
        if (token !== game.sessionToken || game.phase === 'gameover') return;

        addLog(`🎲 [第 ${game.round} 輪] ${actorLabel} 擲出 ${dice} 點`);

        const fromPos = actor.position;
        let landingPos = Math.min(fromPos + dice, END_POSITION);
        const zoneBefore = zoneOf(fromPos);

        while (landingPos < END_POSITION) {
            const met = game.players.filter(
                p => p.id !== actor.id && !p.finished && p.position === landingPos
            );
            if (!met.length) break;
            const metNames = met.map(p => p.name).join('、');
            landingPos = Math.min(landingPos + 1, END_POSITION);
            addLog(`🔔 ${actorLabel} 遇見 ${metNames}，借力往前推進 1 格至第 ${landingPos} 格！`);
        }

        // 第三步：點數亮出後停頓 180ms，依路徑有無小鋼珠連線自動切換「滑行」或「跳躍」，鏡頭同步平滑跟隨
        setTimeout(() => {
            if (token !== game.sessionToken || game.phase === 'gameover') return;

            animateMoveAlongPath(actor.id, fromPos, landingPos, () => {
                if (token !== game.sessionToken || game.phase === 'gameover') return;

                actor.position = landingPos;
                refreshCellOccupants(fromPos);
                refreshCellOccupants(landingPos);

                // 檢查是否踩中本局隨機生成的冰刺陷阱球
                const slideTarget = game.activeTraps[landingPos];
                if (slideTarget !== undefined) {
                    playSound('trap');
                    const trapWorldPos = trailPoint(landingPos);
                    particleBurst(trapWorldPos, 0xff2a55, 70, 0.58, 1.0, 0.48);
                    particleBurst(trapWorldPos, 0xb8f3ff, 60, 0.50, 0.95, 0.45);

                    actor.trapSlides += 1;
                    addLog(`🛷 ${actorLabel} 踩中第 ${landingPos} 格冰刺球，坐在樹枝上滑落到下圈第 ${slideTarget} 格！`);
                    showBanner(`🛷 ${actor.name} 坐在樹上滑落到第 ${slideTarget} 格！`, 2400);
                    renderHUD();

                    setTimeout(() => {
                        if (token !== game.sessionToken || game.phase === 'gameover') return;
                        actor.position = slideTarget;
                        refreshCellOccupants(landingPos);
                        animateTreeButtSlide(actor.id, landingPos, slideTarget, () => {
                            if (token !== game.sessionToken || game.phase === 'gameover') return;
                            renderHUD();
                            setTimeout(() => advanceTurn(token), 520);
                        });
                    }, 300);
                    return;
                }

                if (landingPos >= END_POSITION) {
                    actor.finished = true;
                    actor.finishRound = game.round;
                    game.finishCount += 1;
                    actor.finishOrder = game.finishCount;
                    launchStarFireworks();

                    if (!actor.isAI) {
                        game.phase = 'gameover';
                        hideCenterTurnUI();
                        addLog(`🏆 恭喜你在第 ${game.round} 輪摘下樹頂聖誕星！本局完賽結算！`);
                        showBanner(`🏆 恭喜第 ${game.round} 輪登頂成功！`, 3800);
                        renderHUD();
                        renderPodiumModal();
                        setTimeout(() => {
                            if (token !== game.sessionToken) return;
                            backToOverview(1.55);
                            dom.podiumModal.classList.remove('hidden');
                        }, 1300);
                        return;
                    }

                    addLog(`⭐ ${actorLabel} 在第 ${game.round} 輪率先登頂！繼續加油爬上樹頂！`);
                    showBanner(`⭐ ${actor.name} 第 ${game.round} 輪登頂完成！`, 2500);
                    renderHUD();
                    setTimeout(() => advanceTurn(token), 650);
                    return;
                }

                const zoneAfter = zoneOf(landingPos);
                if (!actor.isAI && zoneBefore !== zoneAfter) {
                    showBanner(`🎄 進入 ${zoneAfter}！`, 2000);
                }
                renderHUD();
                // 走完停穩 520ms 後，鏡頭才開始沿著聖誕樹旋轉至下一位角色
                setTimeout(() => advanceTurn(token), 520);
            });
        }, 180);
    });
}

// ---------- UI 事件綁定 ----------
dom.startMatchBtn.addEventListener('click', startMatchmakingFlow);
dom.nameInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') startMatchmakingFlow();
});

dom.confirmReadyBtn.addEventListener('click', () => {
    if (game.phase !== 'confirm') return;
    const me = confirmEntries.find(e => e.isSelf);
    if (!me || me.confirmed) return;
    me.confirmed = true;
    dom.confirmReadyBtn.disabled = true;
    dom.confirmReadyBtn.textContent = '✓ 已確認，等待其他玩家…';
    renderConfirmList();
    checkAllConfirmed(game.sessionToken);
});

function triggerHumanRoll() {
    if (game.phase !== 'human_input') return;
    const human = game.players[0];
    if (!human) return;
    const token = game.sessionToken;

    // 若玩家思考時曾用滑鼠把鏡頭轉去看別處，先沿聖誕樹把鏡頭轉回玩家身上到位後再擲骰行走！
    game.phase = 'camera_orbit';
    dom.rollBtn.disabled = true;
    dom.yourTurnVignette.classList.add('hidden');
    orbitCameraAroundTreeToClimber(human.id, () => {
        if (token !== game.sessionToken || game.phase === 'gameover') return;
        executeActorTurn(human, token);
    });
}

dom.rollBtn.addEventListener('click', triggerHumanRoll);
dom.centerDiceCard.addEventListener('click', triggerHumanRoll);

function openSetupForRestart() {
    game.sessionToken += 1;
    game.phase = 'setup';
    hideCenterTurnUI();
    dom.podiumModal.classList.add('hidden');
    dom.startModal.classList.remove('hidden');
    showLobbyStep('entry');
    dom.nameInput.value = lastHumanBaseName;
    backToOverview(1.25);
    renderHUD();
}

dom.restartBtn.addEventListener('click', openSetupForRestart);
dom.podiumRestartBtn.addEventListener('click', openSetupForRestart);
dom.podiumCloseBtn.addEventListener('click', () => {
    dom.podiumModal.classList.add('hidden');
});
dom.showPodiumBtn.addEventListener('click', () => {
    renderPodiumModal();
    dom.podiumModal.classList.remove('hidden');
});

function toggleCameraMode() {
    if (cameraMode === 'follow') {
        cameraMode = 'overview';
        updateCameraButtonUI();
        backToOverview(1.35);
    } else {
        cameraMode = 'follow';
        updateCameraButtonUI();
        const actor = game.players[game.activeIndex] || game.players[0];
        if (actor && !animating.size) {
            orbitCameraAroundTreeToClimber(actor.id);
        }
    }
}
dom.cameraToggleBtn.addEventListener('click', toggleCameraMode);

let lowSpec = false;
function toggleLowSpec() {
    lowSpec = !lowSpec;
    renderer.shadowMap.enabled = !lowSpec;
    renderer.setPixelRatio(getOptimalPixelRatio(lowSpec));
    snow.visible = !lowSpec;
    topSnow.visible = !lowSpec;
    treeWarmLights.forEach(l => { l.visible = !lowSpec; });
    dom.qualityToggleBtn.textContent = lowSpec ? '⚡ 流暢模式' : '✨ 高畫質';
    scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
}
dom.qualityToggleBtn.addEventListener('click', toggleLowSpec);

document.addEventListener('keydown', e => {
    if (document.activeElement === dom.nameInput) return;
    if (e.code === 'Space') {
        e.preventDefault();
        triggerHumanRoll();
    } else if (e.key === 'l' || e.key === 'L') {
        toggleLowSpec();
    } else if (e.key === 'c' || e.key === 'C') {
        toggleCameraMode();
    }
});

// ---------- 渲染循環 ----------
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());
    const time = clock.elapsedTime;

    stepTweens(dt);
    stepTrackingCamera(dt);
    stepBursts(dt);
    if (!cameraOrbiting) {
        controls.update();
    }

    starGroup.rotation.y = time * 0.65;
    starGroup.position.y = TREE_HEIGHT + 5.8 + Math.sin(time * 2.2) * 0.16;

    baubleTrapMat.emissiveIntensity = 0.42 + 0.28 * Math.sin(time * 4.0);
    for (let i = 0; i < ornamentNodes.length; i++) {
        const node = ornamentNodes[i];
        if (node.isStaticPlatform) continue; // 頂層雪花平臺保持完全靜止
        if (node.bounce > 0.002) {
            node.group.position.y = node.baseY - node.bounce;
            node.bounce *= Math.pow(0.04, dt);
        } else if (node.bounce !== 0) {
            node.bounce = 0;
            node.group.position.y = node.baseY;
        }
    }

    if (!lowSpec) {
        for (let i = 0; i < fairyBulbs.length; i++) {
            const b = fairyBulbs[i];
            b.scale.setScalar(0.82 + 0.28 * Math.sin(time * 3.2 + b.userData.phase));
        }

        const arr = snowGeo.attributes.position.array;
        for (let i = 0; i < SNOW_N; i++) {
            arr[i * 3 + 1] -= snowSpeed[i] * dt;
            arr[i * 3] += Math.sin(time * 0.9 + i) * dt * 0.45;
            if (arr[i * 3 + 1] < 0) {
                arr[i * 3 + 1] = TREE_HEIGHT + 20;
            }
        }
        snowGeo.attributes.position.needsUpdate = true;

        // 頂層雪花平臺周邊飄落的六角冰晶雪花
        const tArr = topSnowGeo.attributes.position.array;
        for (let i = 0; i < TOP_SNOW_N; i++) {
            tArr[i * 3 + 1] -= topSnowSpeed[i] * dt;
            tArr[i * 3] += Math.sin(time * 1.1 + i * 0.7) * dt * 0.55;
            tArr[i * 3 + 2] += Math.cos(time * 0.9 + i * 0.5) * dt * 0.45;
            if (tArr[i * 3 + 1] < 44) {
                tArr[i * 3 + 1] = 71;
            }
        }
        topSnowGeo.attributes.position.needsUpdate = true;
    }

    pieces.forEach(piece => {
        const pid = piece.group.userData.pid;
        if (pid !== undefined && !animating.has(pid) && !piece.isSlidingPose) {
            piece.group.position.y = piece.baseY + 0.05 * Math.sin(time * 2.4 + pid * 1.7);
            if (piece.hatPom) {
                piece.hatPom.position.x = 0.15 + 0.025 * Math.sin(time * 3.1 + pid);
            }
        }
    });

    renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
    syncCameraAspectAndFov();
    renderer.setPixelRatio(getOptimalPixelRatio(lowSpec));
    renderer.setSize(window.innerWidth, window.innerHeight);
});

controls.autoRotate = true;
controls.autoRotateSpeed = 0.45;
updateCameraButtonUI();
renderHUD();
animate();
