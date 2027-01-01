// 모두의 쉼터 메인 화면: 3D SD 겨울 공원.
// 지도(assets/maps/park.json, 서버와 같은 파일)를 SD 3D 디오라마로 세우고, 정식 공원 채널(ParkRoom)에 들어간다.
// 계정·이동·간식·앉기·이모티콘·고양이·채널은 2D 화면과 같은 서버 규칙(@park/shared)을 따르고, 그리는 것만 3D 인형으로 바꿨다.
// 배경·사람·고양이는 3D 인형, 손에 든 간식은 고해상도 스프라이트. 원근 카메라가 따라온다. 1칸(32px) = 1.
// Three.js r128 과 스프라이트(이모티콘·간식 아이콘)는 /park3d/ 의 three.min.js · sprites-data.js 를 전역으로 쓴다.
import {
  CAT_ACTIONS,
  CAT_LOVE_ACTIONS,
  DOG_LOVE_ACTIONS,
  catActionFor,
  DOG_ACTIONS,
  DOG_FX,
  CAT_COATS,
  DOG_COATS,
  AFFECTION,
  AFFECTION_LEVELS,
  ANIMAL_NAME,
  AFFECTION_DECAY,
  FAVORITE_TREAT,
  favoriteTreat,
  affectionLevel,
  animalsFromTiled,
  CAT_FX,
  CLOSE_CODE,
  DEFAULT_APPEARANCE,
  EMOTE_COOLDOWN_SEC,
  EMOTE_SHOW_MS,
  EMOTES as EMOTE_DEFS,
  ENTRANCE_FACING,
  FACINGS,
  HANDS_MAX,
  occupiedHands,
  canHoldFood,
  JOIN_ERROR_BANNED,
  MENU,
  MSG,
  NICKNAME_MAX_LENGTH,
  NO_INPUT,
  PET_RANGE_PX,
  FEED_FOLLOW,
  treatIndex,
  PIN_PATTERN,
  RECONNECT_GRACE_SEC,
  SIT_RANGE_PX,
  SNOWMAN_KINDS,
  SNOW_DIZZY_SEC,
  SNOW_GRAB_PX,
  SNOW_ROLL_STEP_PX,
  SNOW_TONGS_PICK_PX,
  SNOW_SCOOP_SEC,
  SNOW_THROW_MIN_PX,
  SNOW_THROW_START_PX,
  SNOW_THROW_WINDUP_SEC,
  TICK_MS,
  TICK_RATE,
  TICK_SEC,
  TILE_SIZE,
  TRUCKS,
  WALK_SPEED,
  checkNicknameFormat,
  collisionGridFromTiled,
  sledGridFromTiled,
  sledRentalsFromTiled,
  iceRaceFieldFromTiled,
  iceRaceFrozen,
  ICE_RACE_COUNTDOWN_SEC,
  rentalInReach,
  returnRentalNear,
  sledStep,
  sledActive,
  sledInputToward,
  facingFromHeading,
  SLED_STROKE_TICKS,
  SLED_PUSH_TICKS,
  facingFromInput,
  facingFromDirection,
  facingDirection,
  findPath,
  isAtTruckFront,
  isBlockedTile,
  canRollTo,
  canStackOn,
  dizzySec,
  holdsTongs,
  isDizzy,
  isInSnowPlay,
  isMoving,
  nearestSlot,
  normalizeNickname,
  nicknameKey,
  seatStandPoint,
  seatsFromTiled,
  seatsInRange,
  snowPlayZoneFromTiled,
  playgroundFenceRing,
  rollTarget,
  planSnowFlight,
  snowballDist,
  snowballSec,
  snowballStopDist,
  snowballZ,
  snowmanHeight,
  snowTerrainFromTiled,
  throwRange,
  walkSpeed,
  step,
  tileCenter,
  tileOf,
  truckFrontPoint,
  truckPlacementsFromTiled,
} from "@park/shared";
import { initSideControls } from "./side-controls.js";
import { BITES, loadFoodSprites } from "./food-sprites.js";
import { createDrinkSteam } from "./drink-steam.js";
import { prioritizeFood } from "./held-depth.js";
import { peanutMotion, peanutPickPoint, PEANUT_SCALE } from "./peanut-bread.js";
import { createArmIK } from "./arm-ik.js";
import { seatedPose } from "./seated-pose.js";
import { buildRaceCourse } from "./race-course.js";
import { startEditor } from "./editor.js";
import { parkDaylight } from "./daylight.js";
import { loadDogs } from "./dog.js";
import { loadCats } from "./cat.js";
import { createPetHouses } from "./pet-houses.js";
import { DEBUG, DEV_KEYS, LAG_MS } from "../debug";
import { localized, t, translate } from "../i18n";
import { PathFollower } from "../input/pathFollower";
import { ApiFailure, changeNickname, checkNickname, fetchChannels, fetchIceRaceRanking, fetchRandomNickname, fetchStatsToday, guestEnter } from "../net/api";
import { ParkSound } from "../audio/ParkSound";
import { AnimalFeedback } from "../audio/AnimalFeedback";
import { CREDITS, CREDITS_CHANGES } from "../assets";
import { joinChannel, joinPark, resumePark, stateCallbacks } from "../net/connection";
import { checkHealth } from "../net/health";
import { ServerClock, SnapshotBuffer } from "../net/Interpolation";
import { LagSim } from "../net/LagSim";
import { Prediction } from "../net/Prediction";
import { loadProfile, saveProfile } from "../profile";
import { createQuests, QUESTS } from "./quests.js";
import { getSettings, hidePlayer, isHidden, unhidePlayer, updateSettings } from "../settings";

main().catch((err) => {
  console.error("[park] 시작 실패", err);
  window.bootFail?.(/WebGL/i.test(String(err?.message)) ? "이 기기에서는 3D 화면을 열 수 없어요" : "공원을 불러오지 못했어요");
});

async function main() {
"use strict";
const $ = (id) => document.getElementById(id);
initSideControls();
const THREE = window.THREE, SPR = window.SPRITES;
if (!THREE || !SPR) throw new Error("three.min.js / sprites-data.js 를 불러오지 못함");
// 시험 스위치
// 지도 편집 모드 (/?edit): 개발 서버(pnpm dev)의 저장 통로가 디스크 지도를 줄 때만 켠다. 운영에는 통로가 없어서 그냥 게임이 열린다
const EDIT_MODE = /[?&]edit\b/.test(location.search) && await fetch("/__mapedit/map").then((r) => (r.ok && /json/.test(r.headers.get("content-type") || "") ? r.json() : null)).catch(() => null);
const MAP = EDIT_MODE || await fetch("/maps/park.json").then((r) => { if (!r.ok) throw new Error(`park.json ${r.status}`); return r.json(); });
const MW = MAP.width, MH = MAP.height;
const layer = (n) => MAP.layers.find((l) => l.name === n);
const GROUND = layer("ground").data, OBST = layer("obstacles").data;
const G = { snow: 1, snow2: 2, path: 3, plaza: 4, ice: 5, outside: 6, tree: 7, fence: 8, rock: 9, wall: 10, benchDown: 11, benchUp: 12, benchLeft: 13, garden: 14, bridge: 15, stage: 16 };
const prop = (o, k) => (o.properties || []).find((p) => p.name === k)?.value;
const groundAt = (x, y) => GROUND[y * MW + x];
const TRUCK_DEF = TRUCKS;
// 서버와 같은 판정 자료 (px 단위)
const GRID = collisionGridFromTiled(MAP, "obstacles");
// 얼음 썰매 (8-13): 대여소와, 대여소마다 썰매가 다닐 수 있는 연못 격자 (서버와 같은 함수). 썰매를 타면 이동·예측·길찾기를 그 격자로 한다
const SLED_RENTALS = sledRentalsFromTiled(MAP), SLED_GRIDS = new Map(SLED_RENTALS.map((r) => [r.id, sledGridFromTiled(MAP, r)]));
const myGrid = () => SLED_GRIDS.get(myView()?.sled) ?? GRID;
// 눈덩이가 보는 땅 높이(언덕)·막힌 칸 (8-10). 지도 편집기가 높이를 고치면 rebuildWorld() 에서 다시 만든다
let SNOW_TERRAIN = snowTerrainFromTiled(MAP);
const SEAT_DEFS = new Map(seatsFromTiled(MAP, "seats").map((s) => [s.id, s]));
const SEAT_LIST = [...SEAT_DEFS.values()];
/** 벤치 좌판 위 눈 높이 (park3d/world.js 벤치: 눈 덮개 윗면 0.44 + 0.035) */
const BENCH_TOP = 0.475;
const TRUCK_PLACES = new Map(truckPlacementsFromTiled(MAP, "trucks").map((p) => [p.def.id, p]));
const SNOW_PLAY = snowPlayZoneFromTiled(MAP);

const canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: (devicePixelRatio || 1) < 1.5, powerPreference: "high-performance" });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
// 화질은 '보통' 하나로 고정: 해상도 배율 1.5 · 그림자 지도 1024(두 프레임에 한 번) · 눈 입자 300
const QUAL = { dpr: 1.5, shadow: 1024, every: 2, snow: 300 };
const scene = new THREE.Scene();
const skyLight = new THREE.HemisphereLight(0xdfe4ff, 0x8a7fb0, 0.55);
scene.add(skyLight);
const sun = new THREE.DirectionalLight(0xfff0dc, 0.7); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 50 }); sun.shadow.bias = -0.0015; sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

// ───────── 재질 ─────────
const ramp = new THREE.DataTexture(new Uint8Array([110, 110, 110, 172, 172, 172, 228, 228, 228]), 3, 1, THREE.RGBFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.generateMipmaps = false; ramp.needsUpdate = true;
// Meshy 인형용 부드러운 음영: 3단 계단은 Meshy 메시의 고르지 않은 노멀 때문에 얼굴·옷에 끊긴 얼룩이 생긴다.
// 어두운 쪽 0.5 → 밝은 쪽 0.78 을 빛 방향(0~1)의 0.1~0.8 구간에서 부드럽게(smoothstep) 잇는다
const DOLL_RAMP = (() => {
  const N = 64, lo = 0.5, hi = 0.78, from = 0.1, to = 0.8, a = new Uint8Array(N * 3);
  for (let i = 0; i < N; i++) { const t = Math.min(1, Math.max(0, (i / (N - 1) - from) / (to - from))), v = Math.round(255 * (lo + (hi - lo) * t * t * (3 - 2 * t))); a.set([v, v, v], i * 3); }
  const g = new THREE.DataTexture(a, N, 1, THREE.RGBFormat); g.minFilter = g.magFilter = THREE.LinearFilter; g.generateMipmaps = false; g.needsUpdate = true; return g;
})();
const mats = new Map();
const toon = (c) => { if (!mats.has(c)) mats.set(c, new THREE.MeshToonMaterial({ color: c, gradientMap: ramp })); return mats.get(c); };
const glowM = (c) => { const k = "g" + c; if (!mats.has(k)) mats.set(k, new THREE.MeshBasicMaterial({ color: c })); return mats.get(k); };
function M(geo, mat, x = 0, y = 0, z = 0, p) { const m = new THREE.Mesh(geo, typeof mat === "number" ? toon(mat) : mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; (p || scene).add(m); return m; }
const geos = new Map();
function rboxGeo(w, h, d, r = 0.05) {
  r = Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002); const k = [w, h, d, r].join(); if (geos.has(k)) return geos.get(k);
  const e = r * 0.05, x = w / 2 - r - e, y = h / 2 - r - e, s = new THREE.Shape();
  s.absarc(x, y, e, 0, Math.PI / 2); s.absarc(-x, y, e, Math.PI / 2, Math.PI); s.absarc(-x, -y, e, Math.PI, Math.PI * 1.5); s.absarc(x, -y, e, Math.PI * 1.5, Math.PI * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 2, curveSegments: 2 }); g.translate(0, 0, -(d - 2 * r) / 2);
  geos.set(k, g); return g;
}
const box = (w, h, d, c, x, y, z, p, r) => M(rboxGeo(w, h, d, r), c, x, y, z, p);
const SPH = new THREE.SphereGeometry(1, 16, 12);
const cyl = (rt, rb, h, c, x, y, z, p, seg = 10) => M(new THREE.CylinderGeometry(rt, rb, h, seg), c, x, y, z, p);
const GLOW_TEX = (() => { const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d"); const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, "rgba(255,214,140,.9)"); gr.addColorStop(0.5, "rgba(255,180,100,.3)"); gr.addColorStop(1, "rgba(255,170,90,0)"); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
function glow(x, y, z, size, p, op = 0.8) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW_TEX, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending })); s.position.set(x, y, z); s.scale.set(size, size, 1); (p || scene).add(s); return s; }
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); const rr = (a, b) => a + (b - a) * rnd();
const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// 공원 풍경(지형·나무·가게 모델)은 world.js. 지도 편집 모드에서는 지도를 고칠 때마다 rebuildWorld() 로 다시 세운다
// 놀이마당 둘레 울타리(8-8)는 지도의 울타리 칸을 타원을 따라 이어 그린다
const worldOptions = () => ({ snowPlay: SNOW_PLAY, fenceRing: SNOW_PLAY && playgroundFenceRing(SNOW_PLAY, MAP.width, MAP.height, MAP.tilewidth) });
let world = window.ParkWorld.create(THREE, MAP, TRUCK_DEF, renderer, worldOptions());
scene.add(world.root);
let inside = world.inside;
// 눈덩이 높이(snowflight.ts)는 지도 높이(editHeightAt) 기준이라, 화면 땅의 잔물결(바닥 높이)만 더해 그린다
const snowBaseAt = (x, z) => world.heightAt(x, z) - world.editHeightAt(x, z);
const heightAt = (x, z) => world.heightAt(x, z), SEATS = [...world.SEATS], trucks = [...world.trucks];
// 동물 쉼터 6채 (pet-houses.js): 근처 고양이·강아지가 잘 때 들어가 잔다
const petHouses = createPetHouses(THREE, scene, MAP, heightAt);
petHouses.ready.catch((error) => console.error("Failed to load pet houses", error));
/** 발밑 높이: 썰매를 탔으면 얼음 표면 (얼음은 물가 땅보다 낮다) */
const standY = (x, z, sled) => (sled ? world.iceHeightAt(x, z) : heightAt(x, z));
function rebuildWorld() {
  world.dispose();
  world = window.ParkWorld.create(THREE, MAP, TRUCK_DEF, renderer, worldOptions()); scene.add(world.root);
  inside = world.inside; SNOW_TERRAIN = snowTerrainFromTiled(MAP);
  if (raceCourse) { scene.remove(raceCourse.group); raceCourse = null; raceField = null; } // 코스 선은 얼음 높이·지도를 따라가니 다음에 켤 때 새로 만든다
  SEATS.splice(0, SEATS.length, ...world.SEATS); trucks.splice(0, trucks.length, ...world.trucks);
  // 트럭 칸(주문 자리·작은 지도)은 지도에서 다시 읽는다 (편집기가 트럭을 옮겼을 수 있다)
  const places = new Map(truckPlacementsFromTiled(MAP, "trucks").map((p) => [p.def.id, p]));
  for (const tr of trucks) tr.place = places.get(tr.id);
}

// ───────── 눈·김 ─────────
const SNOW_MAX = QUAL.snow, snowGeo = new THREE.BufferGeometry();
const snow = (() => {
  const N = SNOW_MAX, geo = snowGeo; geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  const s = new Float32Array(N * 4); for (let i = 0; i < N * 4; i++) s[i] = Math.random(); geo.setAttribute("aSeed", new THREE.BufferAttribute(s, 4));
  const mat = new THREE.ShaderMaterial({ depthWrite: false, transparent: true, uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uPx: { value: 1 } },
    vertexShader: `attribute vec4 aSeed; uniform float uTime, uPx; uniform vec3 uCenter; void main(){ float r=aSeed.w, B=24.0; vec3 p;
      p.y = mod(aSeed.y*9.0 - uTime*(0.5+r*0.5), 9.0) - 0.3 + uCenter.y;
      p.x = mod(aSeed.x*B + sin(uTime*0.7+r*12.0)*0.4 - uCenter.x + B*0.5, B) - B*0.5 + uCenter.x;
      p.z = mod(aSeed.z*B + cos(uTime*0.5+r*9.0)*0.4 - uCenter.z + B*0.5, B) - B*0.5 + uCenter.z;
      vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = min(9.0, (r > 0.7 ? 2.8 : 1.7) * uPx * 16.0 / max(1.0, -mv.z)); }`,
    fragmentShader: `void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard; gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0 - smoothstep(0.1, 0.25, d)); }` });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts); return mat.uniforms;
})();
const puffs = [];
function puff(pos, { size = 0.12, life = 1.3, rise = 0.8, op = 0.7, dx = rr(-0.06, 0.06), dz = 0 } = {}) {
  let p = puffs.find((q) => !q.alive);
  if (!p) { if (puffs.length > 80) return; p = { m: M(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true })) }; p.m.castShadow = false; puffs.push(p); }
  Object.assign(p, { alive: true, t: 0, life, rise, size, op, dx, dz }); p.m.position.copy(pos); p.m.visible = true;
}

// ───────── 꾸미기 값: 서버와 주고받는 형식(점으로 이은 9칸, shared isLookKey)을 그대로 쓰고, 인형은 머리 모양 칸(hair)으로 정한다 ─────────
const DEFAULT_LOOK = { hair: "long", outfit: "coat", hairColor: "milk", outfitColor: "mint", hat: "pompom", hatColor: "red", scarf: "cream", scarfStyle: "wrap", scarfPattern: "knit" };
const lookKey = (l) => [l.hair, l.outfit, l.hairColor, l.outfitColor, l.hat, l.hatColor, l.scarf, l.scarfStyle, l.scarfPattern].join(".");
// ───────── 고양이 인형 도구 ─────────
// 뒤집은 껍질(외곽선)을 둘러 귀여운 인형처럼 보이게 한다. 선 굵기는 거리와 상관없이 화면에서 비슷하게
// 화각 30° 카메라에서 화면 높이 기준 0.002 (GLB 고양이 외곽선 uW 와 같은 굵기) = 0.002 / tan(15°)⁻¹
const OUTLINE = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { uW: { value: 0.00054 }, uC: { value: new THREE.Color(0x3d3352) } },
  vertexShader: "uniform float uW; void main(){ vec4 vp = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * normal); vp.xyz += n * uW * max(-vp.z, 2.0); gl_Position = projectionMatrix * vp; }",
  fragmentShader: "uniform vec3 uC; void main(){ gl_FragColor = vec4(uC, 1.0); }" });
const noRay = () => {};
function outline(root) {
  const list = []; root.traverse((m) => { if (m.isMesh && m.material.isMeshToonMaterial && !m.userData.noOutline) list.push(m); });
  for (const m of list) { m.castShadow = true; const h = new THREE.Mesh(m.geometry, OUTLINE); h.raycast = noRay; m.add(h); }
  return root;
}
const SHADOW_TEX = (() => { const c = document.createElement("canvas"); c.width = 64; c.height = 32; const g = c.getContext("2d"), gr = g.createRadialGradient(32, 16, 2, 32, 16, 30); gr.addColorStop(0, "rgba(70,60,110,.42)"); gr.addColorStop(1, "rgba(70,60,110,0)"); g.setTransform(1, 0, 0, 0.5, 0, 8); g.fillStyle = gr; g.fillRect(0, -16, 64, 64); return new THREE.CanvasTexture(c); })();
// 발밑 그림자는 비탈을 따라 눕힌다
const UP = new THREE.Vector3(0, 1, 0), slopeN = new THREE.Vector3();
function placeShadow(c) { const { x, z } = c.pos; c.shadow.position.set(x, c.pos.y + 0.04, z); c.shadow.quaternion.setFromUnitVectors(UP, slopeN.set(heightAt(x - 0.2, z) - heightAt(x + 0.2, z), 0.4, heightAt(x, z - 0.2) - heightAt(x, z + 0.2)).normalize()); }
function makeShadow(w) { const s = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: SHADOW_TEX, transparent: true, opacity: 0.6, depthWrite: false })); scene.add(s); return s; }
const INK = 0x2b2238, PINK = 0xff9fb0;
const SGEO = new Map(), sgeo = (k, f) => { if (!SGEO.has(k) && f) SGEO.set(k, f()); return SGEO.get(k); };
function part(geo, c, x, y, z, p, sx = 1, sy = sx, sz = sx) { const m = new THREE.Mesh(geo, typeof c === "number" ? toon(c) : c); m.position.set(x, y, z); m.scale.set(sx, sy, sz); p.add(m); return m; }
const pivot = (x, y, z, p) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };

// ───────── Meshy 인형: 뼈대가 든 GLB 하나를 사람마다 복제해 입힌다 ─────────
// 인형 네 벌(마루 meshy-child · 하늘 meshy-woman · 펭귄 meshy-penguin, 각 약 360~420KB · 알파카 meshy-alpaca 1.5MB): 텍스처 512 JPEG · 좌표 양자화 · meshopt 압축. 동작 idle · walk · run · sit(의자에 앉기) · wave(한 손 안녕).
// 곱슬머리(meshy-child)는 Meshy 웹에서 받은 동작 묶음이라 jump 가 더 있다: 폴짝은 jump 동작으로. (wave 가 없는 인형은 팔 뼈를 돌려 안녕한다)
// 어느 인형을 입을지는 꾸미기 값의 머리 모양으로 정한다 (curly·short = 마루, penguin = 펭귄, alpaca = 알파카, sheep = 양, owl = 부엉이, mouse = 쥐, ghost = 담요 유령, 그 밖(roller·long…) = 하늘). 서버의 꾸미기 키 형식을 그대로 쓰려고.
// 마루의 idle 은 안녕 동작의 첫 장면(정면을 보고 두 발을 나란히, 두 팔은 내림)으로 고정한다. 원래 Idle 은 배를 내밀고 몸을 흔든다.
// 만들 때 손본 것: 걷기·뛰기의 엉덩이·허리 흔들림을 줄였고, 머리카락은 머리 뼈만 따라가게 했다 (팔을 들어도 옆머리가 끌려가지 않게).
// 키 1m 로 만들었고 발 = 원점, +z 를 본다. 뼈대(Armature)에 0.01 배율이 걸려 있어 뼈 좌표는 cm.
// 뼈 회전(동작 위에 더한다): 다리 x− = 앞으로 들기, 팔 x+ = 앞으로 뻗기, 팔 z = 옆으로 들기 (오른팔 −, 왼팔 +)
const DOLL_H = 1.45;
// 인형마다: 파일, 머리 뼈 배율·전체 배율·가로 배율, 앉기 보정(없으면 DOLL_SIT)
const DOLL_KINDS = {
  // 곱슬머리: 키 1.2 로 만들어져 1 로 줄인다. 앉기(뒤돌아보고 앉는 동작의 마지막 장면)는 엉덩이가 덜 내려가고 덜 빠져서, 여자 인형 엉덩이 자리에 맞게 올리고 조금만 민다
  // 입 기준점은 얼굴 표면에 둔다 (머리 뼈 기준 m, 모든 음식에 공통 적용).
  curly: { file: "/models/meshy-child.glb", head: 1, scale: 1 / 1.2, wide: 1, idleFrom: "wave", sit: { down: -0.075, fwd: 0.042 }, mouth: { y: 0.06, z: 0.32 } },
  // 헤어롤 자리(파란 후드 긴 머리 소녀 Little Dreamer, scripts/fix-dreamer-rig.mjs → meshy-doll-clips.mjs → fix-meshy-walk-width.mjs): 키 1.4 로 만들어져 여자 인형 키로 줄인다.
  // 동작은 idle(기본 자세에서 팔을 내린 한 장면) · walk · run 뿐: 안녕은 팔 뼈를 돌려 흔들고, 폴짝은 몸 전체를 튀긴다. 앉기는 같은 Meshy 뼈대인 곱슬머리의 앉기 자세를 빌린다(sitFrom).
  // 앉기 보정: 빌린 자세의 골반 높이(곱슬머리 뼈 단위)가 키 배율만큼 낮아져서, 곱슬머리와 같은 엉덩이 높이가 되게 down = -0.075 - 0.185·DOLL_H·(1/1.2 - 1/1.4)
  // 빌린 앉기는 골반·다리에만 적용하고, 상체 뼈의 길이와 자세는 이 인형의 서 있기를 유지한다.
  roller: { file: "/models/meshy-woman.glb", head: 1, scale: 1 / 1.4, wide: 1, h: 1.4, mouth: { y: 0.14, z: 0.30 }, sit: { down: -0.107, fwd: 0.036 }, sitFrom: "curly",
    trayHold: { halfWidth: 0.14, down: 0.10, forward: 0.22 },
    // 입이 어깨보다 한참 앞이라 팔을 다 펴도 겨우 닿아, 위팔이 안쪽으로 쏠리며 어깨가 몸통에 말려 들어갔다.
    // 마실 때 쇄골을 앞으로 내밀어(protract, 라디안) 팔꿈치가 바깥 아래로 접히게 하고 손만 입으로 올린다.
    cupSip: { protract: .4 } },
  // 펭귄(scripts/meshy-penguin.mjs): 키 0.8 그대로 (사람보다 작게). 동작을 직접 만들어 안녕 팔 보정(DOLL_WAVE)은 하지 않는다 (waveFix).
  // 앉기는 엉덩이가 거의 바닥까지 내려가 여자 인형 엉덩이 높이만큼 올리고, 몸이 둥글어 등받이에 묻히지 않게 앞으로 민다
  // 펭귄·알파카·양은 팔이 짧아 입까지 닿지 않으니, 이쑤시개를 길게 들어 손에서 조각까지 reach(m) 로 꽂는다 (다른 인형은 TOOTHPICK.food).
  // 펭귄·양은 손이 몸 가까이 아래에 있고 이쑤시개가 앞 위로 입을 향한다 (mouth, TOOTHPICK_POSE.mouth 형식)
  penguin: { file: "/models/meshy-penguin.glb", head: 1, scale: 1, wide: 1, h: 0.8, waveFix: false, sit: { down: -0.19, fwd: 0.1 }, mouth: { y: 0.16, z: 0.39 }, toothpick: { reach: 0.22, mouth: [-0.3, 0.55, 0.75] },
    cupSip: { rimSign: 1, fullTilt: .22, emptyTilt: .42 } },
  // 알파카(scripts/fix-alpaca-rig.py → scripts/meshy-alpaca.py): 키 1.7 로 만들어져 여자 인형 키로 줄인다. 뼈 단위가 m (boneUnit, 다른 인형은 cm).
  // 동작은 idle · walk · sit 뿐이라 안녕은 팔 뼈를 돌려 흔든다.
  // 앉기는 좌판 높이에 맞춰 6cm 올리고, 모델의 뒤로 치우친 골반을 4cm 앞으로 맞춘다.
  alpaca: { file: "/models/meshy-alpaca.glb", head: 1, scale: 1 / 1.7, wide: 1, h: 1.7, boneUnit: 1, mouth: { y: 0.16, z: 0.33 }, sit: { down: -0.06, fwd: 0.04 }, toothpick: { reach: 0.09 }, cupSip: { rimSign: 1, fullTilt: .22, emptyTilt: .42 } },
  // 말 모자 쓴 양(scripts/build-sheep-doll.mjs): 다리를 줄이기 전 서 있기 키 1.28 을 여자 인형 키로 줄인 배율 그대로 쓴다 (다리를 줄여 지금 키는 1.21).
  // 동작은 알파카처럼 idle · walk · sit 뿐이라 안녕은 팔 뼈를 돌려 흔든다.
  // 앉기는 짧은 다리를 의자 위로 내미는 자세라, 허벅지가 의자 판 위에 얹히고 발굽이 의자 앞 끝에 걸치게 10cm 올리고 3.5cm 앞으로 민다.
  // 썰매에서 무릎을 펴는 각(sledKnee)도 이 앉기의 무릎 굽힘(0.35)만큼만
  // 쓰다듬기: 팔(약 0.24m)이 동물 머리에 닿지 않고 큰 머리·목도리 밑으로 뻗어 가려져서, 손을 바깥으로 0.3m·위로 0.16m 내민다 (pet)
  sheep: { file: "/models/meshy-sheep.glb", head: 1, scale: 1 / 1.28, wide: 1, h: 1.21, mouth: { y: 0.16, z: 0.24 }, sit: { down: -0.1, fwd: 0.035 }, sledKnee: 0.35, pet: { out: 0.3, up: 0.16 }, toothpick: { reach: 0.13, mouth: [-0.3, 0.55, 0.75] }, cupSip: { rimSign: 1, fullTilt: .22, emptyTilt: .42 } },
  // 겨울 캐릭터 부엉이 호두 · 친칠라 쥐 포근 (scripts/build-winter-dolls.mjs, 원본 output/meshy-winter-models-v1): 키 1m 로 만들어졌다.
  // 동작은 Meshy 동작 idle(안녕 첫 장면) · walk · wave(팔을 얼굴 밖으로 편 안녕이라 DOLL_WAVE 보정은 하지 않는다).
  // 앉기는 자체 동작이 무릎을 좌판 앞으로 떨궈 엉덩이가 좌판에 묻혀서, 같은 Meshy 뼈대인 마루의 앉기를 빌린다(sitFrom).
  // 빌린 골반 높이가 마루 뼈 단위 그대로라 10cm 올리고(sit.down, 쭈그려 앉기에도 쓰인다), 의자에서는 통통한 엉덩이·허벅지·꼬리가 좌판 속으로 들어가지 않게
  // 13cm 더 올린다 (seatLift m, 의자에 앉을 때만: 다리가 짧아 발을 앞으로 내밀고 좌판 위에 얹혀 앉는다. 더 올리면 엉덩이가 떠 보인다)
  // 썰매에서는 통통한 엉덩이에 썰매 뒤 턱이 박혀서 3cm 앞으로·3cm 위로 앉힌다 (sledFwd·sledLift m). 부엉이는 배가 앞으로 나와 쓰다듬을 때 7cm 더 물러선다 (pet.back)
  // 입 자리(mouth)는 부리·주둥이의 실제 표면이다. 음식별로 얼굴 앞뒤 보정을 중복하지 않는다.
  // 쥐는 꼬리 뼈(Tail)가 있어 앉으면 꼬리를 들어 좌판 위 몸 뒤에 눕힌다 (sitFix, 안 그러면 엉덩이를 따라 좌판 밑으로 처진다)
  // 입 자리(mouth): 머리 뼈가 목 가까이에 있고 얼굴이 커서, 부엉이 부리·쥐 입(코 밑)은 다른 인형보다 높고 앞에 있다.
  // 눈덩이에 맞아 뒤로 넘어지면(SNOW_KNOCK) 앞뒤로 두꺼운 모자·큰 귀가 땅에 묻히므로 몸을 더 띄운다 (knockLift m)
  // 컵 음료는 팔이 짧아 펭귄처럼 바깥 테두리를 대고 덜 기울인다(cupSip).
  owl: { file: "/models/meshy-owl.glb", head: 1, scale: 1, wide: 1, h: 1, waveFix: false, sitFrom: "curly", sit: { down: -0.1, fwd: 0.2 }, seatLift: 0.13, mouth: { y: 0.15, z: 0.39 }, pet: { out: 0, up: 0, back: 0.07 }, sledFwd: 0.03, sledLift: 0.03, knockLift: 0.09,
    // 이쑤시개는 양처럼 길게 들어 손이 큰 얼굴 앞을 가리지 않게
    toothpick: { reach: 0.13, mouth: [-0.3, 0.55, 0.75] },
    cupSip: { rimSign: 1, fullTilt: .22, emptyTilt: .42 } },
  mouse: { file: "/models/meshy-mouse.glb", head: 1, scale: 1, wide: 1, h: 1, waveFix: false, sitFrom: "curly", sit: { down: -0.1, fwd: 0.2 }, seatLift: 0.13, sitFix: [["Tail", 1, 0, 0, 1.2]], mouth: { y: 0.13, z: 0.285 }, sledFwd: 0.03, sledLift: 0.03, knockLift: 0.12,
    cupSip: { rimSign: 1, fullTilt: .22, emptyTilt: .42, protract: .3 } },
  // 담요 유령 포옥 (같은 굽기 스크립트, 원본 output/po-ok-meshy-v1): 호두·포근과 같은 Meshy 뼈대·동작이라 같은 방식으로 맞춘다.
  // 담요가 허리 아래 다리 중간까지 통처럼 내려와 앉으면 밑단이 좌판을 뚫으므로, 엉덩이 아래 담요(Hem 뼈)를 앉는 만큼 세로 25%로 누르고 옆으로 12% 퍼지게 한다(hem).
  // 그래서 엉덩이는 호두처럼 좌판에 닿는다(seatLift). 입은 후드 안 얼굴 표면에 둔다.
  // 큰 눈덩이를 밀 때는 둥근 배가 눈덩이에 박혀서 6cm 물러선다(pushBack m). 썰매에서는 밑단이 뒤 턱에 걸려 5cm 앞·4cm 위로 앉힌다 (더 밀면 발이 썰매 앞으로 나온다)
  // 뒤로 넘어지면 큰 후드가 땅에 묻혀서 몸을 더 띄운다(knockLift)
  ghost: { file: "/models/meshy-ghost.glb", head: 1, scale: 1, wide: 1, h: 1, waveFix: false, sitFrom: "curly", sit: { down: -0.1, fwd: 0.2 }, seatLift: 0.13, hem: { y: 0.25, spread: 1.12 }, mouth: { y: 0.16, z: 0.275 }, pushBack: 0.06, sledFwd: 0.05, sledLift: 0.04, knockLift: 0.19,
    cupSip: { rimSign: 1, fullTilt: .22, emptyTilt: .42 } },
};
// 여자·남자 인형은 뺐다: 예전 꾸미기 값(짧은 머리 = 남자)은 마루, 그 밖(긴 머리 = 여자)은 하늘로 입힌다
const dollKind = (l) => (l.hair === "short" || l.hair === "curly" ? "curly" : ["penguin", "alpaca", "sheep", "owl", "mouse", "ghost"].includes(l.hair) ? l.hair : "roller");
const buildPerson = (l) => buildDoll(dollKind(l));
// 처음 화면에서 고르는 인형: 마루(곱슬머리) · 하늘(파란 후드 긴 머리) · 펭귄 · 알파카 · 엄지(양) · 호두(부엉이) · 포근(친칠라 쥐) · 포옥(담요 유령) (지난번에 고른 쪽을 기억한다)
// 순서는 index.html #genderTabs 의 data-i 와 같다
const DOLL_PICKS = ["curly", "roller", "penguin", "alpaca", "sheep", "owl", "mouse", "ghost"].map((hair) => ({ look: { ...DEFAULT_LOOK, hair } }));
// 앉기 동작은 엉덩이를 6cm 내리고 19cm 뒤로 뺀다(키 1 기준). 예전 인형의 엉덩이 자리(벤치 + 0.46)에 맞게 인형을 내리고 앞으로 민다
const DOLL_SIT = { down: 0.03, fwd: 0.2 };
// 안녕: 동작 그대로면 든 손이 볼 옆 옆머리 위에 오므로, 위팔·아래팔을 바깥으로 펴고 고개를 반대쪽으로 살짝 기울인다 (인형 기준 축)
const DOLL_WAVE = [["RightArm", 0, 0, 1, 0.65], ["RightForeArm", 0, 0, 1, 0.45], ["RightArm", 1, 0, 0, 0.15], ["Head", 0, 0, 1, -0.12]];
// 안녕 동작(4.1초) 시간표: 팔 들기 0.2~0.8 · 흔들기 ~2.7 · 내리기 ~3.4. 게임의 손 흔들기(1.6초)가 끝나도 팔을 다 내릴 때까지(END) 두 배 빠르기로 이어서 돌린다.
// 중간에 끊으면 팔이 툭 떨어진다. 서 있기 자세가 안녕 동작의 첫 장면이라 끝에서 넘어갈 때 티가 나지 않는다
const DOLL_WAVE_T = { speed: 2, up: [0.2, 0.8], down: [2.7, 3.4], end: 3.45 };
const smooth01 = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
async function loadDoll(file) {
  const loader = new THREE.GLTFLoader(); loader.setMeshoptDecoder(window.MeshoptDecoder);
  try {
    const g = await loader.loadAsync(file), clips = {};
    for (const c of g.animations) {
      // 걷기·뛰기의 앞뒤 이동(루트 모션)은 지워서 제자리걸음 (이동은 게임이 한다)
      if (c.name === "walk" || c.name === "run") for (const t of c.tracks) if (/hips.*position$/i.test(t.name)) { const v = t.values; for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; } }
      clips[c.name] = c;
    }
    if (!clips.idle || !clips.walk) throw new Error("동작이 모자람: " + Object.keys(clips));
    // 툰 재질에 부드러운 음영(DOLL_RAMP). 렌더러가 선형 출력이라 텍스처도 선형으로 읽어야 색이 그대로 나온다
    g.scene.traverse((o) => { if (!o.isSkinnedMesh) return; const map = o.material.map; if (map) map.encoding = THREE.LinearEncoding;
      // 양면: 팔 옷을 몸통 옷에서 떼어 낸 인형(meshy-doll-clips.mjs split)은 팔을 들면 이음매 틈으로 안쪽 면이 보인다
      o.material = new THREE.MeshToonMaterial({ map, color: 0xffffff, gradientMap: DOLL_RAMP, skinning: true, side: o.material.side }); });
    return { scene: g.scene, clips };
  } catch (err) { console.warn("[park] Meshy 인형을 불러오지 못했다", file, err); return null; }
}
/** 인형을 모두 불러와야 시작한다 (하나라도 없으면 시작 실패) */
async function loadDolls() {
  if (!THREE.GLTFLoader || !THREE.SkeletonUtils || !window.MeshoptDecoder) throw new Error("GLTFLoader.js / SkeletonUtils.js / meshopt_decoder.js 를 불러오지 못함");
  const kinds = Object.keys(DOLL_KINDS), got = await Promise.all(kinds.map((k) => loadDoll(DOLL_KINDS[k].file)));
  if (!got.every(Boolean)) throw new Error("Meshy 인형을 불러오지 못함");
  const dolls = Object.fromEntries(kinds.map((k, i) => [k, got[i]]));
  for (const k of kinds) {
    const reference = dolls[k].clips[DOLL_KINDS[k].idleFrom];
    if (!reference) continue;
    const tracks = reference.tracks.map((track) => {
      const pose = track.clone();
      pose.times = new Float32Array([0]);
      pose.values = new Float32Array(track.createInterpolant().evaluate(0));
      return pose;
    });
    dolls[k].clips.idle = new THREE.AnimationClip("idle", 0, tracks);
  }
  // 앉기 동작이 없는 인형은 뼈 이름이 같은 인형의 앉기를 빌린다 (동작은 뼈 이름으로 찾아 움직인다)
  for (const k of kinds) dolls[k].clips.sit ??= dolls[DOLL_KINDS[k].sitFrom]?.clips.sit;
  if (kinds.some((k) => !dolls[k].clips.sit)) throw new Error("앉기 동작이 없는 인형이 있다");
  for (const k of kinds) dolls[k].clips.sit = seatedPose(THREE, dolls[k].scene, dolls[k].clips.idle, dolls[k].clips.sit);
  return dolls;
}
const DOLL = await loadDolls();
function buildDoll(kind) {
  const K = DOLL_KINDS[kind], src = DOLL[kind];
  const root = new THREE.Group(), body = pivot(0, 0, 0, root), model = THREE.SkeletonUtils.clone(src.scene);
  model.scale.set(DOLL_H * K.scale * K.wide, DOLL_H * K.scale, DOLL_H * K.scale * K.wide); body.add(model);
  // Meshy 인형은 외곽선 메시를 덧씌우지 않고 원래 표면만 표시한다.
  model.traverse((o) => { if (!o.isSkinnedMesh) return; o.castShadow = true; o.frustumCulled = false; });
  const bone = (n) => model.getObjectByName(n);
  // 서 있기·앉기는 저절로 돌고, 걷기·안녕은 게임 시간(걸음·동작 시간)에 맞춰 장면을 고른다. 무게로 서로 넘어간다
  const mixer = new THREE.AnimationMixer(model), act = {};
  for (const n of ["idle", "walk", "sit", "wave", "jump"]) { if (!src.clips[n]) continue; const a = mixer.clipAction(src.clips[n]); a.play(); a.setEffectiveWeight(n === "idle" ? 1 : 0); a.paused = n === "walk" || n === "wave" || n === "jump"; act[n] = a; }
  // 손에 든 간식 자리: 손 뼈 끝(손가락 쪽 +y). 뼈 배율(DOLL_H × 뼈 단위)을 되돌려 간식은 원래 크기로. 뼈 단위는 cm(0.01), 알파카만 m(1)
  const food = {}, bu = K.boneUnit ?? 0.01;
  for (const [side, name] of [["left", "LeftHand"], ["right", "RightHand"]]) { const a = pivot(0, 0.07 / bu, 0.02 / bu, bone(name)); a.scale.setScalar(1 / (DOLL_H * K.scale * bu)); food[side] = { anchor: a, key: "" }; }
  // 안녕 동작이 있으면 그 위에 팔을 펴는 보정(DOLL_WAVE), 없으면 팔 뼈를 돌려서 흔든다 (poseDoll)
  const bones = { head: bone("Head"), headScale: K.head, arms: { left: bone("LeftArm"), right: bone("RightArm") }, clavicles: { left: bone("LeftShoulder"), right: bone("RightShoulder") }, fore: { left: bone("LeftForeArm"), right: bone("RightForeArm") },
    wave: act.wave && K.waveFix !== false ? (K.waveBones || DOLL_WAVE).map(([n, x, y, z, ang]) => [bone(n), new THREE.Vector3(x, y, z).normalize(), ang]) : [],
    sit: (K.sitFix || []).map(([n, x, y, z, ang]) => [bone(n), new THREE.Vector3(x, y, z), ang]),
    spine: ["Spine1", "Spine2"].map(bone).filter(Boolean),
    legs: { left: bone("LeftLeg"), right: bone("RightLeg") }, hips: bone("Hips"),
    hem: K.hem && bone("Hem") ? { bone: bone("Hem"), rest: bone("Hem").scale.clone(), ...K.hem } : null };
  // AnimationMixer may skip writing unchanged keyframes. Restore its last
  // unmodified pose before every update so procedural rotations never accumulate.
  const posed = [...new Set([bones.head, ...Object.values(bones.arms), ...Object.values(bones.clavicles), bone("LeftForeArm"), bone("RightForeArm"), ...bones.wave.map(([b]) => b), ...bones.sit.map(([b]) => b), ...bones.spine, ...Object.values(bones.legs)].filter(Boolean))];
  // 입 기준점은 서 있는 얼굴 표면에서 정하고 머리 뼈에 붙인다.
  // 고개 숙임·오물거림·앉기에도 같은 실제 입을 모든 음식이 따라간다.
  mixer.update(0);
  root.updateWorldMatrix(true, true);
  const mouth = { ...DOLL_MOUTH, ...K.mouth };
  const mouthPoint = root.worldToLocal(bones.head.getWorldPosition(new THREE.Vector3()));
  mouthPoint.x = 0;
  mouthPoint.y += mouth.y; mouthPoint.z += mouth.z;
  const mouthAnchor = bones.head.worldToLocal(root.localToWorld(mouthPoint));
  const basePose = posed.map((b) => [b, b.quaternion.clone()]);
  const arm = {};
  for (const [side, sign] of [["left", 1], ["right", -1]]) arm[side] = {
    weight: 0, reach: 0, pick: 0, bites: 0, target: new THREE.Vector3(),
    solve: createArmIK(THREE, root, bones.arms[side], bone(side === "left" ? "LeftForeArm" : "RightForeArm"), food[side].anchor, sign),
  };
  return { root, body, food, top: DOLL_H * K.scale * (K.h || 1 / K.scale) + 0.02,
    doll: { mixer, act, bones, basePose, sit: K.sit || DOLL_SIT, sledKnee: K.sledKnee ?? SLED_POSE.knee, mouth, mouthAnchor, cupSip: K.cupSip, toothpick: { ...TOOTHPICK_POSE, ...K.toothpick }, trayHold: K.trayHold, pet: K.pet, knockLift: K.knockLift ?? 0, seatLift: K.seatLift ?? 0, sledFwd: K.sledFwd ?? 0, sledLift: K.sledLift ?? 0, pushBack: K.pushBack ?? 0, jumpT: K.jump, w: { idle: 1, walk: 0, sit: 0, wave: 0, jump: 0, crouch: 0, push: 0, hug: 0 }, waveAct: null, waveT: Infinity, arm } };
}
const _dq = new THREE.Quaternion(), _dp = new THREE.Quaternion(), _dr = new THREE.Quaternion(), _dax = new THREE.Vector3();
/** 뼈를 인형(root) 기준 축으로 돌린다 (동작이 정한 자세 위에 더하기) */
function turnBone(b, root, axis, ang) {
  root.getWorldQuaternion(_dr); _dax.copy(axis).applyQuaternion(_dr);
  b.parent.getWorldQuaternion(_dp); _dq.setFromAxisAngle(_dax, ang);
  b.quaternion.premultiply(_dp.clone().invert().multiply(_dq).multiply(_dp));
}
// A bite has a gentle lift, a pause at the mouth, and a return to holding.
// 음료도 입에 계속 대고 있지 않고 홀짝 마신 뒤 가슴 앞으로 내린다
const drinkSipCount = 3 * BITES - 1; // 가득 찬 잔부터 마지막 한 모금까지 18가지 모습
const stagedDrinks = new Set(["yuja-tea", "hot-choco", "sikhye", "eomuk-soup"]);
const hasDrinkStages = (item) => stagedDrinks.has(item.id);
function eatingPeriod(item) {
  return hasDrinkStages(item) ? item.eatSec / drinkSipCount : item.kind === "drink" ? 3 : 2.4;
}
function eatingReach(eating) {
  if (eating.h.item.id === "ttangkongppang") return peanutMotion(eating).reach;
  if (eating.h.item.eatStyle === "toothpick") return toothpickMotion(eating).reach;
  const item = eating.h.item, drink = item.kind === "drink";
  const period = eatingPeriod(item);
  const phase = (eating.t % period) / period;
  if (drink) return smooth01(phase, 0, 0.38) * (1 - smooth01(phase, 0.74, 0.99));
  return smooth01(phase, 0, 0.28) * (1 - smooth01(phase, 0.62, 0.95));
}
// 두손 음식도 상태·그림은 하나. 반대 손은 받쳐 들거나 한 입을 집는다.
const twoHandFood = (c) => c.hands.find((h) => h.item.handsRequired === 2);
const picksFood = (h) => h && ["pick", "toothpick"].includes(h.item.eatStyle);
const oppositeHand = (side) => side === "left" ? "right" : "left";
function updateTwoHandVisual(c, m) {
  // 한손 어묵도 양손 용기와 같이 손목 회전·배율을 상쇄하고 캐릭터 방향을 따른다.
  for (const held of c.hands) {
    const anchor = m.food[held.side].anchor, model = anchor.children[0];
    if (!model?.userData.nativeFood) continue;
    const parentQ = anchor.getWorldQuaternion(new THREE.Quaternion());
    model.quaternion.copy(parentQ).invert().multiply(m.root.getWorldQuaternion(new THREE.Quaternion()));
    if (buildFood.rimRadius(held.item.id)) {
      model.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -m.doll.drinkTilt));
    }
    model.scale.copy(m.root.getWorldScale(new THREE.Vector3())).divide(anchor.getWorldScale(new THREE.Vector3()));
  }
  const h = twoHandFood(c);
  if (m.biteFood) m.biteFood.visible = false;
  if (!h) return;
  const primary = m.food[h.side], other = m.food[oppositeHand(h.side)];
  const sprite = primary.anchor.children[0];
  if (!sprite) return;
  primary.anchor.userData.face = m.doll.bones.head;
  // 양손 가운데 음식 하나만 그린다. 뼈의 회전과 무관하게 좌표를 환산한다.
  m.root.updateWorldMatrix(true, true);
  const a = primary.anchor.getWorldPosition(new THREE.Vector3());
  const b = other.anchor.getWorldPosition(new THREE.Vector3());
  if (!picksFood(h)) {
    const center = m.root.worldToLocal(a.clone().lerp(b, 0.5));
    const reach = m.doll.arm[h.side].reach;
    // 받쳐 든 음식은 두꺼운 외투보다 앞으로. 입에 올리면 원래 먹기 위치로 돌아간다.
    center.z += (h.item.kind === "drink" ? 0.06 : 0.12) * (1 - reach);
    sprite.position.copy(primary.anchor.worldToLocal(m.root.localToWorld(center)));
  }
  else {
    // 용기는 받치는 손 앞에 두고, 집는 손이 올라가도 제자리를 유지한다.
    const center = m.doll.trayCenter?.clone() ?? m.root.worldToLocal(a.clone());
    if (!m.doll.trayCenter) { center.x = 0; center.z += 0.04; }
    sprite.position.copy(primary.anchor.worldToLocal(m.root.localToWorld(center)));
    const peanut = h.item.id === "ttangkongppang";
    const peanutPose = peanut && c.eating?.h === h ? peanutMotion(c.eating) : null;
    const biteStage = peanutPose?.half ? 1 : 0;
    if (!m.biteFood || m.biteFood.userData.item !== h.item.id || m.biteFood.userData.biteStage !== biteStage) {
      if (m.biteFood) { if (!m.biteFood.userData.nativeFood) for (const mesh of m.biteFood.children) mesh.material.dispose(); m.root.remove(m.biteFood); }
      const nativeBite = buildFood.picked(h.item.id, biteStage);
      const g = m.biteFood = nativeBite || new THREE.Group(); g.name = "picked-bite"; g.userData.item = h.item.id; m.root.add(g);
      g.userData.biteStage = biteStage;
      const toothpick = h.item.eatStyle === "toothpick";
      // 팔이 짧은 인형은 이쑤시개를 늘려 조각을 손에서 toothpick.reach 만큼 멀리 꽂는다 (끝이 조각 위로 나온 길이는 그대로)
      const far = m.doll.toothpick.reach;
      if (nativeBite && toothpick && far) {
        const { foodHeight, toothpickLength } = g.userData;
        g.getObjectByName(`${h.item.id}-toothpick`).scale.y = (far + toothpickLength - foodHeight) / toothpickLength;
        g.getObjectByName("toothpick-food").position.y = far;
      }
      const colors = { gunbam: 0xb86c32, sundae: 0x554047, tteokbokki: 0xe95522, ttangkongppang: 0xdca35c, twigim: 0xe5bd62 };
      if (!nativeBite && toothpick) part(sgeo("food-toothpick", () => new THREE.CylinderGeometry(0.004, 0.003, 0.12, 6).translate(0, 0.06, 0)), 0xe9cf93, 0, 0, 0, g);
      if (!nativeBite) part(SPH, colors[h.item.id], 0, toothpick ? 0.115 : 0.045, 0, g, h.item.id === "tteokbokki" ? 0.018 : 0.028, h.item.id === "tteokbokki" ? 0.038 : 0.023, 0.022);
      // 입 앞에서는 한 입이 얼굴 표면에 묻히지 않게 하고, 뒷모습에서는 머리에 가린다.
      for (const mesh of g.children) {
        if (nativeBite) continue;
        mesh.material = mesh.material.clone();
        mesh.onBeforeRender = (renderer, scene, camera) => {
          const eye = camera.getWorldPosition(new THREE.Vector3()), at = mesh.getWorldPosition(new THREE.Vector3());
          const head = (m.doll.bones.head).getWorldPosition(new THREE.Vector3());
          mesh.material.depthTest = at.distanceTo(eye) > head.distanceTo(eye) - 0.05;
        };
        mesh.onAfterRender = () => { mesh.material.depthTest = true; };
      }
    }
    const e = c.eating, phase = e ? (e.t % 2.4) / 2.4 : 0;
    if (peanut) m.biteFood.rotation.set(-.15, 0, 0);
    if (h.item.eatStyle === "toothpick" && m.biteFood.userData.nativeFood) {
      // 집는 손이 정한 방향(poseDoll)으로 이쑤시개를 돌린다. 먹는 동안 계속 들고, 조각은 찌른 뒤 입에 넣을 때까지만
      if (m.doll.pickDir) m.biteFood.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), m.doll.pickDir);
      m.biteFood.visible = !!e && e.h === h;
      m.biteFood.getObjectByName("toothpick-food").visible = m.biteFood.visible && toothpickMotion(e).loaded;
    }
    else m.biteFood.visible = peanut ? !!peanutPose?.visible : !!e && e.h === h && phase > 0.05 && phase < 0.62;
    m.biteFood.position.copy(m.root.worldToLocal(b));
  }
}
// 먹기: 입 자리 = 머리 뼈에서 위로 y · 앞으로 z (m, 인형 기준). 손은 지금 보이는 간식의 끝(음식은 남은 것의 맨 위, 음료는 컵 테두리)이
// 입에 닿을 만큼만 든다: 처음엔 덜 들고, 먹어서 줄어들수록 더 든다 (buildFood.tip).
// 입은 실제 얼굴 앞면에 둔다. 스프라이트 시절의 큰 전방 여백은 팔이 닿지 않아 몸통을 가로질러 펴지는 원인이 된다.
const DOLL_MOUTH = { y: 0.06, z: 0.32 };
// 이쑤시개로 한 입(떡볶이·순대): 한 번 먹는 동안(eatingPeriod) 용기 위에서 이쑤시개 끝을 내려 한 조각을 찌르고(stab),
// 들어 올려 입으로 가져가(reach) 먹은 뒤 빈 이쑤시개로 돌아온다. 조각은 찌른 순간부터 입에 넣을 때까지만 꽂혀 있다(loaded).
// 시간표는 한 번 먹는 동안의 비율 [시작, 끝] (stab·reach 는 올라가기 시작·다 올라감·내려가기 시작·다 내려감)
const TOOTHPICK_T = { stab: [0.03, 0.13, 0.16, 0.24], reach: [0.2, 0.42, 0.62, 0.9], loaded: [0.13, 0.55] };
// 찌르기 전 조각 위로 띄우는 높이(m) · 입에 댈 때 조각을 입 자리보다 앞에 두는 거리(입술에 닿게, 얼굴에 묻히지 않게) · 찌를 조각의 위치(용기 가운데에서 집는 손 쪽 x, 앞 z, 맨 위에서 내려간 y)
// · 입에 댈 때 이쑤시개가 가리키는 방향(인형 기준, x 는 집는 손 바깥쪽이 +): 턱 아래 앞에서 입 쪽(위·안쪽·뒤)으로 (손이 얼굴 앞을 가리거나 큰 볼에 묻히지 않게).
// 인형마다 DOLL_KINDS 의 toothpick 으로 바꾸고, reach(손에서 조각까지 m)를 더할 수 있다
const TOOTHPICK_POSE = { hover: 0.035, lips: 0.025, piece: [0.035, 0.01, -0.012], mouth: [-0.55, 0.6, -0.6] };
// 찌를 때 이쑤시개가 가리키는 방향: 거의 아래로, 조금 안쪽·몸 쪽
const TOOTHPICK_STAB = [-0.25, -1, -0.15];
function toothpickMotion(e) {
  const T = TOOTHPICK_T, period = eatingPeriod(e.h.item), p = (e.t % period) / period;
  return { stab: smooth01(p, T.stab[0], T.stab[1]) * (1 - smooth01(p, T.stab[2], T.stab[3])),
    reach: smooth01(p, T.reach[0], T.reach[1]) * (1 - smooth01(p, T.reach[2], T.reach[3])), loaded: p > T.loaded[0] && p < T.loaded[1] };
}
const toothpickDir = ([x, y, z], sign) => new THREE.Vector3(x * sign, y, z).normalize();
/** 지금까지 먹은 만큼: 서버가 준 단계 안에서 몇 번째 입인지 (먹기 시작한 뒤 흐른 시간으로) */
const biteOf = (e, h) => Math.min(BITES - 1, Math.max(0, Math.floor((e.t / h.item.eatSec * 3 - h.stage) * BITES)));
// 먹을 때 고개 숙이기 · 씹을 때 끄덕이는 폭 (라디안)
const DOLL_BITE = { nod: 0.12, chew: 0.05 };
const DOLL_SIP = { nod: 0.24, fullTilt: 0.32, emptyTilt: 0.95 };
// 폴짝(jump 동작이 있는 인형): 2.3초 동작 중 웅크리기(0.35초)~착지(1.9초)를 게임의 폴짝 시간(0.76초)에 맞춰 두 배 빠르기로
const DOLL_JUMP_T = { from: 0.35, speed: 2 };
// 뼈로 하는 안녕(안녕 동작이 없는 인형): 위팔을 옆으로 드는 각 · 아래팔을 더 세우는 각 · 흔드는 폭 (라디안)
const DOLL_BONE_WAVE = { arm: 1.2, fore: 0.9, swing: 0.3 };
// 눈 뭉치기(8-1): 앉기 동작을 조금 섞어 무릎을 굽히고(sit), 몸을 내리고(down), 허리를 앞으로 숙여(bend, 등뼈 두 마디에 나눠서) 두 손을 발 앞 눈밭에 댄다.
// 손 자리는 인형 기준 (m): 높이 handY · 앞 handZ · 토닥이는 폭 pat. 눈덩이는 두 손 사이에서 ball[0] → ball[1] 반지름으로 커진다
// 굴리기(8-4): 허리를 숙이는 각(라디안) · 두 손 사이 반폭 최대 · 손 가장 낮은 높이 (m, 인형 기준)
const SNOW_PUSH = { bend: 0.2, wide: 0.16, minY: 0.3 };
// 들기(8-4): 몸을 살짝 뒤로 젖히는 각(라디안, 무거워서) · 두 손 사이 반폭 최대 (m). 안은 눈덩이 가운데 높이는 땅에서 y 이상, 바닥에서 lift 만큼 띄운다.
// 반지름이 over(m) 보다 크면 몸을 가리지 않게 머리 위로 번쩍 든다: 가운데 = 인형 키 × head + 반지름 (아래 끝이 정수리쯤), 몸 앞으로 반지름 × fwd
const SNOW_HUG = { bend: -0.12, wide: 0.24, y: 0.55, lift: 0.12, over: 0.28, head: 0.95, fwd: 0.25 };
const overhead = (R) => R > SNOW_HUG.over;
// 던지기(8-2): 손 자리는 어깨 기준 (m, 인형 기준, [바깥, 위, 앞]). back = 머리 옆 뒤로 젖힌 손, fwd = 어깨 높이로 앞으로 뻗은 손.
// 팔 젖히기(SNOW_THROW_WINDUP_SEC) 안에서 처음 → backAt 초 전까지 젖히고, 남은 시간에 앞으로 휘둘러 손을 떠나는 순간(0초)에는 팔이 앞에 있다.
// 얼굴 앞을 지나가지 않게 손은 어깨 바깥 줄을 따라 움직인다. 던진 뒤 end 초까지 팔을 뻗은 채 두고 내린다.
// 몸통도 젖힐 때 오른쪽 어깨를 뒤로 twist[0], 뻗을 때 앞으로 twist[1] 만큼 돌린다 (라디안). 걸으면서 던지면 몸통은 덜 돌린다(walkTwist 배)
// 큰 눈덩이를 던진 뒤 두 손: bigOut [바깥, 위, 앞]
const SNOW_THROW_POSE = { back: [0.15, 0.18, -0.16], fwd: [0.08, 0.02, 0.42], backAt: 0.11, end: 0.45, twist: [0.4, -0.25], walkTwist: 0.4, bigOut: [-0.02, 0.12, 0.45] };
// 눈오리 찍기(8-7): 집게 든 손 높이를 눈 뭉치기 손보다 up(m) 위에 두고, 빠르기 speed 로 press(m) 만큼 꾹꾹 누른다
const SNOW_STAMP = { up: 0.1, press: 0.04, speed: 6 };
const SNOW_CROUCH = { sit: 0.45, down: 0.12, bend: 0.32, handY: 0.2, handZ: 0.34, pat: 0.025, ball: [0.025, 0.075] };
// 얼음 썰매 (8-13): 앉기 동작 위에 무릎을 knee(라디안, 인형마다 sledKnee 로 바꿀 수 있다) 만큼 펴 다리를 썰매 위로 뻗고, 엉덩이(Hips 뼈)를 썰매 판 위 seat(m)·가운데에서 뒤로 back(m) 에 맞춘다.
// 두 손은 양옆 꼬챙이를 쥔다: 손 자리는 [어깨에서 바깥, 엉덩이에서 위, 엉덩이에서 앞] (m. 어깨가 넓은 인형도 팔이 몸 안으로 접히지 않게),
// 꼬챙이 끝은 썰매 옆 얼음 [손에서 바깥, 엉덩이에서 앞] (m)
const SLED_POSE = { knee: 1.2, seat: 0.2, back: -0.12, hand: [0.04, 0.2, 0.04], tip: [0.13, 0.08] };
// 꼬챙이로 한 번 밀기 (8-14, 서버 SLED_STROKE_TICKS 틱): 꼬챙이 끝이 [앞으로 들기 → 얼음을 찍어 뒤로 밀기 → 들어서 되돌리기].
// 끝 자리는 엉덩이 기준 앞쪽 거리 (m): front = 가장 앞, back = 가장 뒤. lift = 들 때 높이 (m). 미는 동안 상체를 lean(라디안) 숙인다
// 뒤로 밀기: 끝을 backFrom 에 찍어 backTo 까지 앞으로 밀고, 상체를 leanBack 만큼 뒤로 젖힌다
const SLED_STROKE = { front: 0.34, back: -0.18, backFrom: -0.12, backTo: 0.26, lift: [0.14, 0.1], lean: 0.22, leanBack: 0.12 };
const SLED_SEAT = { sled: true };
/**
 * 밀기에서 지난 틱(소수) → 꼬챙이 끝 { z: 엉덩이에서 앞쪽, y: 얼음에서 높이, push: 미는 정도 0..1 (뒤로 밀기는 음수) }.
 * 앞으로 밀기는 앞에 찍어 뒤로 끌고, 뒤로 밀기(back)는 몸 옆 뒤쪽에 찍어 앞으로 민다
 */
function sledTip(age, back = false) {
  const S = SLED_STROKE, z0 = SLED_POSE.tip[1], [p0, p1] = SLED_PUSH_TICKS, from = back ? S.backFrom : S.front, to = back ? S.backTo : S.back, sign = back ? -1 : 1;
  if (!(age >= 0 && age < SLED_STROKE_TICKS)) return { z: z0, y: 0, push: 0 };
  if (age < p0) { const k = age / p0; return { z: z0 + (from - z0) * k, y: S.lift[0] * Math.sin(k * Math.PI), push: 0 }; }
  if (age < p1) { const k = (age - p0) / (p1 - p0); return { z: from + (to - from) * smooth01(k, 0, 1), y: 0, push: sign * Math.sin(k * Math.PI) }; }
  const k = (age - p1) / (SLED_STROKE_TICKS - p1); return { z: to + (z0 - to) * k, y: S.lift[1] * Math.sin(k * Math.PI), push: 0 };
}
/** 썰매 위 자세: 무릎을 펴고, 엉덩이가 썰매 판에 닿게 몸을 옮긴다 (인형마다 앉기 동작의 엉덩이 높이가 달라 재서 맞춘다). 미는 동안 상체를 숙인다 */
function sledBody(m, d, c) {
  const push = (c.sledTip?.left.push ?? 0) + (c.sledTip?.right.push ?? 0), lean = push > 0 ? SLED_STROKE.lean * Math.min(1, push) : SLED_STROKE.leanBack * Math.max(-1, push);
  if (Math.abs(lean) > 0.01) for (const b of d.bones.spine) turnBone(b, m.root, new THREE.Vector3(1, 0, 0), lean / d.bones.spine.length);
  for (const side of ["left", "right"]) if (d.bones.legs[side]) turnBone(d.bones.legs[side], m.root, new THREE.Vector3(1, 0, 0), -d.sledKnee * d.w.sit);
  if (!d.bones.hips) return;
  m.root.updateWorldMatrix(true, true);
  const hip = m.root.worldToLocal(d.bones.hips.getWorldPosition(new THREE.Vector3()));
  m.body.position.y += SLED_POSE.seat + d.sledLift - hip.y; m.body.position.z += SLED_POSE.back + d.sledFwd - hip.z;
}
/** Meshy 인형 자세: 앉기 > 걷기 > (서 있기 ↔ 안녕 · 폴짝) 순으로 동작을 고르고, 들기·먹기는 팔을 더 돌린다 */
function poseDoll(c, m, dt, now, seat) {
  const d = m.doll, A = d.act, k = Math.min(1, dt * 10);
  const waving = c.act?.kind === "wave", walking = c.moving && !seat, jumping = !!A.jump && c.act?.kind === "jump" && !seat && !walking;
  // 큰 눈덩이 던지기: 젖히는 동안은 안은(머리 위로 든) 채, 손을 떠나면 두 팔을 앞으로 뻗는다
  const bigThrow = c.throwBig && c.throwP != null && c.throwP < SNOW_THROW_POSE.end, bigOut = bigThrow && c.throwP >= 0;
  const pushBall = c.snow.s === "roll" && !seat ? c.rollBall : null, hugBall = bigThrow ? (c.throwP < 0 ? c.throwBall : null) : c.snow.s === "carry" && !seat ? c.rollBall : null;
  // 눈오리 찍기: 눈 뭉치기처럼 쭈그려 앉아 오른손 집게로 발 앞 눈을 꾹 누른다
  const stamp = c.snow.s === "stamp" && !seat && !walking;
  const scoop = c.snow.s === "scoop" && !seat && !walking, holdBall = c.snow.s === "ball" || (!c.throwBig && c.throwP != null && c.throwP < 0);
  // 새 손 흔들기가 오면 안녕 동작을 처음부터. 걷거나 앉으면 그만둔다. 앉아서 안녕은 앉기 동작 위에 팔만 든다 (안녕 동작은 서서 하는 동작이라)
  if (waving && c.act !== d.waveAct) { d.waveAct = c.act; d.waveT = 0; }
  if (walking || seat) d.waveT = Infinity; else if (d.waveT < DOLL_WAVE_T.end) d.waveT += dt * DOLL_WAVE_T.speed;
  const standWave = d.waveT < DOLL_WAVE_T.end;
  // 간식 주기: 쭈그려 앉아 고개를 숙이고 한 손으로 조각을 떼어 바닥에 놓는다 (gv = 들어가고 나오는 정도 0..1)
  const gv = c.give && !seat ? smooth01(c.give.t, 0, GIVE.pinch) * (1 - smooth01(c.give.t, FEED_FOLLOW.giveSec + 0.1, GIVE.end)) : 0;
  // 쓰다듬기: 몸을 낮추고 한 손을 동물 머리에 얹어 쓰다듬는다 (pv 0..1. 앉아 있으면 팔만)
  const pv = c.pet ? c.pet.k : 0, low = Math.max(gv, seat ? 0 : pv * (c.pet?.style.crouch ?? 0));
  const want = { sit: seat ? 1 : scoop || stamp ? SNOW_CROUCH.sit : SNOW_CROUCH.sit * low, walk: walking ? 1 : 0, wave: standWave && A.wave ? 1 : 0, jump: jumping ? 1 : 0, crouch: scoop || stamp ? 1 : low, push: pushBall ? 1 : 0, hug: hugBall ? 1 : 0 };
  want.idle = !seat && !walking && !want.wave && !jumping ? 1 - want.sit : 0;
  for (const n in want) { d.w[n] = ease(d.w[n], want[n], k); A[n]?.setEffectiveWeight(d.w[n]); }
  A.walk.time = ((c.walkT * 2) % 1) * A.walk.getClip().duration;
  if (A.wave) A.wave.time = standWave ? Math.min(d.waveT, A.wave.getClip().duration - 0.01) : 0;
  const J = d.jumpT || DOLL_JUMP_T;
  if (A.jump && jumping) A.jump.time = Math.min(J.from + c.act.t * J.speed, A.jump.getClip().duration - 0.01);
  for (const [bone, quaternion] of d.basePose) bone.quaternion.copy(quaternion);
  d.mixer.update(dt);
  for (const [bone, quaternion] of d.basePose) quaternion.copy(bone.quaternion);
  // 머리 배율은 동작이 매번 1 로 되돌리므로 동작 뒤에 다시 준다
  if (d.bones.headScale !== 1) d.bones.head.scale.setScalar(d.bones.headScale);
  // 팔 바깥으로 펴기 · 고개 기울이기는 팔을 드는 만큼만 (들 때 서서히 더하고, 내릴 때 서서히 뺀다)
  const raise = standWave ? smooth01(d.waveT, ...DOLL_WAVE_T.up) * (1 - smooth01(d.waveT, ...DOLL_WAVE_T.down)) : 0, wv = d.w.wave * raise;
  if (wv > 0.01) for (const [b, axis, ang] of d.bones.wave) turnBone(b, m.root, axis, ang * wv);
  if (d.w.sit > 0.01) for (const [b, axis, ang] of d.bones.sit) turnBone(b, m.root, axis, ang * d.w.sit);
  // 담요 밑단(Hem 뼈)은 앉는 만큼 세로로 눌러 좌판 위에 퍼지게 한다 (동작에 Hem 이 없어 매번 정한다)
  const hem = d.bones.hem;
  if (hem) hem.bone.scale.set(hem.rest.x * (1 + (hem.spread - 1) * d.w.sit), hem.rest.y * (1 + (hem.y - 1) * d.w.sit), hem.rest.z * (1 + (hem.spread - 1) * d.w.sit));
  const bend = SNOW_CROUCH.bend * d.w.crouch + SNOW_PUSH.bend * d.w.push + SNOW_HUG.bend * d.w.hug;
  if (Math.abs(bend) > 0.01) for (const b of d.bones.spine) turnBone(b, m.root, new THREE.Vector3(1, 0, 0), bend);
  m.body.position.set(0, -d.sit.down * d.w.sit - SNOW_CROUCH.down * d.w.crouch, d.sit.fwd * d.w.sit - d.pushBack * d.w.push);
  if (seat && !c.sled) {
    // 서버의 점유 칸은 유지하고, 골반을 의자 종류에 맞는 좌판 깊이에 맞춘다.
    m.root.updateWorldMatrix(true, true);
    const hip = seat.group.worldToLocal(d.bones.hips.getWorldPosition(new THREE.Vector3()));
    const depth = seat.sitForward ?? 0.13;
    const forward = new THREE.Vector3(0, 0, 1).transformDirection(seat.group.matrixWorld).multiplyScalar(depth - hip.z);
    m.root.worldToLocal(forward.add(m.root.getWorldPosition(new THREE.Vector3())));
    m.body.position.addScaledVector(forward, d.w.sit);
    m.body.position.y += d.seatLift * d.w.sit;
  }
  if (c.sled) sledBody(m, d, c);
  m.body.scale.y = c.moving || seat ? 1 : 1 + Math.sin(now * 2.6) * 0.012;
  m.body.rotation.z = c.act?.kind === "shiver" ? (Math.floor(c.act.t / 0.07) % 2 ? 0.04 : -0.04) : 0;
  // 헤롱헤롱: 몸이 빙글 비틀거리고 고개가 돈다 (들어갈 때·끝날 때 서서히)
  const len = c.dizzyLen ?? SNOW_DIZZY_SEC, dz = c.dizzyT == null ? 0 : smooth01(c.dizzyT, 0, 0.2) * (1 - smooth01(c.dizzyT, len - 0.4, len)), D = SNOW_DIZZY, K = SNOW_KNOCK;
  const fall = c.knock && c.dizzyT != null ? smooth01(c.dizzyT, 0, K.fall) * (1 - smooth01(c.dizzyT, len - K.up, len - 0.1)) : 0, sw = D.sway * (1 - fall * (1 - K.sway));
  m.body.rotation.z += Math.sin(now * D.speed) * sw * dz; m.body.rotation.x = Math.cos(now * D.speed) * sw * 0.6 * dz - K.angle * fall;
  m.body.position.y += (K.lift + d.knockLift) * fall;
  if (dz > 0.01) turnBone(d.bones.head, m.root, new THREE.Vector3(0, 0, 1), Math.sin(now * D.speed * 1.5) * D.head * dz);
  dizzyStars(m, dz, now);
  const tp = c.throwBig ? null : c.throwP, TW = SNOW_THROW_POSE.twist;
  m.body.rotation.y = tp == null ? 0 : (walking ? SNOW_THROW_POSE.walkTwist : 1) * (TW[0] * smooth01(tp, -SNOW_THROW_WINDUP_SEC, -SNOW_THROW_POSE.backAt) + (TW[1] - TW[0]) * smooth01(tp, -SNOW_THROW_POSE.backAt, 0)) * (1 - smooth01(tp, 0.25, SNOW_THROW_POSE.end));
  const e = c.eating, kArm = 1 - Math.exp(-dt * 10), both = twoHandFood(c), picking = picksFood(both);
  const consuming = e && c.hands.includes(e.h), drinking = consuming && e.h.item.kind === "drink";
  const sipPhase = drinking ? (e.t % eatingPeriod(e.h.item)) / eatingPeriod(e.h.item) : 0;
  // 컵을 먼저 올리고 고개가 천천히 다가간다. 한 모금 머문 뒤 고개와 컵을 함께 내린다.
  const lean = drinking ? smooth01(sipPhase, 0.08, 0.43) * (1 - smooth01(sipPhase, 0.72, 0.99)) : 0;
  d.drinkLean = ease(d.drinkLean ?? 0, lean, 1 - Math.exp(-dt * 8));
  const shownDrink = drinking ? m.food[e.h.side].shown : null;
  const consumed = shownDrink ? (shownDrink.stage * BITES + shownDrink.sub) / drinkSipCount : 0;
  const sipPose = drinking ? d.cupSip : null;
  const fullTilt = sipPose?.fullTilt ?? DOLL_SIP.fullTilt, emptyTilt = sipPose?.emptyTilt ?? DOLL_SIP.emptyTilt;
  const tilt = drinking && buildFood.rimRadius(e.h.item.id)
    ? (fullTilt + (emptyTilt - fullTilt) * consumed) * d.drinkLean : 0;
  d.drinkTilt = ease(d.drinkTilt ?? 0, tilt, 1 - Math.exp(-dt * 10));
  if (d.drinkLean > 0.001) turnBone(d.bones.head, m.root, new THREE.Vector3(1, 0, 0), DOLL_SIP.nod * d.drinkLean);
  // 한 입: 간식 쪽으로 고개를 살짝 숙이고, 입에 댄 동안 오물오물 끄덕인다
  const bite = consuming && !drinking ? d.arm[picking ? oppositeHand(e.h.side) : e.h.side].reach : 0;
  if (bite > 0.01) turnBone(d.bones.head, m.root, new THREE.Vector3(1, 0, 0), bite * (DOLL_BITE.nod + Math.max(0, Math.sin(e.t * 14)) * DOLL_BITE.chew * smooth01(bite, 0.8, 1)));
  if (gv > 0.01) turnBone(d.bones.head, m.root, new THREE.Vector3(1, 0, 0), GIVE.nod * gv);
  if (pv > 0.01) turnBone(d.bones.head, m.root, new THREE.Vector3(1, 0, 0), c.pet.style.nod * pv);
  // 팔 뼈를 돌려 흔드는 손: 앉아서 안녕, 또는 안녕 동작이 없는 인형이 서서 안녕 (빈 손으로. 오른손에만 들었으면 왼손)
  const freeSide = holdBall || holdsTongs(c.snow.s) || (c.hands.some((h) => h.side === "right") && !c.hands.some((h) => h.side === "left")) ? "left" : "right";
  const seatWave = seat && waving ? freeSide : null, boneWave = !A.wave && raise > 0.01 ? freeSide : null;
  // 순대 접시는 양쪽 어깨의 가운데를 기준으로 같은 높이에서 받친다.
  // 앉기 자세의 비대칭이나 어느 손에 주문이 들어왔는지가 접시 자세를 바꾸지 않게 한다.
  const trayHold = both?.item.id === "sundae" ? d.trayHold : null;
  d.trayCenter = null;
  if (trayHold) {
    m.root.updateWorldMatrix(true, true);
    d.trayCenter = m.root.worldToLocal(d.bones.arms.left.getWorldPosition(new THREE.Vector3()))
      .lerp(m.root.worldToLocal(d.bones.arms.right.getWorldPosition(new THREE.Vector3())), 0.5);
    d.trayCenter.y -= trayHold.down;
    d.trayCenter.z += trayHold.forward;
  }
  for (const side of ["left", "right"]) {
    const sign = side === "left" ? 1 : -1, h = c.hands.find((q) => q.side === side), held = h || both, f = m.food[side], a = d.arm[side];
    // 눈 놀이는 빈손일 때만 (서버가 확인): 뭉칠 때는 두 손, 눈덩이는 오른손에 든다
    const throwArm = side === "right" && !c.throwBig && c.throwP != null && c.throwP < SNOW_THROW_POSE.end;
    const snowArm = !held && (scoop || throwArm || bigOut || !!pushBall || !!hugBall || ((holdBall || holdsTongs(c.snow.s)) && side === "right"));
    const giving = gv > 0.01 && c.give.side === side, petting = pv > 0.01 && !!c.pet.hands[side];
    a.weight = ease(a.weight, held || snowArm || giving || petting || c.sled ? 1 : 0, kArm);
    const eating = held && e && e.h === held;
    a.pick = ease(a.pick, trayHold && eating && !h ? 1 : 0, kArm);
    a.reach = ease(a.reach, eating && (!picking || !h) ? eatingReach(e) : 0, kArm);
    const consumeReach = picking && h && eating ? eatingReach(e) : a.reach;
    // 보이는 그림은 손이 입에 닿는 순간에만 줄어든다. 손이 내려와 있을 때 다음에 들 높이를 정한다
    // 입에 두 번 댈 때마다 그때까지 먹은 만큼으로 바꾼다
    const contact = eating && consumeReach > 0.9 && !a.atMouth;
    if (!h) f.shown = null;
    else if (eating && h.item.id === "ttangkongppang") {
      const step = Math.max(h.stage * BITES, peanutMotion(e).step);
      f.shown = { item: h.item.id, stage: Math.floor(step / BITES), sub: step % BITES };
    }
    else if (f.shown?.item !== h.item.id || (!eating && f.shown.stage !== h.stage)) { f.shown = { item: h.item.id, stage: h.stage, sub: 0 }; a.bites = 0; }
    else if (contact && hasDrinkStages(h.item)) {
      // 각 모금이 입에 닿을 때 다음 모습으로 넘어간다.
      const sip = Math.floor(e.t / (h.item.eatSec / drinkSipCount)) + 1;
      const step = Math.min(drinkSipCount, Math.max(sip, h.stage * BITES, f.shown.stage * BITES + f.shown.sub));
      f.shown = { item: h.item.id, stage: Math.floor(step / BITES), sub: step % BITES };
    }
    else if (contact && ++a.bites % 2 === 0) f.shown = { item: h.item.id, stage: h.stage, sub: h.stage === f.shown.stage ? Math.max(f.shown.sub, biteOf(e, h)) : biteOf(e, h) };
    a.atMouth = eating && consumeReach > 0.9;
    if (h) a.tip = buildFood.tip(h.item.id, f.shown.stage, f.shown.sub);
    if (held && a.weight > 0.001 && d.bones.clavicles[side]) turnBone(d.bones.clavicles[side], m.root, new THREE.Vector3(0, 1, 0), -sign * (d.cupSip?.protract ?? 0.4) * a.reach * a.weight);
    if (a.weight > 0.001) {
      m.root.updateWorldMatrix(true, true);
      const shoulder = m.root.worldToLocal(d.bones.arms[side].getWorldPosition(new THREE.Vector3()));
      const head = m.root.worldToLocal(d.bones.head.getWorldPosition(new THREE.Vector3()));
      const mouth = m.root.worldToLocal(d.bones.head.localToWorld(d.mouthAnchor.clone()));
      // 컵 테두리·간식 끝·집은 조각 모두 현재 입 기준점으로 맞춘다.
      const sip = held?.item.kind === "drink" ? d.cupSip : null;
      const radius = held ? buildFood.rimRadius(held.item.id) : 0;
      const cupAngle = radius ? d.drinkTilt : 0;
      // 기울어진 컵에서 캐릭터 쪽 테두리가 입에 닿도록 손의 위치를 역산한다.
      const rimSign = sip?.rimSign ?? -1;
      const rimY = (a.tip ?? 0) * Math.cos(cupAngle) + rimSign * radius * Math.sin(cupAngle);
      const rimZ = -(a.tip ?? 0) * Math.sin(cupAngle) + rimSign * radius * Math.cos(cupAngle);
      // Hold in front of the chest; lift only the eating hand toward the mouth.
      a.target.set(shoulder.x + sign * 0.025, shoulder.y - 0.14, shoulder.z + 0.24);
      a.target.lerp(new THREE.Vector3(mouth.x, mouth.y - rimY, mouth.z - rimZ), a.reach);
      // 눈 뭉치기: 두 손을 발 앞 눈밭에 모으고 번갈아 토닥인다
      if (!held && scoop) a.target.set(sign * 0.07, SNOW_CROUCH.handY + Math.sin(now * 9 + (sign > 0 ? 0 : Math.PI)) * SNOW_CROUCH.pat, SNOW_CROUCH.handZ);
      if (!held && stamp && side === "right") a.target.set(sign * 0.06, SNOW_CROUCH.handY + SNOW_STAMP.up - Math.abs(Math.sin(now * SNOW_STAMP.speed)) * SNOW_STAMP.press, SNOW_CROUCH.handZ - 0.04);
      // 굴리기: 두 손을 눈덩이 뒤쪽 위에 대고 민다 (작을 때는 허리 높이 아래로 내려가지 않게)
      if (!held && pushBall) {
        const c0 = m.root.worldToLocal(pushBall.pos.clone()), R = pushBall.r;
        a.target.set(sign * Math.min(R * 0.75, SNOW_PUSH.wide), Math.max(SNOW_PUSH.minY, c0.y + R * 0.35), c0.z - R * 0.8);
      }
      // 들기: 두 손으로 눈덩이 양옆을 감싸 안는다 (큰 눈덩이는 팔이 닿는 데까지만 벌린다)
      if (!held && hugBall) {
        const c0 = m.root.worldToLocal(hugBall.pos.clone()), R = hugBall.r;
        if (overhead(R)) a.target.set(sign * Math.min(R * 0.5, SNOW_HUG.wide), c0.y - R * 0.8, c0.z); // 머리 위: 두 손으로 밑을 받친다
        else a.target.set(sign * Math.min(R * 0.9, SNOW_HUG.wide), c0.y, c0.z - R * 0.3);
      }
      if (!held && bigOut) a.target.set(shoulder.x + sign * SNOW_THROW_POSE.bigOut[0], shoulder.y + SNOW_THROW_POSE.bigOut[1], shoulder.z + SNOW_THROW_POSE.bigOut[2]);
      // 던지기: 들고 있던 자리 → 어깨 뒤 위로 젖히기 → 손을 떠나는 순간 앞으로 뻗기
      if (!held && throwArm) {
        const P = SNOW_THROW_POSE, out = sign; // 바깥 쪽 (오른팔은 -x)
        const back = new THREE.Vector3(shoulder.x + out * P.back[0], shoulder.y + P.back[1], shoulder.z + P.back[2]);
        const fwd = new THREE.Vector3(shoulder.x + out * P.fwd[0], shoulder.y + P.fwd[1], shoulder.z + P.fwd[2]);
        a.target.lerp(back, smooth01(c.throwP, -SNOW_THROW_WINDUP_SEC, -P.backAt)); a.target.lerp(fwd, smooth01(c.throwP, -P.backAt, 0));
      }
      if (both) {
        // 받칠 때는 두 손을 모으고, 봉지 음식은 반대 손만 용기 위에서 입까지 움직인다.
        const holdY = Math.max(head.y - 0.25, shoulder.y - 0.14), holdZ = head.z + d.mouth.z + 0.04;
        const shown = m.food[both.side].shown;
        const tip = buildFood.tip(both.item.id, shown?.stage ?? both.stage, shown?.sub ?? 0);
        a.target.set(sign * 0.12, holdY, holdZ);
        if (trayHold) a.target.copy(d.trayCenter).x += sign * trayHold.halfWidth;
        if (picking && !h && both.item.eatStyle === "toothpick") {
          // 용기 위 조각에 이쑤시개 끝을 대고(띄웠다가 찌른다) → 조각이 입에 닿게. 손은 조각 중심에서 이쑤시개 방향으로 food 만큼 뒤
          const P = d.toothpick, reachBite = P.reach ?? buildFood.pickedHeight(both.item.id), stab = e?.h === both ? toothpickMotion(e).stab : 0;
          const piece = (d.trayCenter?.clone() ?? new THREE.Vector3(0, holdY, holdZ + 0.04)).add(new THREE.Vector3(sign * P.piece[0], tip + P.piece[2] + P.hover * (1 - stab), P.piece[1]));
          const down = toothpickDir(TOOTHPICK_STAB, sign), toMouth = toothpickDir(P.mouth, sign);
          a.target.lerp(piece.addScaledVector(down, -reachBite), trayHold ? a.pick : 1);
          a.target.lerp(new THREE.Vector3(mouth.x, mouth.y, mouth.z + P.lips).addScaledVector(toMouth, -reachBite), a.reach);
          d.pickDir = down.lerp(toMouth, smooth01(a.reach, 0.1, 0.8)).normalize();
        } else if (picking && !h) {
          if (trayHold) {
            const pickup = d.trayCenter.clone(); pickup.x += sign * 0.06; pickup.y += tip + 0.015;
            a.target.lerp(pickup, a.pick);
          } else a.target.set(0.06 * sign, holdY + tip + 0.015, holdZ + 0.04);
          a.target.lerp(new THREE.Vector3(mouth.x, mouth.y - 0.045, mouth.z + 0.022), a.reach);
          if (both.item.id === "ttangkongppang") {
            const motion = e?.h === both ? peanutMotion(e) : null;
            const rest = new THREE.Vector3(sign * .13, holdY + .035, holdZ + .12);
            const pick = peanutPickPoint(motion?.piece ?? 0);
            const insideBag = new THREE.Vector3(pick.x, holdY + pick.y, holdZ + .12 + pick.z);
            a.target.copy(rest).lerp(insideBag, motion?.grab ?? 0);
            const breadTip = (motion?.half ? .047 : .085) * PEANUT_SCALE;
            a.target.lerp(new THREE.Vector3(mouth.x, mouth.y - breadTip * Math.cos(.15), mouth.z + breadTip * Math.sin(.15)), a.reach);
          }
        } else if (!picking) {
          const contactY = tip * Math.cos(cupAngle) + rimSign * radius * Math.sin(cupAngle);
          const contactZ = -tip * Math.sin(cupAngle) + rimSign * radius * Math.cos(cupAngle);
          a.target.lerp(new THREE.Vector3(mouth.x + sign * 0.085, mouth.y - contactY, mouth.z - contactZ), a.reach);
        }
      }
      // 간식 주기: 가슴 앞 음식에서 조각을 떼어(pinch) 발 앞 바닥으로 내린다
      if (giving) {
        const pinch = new THREE.Vector3(0, shoulder.y - 0.14, shoulder.z + 0.24), low = new THREE.Vector3(sign * 0.05, SNOW_CROUCH.handY + GIVE.hand[0], SNOW_CROUCH.handZ + GIVE.hand[1]);
        a.target.lerp(pinch.lerp(low, smooth01(c.give.t, GIVE.pinch, FEED_FOLLOW.giveSec - 0.1)), gv);
      }
      // 팔이 아주 짧은 인형(pet)은 동물 머리에 닿지 못하고 큰 머리 밑에 가려지므로, 손을 바깥(out)·위(up)로 내밀어 쓰다듬는 팔이 보이게 한다
      // 썰매: 양옆 꼬챙이를 쥔다
      if (c.sled && !held) { const hip = m.root.worldToLocal(d.bones.hips.getWorldPosition(new THREE.Vector3())), H = SLED_POSE.hand, tip = c.sledTip?.[side] ?? sledTip(Infinity); a.target.set(shoulder.x + sign * H[0], hip.y + H[1] + tip.y * 0.6, hip.z + tip.z + H[2]); }
      if (petting) { const p = m.root.worldToLocal(c.pet.hands[side].clone()); if (d.pet) { p.x += sign * d.pet.out; p.y += d.pet.up; } a.target.lerp(p, pv); }
      // 가슴·턱을 뚫고 올라가지 않게 앞으로 둥글게 돌아 올라온다
      a.target.z += Math.sin(Math.PI * a.reach) * (held?.item.kind === "drink" ? 0.11 : 0.05);
      a.solve(a.target, a.weight, !!held, held ? smooth01(a.reach, 0.05, 0.85) : 0);
      f.anchor.userData.face = eating && a.reach > 0.3 ? d.bones.head : null;
    } else if (side === seatWave) {
      turnBone(d.bones.arms[side], m.root, new THREE.Vector3(0, 0, 1), sign * (1.5 + Math.sin(now * 14) * 0.25));
    } else if (side === boneWave) {
      // 서서 안녕: 팔을 옆으로 들고(드는 만큼 서서히) 아래팔을 세워 좌우로 흔든다
      turnBone(d.bones.arms[side], m.root, new THREE.Vector3(0, 0, 1), sign * raise * DOLL_BONE_WAVE.arm);
      turnBone(d.bones.fore[side], m.root, new THREE.Vector3(0, 0, 1), sign * raise * (DOLL_BONE_WAVE.fore + Math.sin(now * 14) * DOLL_BONE_WAVE.swing));
    }
    const key = h ? `${h.item.id}:${f.shown.stage}.${f.shown.sub}` : "";
    if (key !== f.key) { f.key = key; f.anchor.clear(); if (h) f.anchor.add(buildFood(h.item.id, f.shown.stage, f.shown.sub)); }
  }
  updateTwoHandVisual(c, m);
  for (const side of ["left", "right"]) {
    const held = m.food[side].anchor.children[0];
    if (held?.userData.nativeFood) prioritizeFood(THREE, held, m.root);
  }
  if (m.biteFood?.userData.nativeFood) prioritizeFood(THREE, m.biteFood, m.root);
  drinkSteam.update(c, dt, buildFood.tip);
  updateSnowBall(c, m, scoop, holdBall);
}
// 헤롱헤롱 흔들림: 빠르기(라디안/초) · 몸 기울기 · 고개 기울기 (라디안). 별은 머리 위 반지름 r 로 spin 빠르기로 돈다
const SNOW_DIZZY = { speed: 7, sway: 0.12, head: 0.25, stars: 3, r: 0.2, spin: 4, size: 0.13 };
// 넘어지기 (큰 눈덩이): 뒤로 angle(라디안) 만큼 눕고 몸 두께만큼 lift(m) 띄운다. fall 초 동안 넘어지고, 끝나기 up 초 전부터 일어난다. 누워서는 덜 흔들린다(sway 배). 별은 누운 만큼 stars(m) 위로
const SNOW_KNOCK = { angle: 1.45, lift: 0.14, fall: 0.3, up: 0.7, sway: 0.4, stars: 0.3 };
const STAR_TEX = (() => {
  const cv = document.createElement("canvas"); cv.width = cv.height = 64; const g = cv.getContext("2d");
  g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 12 : 28; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.closePath();
  g.fillStyle = "#ffd84a"; g.fill(); g.lineWidth = 4; g.strokeStyle = "#3d3352"; g.stroke(); return new THREE.CanvasTexture(cv);
})();
/** 머리 위를 도는 별 (헤롱헤롱 dz > 0 일 때만) */
function dizzyStars(m, dz, now) {
  const D = SNOW_DIZZY;
  if (!m.stars) { m.stars = pivot(0, m.top - 0.05, 0, m.body); for (let i = 0; i < D.stars; i++) m.stars.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: STAR_TEX, transparent: true, depthWrite: false }))); }
  m.stars.visible = dz > 0.01; if (!m.stars.visible) return;
  // 누워도 별은 머리 둘레를 수평으로 돌고, 바닥에 묻히지 않게 얼굴 위로 띄운다 (몸 기준 '위' = (0, cos, -sin))
  const th = m.body.rotation.x, up = Math.min(1, Math.max(0, -th / SNOW_KNOCK.angle)) * SNOW_KNOCK.stars;
  m.stars.rotation.x = -th; m.stars.position.set(0, m.top - 0.05 + up * Math.cos(th), -up * Math.sin(th));
  m.stars.children.forEach((st, i) => { const a = now * D.spin + i * Math.PI * 2 / D.stars; st.position.set(Math.cos(a) * D.r, Math.sin(a * 2) * 0.03, Math.sin(a) * D.r); st.scale.setScalar(D.size * dz); });
}
const SNOW_BALL_M = new THREE.MeshToonMaterial({ color: 0xf7f9ff, gradientMap: ramp });
/** 눈덩이: 뭉치는 동안은 두 손 사이에서 커지고, 다 뭉치면 오른손에 든다 */
function updateSnowBall(c, m, scoop, holdBall) {
  if (!m.snowBall) { m.snowBall = new THREE.Mesh(SPH, SNOW_BALL_M); m.snowBall.castShadow = true; m.root.add(m.snowBall); }
  const b = m.snowBall; b.visible = scoop || holdBall; if (!b.visible) return;
  m.root.updateWorldMatrix(true, true);
  const r = m.food.right.anchor.getWorldPosition(new THREE.Vector3());
  if (scoop) {
    const k = Math.min(1, c.snow.t / SNOW_SCOOP_SEC), radius = SNOW_CROUCH.ball[0] + (SNOW_CROUCH.ball[1] - SNOW_CROUCH.ball[0]) * k;
    const mid = m.root.worldToLocal(r.lerp(m.food.left.anchor.getWorldPosition(new THREE.Vector3()), 0.5));
    b.scale.setScalar(radius); b.position.set(mid.x, Math.max(radius, mid.y - radius * 0.6), mid.z);
  } else {
    b.scale.setScalar(SNOW_CROUCH.ball[1]); b.position.copy(m.root.worldToLocal(r));
  }
}
const buildFood = await loadFoodSprites(THREE, MENU);
const drinkSteam = createDrinkSteam(THREE);
const [CAT_MODELS, DOGS] = await Promise.all([loadCats(THREE), loadDogs(THREE)]);
/** 털색·무늬·장모를 조합한 고양이 SD 인형 (발 = 원점, +z 를 본다) */
function buildCat(coat = "tabby") {
  const style = Object.hasOwn(CAT_COATS, coat) ? CAT_COATS[coat] : CAT_COATS.tabby;
  if (CAT_MODELS.has(coat)) return CAT_MODELS.create(coat);
  const root = new THREE.Group(), C = style.body, D = style.marking, W = style.bib;
  root.userData.coat = coat;
  const body = pivot(0, .2, 0, root);
  part(SPH, C, 0, 0, 0, body, .13, .12, .2);
  part(SPH, W, 0, -.035, .07, body, .09, .085, .13);
  if (style.pattern === "tabby") for (const z of [-.11, -.04, .03]) {
    const k = Math.sqrt(1 - (z / .2) ** 2);
    part(sgeo("stripe", () => new THREE.TorusGeometry(1, .13, 4, 14, Math.PI)), D, 0, 0, z, body, .13 * k + .004, .12 * k + .004, .12);
  }
  if (style.pattern === "calico") for (const side of [-1, 1]) {
    part(SPH, side < 0 ? D : 0xd89851, side * .114, .02, -.065, body, .026, .075, .085);
    part(SPH, side < 0 ? 0xd89851 : D, side * .119, -.015, .07, body, .022, .06, .06);
  }
  const head = pivot(0, .33, .17, root);
  part(SPH, C, 0, 0, 0, head, .14, .122, .125);
  part(SPH, W, 0, -.037, .083, head, .066, .046, .05);
  part(SPH, glowM(0xe2788f), 0, -.012, .127, head, .015, .01, .01);
  if (style.pattern === "tabby") for (const x of [-.028, 0, .028]) part(SPH, D, x, .075, .075, head, .011, .03, .02);
  if (style.pattern === "calico") for (const side of [-1, 1]) part(SPH, side < 0 ? D : 0xd89851, side * .08, .06, .015, head, .065, .07, .10);
  const eyes = [-1, 1].map((side) => part(SPH, glowM(INK), side * .052, .012, .104, head, .018, .026, .012));
  const ears = [-1, 1].map((side) => {
    const group = pivot(side * .085, .12, -.01, head);
    const outer = part(sgeo("ear", () => new THREE.ConeGeometry(1, 1, 4)), C, 0, 0, 0, group, .062, .12, .04); outer.rotation.z = -side * .3;
    const inner = part(sgeo("ear", null), glowM(PINK), -side * .002, -.01, .022, group, .034, .075, .02); inner.rotation.z = -side * .3;
    return { group, side };
  });
  const mouth = part(SPH, glowM(0x8a3a4a), 0, -.065, .1, head, .022, .001, .012);
  const fangs = pivot(0, -.065, .116, head); fangs.visible = false;
  for (const side of [-1, 1]) { const fang = part(sgeo("catFang", () => new THREE.ConeGeometry(1, 1, 5)), glowM(0xfff8e8), side * .012, 0, 0, fangs, .005, .018, .005); fang.rotation.z = Math.PI; }
  const legs = [[1,1],[-1,1],[1,-1],[-1,-1]].map(([side,front]) => {
    const group = pivot(side * .065, .16, front * .11, root); group.userData.f = front;
    part(sgeo("catLeg", () => new THREE.CylinderGeometry(.032, .03, .16, 8).translate(0, -.08, 0)), C, 0, 0, 0, group);
    part(SPH, W, 0, -.158, .01, group, .038, .025, .045); return group;
  });
  const tail = []; let parent = pivot(0, .04, -.18, body);
  for (let i = 0; i < 4; i++) {
    part(sgeo("tail", () => new THREE.CylinderGeometry(.022, .027, .085, 8).translate(0, .042, 0)), style.pattern === "tabby" && i % 2 ? D : C, 0, 0, 0, parent);
    tail.push(parent); parent = pivot(0, .08, 0, parent);
  }
  head.scale.setScalar(1.12); root.scale.setScalar(1.15); outline(root);
  return { root, body, head, eyes, mouth, legs, tail, ears, fangs };
}
// 고양이 자세 (y 몸 높이 · bp 몸 기울기 · hy/hz 머리 · hp/hr 머리 숙임/갸웃 · fh/bh 앞/뒷다리 뿌리 · fl/bl 다리 각도 · fs/bs 다리 길이 · tt/tc 꼬리 들기/말기 · eye 눈 뜸 · mouth · paw 앞발 들기)
const CP_STAND = { y: 0.2, bp: 0, bz: 0, hy: 0.33, hz: 0.17, hp: 0, hr: 0, fh: 0.16, bh: 0.16, fl: 0, bl: 0, fs: 1, bs: 1, tt: 0.9, tc: 0.25, eye: 1, mouth: 0, paw: 0, ears: 0, arch: 0 };
const CP_SIT = { ...CP_STAND, y: 0.2, bp: -0.6, bz: -0.05, hy: 0.4, hz: 0.1, bh: 0.08, bl: -1.4, bs: 0.6, tt: 2.3, tc: 0.35 };
// 꼬리를 곧게 세우고 끝을 앞으로 (반가울 때)
const CP_TAIL_UP = { ...CP_STAND, hp: -0.08, tt: 0.08, tc: -0.3 };
const CP_HISS = { ...CP_STAND, y: 0.23, bp: -0.12, hy: 0.35, hz: 0.13, hp: -0.22, tt: 0.35, tc: 0.08, eye: 0.65, mouth: 0.85, ears: 0.85, arch: 0.22 };
const CAT_POSE = {
  stand: CP_STAND, walk: CP_STAND, run: { ...CP_STAND, hz: 0.19, tt: 1.3, tc: 0.1 }, hop: { ...CP_STAND, tt: 0.4 }, sit: CP_SIT,
  loaf: { ...CP_STAND, y: 0.13, hy: 0.25, fh: 0.06, bh: 0.06, fs: 0.3, bs: 0.3, tt: 2.1, tc: 0.55, eye: 0.85 },
  sleep: { ...CP_STAND, y: 0.11, hy: 0.16, hz: 0.15, hp: 0.6, hr: 0.4, fh: 0.05, bh: 0.05, fs: 0.25, bs: 0.25, tt: 2.4, tc: 0.75, eye: 0.12 },
  groom: { ...CP_SIT, hp: 0.5, hr: 0.35, paw: -1.6, eye: 0.4 },
  stretch: { ...CP_STAND, y: 0.18, bp: 0.35, bz: 0.02, hy: 0.19, hz: 0.25, hp: -0.15, fh: 0.1, fl: -1.1, tt: 0.5, tc: 0, eye: 0.3 },
  meow: { ...CP_SIT, hp: -0.45, mouth: 1 },
  hiss: CP_HISS, hissWalk: CP_HISS, hissBackstep: { ...CP_HISS, hp: -0.1 },
  backstep: { ...CP_STAND, hz: 0.14, tt: 0.65 },
  // 바닥에 놓인 간식: 앞을 낮추고 코를 바닥까지 숙인다 (냠냠 끄덕임·입은 poseCat 에서)
  // 쓰다듬 받기: 앉아서 눈을 감고 고개를 들어 손에 기댄다 (천천히 좌우로 기대는 건 poseCat 에서)
  petted: { ...CP_SIT, hp: -0.3, eye: 0.1, ears: 0.15, tt: 2.0 },
  eat: { ...CP_STAND, y: 0.17, bp: 0.3, hy: 0.17, hz: 0.25, hp: 0.85, tt: 1.2, tc: 0.3, eye: 0.7 },
  // 애정 동작 (A-3b, shared CAT_LOVE_ACTIONS). 시간에 따라 바뀌는 부분(입·눈·앞발·몸 기울기)은 poseCat 에서
  tailUpWalk: CP_TAIL_UP, trotMeow: { ...CP_TAIL_UP, hp: -0.2 }, rub: { ...CP_TAIL_UP, tt: 0.2 },
  rearMeow: { ...CP_SIT, y: 0.24, bp: -1.0, hy: 0.5, hz: 0.06, hp: -0.3, fh: 0.24, fl: -1.3 },
  purrSit: { ...CP_SIT, hp: 0.05, eye: 0.15, ears: 0.15 }, slowBlink: CP_SIT, knead: { ...CP_SIT, hp: 0.08, eye: 0.45, ears: 0.1 }, headBump: CP_SIT,
  roll: { ...CP_STAND, y: 0.13, hy: 0.25, fh: 0.06, bh: 0.06, fs: 0.45, bs: 0.45, fl: -0.5, bl: 0.4, tt: 2.1, tc: 0.55, eye: 0.85 },
};

/** 다른 사람의 꾸미기 조합: 인형을 정하는 머리 모양(첫 칸)만 읽는다 */
const parseLook = (key) => ({ ...DEFAULT_LOOK, hair: String(key || "").split(".")[0] });

// 방향 이름은 서버와 같은 세계 방향 (down = +z, right = +x)
const yawOf = (f) => { const v = FACE_VEC[f] || FACE_VEC.down; return Math.atan2(v[0], v[1]); };
const turn = (a, b, k) => { const d = ((b - a) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI; return a + d * Math.min(1, k); };
const ease = (a, b, k) => a + (b - a) * Math.min(1, k);

/**
 * 사람 자세: 자리·방향·폴짝 흔들림을 정하고, 걷기 · 앉기 · 들기/먹기 · 손 흔들기 · 폴짝 · 덜덜 동작은 poseDoll 이 고른다.
 * c = 나(player) 또는 다른 사람: { model, pos, facing, yaw, hop, moving, walkT, seat(벤치), hands[{item, side, stage}], eating{h, t}, act{kind, t} }
 */
function posePerson(c, dt, now) {
  const m = c.model, seat = c.seat;
  showSled(c, m);
  if (c.sled) { poseSledder(c, m, dt, now); return; }
  let yaw = c.aimYaw ?? yawOf(c.facing), y = c.pos.y;
  if (seat) { yaw = seat.yaw; y = seat.group.position.y + 0.16 + (seat.sitLift ?? 0.046); }
  c.yaw = turn(c.yaw, yaw, dt * 14);
  // jump 동작이 있는 인형은 동작이 직접 뛰므로 몸 전체를 튀기지 않는다
  const [ox, oy] = c.act?.kind === "jump" && m.doll.act.jump ? [0, 0] : actOffset(c.act, !!seat), hopY = c.hop > 0 ? Math.sin((1 - c.hop / 0.45) * Math.PI) * 0.22 : 0;
  const seatedAt = seat?.slots.reduce((best, slot) => Math.hypot(slot.x - c.pos.x, slot.z - c.pos.z) < Math.hypot(best.x - c.pos.x, best.z - c.pos.z) ? slot : best);
  m.root.position.set(seatedAt?.x ?? c.pos.x, y + hopY + oy * ART, seatedAt?.z ?? c.pos.z).addScaledVector(camRight, ox * ART * 1.5); m.root.rotation.y = c.yaw;
  if (c.pet && !seat) m.root.position.addScaledVector(c.pet.lean, c.pet.k); // 쓰다듬을 때 손이 닿게 반걸음 다가서거나, 너무 붙어 있으면 물러선다
  // 배가 앞으로 둥글게 나온 인형은 그만큼 더 물러선다 (pet.back m, 일어선 고양이 가슴에 배가 묻히지 않게)
  const petBack = c.pet && !seat ? m.doll?.pet?.back ?? 0 : 0;
  if (petBack) { const a = c.pet.animal.pos, len = Math.hypot(a.x - c.pos.x, a.z - c.pos.z) || 1; m.root.position.x -= (a.x - c.pos.x) / len * petBack * c.pet.k; m.root.position.z -= (a.z - c.pos.z) / len * petBack * c.pet.k; }
  poseDoll(c, m, dt, now, seat);
}
/** 썰매·꼬챙이 모델은 처음 탈 때 만들어 인형에 붙여 두고, 내리면 숨긴다. 썰매 색은 이름으로 정해 누구 화면에서나 같다 */
function showSled(c, m) {
  if (c.sled && !m.sled) {
    const S = window.ParkSledRental, name = c === player ? state.nick : c.nickname || "";
    let h = 0; for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    m.sled = S.buildSled(THREE, S.SLED_COLORS[h % S.SLED_COLORS.length]); m.root.add(m.sled);
    m.picks = { left: S.buildPick(THREE), right: S.buildPick(THREE) }; m.root.add(m.picks.left, m.picks.right);
    m.sled.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }
  if (m.sled) m.sled.visible = m.picks.left.visible = m.picks.right.visible = !!c.sled;
}
// 범퍼카 쿵 (8-15): 눈가루가 사방으로 튀고 머리 위에 별이 잠깐 돌며 몸이 흔들린다. 세기(다가가던 빠르기)가 클수록 크게. 가까우면 쿵 소리
const SLED_BUMP_FX = { sec: 0.9, puffs: 14, shake: 0.09, hear: 14 };
function sledBumpFx(c, power) {
  const k = Math.min(1, 0.4 + power / 180);
  c.bumpFx = { t: 0, k };
  popText("쿵!", c.pos, 1.5);
  for (let i = 0; i < SLED_BUMP_FX.puffs; i++) {
    const a = (i / SLED_BUMP_FX.puffs) * Math.PI * 2 + rr(-0.2, 0.2);
    puff(new THREE.Vector3(c.pos.x + Math.cos(a) * 0.3, c.pos.y + 0.08, c.pos.z + Math.sin(a) * 0.3), { size: 0.035 + 0.03 * k, life: 0.6, rise: 0.3, op: 0.8, dx: Math.cos(a) * (0.8 + k), dz: Math.sin(a) * (0.8 + k) });
  }
  const d = c.pos.distanceTo(player.pos);
  if (d < SLED_BUMP_FX.hear) sound.play("bump", (0.35 + 0.5 * k) * (1 - d / SLED_BUMP_FX.hear));
}
const _UP = new THREE.Vector3(0, 1, 0);
/** 썰매 탄 사람: 썰매 위에 앉아 보는 쪽으로 돌고, 꼬챙이는 손에서 썰매 옆 얼음으로 내려 짚는다 */
function poseSledder(c, m, dt, now) {
  c.yaw = c.heading ?? turn(c.yaw, yawOf(c.facing), dt * 6);
  m.root.position.copy(c.pos); m.root.rotation.y = c.yaw;
  // 밀기: 서버 상태의 '남은 틱'이 다시 커지면 새로 밀기 시작. 그때부터 화면 시간으로 동작을 돌린다
  c.strokeAnim ??= { left: { t: Infinity, last: 0 }, right: { t: Infinity, last: 0 }, back: { t: Infinity, last: 0 } };
  c.sledTip ??= {};
  ["left", "right", "back"].forEach((side, i) => { const a = c.strokeAnim[side], v = c.strokeVals?.[i] ?? 0; if (v > a.last) a.t = 0; else a.t += dt * TICK_RATE; a.last = v; });
  // 뒤로 밀기 중에는 두 손이 함께 뒤로 민다
  const backing = c.strokeAnim.back.t < SLED_STROKE_TICKS;
  for (const side of ["left", "right"]) c.sledTip[side] = backing ? sledTip(c.strokeAnim.back.t, true) : sledTip(c.strokeAnim[side].t);
  poseDoll(c, m, dt, now, SLED_SEAT);
  // 쿵: 몸이 흔들리고 별이 돈다
  const fx = c.bumpFx; let fk = 0;
  if (fx) { fx.t += dt; fk = fx.k * (1 - smooth01(fx.t, 0.15, SLED_BUMP_FX.sec)); if (fx.t >= SLED_BUMP_FX.sec) c.bumpFx = null; }
  m.body.rotation.z += Math.sin(now * 38) * SLED_BUMP_FX.shake * fk;
  dizzyStars(m, Math.min(1, fk * 1.4), now);
  m.root.updateWorldMatrix(true, true);
  const hip = m.root.worldToLocal(m.doll.bones.hips.getWorldPosition(new THREE.Vector3())), T = SLED_POSE.tip;
  for (const [side, sign] of [["left", 1], ["right", -1]]) {
    const hand = m.root.worldToLocal(m.food[side].anchor.getWorldPosition(new THREE.Vector3())), pick = m.picks[side];
    const tip = c.sledTip[side]; pick.position.set(hand.x + sign * T[0], tip.y, hip.z + tip.z);
    pick.quaternion.setFromUnitVectors(_UP, hand.sub(pick.position).normalize());
  }
}
function dressPlayer() { if (player.model) dropModel(player.model); player.model = buildPerson(state.look); scene.add(player.model.root); }

/** 고양이 자세: 자세값을 부드럽게 옮겨 가고, 걷기·뛰기는 대각선 다리를 함께 흔든다. c = 동물 하나 { model, pos, facing, yaw, pp, action, animT } */
function poseCat(c, dt, now) {
  const m = c.model;
  // 애정 동작(A-3b)이 아직 없는 모델은 가장 가까운 기본 동작으로
  const action = catActionFor(c.action, (name) => (m.gltf ? m.clips.includes(name) : name in CAT_POSE));
  if (m.gltf) {
    c.yaw = c.yawLock ?? turn(c.yaw, yawOf(c.facing), dt * 10);
    m.root.position.copy(c.pos); m.root.rotation.y = c.yaw;
    m.update(action, dt); return;
  }
  const P = CAT_POSE[action] || CP_SIT, q = c.pp, k = dt * 9;
  for (const key in P) q[key] = ease(q[key], P[key], k);
  c.yaw = turn(c.yaw, yawOf(c.facing), dt * 10);
  const backwards = action === "hissBackstep" || action === "backstep", cautious = backwards || action === "hissWalk";
  const hissing = action === "hiss" || action === "hissWalk" || action === "hissBackstep";
  const moving = cautious || ["walk", "run", "hop", "tailUpWalk", "trotMeow"].includes(action), fq = cautious ? 1.6 : action === "run" ? 6.5 : action === "hop" ? 5 : 3.2, sw = moving ? Math.sin(c.animT * Math.PI * 2 * fq) * (backwards ? -1 : 1) : 0, amp = cautious ? 0.22 : action === "run" ? 0.85 : 0.55;
  const hop = action === "hop" ? Math.abs(Math.sin(c.animT * Math.PI * 2.5)) * 0.12 : action === "run" ? Math.abs(sw) * 0.03 : 0;
  // 애정 동작: 몸 비비기는 몸을 옆으로 기울이고, 뒹굴기는 몸 전체를 옆으로 굴린다 (앞뒤 축)
  const loveK = (c.animT % 3) / 3, roll = action === "roll" ? 1.15 + 0.15 * Math.sin(c.animT * 4) : 0;
  m.root.position.set(c.pos.x, c.pos.y + hop + roll * 0.07, c.pos.z); m.root.rotation.set(0, c.yaw, roll);
  m.body.rotation.z = action === "rub" ? 0.15 * (0.5 - 0.5 * Math.cos(c.animT * Math.PI * 2 / 2.4)) : 0;
  m.body.position.set(0, q.y, q.bz); m.body.rotation.x = q.bp; m.body.scale.y = 1 + q.arch + (action === "sleep" || action === "loaf" ? Math.sin(now * 1.8) * 0.03 : 0);
  const nibble = action === "eat" ? Math.max(0, Math.sin(now * 19)) : 0;
  m.head.position.set(0, q.hy, q.hz); m.head.rotation.x = q.hp - nibble * 0.1; m.head.rotation.z = q.hr + (action === "sit" ? Math.sin(now * 0.9) * 0.08 : action === "petted" ? Math.sin(now * 1.6) * 0.16 : 0);
  m.legs.forEach((g, i) => { const front = g.userData.f > 0, pair = i === 0 || i === 3 ? 1 : -1;
    g.position.y = front ? q.fh : q.bh; g.position.z = (front ? 0.11 : -0.11) + q.bz; g.scale.y = front ? q.fs : q.bs;
    g.rotation.x = (front ? q.fl : q.bl) + sw * amp * pair + (i === 0 ? q.paw + (action === "groom" ? Math.sin(now * 10) * 0.25 : 0) : 0); });
  m.tail.forEach((g, i) => { g.rotation.x = i ? -q.tc : -q.tt; g.rotation.z = i ? 0 : Math.sin(now * (action === "sleep" ? 0.8 : 2)) * (moving ? 0.15 : 0.3); });
  const blink = Math.sin(now * 0.7) > 0.985 ? 0.1 : 1;
  for (const e of m.eyes) e.scale.y = 0.026 * Math.min(q.eye, blink);
  // 냐옹 종종걸음·상체 들어 냐옹은 두 번 운다, 천천히 깜빡이기는 3초에 한 번 천천히 감았다 뜬다, 머리 박치기는 두 번 민다
  const pulse = (t, c0, w) => Math.exp(-(((t - c0) / w) ** 2));
  const meowing = action === "trotMeow" ? pulse((c.animT % 0.8) / 0.8, 0.2, 0.08) + pulse((c.animT % 0.8) / 0.8, 0.7, 0.08) : action === "rearMeow" ? pulse((c.animT % 2.2) / 2.2, 0.42, 0.07) + pulse((c.animT % 2.2) / 2.2, 0.6, 0.08) : 0;
  if (action === "slowBlink") for (const e of m.eyes) e.scale.y = 0.026 * Math.max(0.08, 1 - Math.exp(-(((loveK - 0.45) / 0.12) ** 2)));
  if (action === "headBump") m.head.rotation.x -= 0.3 * (pulse((c.animT % 1.6) / 1.6, 0.28, 0.1) + pulse((c.animT % 1.6) / 1.6, 0.68, 0.1));
  if (action === "purrSit") { m.body.scale.y += Math.sin(now * 28) * 0.008; m.head.rotation.z += Math.sin(now * 2) * 0.12; }
  if (action === "knead") m.legs.forEach((g, i) => { if (g.userData.f > 0) g.rotation.x = -0.9 * Math.max(0, Math.sin(c.animT * Math.PI * 2 + (i === 0 ? 0 : Math.PI))); });
  m.mouth.scale.y = 0.001 + (q.mouth + nibble * 0.4 + Math.min(1, meowing)) * 0.018;
  m.ears.forEach(({ group, side }) => { group.rotation.z = -side * q.ears; group.rotation.x = -q.ears * 0.4; });
  m.fangs.visible = hissing;
}

// ───────── 이모티콘 (5-4·5-5): 머리 위 말풍선, 안녕=손 흔들기, 하하=폴짝, 추워=덜덜. 목록·순서는 shared/data/emotes.json ─────────
const EMOTES = EMOTE_DEFS.map((e) => [e.id, localized(e.name), e.action]);
const EMOTE_IX = new Map(EMOTES.map((e, i) => [e[0], i])), ACT_SEC = { wave: 1.6, jump: 0.76, shiver: 1.5 };
const emoteFrame = (i) => `${i * 100 / (EMOTES.length - 1)}% 0`;
function showBubble(b, i) { b.style.backgroundPosition = emoteFrame(i); b.classList.remove("hidden", "out", "pop"); void b.offsetWidth; b.classList.add("pop"); }
/** 캐릭터 c 머리 위에 이모티콘 (늦게 들어와서 본 것은 남은 시간만큼만) */
function showEmote(c, id, remainingMs) {
  const i = EMOTE_IX.get(id); if (i === undefined) return;
  c.emote = { t: 0, dur: remainingMs / 1000 }; c.act = EMOTES[i][2] && remainingMs > EMOTE_SHOW_MS - 300 ? { kind: EMOTES[i][2], t: 0 } : null; showBubble(c.bubble, i);
}
function updateEmoteOf(c, dt) {
  if (c.emote && (c.emote.t += dt) >= c.emote.dur) { c.emote = null; c.bubble.classList.add("hidden"); } else if (c.emote && c.emote.t > c.emote.dur - 0.3) c.bubble.classList.add("out");
  if (c.act && (c.act.t += dt) >= ACT_SEC[c.act.kind]) c.act = null;
}
/** 동작에 따른 흔들림 (예전 도트 시트 픽셀 단위): 폴짝은 위로, 덜덜은 좌우 1px */
function actOffset(a, seated) {
  if (!a) return [0, 0];
  if (a.kind === "jump") return seated ? [0, 0] : [0, Math.round(10 * Math.sin(Math.PI * ((a.t % 0.38) / 0.38)))];
  if (a.kind === "shiver") return [Math.floor(a.t / 0.07) % 2 ? 1 : -1, 0];
  return [0, 0];
}

// ───────── 상태 ─────────
// 내 캐릭터는 서버와 같은 고정 틱(TICK_SEC)·같은 step() 으로 움직이고(px), 화면은 직전 틱~현재 틱 사이를 보간한다
const spawn = layer("spawns").objects[0];
const state = { mode: "boot", look: { ...DEFAULT_LOOK }, nick: "", idle: 0 };
try { const s = JSON.parse(localStorage.getItem("parkPixel3d") || "{}"); if (typeof s.look?.hair === "string") state.look = { ...DOLL_PICKS.find((p) => dollKind(p.look) === dollKind(s.look)).look }; } catch {}
const save = () => { try { localStorage.setItem("parkPixel3d", JSON.stringify({ look: state.look })); } catch {} };
const newChar = (shadowW = 0.85) => ({ model: null, pos: new THREE.Vector3(), facing: "down", yaw: 0, hop: 0, moving: false, walkT: 0, seat: null, hands: [], handsKey: "", eating: null, act: null, emote: null, eatSaid: -1, snow: { s: "", t: 0, puffT: 0 }, shadow: makeShadow(shadowW) });
const player = Object.assign(newChar(), { tag: $("tag"), bubble: $("emoteBubble") });
state.pos = player.pos;
// body: 썰매를 탄 동안의 썰매 상태 (shared SledBody, 8-14). prevH = 직전 틱 썰매 각도 (화면 보간)
const sim = { prev: { x: spawn.x, y: spawn.y }, cur: { x: spawn.x, y: spawn.y }, facing: "down", moving: false, seated: false, body: null, prevH: 0 };
const placePlayer = (alpha) => { const x = sim.prev.x + (sim.cur.x - sim.prev.x) * alpha, y = sim.prev.y + (sim.cur.y - sim.prev.y) * alpha; player.pos.set(x / 32, standY(x / 32, y / 32, player.sled), y / 32); };
placePlayer(1); dressPlayer();

const FACE_VEC = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0], "down-left": [-1, 1], "down-right": [1, 1], "up-left": [-1, -1], "up-right": [1, -1] };
const toFacing = (v) => (FACINGS.includes(v) ? v : "down");
const toCatAction = (v) => ([...CAT_ACTIONS, ...CAT_LOVE_ACTIONS, ...DOG_ACTIONS, ...DOG_LOVE_ACTIONS].includes(v) ? v : "stand");

// ───────── 서버 연결: 로그인 토큰으로 채널(ParkRoom)에 들어가 상태를 받는다. 다른 사람·고양이는 서버 시간 기준으로 조금 과거를 보간해서 그린다 ─────────
const net = { room: null, user: null, token: "", status: "off", leaveReason: undefined, leaveCode: undefined, clock: new ServerClock(), lag: new LagSim(LAG_MS), prediction: new Prediction(), corrections: 0, lastCorrection: 0, health: "checking" };
const remotes = new Map(), animals = new Map();
const myView = () => net.room?.state?.players?.get(net.room.sessionId);
const serverTick = () => net.room?.state?.tick ?? 0;
// 발밑 충돌 대상 (서버 othersOf 와 같게): 썰매를 탔으면 썰매 탄 사람끼리만, 걸으면 걷는 사람끼리만
// 레이스 중인 사람(8-18)은 다른 사람과 부딪히지 않는다: 내가 레이스 중이면 아무도, 아니면 레이스 중인 사람은 빼고
const othersLatest = () => { const riding = !!myView()?.sled; if (myView()?.race) return []; return [...remotes.values()].filter((r) => !!r.latest.sled === riding && !r.latest.race).map((r) => r.latest); };
const online = () => net.status === "online";
function send(type, payload) { const room = net.room; if (online()) net.lag.run(() => { if (net.room === room && online()) room.send(type, payload); }); }

/** 플레이어 한 명의 이모티콘 변화 감지. emoteTick 이 바뀌면 새 이모티콘 (늦게 들어왔으면 남은 시간만큼) */
function emoteWatcher(room) {
  let seen = 0;
  return (p) => {
    if (p.emoteTick === seen) return null; seen = p.emoteTick;
    const remainingMs = EMOTE_SHOW_MS - (room.state.tick - p.emoteTick) * TICK_MS;
    return p.emote && remainingMs > 0 ? { id: p.emote, remainingMs } : null;
  };
}
function addRemote(sessionId, p) {
  const tag = document.createElement("div"), bubble = document.createElement("div"); tag.className = "tag other"; bubble.className = "ebub other hidden"; document.body.append(tag, bubble);
  const r = Object.assign(newChar(), { sessionId, look: null, nickname: p.nickname, tag, bubble, buffer: new SnapshotBuffer(), latest: { x: p.x, y: p.y }, px: { x: p.x, y: p.y } });
  r.pos.set(p.x / 32, heightAt(p.x / 32, p.y / 32), p.y / 32); tag.textContent = p.nickname;
  remotes.set(sessionId, r); return r;
}
function setRemoteLook(r, key) {
  if (key === r.look) return; r.look = key;
  if (r.model) dropModel(r.model);
  r.model = buildPerson(parseLook(key)); r.model.root.userData.remote = r; scene.add(r.model.root);
}
/** 사람 모델을 치운다. 인형을 복제할 때 생긴 뼈대 텍스처는 GPU 에 남으므로 직접 해제한다 (모양·재질은 원본과 함께 쓰니 그대로) */
function dropModel(model) {
  drinkSteam.dispose(model);
  scene.remove(model.root); model.doll?.mixer.stopAllAction();
  for (const o of [model.sled, model.picks?.left, model.picks?.right]) o?.traverse((q) => q.geometry?.dispose());
  model.root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.dispose(); });
  if (model.biteFood && !model.biteFood.userData.nativeFood) for (const mesh of model.biteFood.children) mesh.material.dispose();
}
function removeRemote(id) { const r = remotes.get(id); if (!r) return; if (r.model) dropModel(r.model); scene.remove(r.shadow); r.tag.remove(); r.bubble.remove(); remotes.delete(id); }
function addAnimal(id, a) {
  const c = { id, name: a.name, kind: a.kind, coat: a.coat, model: a.kind === "dog" ? DOGS.create(a.coat) : buildCat(a.coat), pos: new THREE.Vector3(a.x / 32, heightAt(a.x / 32, a.y / 32), a.y / 32), px: { x: a.x, y: a.y }, facing: toFacing(a.facing), yaw: 0, pp: { ...CP_SIT }, action: "sit", animT: 0, zzz: 0, shadow: makeShadow(0.7),
    buffer: new SnapshotBuffer((s) => s), shownFx: a.fxTick, shownTreat: a.treatTick, shownPet: a.petTick };
  scene.add(c.model.root); animals.set(id, c); return c;
}
function removeAnimal(id) {
  const c = animals.get(id); if (!c) return;
  animalFeedback.forget(id);
  c.model.dispose?.();
  scene.remove(c.model.root); scene.remove(c.shadow); animals.delete(id);
}
function clearWorld() { for (const p of treatPieces) scene.remove(p.mesh); treatPieces.length = 0; for (const id of [...remotes.keys()]) removeRemote(id); for (const id of [...animals.keys()]) removeAnimal(id); for (const v of snowballs.values()) scene.remove(v.mesh); snowballs.clear(); for (const v of bigballs.values()) scene.remove(v.mesh); bigballs.clear(); for (const v of snowmen.values()) scene.remove(v.root); snowmen.clear(); for (const v of tongsViews.values()) { scene.remove(v.root); scene.remove(v.glow); } tongsViews.clear(); for (const v of duckViews.values()) scene.remove(v.root); duckViews.clear(); }

// 끊겼을 때 3분 안에 돌아오면 같은 캐릭터로 이어지게 (서버 RECONNECT_GRACE_SEC 동안 자리를 맡아 둔다).
// 휴대폰은 뒤로 간 페이지를 지웠다가 돌아올 때 새로 불러오기도 해서, 되돌아갈 열쇠(reconnectionToken)·계정을 이 탭(sessionStorage)에 적어 둔다
const RESUME_KEY = "parkResume";
function rememberSession() {
  const room = net.room;
  if (!room?.reconnectionToken || net.status !== "online") return;
  try { sessionStorage.setItem(RESUME_KEY, JSON.stringify({ room: room.reconnectionToken, user: net.user, token: net.token, nick: state.nick, at: Date.now() })); } catch {}
}
function forgetSession() { try { sessionStorage.removeItem(RESUME_KEY); } catch {} }
/** 페이지를 새로 불러왔을 때: 3분 안에 끊긴 자리가 있으면 캐릭터 고르기 없이 바로 그 자리로 */
async function resumeSavedSession() {
  let saved = null; try { saved = JSON.parse(sessionStorage.getItem(RESUME_KEY) || "null"); } catch {}
  if (!saved?.room || !(Date.now() - saved.at < RECONNECT_GRACE_SEC * 1000)) { forgetSession(); return false; }
  for (let tries = 0; tries < 3; tries++) {
    try {
      const room = await resumePark(saved.room);
      Object.assign(net, { user: saved.user, token: saved.token }); state.nick = saved.nick || ""; $("tag").textContent = state.nick;
      attachRoom(room); startPlay(); return true;
    } catch (err) { console.warn("[net] 이전 자리로 돌아가기 실패", err); await new Promise((r) => setTimeout(r, 1500)); }
  }
  forgetSession(); return false;
}
/** 자동 재접속이 포기한 뒤에도 3분이 지나기 전까지 2초마다 맡아 둔 자리로 되돌아가 본다 */
async function keepResuming(room, droppedAt) {
  const token = room.reconnectionToken;
  while (net.room === room && Date.now() - droppedAt < RECONNECT_GRACE_SEC * 1000) {
    await new Promise((r) => setTimeout(r, 2000));
    if (net.room !== room) return;
    try {
      const next = await resumePark(token);
      if (net.room !== room) { void next.leave(); return; }
      clearWorld(); follower.cancel(); pending = afterStand = null; tickAcc = 0;
      attachRoom(next); return;
    } catch (err) { console.info("[net] 다시 연결 시도 실패, 다시 해 봐요", err?.message ?? err); }
  }
  if (net.room !== room) return;
  forgetSession();
  Object.assign(net, { status: "offline", leaveCode: undefined, leaveReason: "disconnected" });
  clearWorld(); closeMenu(); closeHandMenu();
}

function attachRoom(room) {
  Object.assign(net, { room, status: "online", leaveReason: undefined, leaveCode: undefined, clock: new ServerClock(), prediction: new Prediction() });
  rememberSession();
  console.info(`[net] 채널 ${room.roomId} 접속 (${room.sessionId})`);
  const mine = () => net.room === room;
  const cb = stateCallbacks(room);
  cb.onAdd("players", (p, sessionId) => {
    if (!mine()) return;
    const emote = emoteWatcher(room);
    if (sessionId === room.sessionId) {
      let first = true;
      const emit = () => {
        if (!mine()) return;
        const e = emote(p); if (e) net.lag.run(() => { showEmote(player, e.id, e.remainingMs); sound.play("pop", 0.6); });
        // 콜백 시점의 값을 복사해 두고 지연 후 전달
        const st = ownState(p), isFirst = first; first = false;
        net.lag.run(() => mine() && onOwnState(st, isFirst));
      };
      emit(); cb.onChange(p, emit); return;
    }
    const r = addRemote(sessionId, p);
    const push = () => {
      if (!mine()) return;
      const e = emote(p); if (e) net.lag.run(() => showEmote(r, e.id, e.remainingMs));
      const snap = { t: room.state.tick * TICK_MS, x: p.x, y: p.y, facing: toFacing(p.facing), moving: p.moving, seated: p.seatId !== "", seatId: p.seatId, sled: p.sled || "", heading: p.heading, strokeL: p.strokeL, strokeR: p.strokeR, strokeB: p.strokeB, vx: p.vx, vy: p.vy, bumpTick: p.bumpTick, bumpPower: p.bumpPower };
      const look = p.look, nickname = p.nickname;
      net.lag.run(() => { r.latest = { x: snap.x, y: snap.y, sled: snap.sled, race: p.race || "", vx: snap.vx, vy: snap.vy }; r.buffer.push(snap); if (r.nickname !== nickname) r.tag.textContent = r.nickname = nickname; setRemoteLook(r, look); });
    };
    push(); cb.onChange(p, push);
  });
  // 매 틱 도착 시각으로 서버 시계를 맞춘다 (다른 사람 보간 기준)
  cb.listen("tick", (tick) => { const st = tick * TICK_MS; net.lag.run(() => mine() && net.clock.observe(st, performance.now())); });
  cb.onAdd("animals", (a, id) => {
    if (!mine()) return;
    const c = addAnimal(id, a);
    const push = () => { const snap = { t: room.state.tick * TICK_MS, x: a.x, y: a.y, facing: toFacing(a.facing), action: toCatAction(a.action), fx: a.fx, fxTick: a.fxTick, treat: a.treat, feeder: a.feeder, treatTick: a.treatTick, petter: a.petter, petTick: a.petTick, seat: a.seat || "", house: a.house || "" }; net.lag.run(() => c.buffer.push(snap)); };
    push(); cb.onChange(a, push);
  });
  cb.onRemove("animals", (_a, id) => net.lag.run(() => mine() && removeAnimal(id)));
  cb.onRemove("players", (_p, id) => net.lag.run(() => mine() && removeRemote(id)));
  room.onMessage(MSG.notice, (n) => net.lag.run(() => mine() && onNotice(n)));
  room.onMessage(MSG.dex, (m) => mine() && onDex(m));
  room.onMessage(MSG.bond, (m) => mine() && onBond(m));
  room.onMessage(MSG.affection, (m) => net.lag.run(() => mine() && onAffection(m)));
  room.onMessage(MSG.nameAnimal, (m) => mine() && onNameAnimal(m));
  room.onMessage(MSG.announce, (m) => mine() && typeof m?.text === "string" && showAnnouncement(m.text));
  let reconnectTimer, droppedAt = 0, gaveUp = false;
  room.onDrop(() => {
    if (!mine()) return;
    if (net.status !== "reconnecting") {
      clearTimeout(reconnectTimer); droppedAt = Date.now();
      reconnectTimer = setTimeout(() => { if (mine() && net.status === "reconnecting") { gaveUp = true; void room.leave(); } }, RECONNECT_GRACE_SEC * 1000);
    }
    net.status = "reconnecting";
    keys.clear(); follower.cancel(); pending = afterStand = null; steer = joy = look = null; drawJoy();
    sim.moving = false;
    closeMenu(); closeHandMenu();
  });
  room.onReconnect(() => {
    if (!mine()) return;
    // Wait for the restored full state before sending new movement inputs.
    room.onStateChange.once(() => {
      if (!mine()) return;
      clearTimeout(reconnectTimer);
      net.clock = new ServerClock();
      net.clock.observe(room.state.tick * TICK_MS, performance.now());
      const me = myView();
      if (me) {
        net.prediction.reset(me.seq);
        onOwnState(ownState(me), true);
      }
      net.status = "online"; rememberSession();
    });
  });
  room.onLeave((code) => {
    clearTimeout(reconnectTimer);
    if (!mine()) return;
    const leaveReason = code === CLOSE_CODE.duplicateLogin ? "duplicateLogin" : code === CLOSE_CODE.kicked ? "kicked" : "disconnected";
    // 자동 재접속이 한 번 거절됐다고(서버가 아직 이전 연결이 끊긴 걸 모를 때 등) 바로 포기하지 않는다. 3분 안이면 맡아 둔 자리로 계속 되돌아가 본다
    if (leaveReason === "disconnected" && !gaveUp && droppedAt && Date.now() - droppedAt < RECONNECT_GRACE_SEC * 1000) { void keepResuming(room, droppedAt); return; }
    forgetSession();
    Object.assign(net, { status: "offline", leaveCode: code, leaveReason });
    clearWorld(); closeMenu(); closeHandMenu();
    // 같은 계정으로 다른 창에서 들어와 끊겼으면 저절로 다시 들어가지 않고(서로 밀어내지 않게) 여기서 계속할지 묻는다
    if (leaveReason === "duplicateLogin") showDupLogin();
  });
}

/** 서버 상태 중 내 위치·입력 번호, 썰매를 탔으면 썰매 상태 (콜백 시점의 값을 복사) */
const ownState = (p) => ({ pos: { x: p.x, y: p.y }, seq: p.seq, body: p.sled ? { x: p.x, y: p.y, vx: p.vx, vy: p.vy, heading: p.heading, spin: p.spin, strokeL: p.strokeL, strokeR: p.strokeR, strokeB: p.strokeB } : null });
/** 서버가 확인해 준 내 위치: 처음이면 그 자리로(입장 위치는 서버가 정함), 아니면 남은 입력을 다시 적용해 예측 위치를 바로잡는다 */
let ghost = null;
function onOwnState(st, first) {
  if (ghost) ghost.position.set(st.pos.x / 32, heightAt(st.pos.x / 32, st.pos.y / 32) + 0.5, st.pos.y / 32);
  // 들어오면 공원 안쪽을 본다 (고르는 동안은 카메라를 보고 있었다)
  if (first && !st.body) { sim.prev = { ...st.pos }; sim.cur = { ...st.pos }; sim.facing = ENTRANCE_FACING; follower.cancel(); return; }
  // 썰매 (8-14): 처음 타면 서버가 놓은 자리·상태 그대로, 타는 동안은 서버 상태에 남은 꼬챙이 입력을 다시 적용한다
  if (st.body) {
    if (first || !sim.body) { sim.body = { ...st.body }; sim.prev = { ...st.pos }; sim.cur = { ...st.pos }; sim.prevH = st.body.heading; follower.cancel(); return; }
    const b = net.prediction.reconcileSled(st.body, st.seq, myGrid(), othersLatest()), err = Math.hypot(b.x - sim.cur.x, b.y - sim.cur.y);
    if (err > 0) { net.lastCorrection = err; net.corrections++; sim.prev = { x: sim.prev.x + b.x - sim.cur.x, y: sim.prev.y + b.y - sim.cur.y }; sim.cur = { x: b.x, y: b.y }; }
    sim.body = b; return;
  }
  sim.body = null;
  const c = net.prediction.reconcile(st.pos, st.seq, myGrid(), othersLatest(), mySpeed()), err = Math.hypot(c.x - sim.cur.x, c.y - sim.cur.y);
  if (err > 0) { net.lastCorrection = err; net.corrections++; sim.prev = { x: sim.prev.x + c.x - sim.cur.x, y: sim.prev.y + c.y - sim.cur.y }; sim.cur = { ...c }; }
}

/** 서버 알림: 손이 꽉 참·자리 다 참은 머리 위 말풍선, 나머지는 화면 안내 */
function onNotice(n) {
  if (n.code === "RACE_RECORDED" || n.code === "RACE_NAME_BAD") return onRaceRecordNotice(n);
  const item = n.item ? localized(MENU.get(n.item)?.name ?? { ko: n.item }) : "";
  const text = t(`notice.${n.code}`, { item });
  if (n.code === "HANDS_FULL" || n.code === "SEAT_FULL" || n.code === "SNOW_HANDS_BUSY" || n.code === "SNOW_ROLL_BLOCKED" || n.code === "SNOW_PUT_BLOCKED" || n.code === "SNOW_CARRY_EDGE" || n.code === "SNOW_TONGS_EDGE" || n.code === "SNOW_DUCK_BLOCKED" || n.code === "SLED_HANDS_BUSY") say(text); else toast(text, 3000);
  if (n.code === "ORDER_READY") { popText("야호!", player.pos, 1.9); sound.play("ready", 0.8); }
}

// 관리자 공지 (7-2): 화면 위 가운데 10초
let announceTimer = 0;
function showAnnouncement(text) {
  setText("announce", t("announce.prefix", { text })).classList.remove("hidden");
  clearTimeout(announceTimer); announceTimer = setTimeout(() => $("announce").classList.add("hidden"), 10_000);
}

// 소리 (6-2): 배경 음악(입장 후. 눈 놀이 구역은 따로), 가까운 트럭 조리 소리(입장 후), 간식 완성 띵동, 내 이모티콘 뽁. 음소거는 오른쪽 위 스피커 버튼
const sound = new ParkSound();
const SIZZLE_RANGE_PX = 320, SIZZLE_MAX = 0.6;
function applySound() { const s = getSettings(); sound.setVolume(s.volume, s.muted); $("muteBtn").textContent = s.muted ? "🔇" : "🔊"; }
function updateSound(dt) {
  let target = 0;
  if (state.mode === "play") for (const tr of trucks) {
    if (!net.room?.state?.trucks?.get(tr.id)?.cookingItem) continue;
    const b = tr.place.box, dx = Math.max(b.left - sim.cur.x, 0, sim.cur.x - b.right), dy = Math.max(b.top - sim.cur.y, 0, sim.cur.y - b.bottom);
    target = Math.max(target, (1 - Math.hypot(dx, dy) / SIZZLE_RANGE_PX) * SIZZLE_MAX);
  }
  sound.updateSizzle(target, dt);
  sound.updateMusic(state.mode === "play" && inSnowPlay(), dt);
}

// 오늘의 공원 (7-3): 미니맵 왼쪽, 오늘 방문자 수 + 인기 간식 3위. 1분마다 (좁은 화면은 한 줄)
async function refreshToday() {
  let s; try { s = await fetchStatsToday(); } catch { return; }
  const name = (id) => localized(MENU.get(id)?.name ?? { ko: id });
  const rows = s.topSnacks.map((x, i) => `<div class="row"><span class="ic" style="${foodIcon(x.item)}"></span><span>${t("stats.snackRow", { rank: i + 1, item: name(x.item), count: x.count })}</span></div>`).join("");
  const top = s.topSnacks[0];
  $("today").innerHTML = `<div class="full"><header>${t("stats.title")}</header><div>${t("stats.visitors", { visitors: s.visitors })}</div><small>${t("stats.topSnacks")}</small>${rows || `<small>${t("stats.noSnacks")}</small>`}</div>
    <div class="compact">${top ? t("stats.compact", { visitors: s.visitors, item: name(top.item) }) : t("stats.compactNoSnack", { visitors: s.visitors })}</div>`;
  $("today").classList.remove("hidden");
}
const say = (text) => popAt(text, player.pos, (player.model?.top ?? 1.4) + 0.45, "bub");

/** 손에 든 간식(서버 HeldFoodView 목록)을 화면용으로. 바뀌었으면 이전 목록을 돌려준다 */
function syncHands(c, hands) {
  const list = hands ? Array.from(hands) : [], sig = list.map((h) => `${h.hand}:${h.item}:${h.stage}:${h.eating ? 1 : 0}`).join(",");
  if (sig === c.handsKey) return null;
  const before = c.hands; let eatH = null; c.handsKey = sig;
  c.hands = list.map((h) => { const item = MENU.get(h.item); if (!item) return null; const o = { item, side: h.hand === "left" ? "left" : "right", stage: h.stage, eating: h.eating }; if (h.eating) eatH = o; return o; }).filter(Boolean);
  const same = eatH && c.eating && c.eating.h.item === eatH.item && c.eating.h.side === eatH.side;
  const elapsedAtJoin = eatH && (hasDrinkStages(eatH.item) || eatH.item.id === "ttangkongppang") ? eatH.stage * eatH.item.eatSec / 3 : 0;
  c.eating = eatH ? { h: eatH, t: same ? c.eating.t : elapsedAtJoin } : null; if (!same) c.eatSaid = -1;
  if (c.hands.length > before.length) c.hop = 0.45;
  return before;
}
/** 먹는 동안 '냠'·'호록'. 다 먹으면 폴짝 */
function foodFx(c, dt, before) {
  if (before && before.some((h) => h.eating) && c.hands.length < before.length) { c.hop = 0.45; popText("맛있다 ♥", c.pos, 1.9); }
  const e = c.eating; if (!e) return;
  e.t += dt;
  const peanut = e.h.item.id === "ttangkongppang" ? peanutMotion(e) : null;
  const bite = peanut ? peanut.piece * 2 + (peanut.phase >= .43 ? 1 : 0) + (peanut.phase >= .77 ? 1 : 0) : Math.floor(e.t);
  if (bite !== c.eatSaid && (peanut ? bite > 0 : e.t % 1 > 0.5)) { c.eatSaid = bite; popText(t(e.h.item.kind === "drink" ? "eat.sip" : "eat.bite"), c.pos, 1.8, 0.4); }
}

// ───────── 이동: 서버와 같은 step()·발밑 충돌·A* (shared). 클릭은 경로를 따라 8방향 입력으로 바꿔 보낸다 ─────────
const follower = new PathFollower();
// 시점 기울기 (라디안): 0.02 = 캐릭터 눈높이에서 정면으로 · 1.2 = 거의 내려다보기
// 0 아래 = 카메라는 눈높이에 둔 채 고개를 들어 올려다보기 (-1.3 ≈ 75°: 큰 크리스마스 트리 밑에서 꼭대기 별까지)
const PITCH = [-1.3, 1.2];
const view = { yawT: Math.PI / 4, pitchT: 0.62, distT: 13 }, DIST = [3, 26];
const VIEW_T = new THREE.Vector2(Math.SQRT1_2, Math.SQRT1_2), VIEW_R = new THREE.Vector2(Math.SQRT1_2, -Math.SQRT1_2);
const keys = new Set();
let tickAcc = 0, standRequested = false, afterStand = null, pending = null;
/** 세계 방향 벡터 → 8방향 입력 (22.5° 기준으로 나눔) */
const axisOf = (mx, mz) => { const l = Math.hypot(mx, mz); if (l < 1e-6) return NO_INPUT; mx /= l; mz /= l; return { x: Math.abs(mx) > 0.38 ? Math.sign(mx) : 0, y: Math.abs(mz) > 0.38 ? Math.sign(mz) : 0 }; };
/** WASD·방향키는 지금 시점 기준 (앞 = 화면 위쪽) */
function readKeys() {
  const f = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0), rg = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
  return f || rg ? axisOf(-VIEW_T.x * f + VIEW_R.x * rg, -VIEW_T.y * f + VIEW_R.y * rg) : NO_INPUT;
}
/** 누른 채 끌기: 손가락이 가리키는 땅 쪽으로 계속 걷는다 */
function steerInput() {
  if (!steer?.active) return NO_INPUT;
  setRay(steer.x, steer.y); const g = groundPoint(); if (!g) return NO_INPUT;
  const dx = g.x * 32 - sim.cur.x, dy = g.z * 32 - sim.cur.y; return Math.hypot(dx, dy) < 6 ? NO_INPUT : axisOf(dx, dy);
}
// 화면 아래쪽(CONTROL_ZONE.y 보다 아래)을 누르고 끌면: 왼쪽(CONTROL_ZONE.x 보다 왼쪽)은 조이스틱, 오른쪽은 시점 돌리기.
// 조이스틱은 누른 자리를 가운데로 반투명하게 뜨고, 끄는 쪽으로 걷는다 (WASD 처럼 시점 기준: 위 = 화면 위쪽).
// 위쪽을 끌면 지금처럼 손가락이 가리키는 땅 쪽으로 걷는다. 끌지 않고 떼면 어디서든 그곳으로 걸어가기
const CONTROL_ZONE = { x: 0.5, y: 0.6 }, JOY_R = 44, JOY_DEAD = 10; // 아래 40% 만 (화면 조작 안내 #ctrlGuide 도 이 값으로 칠한다)
const controlAt = (x, y) => (y <= innerHeight * CONTROL_ZONE.y ? null : x < innerWidth * CONTROL_ZONE.x ? "joy" : "look");
let joy = null;
function joyInput() {
  if (!joy?.active) return NO_INPUT;
  const dx = joy.x - joy.ox, dy = joy.y - joy.oy;
  return Math.hypot(dx, dy) < JOY_DEAD ? NO_INPUT : axisOf(VIEW_T.x * dy + VIEW_R.x * dx, VIEW_T.y * dy + VIEW_R.y * dx);
}
function drawJoy() {
  const el = $("joy"); el.classList.toggle("hidden", !joy?.active); if (!joy?.active) return;
  const dx = joy.x - joy.ox, dy = joy.y - joy.oy, k = Math.min(1, JOY_R / (Math.hypot(dx, dy) || 1));
  el.style.left = joy.ox + "px"; el.style.top = joy.oy + "px"; el.firstChild.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
}
function simTick(input) {
  const next = step(sim.cur, input, TICK_SEC, myGrid(), othersLatest(), mySpeed());
  sim.facing = facingFromInput(input, sim.facing);
  sim.moving = isMoving(input) && (next.x !== sim.cur.x || next.y !== sim.cur.y);
  sim.prev = sim.cur; sim.cur = next;
}
function sendInput(input) { if (!online()) return; const msg = net.prediction.nextInput(input); if (msg) send(MSG.input, msg); }
function fixedTick() {
  if (net.status === "reconnecting") { sim.moving = false; return; }
  if (state.mode !== "play") { simTick(NO_INPUT); sendInput(NO_INPUT); return; }
  // 눈덩이에 맞아 헤롱헤롱하는 동안은 걷지 않는다 (서버도 이동 입력을 버린다). 걸어가던 곳도 취소
  if (myDizzy()) { if (follower.active) { follower.cancel(); pending = null; } simTick(NO_INPUT); sendInput(NO_INPUT); return; }
  // 썰매: 걷기 입력 대신 꼬챙이 버튼으로 민다 (서버와 같은 sledStep). 미끄러지는 동안은 매 틱 보낸다
  if (sim.body) {
    if (follower.active) { follower.cancel(); pending = null; }
    // 레이스 출발 전(3·2·1 까지)·끝난 뒤에는 밀 수 없다 (서버도 버린다)
    const push = iceRaceFrozen(myView()?.race || "") ? { l: false, r: false, b: false } : sledButtons(), next = sledStep(sim.body, push, TICK_SEC, myGrid(), othersLatest());
    sim.prevH = sim.body.heading; sim.prev = sim.cur; sim.cur = { x: next.x, y: next.y }; sim.body = next;
    sim.facing = facingFromHeading(next.heading); sim.moving = false;
    if (online()) { const msg = net.prediction.nextInput(NO_INPUT, { ...push, active: sledActive(next) }); if (msg) send(MSG.input, msg); }
    return;
  }
  const kb = readKeys(), drag = joy?.active ? joyInput() : steerInput();
  if (sim.seated) {
    // 앉아 있는 동안은 움직이지 않고, 방향키·끌기를 하면 일어나기를 요청한다 (서버가 자리 앞에 세움)
    if (isMoving(kb) || isMoving(drag)) requestStand();
    simTick(NO_INPUT); sendInput(NO_INPUT); return;
  }
  const manual = isMoving(kb) ? kb : drag;
  // 키보드·끌기로 움직이면 클릭 이동(트럭·자리·고양이로 걸어가기 포함)은 취소
  if (isMoving(manual) && follower.active) { follower.cancel(); pending = null; }
  const input = isMoving(manual) ? manual : follower.next(sim.cur, TICK_MS / 1000);
  simTick(input); sendInput(input);
}
/** 그 지점(px)이 있는 칸으로 길을 찾아 걸어간다. 막힌 곳·갈 수 없는 곳이면 false */
function walkTo(target) {
  if (sim.body) return false; // 썰매는 꼬챙이로만 민다
  const goal = tileOf(target, TILE_SIZE);
  const grid = myGrid();
  if (isBlockedTile(grid, goal.col, goal.row)) return false;
  const path = findPath(grid, tileOf(sim.cur, TILE_SIZE), goal);
  if (!path) return false;
  const wps = path.length > 0 ? path.map((s) => tileCenter(s, TILE_SIZE)) : [tileCenter(goal, TILE_SIZE)];
  follower.start(wps); const d = wps[wps.length - 1]; dest.position.set(d.x / 32, heightAt(d.x / 32, d.y / 32) + 0.03, d.y / 32);
  return true;
}
function requestStand() { if (standRequested) return; standRequested = true; send(MSG.stand); }
/** 앉기는 서버 상태를 따른다 (앉으면 서버가 칸으로 옮겨서 보정으로 들어온다) */
function syncSeat() {
  const me = myView(), seat = me?.seatId ? SEATS.find((s) => s.id === me.seatId) : null;
  sim.seated = !!seat; player.seat = seat || null;
  if (seat) { sim.facing = toFacing(me.facing); sim.moving = false; }
  else { standRequested = false; const next = afterStand; afterStand = null; next?.(); }
}
/** 클릭해서 걸어가던 곳(트럭·자리·고양이)에 도착하면 할 일 */
function arrivePending() {
  if (!pending || follower.active) return;
  const p = pending; pending = null;
  if (p.kind === "truck" && isAtTruckFront(sim.cur, p.truck.place)) interactTruck(p.truck, false);
  else if (p.kind === "seat" && !sim.seated && seatsInRange(sim.cur, SEAT_LIST).includes(p.seat)) send(MSG.sit, { seat: p.seat.id });
  else if (p.kind === "animal") { const a = animals.get(p.id); if (a && Math.hypot(a.px.x - sim.cur.x, a.px.y - sim.cur.y) <= PET_RANGE_PX) send(MSG.pet, { animal: p.id }); }
}

// ───────── 간식 트럭 (4-1~4-4): 트럭 앞에서 메뉴 → 주문 → 대기열·조리는 서버. 손은 최대 2개 ─────────
for (const tr of trucks) tr.place = TRUCK_PLACES.get(tr.id);
const truckInFront = () => trucks.find((tr) => tr.place && isAtTruckFront(sim.cur, tr.place));
const foodIcon = (id) => `background-image:url(/sprites/food-hd/${id}.png)`;
let menuTruck = null;
const canOrderHere = () => !menuTruck && !orderWait && !myView()?.orderTruck && !!truckInFront();
function interactTruck(tr, fromClick) {
  if (!isAtTruckFront(sim.cur, tr.place)) { if (fromClick && walkTo(truckFrontPoint(tr.place))) pending = { kind: "truck", truck: tr }; return; }
  if (occupiedHands(Array.from(myView()?.hands ?? [])) >= HANDS_MAX) { say(t("notice.HANDS_FULL")); return; }
  openMenu(tr);
}
function openMenu(tr) {
  closeMenu(); closeHandMenu(); menuTruck = tr; follower.cancel();
  $("menuTitle").textContent = tr.name; $("foods").innerHTML = "";
  for (const id of tr.def.menu) { const m = MENU.get(id); if (!m) continue; const b = document.createElement("button"); b.className = "food"; b.disabled = !canHoldFood(Array.from(myView()?.hands ?? []), id); b.innerHTML = `<span class="ic" style="${foodIcon(id)}"></span><span>${localized(m.name)} · ${t(m.handsRequired === 2 ? "hands.both" : "hands.single")}</span>`; b.onclick = () => order(tr, m); $("foods").append(b); }
  $("menu").classList.remove("hidden");
}
function closeMenu() { menuTruck = null; $("menu").classList.add("hidden"); }
function order(tr, m) { if (!canHoldFood(Array.from(myView()?.hands ?? []), m.id)) { say(t("notice.HANDS_FULL")); return; } closeMenu(); orderWait = { tr, m, until: performance.now() + ORDER_WAIT_MS }; sendOrderWait(); }
// 내 캐릭터는 예측으로 서버보다 앞서 걷는다 (입력 대기열 최대 0.5초 + 통신 지연, 새로고침 직후처럼 화면이 버벅이면 더).
// 화면에서 트럭 앞에 닿자마자 주문하면 서버는 아직 트럭 앞이 아니라고 거절하므로, 서버 위치도 트럭 앞에 올 때까지 이만큼(ms)은 기다렸다 보낸다.
// 그 사이 트럭 앞을 벗어나거나 시간이 지나면 그냥 보낸다 (서버가 NOT_AT_TRUCK 으로 알린다)
const ORDER_WAIT_MS = 2000;
let orderWait = null;
function sendOrderWait() {
  if (!orderWait) return;
  const { tr, m, until } = orderWait, v = myView();
  if (!(v && isAtTruckFront(v, tr.place)) && isAtTruckFront(sim.cur, tr.place) && performance.now() < until) return;
  orderWait = null; send(MSG.order, { truck: tr.id, item: m.id });
}
const orderHere = () => { const tr = truckInFront(); if (tr) interactTruck(tr, false); };
/** 내 주문 상태 (화면 위 가운데). 주문이 없으면 "" */
function orderText() {
  const me = myView(); if (!me?.orderTruck) return "";
  const item = localized(MENU.get(me.orderItem)?.name ?? { ko: me.orderItem });
  if (me.orderQueuePos > 0) return t("order.waiting", { item, pos: me.orderQueuePos });
  const tr = net.room.state.trucks?.get(me.orderTruck);
  if (!tr?.cookingItem) return t("order.ordering", { item });
  return t("order.cooking", { item, sec: Math.max(0, Math.ceil(((tr.readyTick - serverTick()) * TICK_MS) / 1000)) });
}
/** 트럭마다: 만드는 중이면 김, 위에 '만드는 중 · 대기 N명'. 트럭 앞을 벗어나면 메뉴를 닫는다 */
const truckLabels = new Map(trucks.map((tr) => { const el = document.createElement("div"); el.className = "tag truckTag hud"; document.body.append(el); return [tr.id, el]; }));
function updateTrucks(dt) {
  for (const tr of trucks) {
    const s = net.room?.state?.trucks?.get(tr.id), el = truckLabels.get(tr.id);
    if (s?.cookingItem && (tr.puffT = (tr.puffT ?? 0) - dt) <= 0) { tr.puffT = 0.22; puff(tr.steam); }
    const hint = !menuTruck && !myView()?.orderTruck && state.mode === "play" && isAtTruckFront(sim.cur, tr.place) && FINE ? t("truck.hint") : "";
    const text = [s?.cookingItem ? t("truck.cooking") : "", s?.waiting ? t("truck.waiting", { count: s.waiting }) : "", hint].filter(Boolean).join(" · ");
    const [x, y, ok] = project(tr.group.position, tr.group.userData.labelHeight ?? 2.75);
    el.style.display = text && ok ? "" : "none"; if (text && ok) { if (el.textContent !== text) el.textContent = text; el.style.left = x + "px"; el.style.top = y + "px"; }
  }
  if (menuTruck && !isAtTruckFront(sim.cur, menuTruck.place)) closeMenu();
}

// ───────── 먹기 (4-4): 하나면 바로, 둘이면 무엇을 먹을지 고른다. 내 캐릭터를 누르면 손에 든 간식 ─────────
let handSig = null;
function eat() {
  const hands = myView()?.hands ?? [];
  if (hands.length === 0 || Array.from(hands).some((h) => h.eating)) return;
  if (hands.length === 1) send(MSG.eat, { hand: 0 }); else openHandMenu();
}
function openHandMenu() {
  if (handSig !== null) return closeHandMenu();
  const hands = Array.from(myView()?.hands ?? []);
  if (!hands.length) { say(t("hands.empty")); return; }
  closeMenu(); handSig = player.handsKey;
  const busy = hands.some((h) => h.eating);
  $("handTitle").textContent = t(busy ? "hands.titleBusy" : "hands.title"); $("handList").innerHTML = "";
  hands.forEach((h, i) => {
    const name = `${t(MENU.get(h.item)?.handsRequired === 2 ? "hands.both" : h.hand === "left" ? "hands.left" : "hands.right")} · ${localized(MENU.get(h.item)?.name ?? { ko: h.item })}`;
    const b = document.createElement("button"); b.className = "food"; b.disabled = busy;
    b.innerHTML = `<span class="ic" style="${foodIcon(h.item)};background-position:${h.stage * 50}% 0"></span><span>${h.eating ? `${name} · ${t("hands.eating")}` : busy ? name : `${i + 1}  ${name}`}</span>`;
    b.onclick = () => { send(MSG.eat, { hand: i }); closeHandMenu(); }; $("handList").append(b);
  });
  $("handMenu").classList.remove("hidden");
}
function closeHandMenu() { handSig = null; $("handMenu").classList.add("hidden"); }

// ───────── 앉기 (5-2·5-3): 벤치를 누르면 누른 쪽 칸 앞까지 걸어가 앉는다. 빈 칸 확인과 자리 옮기기는 서버 ─────────
function toggleSeat() {
  if (sim.seated) return requestStand();
  if (!seatsInRange(sim.cur, SEAT_LIST).length) return;
  follower.cancel(); pending = null; send(MSG.sit);
}
function goSit(def, click) {
  if (seatsInRange(sim.cur, SEAT_LIST).includes(def)) { follower.cancel(); send(MSG.sit, { seat: def.id }); return; }
  if (walkTo(seatStandPoint(def, nearestSlot(def, click), GRID))) pending = { kind: "seat", seat: def };
}

// ───────── 공원 동물: 행동은 서버, 화면은 보간해서 인형으로. 가까우면 쓰다듬고, 멀면 걸어간다 ─────────
function animalNear(range) { let best = null, bd = range; for (const [id, a] of animals) { if (a.house) continue; const d = Math.hypot(a.px.x - sim.cur.x, a.px.y - sim.cur.y); if (d <= bd) { bd = d; best = id; } } return best; }
function petNearby() { const id = animalNear(PET_RANGE_PX); if (id) send(MSG.pet, { animal: id }); }
function petAnimal(id) {
  const a = animals.get(id); if (!a) return;
  closeHandMenu(); pending = null;
  // 동물 쉼터 안에서 자는 중이면 깨우러 들어가지 않는다 (서버도 받지 않는다)
  if (a.house) { popText("쿨쿨…", a.pos, 0.9); return; }
  if (Math.hypot(a.px.x - sim.cur.x, a.px.y - sim.cur.y) <= PET_RANGE_PX) { follower.cancel(); send(MSG.pet, { animal: id }); return; }
  if (sim.seated) return;
  if (walkTo(a.px)) pending = { kind: "animal", id };
}
const animalFeedback = new AnimalFeedback(
  sound,
  () => state.mode === "play" ? sim.cur : null,
  (id) => animals.get(id)?.px,
  (id, text, height, cls, dx) => popAt(text, animals.get(id).pos, height, cls, dx),
);
function catFx(c, kind) { animalFeedback.emit(c.id, kind); }

// ───────── 간식 주기: 준 사람은 쭈그려 앉아 한 조각을 떼어 동물 입 앞 바닥에 놓고, 동물이 먹는 동안 조각이 한 입씩 줄어든다 ─────────
// 시각(초)은 shared FEED_FOLLOW.giveSec(바닥에 닿는 때)·eatSec 기준. pinch = 조각을 떼는 때, end = 다시 일어선 때, nod = 고개 숙임(라디안),
// hand = 내려놓는 손 [높이, 앞] (눈 뭉치기 손 기준 m), reach = 동물 몸 가운데에서 입 앞까지(m), size = 조각 크기(m), bites = 몇 입에 다 먹는지
const GIVE = { pinch: 0.3, end: FEED_FOLLOW.giveSec + 0.5, nod: 0.35, hand: [-0.02, 0.1], reach: { dog: 0.42, cat: 0.3 }, size: 0.045, bites: 4 };
// 떼어 낸 조각의 색 (메뉴 id). 없으면 노릇한 빵 색
const TREAT_COLOR = { tteokbokki: 0xe0542c, sundae: 0x4a3236, twigim: 0xd9a04a, eomuk: 0xe8bd78, "bungeoppang-red": 0xc98838, "bungeoppang-cream": 0xd49a46, ttangkongppang: 0xcf9446, "hotteok-honey": 0xc0803e, "hotteok-seed": 0xb87a40, goguma: 0xf0b848, gunbam: 0xe2b464, gyeranppang: 0xf0c868, dakkochi: 0xb85a2c };
const treatMats = new Map(), treatPieces = [];
function treatMesh(id) {
  if (!treatMats.has(id)) treatMats.set(id, new THREE.MeshToonMaterial({ color: TREAT_COLOR[id] ?? 0xd8a050, gradientMap: ramp }));
  const g = new THREE.Group(), mat = treatMats.get(id);
  // 울퉁불퉁한 작은 덩어리 셋
  for (const [x, z, r] of [[0, 0, 1], [0.55, 0.3, 0.7], [-0.45, 0.35, 0.6]]) {
    const lump = new THREE.Mesh(SPH, mat); lump.position.set(x * GIVE.size, r * GIVE.size * 0.55, z * GIVE.size); lump.scale.set(r * GIVE.size, r * GIVE.size * 0.7, r * GIVE.size); lump.castShadow = true; g.add(lump);
  }
  return g;
}
// ───────── 쓰다듬기: 강아지는 두 손으로 머리 양옆을 신나게 비벼 주고, 고양이는 한 손을 천천히 가져가 머리 위에서 멈칫했다가 살살 쓸어 준다 ─────────
// sec = 전체 길이, in·out = 손을 뻗고 거두는 시간(초), crouch = 무릎 굽힘(눈 뭉치기 대비), nod = 고개 숙임(라디안), top = 머리 가운데에서 손을 얹을 높이(m),
// reach = 다가서지 않아도 손이 닿는 거리(m), keep = 동물 몸 가운데에서 이만큼(m)은 떨어져 있는다 (몸이 겹치지 않게)
// 강아지: apart = 두 손 사이 반(m), rub = 초당 비비는 횟수, circle = 비비는 원 크기(m) / 고양이: hover = 손을 얹기 전 머리 위에서 멈칫하는 높이(m), strokes·stroke = 쓰다듬는 횟수·쓸어 가는 길이(m)
// step·back = 다가서거나 물러서는 최대 거리(m), gone = 이만큼(m) 멀어지면(피하면) 그만
const PET = {
  dog: { sec: 2.6, in: 0.3, out: 0.4, crouch: 0.45, nod: 0.06, top: 0.11, reach: 0.32, keep: 0.85, apart: 0.09, rub: 3.2, circle: 0.035 },
  cat: { sec: 3.8, in: 0.9, out: 0.7, crouch: 0.35, nod: 0.05, top: 0.08, reach: 0.36, keep: 0.75, hover: 0.08, strokes: 2, stroke: 0.08 },
  step: 0.7, back: 0.6, gone: 2.2,
};
const headOf = (a) => a.headObj ??= a.model.head ?? a.model.asset?.getObjectByName("Head") ?? a.model.asset?.getObjectByName("CatHead") ?? a.model.root;
/** 서버가 알린 쓰다듬기 (AnimalView.petter·petTick) */
function startPet(a, s) {
  const c = s.petter === net.room?.sessionId ? player : remotes.get(s.petter);
  if (!c?.model) return;
  // 빈손으로 쓰다듬는다. 강아지는 빈손 둘 다, 고양이는 한 손 (오른손 우선). 손이 다 차 있으면 오른손
  const style = PET[a.kind] ?? PET.cat, busy = (side) => c.hands.some((h) => h.side === side || h.item.handsRequired === 2);
  const free = ["right", "left"].filter((side) => !busy(side)), sides = !free.length ? ["right"] : a.kind === "dog" ? free : [free[0]];
  c.give = null; c.pet = { t: 0, k: 0, style, animal: a, hands: Object.fromEntries(sides.map((side) => [side, new THREE.Vector3()])), lean: new THREE.Vector3() };
}
function updatePets(dt) {
  const head = new THREE.Vector3();
  for (const c of [player, ...remotes.values()]) {
    const p = c.pet; if (!p) continue;
    const S = p.style, a = p.animal; p.t += dt;
    if (p.t >= S.sec || c.moving || !animals.has(a.id) || Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z) > PET.gone) { c.pet = null; continue; }
    p.k = smooth01(p.t, 0, S.in) * (1 - smooth01(p.t, S.sec - S.out, S.sec));
    c.aimYaw = Math.atan2(a.pos.x - c.pos.x, a.pos.z - c.pos.z);
    headOf(a).getWorldPosition(head);
    // 동물 기준 방향: fx·fz = 앞(머리 쪽), rx·rz = 오른쪽
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw), rx = fz, rz = -fx, top = head.y + S.top;
    for (const [side, hand] of Object.entries(p.hands)) {
      if (a.kind === "dog") {
        // 머리 양옆(귀 뒤)을 두 손이 엇갈려 동글동글 비빈다
        const sign = Object.keys(p.hands).length > 1 ? (side === "right" ? 1 : -1) : 0, w = p.t * S.rub * Math.PI * 2 + (sign < 0 ? Math.PI : 0);
        const along = Math.cos(w) * S.circle, up = Math.sin(w) * S.circle * 0.6;
        hand.set(head.x + rx * sign * S.apart - fx * along, top - Math.abs(sign) * 0.04 + up, head.z + rz * sign * S.apart - fz * along);
      } else {
        // 머리 위에서 멈칫했다가 살며시 내려놓고, 머리에서 등 쪽으로 천천히 쓸어 준다
        const hover = (1 - smooth01(p.t, S.in * 0.6, S.in + 0.4)) * S.hover;
        const s = smooth01(p.t, S.in + 0.3, S.sec - S.out), sweep = Math.sin(s * S.strokes * Math.PI) ** 2 * S.stroke;
        hand.set(head.x - fx * sweep, top + hover + sweep * 0.2, head.z - fz * sweep);
      }
    }
    // 손이 닿게 다가서되 동물 몸과는 keep 만큼 떨어져 있는다 (너무 붙어 서 있었으면 반걸음 물러선다)
    const far = Math.hypot(head.x - c.pos.x, head.z - c.pos.z), gap = Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z);
    p.lean.set(a.pos.x - c.pos.x, 0, a.pos.z - c.pos.z).normalize().multiplyScalar(Math.max(-PET.back, Math.min(PET.step, far - S.reach, gap - S.keep)));
  }
}
/** 서버가 알린 간식 (AnimalView.treat·feeder·treatTick): 준 사람에게 주는 동작을 걸고, 조각을 띄운다 */
function startTreat(a, s) {
  const item = MENU.get(s.treat); if (!item) return;
  const c = s.feeder === net.room?.sessionId ? player : remotes.get(s.feeder);
  let side = null;
  if (c && !c.seat) {
    // 두손 음식이나 다른 손이 비었으면 다른 손으로 떼고, 다른 손에도 들고 있으면 든 손째로 내린다
    const h = c.hands.find((q) => q.item.id === item.id);
    side = !h ? "right" : h.item.handsRequired === 2 || !c.hands.some((q) => q.side === oppositeHand(h.side)) ? oppositeHand(h.side) : h.side;
    c.give = { t: 0, side, animal: a }; c.pet = null;
  }
  const mesh = treatMesh(item.id); mesh.visible = false; scene.add(mesh);
  treatPieces.push({ mesh, t: 0, a, c: side ? c : null, side, from: null, spot: null });
}
function updateTreats(dt) {
  const G = FEED_FOLLOW.giveSec, v = new THREE.Vector3();
  for (const c of [player, ...remotes.values()]) {
    if (!c.give) continue;
    c.give.t += dt;
    if (c.give.t >= GIVE.end || c.moving || !animals.has(c.give.animal.id)) { c.give = null; continue; }
    c.aimYaw = Math.atan2(c.give.animal.pos.x - c.pos.x, c.give.animal.pos.z - c.pos.z);
  }
  for (let i = treatPieces.length - 1; i >= 0; i--) {
    const p = treatPieces[i], m = p.mesh; p.t += dt;
    if (p.t >= G + FEED_FOLLOW.eatSec || !animals.has(p.a.id)) { scene.remove(m); treatPieces.splice(i, 1); continue; }
    const hand = p.c?.model && p.c.give && !p.c.hidden ? p.c.model.food[p.side].anchor : null;
    if (!p.spot && p.t >= G - 0.12) {
      // 동물이 보는 쪽 입 앞 바닥
      const r = GIVE.reach[p.a.kind] ?? 0.35, x = p.a.pos.x + Math.sin(p.a.yaw) * r, z = p.a.pos.z + Math.cos(p.a.yaw) * r;
      p.spot = new THREE.Vector3(x, heightAt(x, z), z); p.from = hand ? hand.getWorldPosition(new THREE.Vector3()) : null;
    }
    if (!p.spot) {
      // 떼어서 바닥으로 내리는 동안은 손에 들려 있다
      m.visible = !!hand && p.t >= GIVE.pinch; if (m.visible) m.position.copy(hand.getWorldPosition(v)).y -= GIVE.size * 0.4;
      m.scale.setScalar(0.8);
      continue;
    }
    m.visible = true;
    if (p.t < G + 0.12 && p.from) {
      // 손에서 입 앞 바닥으로 톡 놓는다
      const k = smooth01(p.t, G - 0.12, G + 0.12);
      m.position.lerpVectors(p.from, p.spot, k).y += Math.sin(Math.PI * k) * 0.06; m.scale.setScalar(0.8 + 0.2 * k);
      continue;
    }
    // 바닥에서 한 입씩 줄어든다 (입을 댈 때마다 살짝 눌림)
    const k = Math.max(0, p.t - G) / FEED_FOLLOW.eatSec, left = 1 - Math.floor(k * GIVE.bites) / GIVE.bites, press = Math.max(0, Math.sin(k * GIVE.bites * Math.PI * 2)) * 0.15;
    m.position.copy(p.spot); m.scale.set(left, left * (1 - press), left);
  }
}

// ───────── 설원 놀이마당 (Phase 8): 놀이마당 안에서 빈손이면 눈 뭉치기. 시간·취소·녹기는 서버가 정한다 ─────────
const inSnowPlay = () => isInSnowPlay(SNOW_PLAY, sim.cur);
// 화면에서는 "Play ground". 드나들 때 알려 주고(처음 두 번은 키 안내까지), 경계에서 들락거려도 4초에 한 번만
let inPlayZone = null, playZoneToastAt = -Infinity, playZoneVisits = 0;
try { playZoneVisits = Number(localStorage.getItem("parkPlayZoneVisits")) || 0; } catch {}
function updatePlayZone(nowMs) {
  if (state.mode !== "play") { inPlayZone = null; return; }
  const now = inSnowPlay(); if (inPlayZone === null || now === inPlayZone) { inPlayZone = now; return; }
  inPlayZone = now; if (nowMs - playZoneToastAt < 4000) return; playZoneToastAt = nowMs;
  if (!now) { toast(t("snow.leave"), 1500); return; }
  toast(t(FINE && playZoneVisits < 2 ? "snow.enterHintKey" : "snow.enter"), 3200);
  try { localStorage.setItem("parkPlayZoneVisits", String(++playZoneVisits)); } catch {}
}
/** Play ground 표지판: 놀이마당 둘레 남·서·동에 바깥을 보고 선다 (걸음은 막지 않는 장식) */
function buildPlaygroundSigns() {
  if (!SNOW_PLAY) return;
  const cv = document.createElement("canvas"); cv.width = 256; cv.height = 112; const tex = new THREE.CanvasTexture(cv);
  const paint = () => { const g = cv.getContext("2d"); g.fillStyle = "#c99a68"; g.fillRect(0, 0, 256, 112); g.strokeStyle = "#7a5232"; g.lineWidth = 8; g.strokeRect(4, 4, 248, 104);
    g.fillStyle = "#4a3326"; g.textAlign = "center"; g.textBaseline = "middle";
    const fit = (text, px, y) => { g.font = `${px}px Jua, sans-serif`; const w = g.measureText(text).width; if (w > 216) g.font = `${Math.floor(px * 216 / w)}px Jua, sans-serif`; g.fillText(text, 128, y); };
    fit(t("snow.zone"), 40, 44); fit("❄ 눈싸움 · 눈사람 ❄", 22, 86); tex.needsUpdate = true; };
  paint(); document.fonts?.load('42px Jua').then(paint, () => {});
  const face = new THREE.MeshBasicMaterial({ map: tex }), W = 1.1, H = 0.48, top = 1.25;
  for (const ang of [Math.PI / 2 + 0.12, Math.PI, 0]) {
    const x = (SNOW_PLAY.cx + Math.cos(ang) * SNOW_PLAY.rx * 1.03) / 32, z = (SNOW_PLAY.cy + Math.sin(ang) * SNOW_PLAY.ry * 1.03) / 32;
    const g = new THREE.Group(); g.position.set(x, heightAt(x, z), z); g.rotation.y = Math.atan2(Math.cos(ang), Math.sin(ang)); scene.add(g);
    for (const s of [-1, 1]) cyl(0.035, 0.04, top, 0x7a5232, s * W * 0.38, top / 2, 0, g, 6);
    box(W, H, 0.06, 0x9a6a44, 0, top - H / 2, 0, g, 0.02);
    for (const s of [1, -1]) { const p = M(new THREE.PlaneGeometry(W - 0.06, H - 0.06), face, 0, top - H / 2, s * 0.032, g); p.rotation.y = s > 0 ? 0 : Math.PI; p.castShadow = false; }
    M(SPH, 0xf6f8fd, 0, top + 0.02, 0, g).scale.set(W * 0.5, 0.05, 0.05); // 팻말 위에 얹힌 눈
  }
}
buildPlaygroundSigns();
/** 지금 눈을 뭉칠 수 있는지 (버튼 표시). 간식을 들었으면 버튼은 보이고 누르면 안내한다 */
const myDizzy = () => isDizzy(myView()?.dizzyTick ?? 0, serverTick(), !!myView()?.knockdown);
const canScoop = () => state.mode === "play" && online() && !sim.seated && !myDizzy() && inSnowPlay() && (myView()?.snow ?? "") === "";
const canThrow = () => state.mode === "play" && online() && !sim.seated && !myDizzy() && (myView()?.snow === "ball" || myView()?.snow === "carry");
/** 그 사람의 걷는 빠르기 (서버와 같은 walkSpeed): 큰 눈덩이를 안거나 굴리면 느리다. 걷기 동작 빠르기도 이것에 맞춘다 */
function speedOf(sessionId) {
  const snow = net.room?.state?.players?.get(sessionId)?.snow ?? "";
  let r = 0; if (snow === "carry" || snow === "roll") net.room.state.bigballs.forEach((b) => { if (b.roller === sessionId) r = b.r; });
  return walkSpeed(snow, r);
}
const mySpeed = () => (net.room ? speedOf(net.room.sessionId) : WALK_SPEED);
/** 안고 있는 큰 눈덩이 반지름 (px). 손에 든 작은 눈덩이면 0 */
function myThrowR() { let r = 0; if (myView()?.snow === "carry") net.room.state.bigballs.forEach((b) => { if (b.roller === net.room.sessionId) r = b.r; }); return r; }
// 꼬챙이 밀기 (8-14): 조이스틱(화면 왼쪽 아래 끌기) 또는 키보드 A·← = 왼손, D·→ = 오른손, W·↑ = 두 손, S·↓ = 뒤로 (똑바로 뒤로만)
function sledButtons() {
  const both = keys.has("w") || keys.has("arrowup");
  const pads = { l: both || keys.has("a") || keys.has("arrowleft"), r: both || keys.has("d") || keys.has("arrowright"), b: keys.has("s") || keys.has("arrowdown") };
  if (pads.l || pads.r || pads.b || !joy?.active) return pads;
  // 조이스틱: 끄는 쪽(시점 기준)으로 썰매를 돌려 민다. 키처럼 한 손씩 밀어 도는 것이라 방향 맞추기가 쉽지 않다
  const dx = joy.x - joy.ox, dy = joy.y - joy.oy;
  if (Math.hypot(dx, dy) < JOY_DEAD) return pads;
  return sledInputToward(sim.body, { x: VIEW_T.x * dy + VIEW_R.x * dx, y: VIEW_T.y * dy + VIEW_R.y * dx });
}
/** 썰매 버튼·B (8-13): 대여소 카운터 앞이면 빌려 타기, 타고 있으면 대여소 가까운 얼음에서 내리기. 손이 차 있으면 서버가 안내한다 */
const canRentSled = () => state.mode === "play" && online() && !sim.seated && !myDizzy() && !myView()?.sled && !!rentalInReach(sim.cur, SLED_RENTALS);
// 내리기: 빌린 곳이 아니어도 가까운 대여소 어디서나
const canReturnHere = () => state.mode === "play" && online() && !!myView()?.sled && !!returnRentalNear(sim.cur, SLED_RENTALS, myGrid());
function sledAction() {
  if (canReturnHere()) { follower.cancel(); pending = null; send(MSG.sled, { act: "return" }); }
  else if (canRentSled()) { aim = null; follower.cancel(); pending = null; send(MSG.sled, { act: "rent" }); }
}
/** 레이스 버튼 (8-17): 카운터 앞이나 썰매를 탄 상태에서 레이스 출발선으로 이동한다. */
const canRace = () => state.mode === "play" && online() && !sim.seated && !myDizzy() && !myView()?.race && (!!myView()?.sled || !!rentalInReach(sim.cur, SLED_RENTALS));
function raceAction() {
  if (canRace()) { aim = null; follower.cancel(); pending = null; send(MSG.sled, { act: "race" }); }
}
/** 랭킹 버튼 (8-20): 대여소와 떨어진 왼쪽 앞 게시판(park3d/sled-rental.js RANK_BOARD) 가까이에서, 걸어 다닐 때 */
const RANK_BOARD_REACH = 2.5 * 32, RENTAL_YAW = { down: 0, up: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
let rankBoards = null;
function rankBoardSpots() {
  const b = window.ParkSledRental?.RANK_BOARD;
  if (!rankBoards && b) rankBoards = SLED_RENTALS.map((r) => { const a = RENTAL_YAW[r.front] ?? 0; return { x: r.x + (b.x * Math.cos(a) + b.z * Math.sin(a)) * 32, y: r.y + (-b.x * Math.sin(a) + b.z * Math.cos(a)) * 32 }; });
  return rankBoards ?? [];
}
const canSeeRanking = () => state.mode === "play" && !myView()?.sled && rankBoardSpots().some((p) => Math.hypot(p.x - sim.cur.x, p.y - sim.cur.y) < RANK_BOARD_REACH);
/** 집게 버튼·Y: 빈손이면 가까이 놓인 눈오리 집게 줍기, 들고 있으면 발 앞에 내려놓기 */
const canPick = () => { const me = myView(); return state.mode === "play" && online() && !sim.seated && !myDizzy() && inSnowPlay() && !!me && me.snow === "" && me.hands.length === 0 && !me.orderTruck && tongsNear(); };
function tongsAction() {
  if (myView()?.snow === "tongs") send(MSG.snow, { act: "drop" });
  else if (canPick()) { aim = null; follower.cancel(); pending = null; send(MSG.snow, { act: "pick" }); }
}
/** 눈오리 찍기 (집게를 들고 R·눈 버튼) */
const canStamp = () => state.mode === "play" && online() && !sim.seated && !myDizzy() && myView()?.snow === "tongs";
function stampDuck() { if (!canStamp()) return; follower.cancel(); pending = null; send(MSG.snow, { act: "duck" }); }
/** 굴리기 버튼·T: 눈덩이를 들었으면 내려놓고 굴리기, 빈손이면 가까이 놓인 큰 눈덩이 잡기, 굴리는 중이면 놓기 */
const canLift = () => { const me = myView(); return state.mode === "play" && online() && !sim.seated && !myDizzy() && inSnowPlay() && !!me && me.snow === "" && me.hands.length === 0 && !me.orderTruck && grabbableNear(); };
/** 들기 버튼·G: 빈손이면 가까이 놓인 큰 눈덩이 안아 들기, 안고 있으면 발 앞에 내려놓기 */
function carryAction() {
  if (myView()?.snow === "carry") send(MSG.snow, { act: "put" });
  else if (canLift()) { aim = null; follower.cancel(); pending = null; send(MSG.snow, { act: "lift" }); }
}
const canRoll = () => { const me = myView(); return state.mode === "play" && online() && !sim.seated && !myDizzy() && inSnowPlay() && !!me && (me.snow === "ball" || (me.snow === "" && me.hands.length === 0 && !me.orderTruck && grabbableNear())); };
function rollAction() {
  if (myView()?.snow === "roll") send(MSG.snow, { act: "release" });
  else if (canRoll()) { aim = null; send(MSG.snow, { act: "roll" }); }
}
/** 던지기: 조준(dir px 방향, dist px)이 없으면 보는 방향으로 끝까지. 조준했으면 내 캐릭터도 그쪽(가까운 8방향)을 본 채로 남는다 */
function throwSnow(dir, dist) {
  if (!canThrow()) return;
  if (!dir) { send(MSG.snow, { act: "throw" }); return; }
  sim.facing = facingFromDirection(dir); send(MSG.snow, { act: "throw", dx: dir.x, dy: dir.y, dist });
}
// ───────── 조준 (8-3b): 던지기 버튼을 누른 채 끌면 끄는 방향(시점 기준, 조이스틱과 같음)으로, 끄는 길이만큼 멀리. 떼면 던지기.
// 끌지 않고 떼면(톡) 보는 방향으로 끝까지, 끌었다가 버튼 근처(dead px 안)로 되돌려 떼면 취소. full px 를 끌면 가장 멀리.
// PC 는 R 을 누르고 있는 동안 마우스가 가리키는 땅을 조준하고, 떼면 던진다. 조준하는 동안 바닥에 점선 포물선과 떨어질 자리 고리
const AIM = { dead: 14, full: 120, color: 0x4f86d8, blocked: 0xe8823a };
let aim = null, mouse = null;
const aimLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: AIM.color, dashSize: 0.16, gapSize: 0.1, transparent: true, opacity: 0.9 }));
const aimRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.035, 6, 24).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: AIM.color, transparent: true, opacity: 0.9 }));
aimLine.visible = aimRing.visible = false; aimLine.frustumCulled = false; scene.add(aimLine, aimRing);
function finishAim() {
  const a = aim; aim = null;
  if (!a) return;
  if (a.kind === "touch" && !a.active) throwSnow();
  else if (a.dir) throwSnow(a.dir, a.dist);
}
/** 지금 조준한 방향(px)·거리. 끌기는 시점 기준으로 돌리고, 마우스는 가리키는 땅까지 */
function readAim(a) {
  a.dir = null;
  if (a.kind === "touch") {
    const dx = a.x - a.x0, dy = a.y - a.y0, l = Math.hypot(dx, dy);
    if (l > AIM.dead) a.active = true;
    if (!a.active || l <= AIM.dead) return;
    a.dir = { x: VIEW_T.x * dy + VIEW_R.x * dx, y: VIEW_T.y * dy + VIEW_R.y * dx };
    const max = throwRange(myThrowR()), min = Math.min(SNOW_THROW_MIN_PX, max);
    a.dist = min + (max - min) * Math.min(1, (l - AIM.dead) / (AIM.full - AIM.dead));
  } else {
    const g = mouse && (setRay(mouse.x, mouse.y), groundPoint());
    const dx = g ? g.x * 32 - sim.cur.x : 0, dy = g ? g.z * 32 - sim.cur.y : 0, l = Math.hypot(dx, dy);
    const max = throwRange(myThrowR());
    if (l < 8) { const v = FACE_VEC[sim.facing] || FACE_VEC.down; a.dir = { x: v[0], y: v[1] }; a.dist = max; return; }
    a.dir = { x: dx, y: dy }; a.dist = Math.min(max, Math.max(Math.min(SNOW_THROW_MIN_PX, max), l));
  }
  const n = Math.hypot(a.dir.x, a.dir.y); a.dir.x /= n; a.dir.y /= n;
}
/** 조준선: 서버와 같은 출발점·중력 궤적(snowflight.ts), 나무·넘지 못한 울타리·언덕 비탈에 닿으면 거기서 끊고 주황 고리 */
function updateAim() {
  if (aim && !canThrow()) aim = null;
  if (aim) readAim(aim);
  const show = !!aim?.dir; aimLine.visible = aimRing.visible = show; if (!show) return;
  const { dir, dist } = aim, r0 = myThrowR(), sx = sim.cur.x + dir.x * (SNOW_THROW_START_PX + r0), sy = sim.cur.y + dir.y * (SNOW_THROW_START_PX + r0);
  const fl = planSnowFlight(SNOW_TERRAIN, { x: sx, y: sy }, dir, dist, r0), end = snowballStopDist(SNOW_TERRAIN, fl);
  const pts = []; for (let i = 0; i <= 24; i++) { const d = end * i / 24, x = (sx + dir.x * d) / 32, z = (sy + dir.y * d) / 32; pts.push(new THREE.Vector3(x, snowBaseAt(x, z) + snowballZ(fl, d), z)); }
  aimLine.geometry.setFromPoints(pts); aimLine.computeLineDistances();
  const ex = (sx + dir.x * end) / 32, ez = (sy + dir.y * end) / 32; aimRing.position.set(ex, heightAt(ex, ez) + 0.03, ez);
  aimRing.material.color.setHex(end < dist ? AIM.blocked : AIM.color);
  player.aimYaw = Math.atan2(dir.x, dir.y);
}
{
  const btn = $("btnSnow");
  btn.addEventListener("pointerdown", (e) => { if (!canThrow()) return; e.preventDefault(); btn.setPointerCapture(e.pointerId); aim = { kind: "touch", id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false }; });
  btn.addEventListener("pointermove", (e) => { if (aim?.id === e.pointerId) { aim.x = e.clientX; aim.y = e.clientY; } });
  btn.addEventListener("pointerup", (e) => { if (aim?.id === e.pointerId) finishAim(); });
  btn.addEventListener("pointercancel", (e) => { if (aim?.id === e.pointerId) aim = null; });
  addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") mouse = { x: e.clientX, y: e.clientY }; });
}
function scoopSnow() {
  if (!canScoop()) return;
  const me = myView();
  if (me.hands.length > 0 || me.orderTruck) { say(t("notice.SNOW_HANDS_BUSY")); return; }
  follower.cancel(); pending = null; send(MSG.snow, { act: "scoop" });
}
// 날아가는 눈덩이 (8-2): 출발점·방향·출발 틱·궤적으로 서버와 같은 식(snowflight.ts)으로 그린다. 높이는 중력으로 올라갔다 떨어지는 궤적 (8-10).
// 내가 던진 것은 서버 지금 시각으로, 다른 사람 것은 다른 사람 모습처럼 보간 지연만큼 과거로 그려서 팔 동작과 맞춘다. 떨어진 곳에는 눈 자국(mark)이 fade 초 동안 남는다
// 손을 떠나는 순간 손 위치와 계산한 출발점의 차이(from)를 기억해 두고, 사거리 blend 만큼 날아가는 동안 서서히 줄여 손에서 나가는 것처럼 보이게 한다
const SNOW_FLY = { mark: 0.22, fade: 4, blend: 0.45 };
const snowballs = new Map(), snowMarks = [];
const MARK_GEO = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
function updateSnowballs(nowMs, dt) {
  for (const c of [player, ...remotes.values()]) c.throwP = c.aimYaw = c.throwBig = c.throwBall = null;
  const list = net.room?.state?.snowballs, serverNow = net.clock.toServer(nowMs);
  for (const [id, v] of snowballs) if (!list?.has(id)) { scene.remove(v.mesh); snowballs.delete(id); }
  if (list && serverNow !== null) list.forEach((b, id) => {
    let v = snowballs.get(id);
    const mine = b.owner === net.room.sessionId, owner = mine ? player : remotes.get(b.owner), R = b.r / 32;
    if (!v) {
      v = { mesh: new THREE.Mesh(SPH, b.r ? BIG_M : SNOW_BALL_M), done: false }; v.mesh.scale.setScalar(b.r ? R : SNOW_CROUCH.ball[1]); v.mesh.castShadow = true; scene.add(v.mesh); snowballs.set(id, v);
      // 안고 있던 큰 눈덩이: 그 눈덩이 그림을 넘겨받는다 (사라지는 눈가루 없이)
      if (b.r) for (const bv of bigballs.values()) if (bv.roller === b.owner && bv.carried) { bv.thrown = true; v.mesh.quaternion.copy(bv.mesh.quaternion); v.mesh.position.copy(bv.mesh.position); }
    }
    const at = (mine ? serverNow : serverNow - net.clock.interpolationDelay) / TICK_MS, p = (at - b.launchTick) * TICK_MS / 1000;
    // 던지는 동안은 조준한 방향을 본다 (서버 facing 은 가까운 8방향)
    if (owner && p < SNOW_THROW_POSE.end) { owner.throwP = Math.max(p, -SNOW_THROW_WINDUP_SEC); owner.aimYaw = Math.atan2(b.dx, b.dy); if (b.r) owner.throwBig = R; }
    const end = b.endTick ? b.dist : b.range, d = Math.min(snowballDist(b, snowballSec(b.launchTick, at)), end), f = d / b.range;
    const x = (b.x + b.dx * d) / 32, z = (b.y + b.dy * d) / 32, y = snowBaseAt(x, z) + snowballZ(b, d);
    // 큰 눈덩이는 손을 떠나기 전까지 안은 자리에 (그 사람이 움직이면 따라간다)
    if (b.r && p < 0 && owner) { carryPos(owner, mine, b.r, v.mesh.position); owner.throwBall = { pos: v.mesh.position, r: R }; v.mesh.visible = !v.done; return; }
    const held = p >= 0 && !v.from ? (b.r ? v.mesh.position.clone() : owner?.model?.snowBall && !owner.hidden ? owner.model.snowBall.getWorldPosition(new THREE.Vector3()) : null) : null;
    v.mesh.position.set(x, y, z);
    if (p >= 0 && !v.from) v.from = held ? held.sub(v.mesh.position) : new THREE.Vector3();
    if (v.from) v.mesh.position.addScaledVector(v.from, Math.max(0, 1 - f / SNOW_FLY.blend));
    v.mesh.visible = p >= 0 && !v.done;
    if (!v.done && b.endTick && d >= end) { v.done = true; v.mesh.visible = false; splatSnow(x, v.mesh.position.y, z, b.hit ? "" : b.obj || "ground", R, b.dx, b.dy); }
  });
  for (let i = snowMarks.length - 1; i >= 0; i--) { const m = snowMarks[i]; m.t += dt; m.mesh.material.opacity = 0.9 * (1 - m.t / SNOW_FLY.fade); if (m.t >= SNOW_FLY.fade) { scene.remove(m.mesh); m.mesh.material.dispose(); snowMarks.splice(i, 1); } }
}
// 헤롱헤롱 (8-3): 맞은 틱부터 SNOW_DIZZY_SEC 동안. 나는 서버 지금 시각, 다른 사람은 보간 지연만큼 과거로 (날아오는 눈덩이와 맞춘다)
function updateDizzy(nowMs) {
  const serverNow = net.clock.toServer(nowMs);
  for (const [c, p, mine] of [[player, myView(), true], ...[...remotes].map(([id, r]) => [r, net.room?.state?.players?.get(id), false])]) {
    const tick = p?.dizzyTick ?? 0, knock = !!p?.knockdown, at = serverNow === null ? null : (mine ? serverNow : serverNow - net.clock.interpolationDelay) / TICK_MS;
    c.dizzyT = at !== null && isDizzy(tick, at, knock) ? (at - tick) * TICK_MS / 1000 : null; c.dizzyLen = dizzySec(knock); c.knock = knock;
    if (c.dizzyT === null || c.dizzyShown === tick) continue;
    // 맞은 순간: 머리에서 눈가루 + '헤롱~' (넘어지면 '꽈당!')
    c.dizzyShown = tick; c.hop = 0;
    if (knock && !c.hidden) popAt(t("snow.knock"), c.pos, (c.model?.top ?? 1.4) + 0.7, "ex");
    const top = c.model?.top ?? 1.4;
    for (let i = 0; i < 6; i++) puff(new THREE.Vector3(c.pos.x + rr(-0.15, 0.15), c.pos.y + top * 0.8 + rr(-0.1, 0.1), c.pos.z + rr(-0.15, 0.15)), { size: 0.06, life: 0.8, rise: 0.3, op: 0.9 });
    if (!c.hidden) popAt(t("snow.dizzy"), c.pos, top + 0.35, "bub");
    if (mine) sound.play("pop", 0.7);
  }
}
// 큰 눈덩이 (8-4): 놓아둔 것은 서버 자리에, 굴리는 것은 그 사람의 화면 위치·방향 앞(서버와 같은 rollTarget)에 그린다.
// 굴러간 만큼 진행 방향으로 돈다 (돌아가는 게 보이게 겉에 옅은 얼룩 무늬). 반지름 px → 세계 단위 /32
const BIG_TEX = (() => {
  const cv = document.createElement("canvas"); cv.width = 128; cv.height = 64; const g = cv.getContext("2d");
  g.fillStyle = "#f7f9ff"; g.fillRect(0, 0, 128, 64);
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(150,165,205,${0.08 + rnd() * 0.12})`; g.beginPath(); g.arc(rnd() * 128, rnd() * 64, 1 + rnd() * 4, 0, 7); g.fill(); }
  return new THREE.CanvasTexture(cv);
})();
const BIG_M = new THREE.MeshToonMaterial({ map: BIG_TEX, gradientMap: ramp });
const bigballs = new Map();
const _roll = new THREE.Quaternion(), _axis = new THREE.Vector3();
/** 안고 있는 큰 눈덩이 자리 (세계 좌표). 작은 것은 가슴 앞, 큰 것은 머리 위. r = 반지름 px */
function carryPos(c, mine, r, out = new THREE.Vector3()) {
  const at = mine ? sim.cur : c.px, face = mine ? sim.facing : c.facing, dir = facingDirection(face), R = r / 32, over = overhead(R);
  const p = over ? { x: at.x + dir.x * r * SNOW_HUG.fwd, y: at.y + dir.y * r * SNOW_HUG.fwd } : rollTarget(at, face, r), x = p.x / 32, z = p.y / 32;
  return out.set(x, heightAt(x, z) + (over && c.model ? c.model.top * SNOW_HUG.head + R : Math.max(R + SNOW_HUG.lift, SNOW_HUG.y)), z);
}
function updateBigBalls(dt) {
  player.rollBall = null; for (const r of remotes.values()) r.rollBall = null;
  const list = net.room?.state?.bigballs;
  for (const [id, v] of bigballs) if (!list?.has(id)) { if (!v.thrown) puff(v.mesh.position, { size: v.r / 32, life: 1.2, rise: 0.2, op: 0.7 }); scene.remove(v.mesh); bigballs.delete(id); }
  list?.forEach((b, id) => {
    let v = bigballs.get(id);
    if (!v) { v = { mesh: new THREE.Mesh(SPH, BIG_M), p: { x: b.x, y: b.y }, r: b.r, puffT: 0 }; v.mesh.castShadow = v.mesh.receiveShadow = true; scene.add(v.mesh); bigballs.set(id, v); }
    const mine = b.roller !== "" && b.roller === net.room.sessionId, c = mine ? player : b.roller ? remotes.get(b.roller) : null;
    const from = { x: v.p.x, y: v.p.y };
    v.r = ease(v.r, b.r, dt * 8); v.roller = b.roller; v.carried = b.carried;
    const carried = !!(b.carried && c);
    v.lift = ease(v.lift ?? 0, carried ? 1 : 0, dt * 10);
    if (carried) {
      // 안고 다니는 것: 그 사람 앞 공중 (나무 위도 지나간다). 큰 것은 머리 위
      const at = mine ? sim.cur : c.px, face = mine ? sim.facing : c.facing, dir = facingDirection(face);
      const want = overhead(v.r / 32) ? { x: at.x + dir.x * v.r * SNOW_HUG.fwd, y: at.y + dir.y * v.r * SNOW_HUG.fwd } : rollTarget(at, face, v.r), k = Math.min(1, dt * 20);
      v.p = { x: v.p.x + (want.x - v.p.x) * k, y: v.p.y + (want.y - v.p.y) * k };
    } else if (c && c.snow.s === "roll") {
      const want = rollTarget(mine ? sim.cur : c.px, mine ? sim.facing : c.facing, v.r), dx = want.x - v.p.x, dy = want.y - v.p.y, l = Math.hypot(dx, dy), step = Math.min(l, SNOW_ROLL_STEP_PX * dt / TICK_SEC);
      const next = l > 0.01 ? { x: v.p.x + dx / l * step, y: v.p.y + dy / l * step } : v.p;
      if (canRollTo(SNOW_PLAY, GRID, next)) v.p = next; // 막히면 그 자리에 두고 서버가 놓아 준다
      if (Math.hypot(v.p.x - b.x, v.p.y - b.y) > 48) v.p = { x: b.x, y: b.y }; // 서버와 너무 어긋나면 맞춘다
    } else { const k = Math.min(1, dt * 10); v.p = { x: v.p.x + (b.x - v.p.x) * k, y: v.p.y + (b.y - v.p.y) * k }; }
    const mx = v.p.x - from.x, mz = v.p.y - from.y, moved = Math.hypot(mx, mz), R = v.r / 32;
    if (moved > 0.01 && !carried) { _axis.set(mz, 0, -mx).normalize(); v.mesh.quaternion.premultiply(_roll.setFromAxisAngle(_axis, moved / v.r)); }
    const x = v.p.x / 32, z = v.p.y / 32, hugY = overhead(R) && c?.model ? c.model.top * SNOW_HUG.head + R : Math.max(R + SNOW_HUG.lift, SNOW_HUG.y);
    v.mesh.scale.setScalar(R); v.mesh.position.set(x, heightAt(x, z) + R * 0.9 + (hugY - R * 0.9) * v.lift, z);
    if (moved > 0.3 && !carried && (v.puffT -= dt) <= 0) { v.puffT = 0.25; puff(new THREE.Vector3(x, heightAt(x, z) + 0.04, z), { size: 0.04, life: 0.6, rise: 0.15, op: 0.7 }); }
    if (c) c.rollBall = { pos: v.mesh.position, r: R };
  });
}
// ───────── 눈사람 (8-5): 종류·크기·거꾸로는 서버가 정한다. 종류마다 3D 모델(/models/snowman-<종류>.glb, scripts/optimize-snowmen.mjs)을 그린다 ─────────
// 모델을 받는 동안(또는 받지 못하면)은 기본 눈사람(몸통·머리 눈덩이, 숯 눈·단추, 당근 코, 나뭇가지 팔)을 그리고, 다 받으면 바꾼다.
// 거꾸로(upside): 작은 아래 눈덩이가 머리, 큰 위 눈덩이가 몸통인 눈사람을 통째로 뒤집어 세운다
const optionalGlb = new Map(); // 파일 이름 → { state: "loading" | "ok" | "none", scene }
/** /models/<name>.glb 가 있으면 불러 둔다 (없으면 state "none" → 화면은 임시 모양). 개발 서버는 없는 파일에 HTML 을 주므로 그것도 없음으로 */
function optionalModel(name) {
  let m = optionalGlb.get(name);
  if (!m) {
    m = { state: "loading", scene: null }; optionalGlb.set(name, m);
    const loader = new THREE.GLTFLoader(); loader.setMeshoptDecoder(window.MeshoptDecoder);
    fetch(`/models/${name}.glb`, { method: "HEAD" })
      .then((r) => { if (!r.ok || /html/.test(r.headers.get("content-type") || "")) throw new Error("없음"); return loader.loadAsync(`/models/${name}.glb`); })
      .then((g) => { m.scene = g.scene; m.state = "ok"; g.scene.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); })
      .catch(() => { m.state = "none"; });
  }
  return m;
}
/** 기본 눈사람 하나 (발 = 원점, +z 를 본다). head·body = 머리·몸통 반지름 (m) */
function buildSnowmanShape(body, head) {
  const g = new THREE.Group(), bodyY = body * 0.92, headY = body * 1.78 + head * 0.8;
  const ball = (r, y) => { const m = part(SPH, BIG_M, 0, y, 0, g, r); m.castShadow = true; return m; };
  ball(body, bodyY); ball(head, headY);
  const coal = 0x2b2238, k = head;
  for (const sx of [-1, 1]) part(SPH, coal, sx * k * 0.35, headY + k * 0.22, k * 0.9, g, k * 0.09);
  const nose = part(sgeo("snowman-nose", () => new THREE.ConeGeometry(1, 3, 8).rotateX(Math.PI / 2).translate(0, 0, 1.5)), 0xf08a3c, 0, headY, k * 0.92, g, k * 0.1);
  nose.castShadow = false;
  for (let i = 0; i < 3; i++) part(SPH, coal, 0, bodyY + body * (0.45 - i * 0.32), body * Math.sqrt(1 - (0.45 - i * 0.32) ** 2) * 0.98, g, body * 0.07);
  for (const sx of [-1, 1]) { const arm = part(sgeo("snowman-arm", () => new THREE.CylinderGeometry(0.5, 0.7, 1, 5).translate(0, 0.5, 0)), 0x7a5232, sx * body * 0.85, bodyY + body * 0.25, 0, g, body * 0.06, body * 0.9, body * 0.06); arm.rotation.z = -sx * 1.05; }
  return { group: g, height: headY + head };
}
/**
 * Meshy 모델을 인형과 같은 밝기·음영으로: 툰 재질 + 부드러운 음영(DOLL_RAMP). 원본 재질(PBR)은 환경맵이 없는 이 장면에서 어둡게 나오고,
 * 렌더러가 선형 출력이라 텍스처도 선형으로 읽어야 색이 그대로 나온다 (loadDoll 과 같다). 원본 장면의 재질을 한 번만 바꾼다 (복제본은 재질을 같이 쓴다).
 * 복제본은 그림자 설정을 복제할 때 가져가므로 원본을 바꾸면 된다
 */
function toonModel(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.receiveShadow = false; // 인형처럼 그림자는 땅에 드리우기만 한다 (자기 그림자를 받으면 해를 등진 쪽이 더 어두워진다)
    const map = o.material.map; if (map) map.encoding = THREE.LinearEncoding;
    o.material = new THREE.MeshToonMaterial({ map, color: 0xffffff, gradientMap: DOLL_RAMP, side: o.material.side });
  });
}
/** 화면에 세울 눈사람: 3D 모델이 있으면 키를 맞춰 그것을, 없으면 임시 모양. 거꾸로면 뒤집는다 */
function buildSnowman(s) {
  const lo = s.bottom / 32, hi = s.top / 32, body = s.upside ? hi : lo, head = s.upside ? lo : hi;
  const root = new THREE.Group(), inner = new THREE.Group(); root.add(inner);
  const glb = optionalModel(`snowman-${s.kind}`);
  let height;
  if (glb.state === "ok") {
    if (!glb.toon) { toonModel(glb.scene); glb.toon = true; }
    const m = glb.scene.clone(true), box = new THREE.Box3().setFromObject(m), h = box.max.y - box.min.y || 1;
    height = (body + head) * 2 * 0.92; m.scale.setScalar(height / h); m.position.y = -box.min.y * height / h; inner.add(m);
  } else { const shape = buildSnowmanShape(body, head); inner.add(shape.group); height = shape.height; }
  if (s.upside) { inner.rotation.z = Math.PI; inner.position.y = height; } // 머리가 바닥, 몸통이 위
  return { root, glb: glb.state };
}
const snowmen = new Map();
/** 서버 눈사람을 그린다. 막 세운 것은 통통 튀며 나타나고 '눈사람 완성!', 녹으면 눈가루. 3D 모델을 다 받으면 다시 만든다 */
let snowmenPreloaded = false;
function updateSnowmen(dt) {
  // 놀이마당에 처음 들어오면 눈사람 모델을 미리 받아 둔다 (완성되는 순간 기본 모양이 잠깐 보이지 않게)
  if (!snowmenPreloaded && inSnowPlay()) { snowmenPreloaded = true; for (const kind of SNOWMAN_KINDS) optionalModel(`snowman-${kind}`); }
  const list = net.room?.state?.snowmen;
  for (const [id, v] of snowmen) if (!list?.has(id)) { puff(v.root.position.clone().setY(v.root.position.y + 0.4), { size: 0.5, life: 1.4, rise: 0.2, op: 0.7 }); scene.remove(v.root); snowmen.delete(id); }
  list?.forEach((s, id) => {
    let v = snowmen.get(id);
    if (v && v.glb === "loading" && optionalModel(`snowman-${s.kind}`).state !== "loading") { scene.remove(v.root); snowmen.delete(id); v = Object.assign(buildSnowman(s), { t: v.t }); scene.add(v.root); snowmen.set(id, v); }
    if (!v) {
      const fresh = (serverTick() - s.tick) * TICK_MS < 2000;
      v = Object.assign(buildSnowman(s), { t: fresh ? 0 : 9 }); scene.add(v.root); snowmen.set(id, v);
      // 두 눈덩이는 눈사람이 됐으니 사라지는 눈가루 없이 지운다
      for (const bv of bigballs.values()) if (Math.hypot(bv.p.x - s.x, bv.p.y - s.y) < s.bottom + s.top + 24) bv.thrown = true;
      if (fresh) { const at = new THREE.Vector3(s.x / 32, heightAt(s.x / 32, s.y / 32), s.y / 32); for (let i = 0; i < 10; i++) puff(at.clone().add(new THREE.Vector3(rr(-0.4, 0.4), rr(0.2, 1.2), rr(-0.4, 0.4))), { size: 0.06, life: 1, rise: 0.5, op: 0.9 }); popText(t("snow.snowman"), at, 1.6); sound.play("pop", 0.6); }
    }
    v.t += dt;
    const x = s.x / 32, z = s.y / 32, pop = v.t < 0.5 ? 1 + Math.sin(v.t / 0.5 * Math.PI) * 0.15 : 1;
    v.root.position.set(x, heightAt(x, z) - 0.03, z); v.root.rotation.y = s.yaw; v.root.scale.set(1 / pop, pop, 1 / pop);
    // 눈덩이에 맞으면 (8-11) 잠깐 흔들린다
    if (v.wob > 0) { v.wob = Math.max(0, v.wob - dt * 1.6); v.root.rotation.z = Math.sin(v.t * 28) * 0.09 * v.wob; v.root.rotation.x = Math.cos(v.t * 23) * 0.05 * v.wob; }
  });
}
// ───────── 눈오리 집게 (8-6): 놓인 것은 땅에 두고 밑에 은은하게 반짝인다. 든 것은 그 사람 오른손에서 오리 틀이 앞을 향한다 ─────────
// 3D 모델 /models/snow-duck-tongs.glb (scripts/split-duck-tongs.mjs 로 만든다: 핀에 jawL·jawR 노드, 오리 틀이 -x) 가 있으면 그것을 길이(TONGS.len)에 맞춰,
// 없으면 임시 모양 (노란 플라스틱 집게 + 끝에 오리 틀). grip = 쥐는 자리 (모델 좌표 m, 손잡이 쪽). 눈오리를 찍을 때 두 팔을 open(라디안)까지 벌렸다 오므린다.
// 바닥에 놓인 것은 멀리서도 보이게 floor 배로 크게 (밑의 빛도), 손에 들면 원래 크기로 줄어든다
const TONGS = { len: 0.42, color: 0xf3c84b, duck: 0xffe27a, beak: 0xf08a3c, glow: 0.55, held: -0.5, stamp: 1.1, grip: [0.035, 0.012, 0], open: 0.35, floor: 2 };
function buildTongs() {
  const root = new THREE.Group(), inner = new THREE.Group(); root.add(inner);
  const glb = optionalModel("snow-duck-tongs");
  let jaws = null, ground = 0.03;
  if (glb.state === "ok") {
    // 쥐는 자리가 원점, 오리 틀(-x)이 앞(+z)을 보게 돌린다
    const m = glb.scene.clone(true), box = new THREE.Box3().setFromObject(m), k = TONGS.len / ((box.max.x - box.min.x) || 1), G = TONGS.grip;
    m.scale.setScalar(k); m.position.set(-G[0] * k, -G[1] * k, -G[2] * k); inner.rotation.y = Math.PI / 2; inner.add(m);
    const L = m.getObjectByName("jawL"), R = m.getObjectByName("jawR"); if (L && R) jaws = [L, R];
    ground = (G[1] - box.min.y) * k;
  } else {
    const L = TONGS.len, arm = sgeo("tongs-arm", () => new THREE.BoxGeometry(1, 1, 1));
    // 뒤쪽 경첩에서 앞으로 벌어지는 두 손잡이, 끝에 오리 반쪽 틀 두 개
    for (const sx of [-1, 1]) {
      const a = part(arm, TONGS.color, sx * 0.025, 0, -L * 0.05, inner, 0.018, 0.012, L * 0.75); a.rotation.y = sx * 0.07;
      const tip = pivot(sx * 0.05, 0, L * 0.36, inner);
      part(SPH, TONGS.duck, 0, 0, 0, tip, 0.045, 0.035, 0.06);
      part(SPH, TONGS.duck, 0, 0.03, 0.045, tip, 0.03);
      part(sgeo("tongs-beak", () => new THREE.ConeGeometry(1, 2, 6).rotateX(Math.PI / 2).translate(0, 0, 1)), TONGS.beak, 0, 0.028, 0.07, tip, 0.012);
    }
    part(sgeo("tongs-hinge", () => new THREE.CylinderGeometry(1, 1, 1, 10)), 0xe0a93a, 0, 0, -L * 0.42, inner, 0.03, 0.03, 0.03);
  }
  inner.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { root, glb: glb.state, jaws, ground, open: 0 };
}
const tongsViews = new Map();
function updateTongs(now) {
  const list = net.room?.state?.tongs;
  for (const [id, v] of tongsViews) if (!list?.has(id)) { scene.remove(v.root); scene.remove(v.glow); tongsViews.delete(id); }
  list?.forEach((tg, id) => {
    let v = tongsViews.get(id);
    if (v && v.glb === "loading" && optionalModel("snow-duck-tongs").state !== "loading") { scene.remove(v.root); scene.remove(v.glow); tongsViews.delete(id); v = null; }
    if (!v) { v = buildTongs(); v.yaw = hash(id.length * 7, id.charCodeAt(id.length - 1)) * Math.PI * 2; v.glow = glow(0, 0, 0, 0.9, null, TONGS.glow); scene.add(v.root); tongsViews.set(id, v); }
    const mine = tg.holder !== "" && tg.holder === net.room.sessionId, c = mine ? player : tg.holder ? remotes.get(tg.holder) : null;
    v.glow.visible = !tg.holder;
    // 눈오리 찍기(1초): 처음에 벌리고, 눈밭에 대고 꽉 오므린다. 그 밖에는 닫혀 있다
    const st = c?.snow.s === "stamp" ? c.snow.t : null, want = st == null ? 0 : smooth01(st, 0, 0.25) * (1 - smooth01(st, 0.6, 0.9));
    v.open = ease(v.open, want, 0.3);
    if (v.jaws) { v.jaws[0].rotation.y = v.open * TONGS.open; v.jaws[1].rotation.y = -v.open * TONGS.open; }
    v.size = ease(v.size ?? (c?.model ? 1 : TONGS.floor), c?.model ? 1 : TONGS.floor, 0.15); v.root.scale.setScalar(v.size);
    if (c?.model) {
      // 오른손에서 앞쪽 위로 비스듬히
      v.root.visible = !c.hidden; c.model.root.updateWorldMatrix(true, true);
      v.tilt = ease(v.tilt ?? TONGS.held, c.snow.s === "stamp" ? TONGS.stamp : TONGS.held, 0.2); // 찍을 때는 끝을 눈밭으로
      c.model.food.right.anchor.getWorldPosition(v.root.position); v.root.rotation.set(v.tilt, c.yaw, 0, "YXZ");
      return;
    }
    const x = tg.x / 32, z = tg.y / 32, y = heightAt(x, z);
    v.root.visible = true; v.root.position.set(x, y + v.ground * v.size, z); v.root.rotation.set(0, v.yaw, 0);
    v.glow.position.set(x, y + 0.08, z); v.glow.scale.setScalar(0.9 * v.size); v.glow.material.opacity = TONGS.glow * (0.6 + 0.4 * Math.sin(now * 3 + v.yaw));
  });
}
// ───────── 눈오리 (8-7): 하얀 눈 오리. 3D 모델 /models/snow-duck.glb 가 있으면 그것을 키(DUCK.h)에 맞춰, 없으면 임시 모양. 막 찍은 것은 통 튀며 나타난다 ─────────
const DUCK = { h: 0.2, eye: 0x2b2238 };
function buildDuck() {
  const root = new THREE.Group(), glb = optionalModel("snow-duck");
  if (glb.state === "ok") {
    const m = glb.scene.clone(true), box = new THREE.Box3().setFromObject(m), k = DUCK.h / ((box.max.y - box.min.y) || 1);
    m.scale.setScalar(k); m.position.y = -box.min.y * k; root.add(m);
  } else {
    part(SPH, BIG_M, 0, 0.065, 0, root, 0.075, 0.06, 0.1);
    part(SPH, BIG_M, 0, 0.13, 0.07, root, 0.05);
    part(SPH, BIG_M, 0, 0.12, 0.125, root, 0.03, 0.014, 0.03);
    part(SPH, BIG_M, 0, 0.1, -0.09, root, 0.03, 0.02, 0.03).rotation.x = 0.6;
    for (const sx of [-1, 1]) part(SPH, DUCK.eye, sx * 0.025, 0.145, 0.105, root, 0.007);
  }
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { root, glb: glb.state };
}
const duckViews = new Map();
function updateDucks(dt) {
  const list = net.room?.state?.ducks;
  for (const [id, v] of duckViews) if (!list?.has(id)) { puff(v.root.position.clone().setY(v.root.position.y + 0.08), { size: 0.08, life: 1, rise: 0.15, op: 0.7 }); scene.remove(v.root); duckViews.delete(id); }
  list?.forEach((d, id) => {
    let v = duckViews.get(id);
    if (v && v.glb === "loading" && optionalModel("snow-duck").state !== "loading") { scene.remove(v.root); duckViews.delete(id); v = Object.assign(buildDuck(), { t: v.t }); scene.add(v.root); duckViews.set(id, v); }
    if (!v) {
      const fresh = (serverTick() - d.tick) * TICK_MS < 1500;
      v = Object.assign(buildDuck(), { t: fresh ? 0 : 9 }); scene.add(v.root); duckViews.set(id, v);
      if (fresh) { const at = new THREE.Vector3(d.x / 32, heightAt(d.x / 32, d.y / 32) + 0.08, d.y / 32); for (let i = 0; i < 4; i++) puff(at, { size: 0.04, life: 0.6, rise: 0.3, op: 0.9 }); popText(t("snow.duck"), at, 0.4); }
    }
    v.t += dt;
    const x = d.x / 32, z = d.y / 32, s = v.t < 0.35 ? Math.sin(Math.min(1, v.t / 0.35) * Math.PI * 0.5) * (1 + Math.sin(v.t / 0.35 * Math.PI) * 0.25) : 1;
    v.root.position.set(x, heightAt(x, z), z); v.root.rotation.y = d.yaw; v.root.scale.setScalar(Math.max(0.01, s));
  });
}
/** 빈손으로 주울 수 있는 집게가 가까이 있는지 (서버 pickTongs 와 같은 거리) */
function tongsNear() {
  let ok = false;
  net.room?.state?.tongs?.forEach((tg) => { if (tg.holder === "" && Math.hypot(tg.x - sim.cur.x, tg.y - sim.cur.y) <= SNOW_TONGS_PICK_PX) ok = true; });
  return ok;
}
/** 안고 있는 눈덩이를 지금 내려놓으면 놓아둔 눈덩이 위에 올라가는지 (서버 put 과 같은 판정) */
function canStackHere() {
  if (myView()?.snow !== "carry") return false;
  const r = myThrowR(), at = rollTarget(sim.cur, sim.facing, r); let ok = false;
  net.room.state.bigballs.forEach((b) => { if (b.roller === "" && canStackOn(at, r, b)) ok = true; });
  return ok;
}
/** 빈손으로 다시 잡을 수 있는 놓아둔 큰 눈덩이가 가까이 있는지 (서버 SnowSystem.grabbable 과 같은 거리) */
function grabbableNear() {
  let ok = false;
  net.room?.state?.bigballs?.forEach((b) => { if (b.roller === "" && Math.hypot(b.x - sim.cur.x, b.y - sim.cur.y) - b.r <= SNOW_GRAB_PX) ok = true; });
  return ok;
}
// 맞은 자리 터지기 (8-11): 서버가 알려 준 맞은 것(obj, shared SnowHitObject)에 따라 터지는 모양을 고른다.
// 눈가루(puff)에 더해 눈 조각(chunk)이 튀어 중력으로 떨어져 땅에 잠깐 남고, 사물에 맞으면 맞은 쪽에 눈 얼룩(stain)이 붙었다 녹는다.
// 나무는 가지의 눈이 후드득 떨어지고, 눈사람은 흔들린다. 가까우면 퍽 소리 (멀수록 작게)
const SPLAT = {
  ground: { puffs: 8, chunks: 8, speed: 1.4, up: 1.6, back: 0 },
  person: { puffs: 10, chunks: 8, speed: 1.6, up: 1.8, back: 0.6 },
  object: { puffs: 16, chunks: 14, speed: 2.2, up: 2.4, back: 1.2 },
  gravity: 9.8, chunkLife: 1.6, chunkMax: 140, stainLife: 5, hearTiles: 10,
};
const CHUNK_GEO = new THREE.IcosahedronGeometry(1, 0), CHUNK_M = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true });
const STAIN_GEO = new THREE.SphereGeometry(1, 12, 8);
const chunks = [], stains = [];
function chunk(pos, vel, size) {
  let c = chunks.find((q) => !q.alive);
  if (!c) { if (chunks.length >= SPLAT.chunkMax) return; c = { m: new THREE.Mesh(CHUNK_GEO, CHUNK_M.clone()) }; c.m.castShadow = false; scene.add(c.m); chunks.push(c); }
  Object.assign(c, { alive: true, t: 0, v: vel, rest: false }); c.m.position.copy(pos); c.m.scale.setScalar(size); c.m.rotation.set(rr(0, 6), rr(0, 6), 0); c.m.material.opacity = 1; c.m.visible = true;
}
/**
 * 서버는 눈덩이가 장애물 칸에 들어서거나 사물 둘레에 닿는 순간 멈추므로, 나무·바위·눈사람은 실제 겉면(줄기·돌·몸통)까지 옮겨 붙인다.
 * 가장 가까운 것의 가운데에서 날아온 쪽으로 반지름만큼. 높이는 그 사물 키 안으로. 못 찾으면 그대로
 */
const TRUNK_R = 0.13, ROCK_R = 0.38;
function contactPoint(obj, x, y, z, dx, dy) {
  let best = null, bd = 1.3;
  const near = (cx, cz, r, top) => { const d = Math.hypot(cx - x, cz - z); if (d < bd) { bd = d; best = { cx, cz, r, top }; } };
  if (obj === "tree") for (const t of world.treeSpots) near(t.x, t.z, TRUNK_R * t.s, 2.2 * t.s);
  else if (obj === "rock") for (const r of world.rockSpots) near(r.x, r.z, ROCK_R * r.s, 0.3 * r.s);
  else if (obj === "snowman") net.room?.state?.snowmen?.forEach((s) => near(s.x / 32, s.y / 32, s.bottom / 32 * 0.95, snowmanHeight(s.bottom, s.top)));
  if (!best) return { x, y, z };
  const g = heightAt(best.cx, best.cz), cx = best.cx - dx * best.r, cz = best.cz - dy * best.r;
  return { x: cx, y: Math.min(Math.max(y, g + 0.12), g + best.top), z: cz };
}
/** 눈덩이가 퍼짐. obj = 맞은 것 ("" = 사람, ground = 땅, 나머지 = 사물), dx·dy = 날아온 방향 */
function splatSnow(x, y, z, obj, R = 0, dx = 0, dy = 0) {
  ({ x, y, z } = contactPoint(obj, x, y, z, dx, dy));
  const k = 1 + R * 4; // 큰 눈덩이는 더 크게 퍼진다
  const kind = obj === "ground" ? SPLAT.ground : obj === "" ? SPLAT.person : SPLAT.object, at = new THREE.Vector3(x, y, z);
  // 눈가루: 사방으로 퍼지며 피어오른다
  for (let i = 0; i < kind.puffs + R * 12; i++) {
    const a = rr(0, Math.PI * 2), s = rr(0.2, 0.7) * k;
    puff(at.clone().add(new THREE.Vector3(rr(-0.08, 0.08) * k, rr(0, 0.12) * k, rr(-0.08, 0.08) * k)), { size: rr(0.05, 0.09) * k, life: rr(0.6, 1), rise: rr(0.2, 0.6), op: 0.95, dx: Math.cos(a) * s - dx * kind.back * 0.3, dz: Math.sin(a) * s - dy * kind.back * 0.3 });
  }
  // 눈 조각: 사물에 맞으면 맞은 반대쪽(던진 쪽)과 옆으로 튀고, 땅이면 고리처럼 퍼진다
  for (let i = 0; i < kind.chunks + R * 10; i++) {
    const a = rr(0, Math.PI * 2), s = rr(0.4, 1) * kind.speed;
    chunk(at, new THREE.Vector3(Math.cos(a) * s - dx * kind.back * rr(0.5, 1.5), rr(0.5, 1) * kind.up, Math.sin(a) * s - dy * kind.back * rr(0.5, 1.5)), rr(0.025, 0.05) * k);
  }
  if (obj === "ground") {
    const mesh = new THREE.Mesh(MARK_GEO, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
    mesh.position.set(x, heightAt(x, z) + 0.02, z); mesh.scale.set(SNOW_FLY.mark * 1.4 * k, 1, SNOW_FLY.mark * 1.1 * k); mesh.rotation.y = rr(0, Math.PI); scene.add(mesh); snowMarks.push({ mesh, t: 0 });
  } else if (obj !== "") {
    // 맞은 쪽에 납작한 눈 얼룩 (날아온 쪽을 본다)
    const stain = new THREE.Mesh(STAIN_GEO, new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true }));
    stain.position.set(x - dx * 0.01, y, z - dy * 0.01); stain.rotation.y = Math.atan2(dx, dy); stain.scale.set(0.15 * k, 0.12 * k, 0.04 * k); stain.castShadow = false;
    scene.add(stain); stains.push({ mesh: stain, t: 0 });
    // 나무: 가지에 쌓인 눈이 후드득
    if (obj === "tree") for (let i = 0; i < 10; i++) chunk(new THREE.Vector3(x + rr(-0.6, 0.6), heightAt(x, z) + rr(1.4, 2.6), z + rr(-0.6, 0.6)), new THREE.Vector3(rr(-0.2, 0.2), rr(-0.5, 0.2), rr(-0.2, 0.2)), rr(0.03, 0.06));
    // 눈사람: 맞은 눈사람이 흔들린다
    if (obj === "snowman") { let best = null, bd = 2; for (const v of snowmen.values()) { const d = Math.hypot(v.root.position.x - x, v.root.position.z - z); if (d < bd) { bd = d; best = v; } } if (best) best.wob = 1; }
  }
  if (obj !== "") { const d = Math.hypot(player.pos.x - x, player.pos.z - z); if (d < SPLAT.hearTiles) sound.play("pop", 0.55 * (1 - d / SPLAT.hearTiles)); }
}
/** 눈 조각(중력으로 떨어져 땅에서 잠깐 남았다 사라짐)·눈 얼룩(서서히 녹음) */
function updateSplats(dt) {
  for (const c of chunks) {
    if (!c.alive) continue;
    c.t += dt; const p = c.m.position;
    if (!c.rest) {
      c.v.y -= SPLAT.gravity * dt; p.addScaledVector(c.v, dt); c.m.rotation.x += dt * 6;
      const g = heightAt(p.x, p.z) + c.m.scale.x * 0.5; if (p.y <= g && c.v.y < 0) { p.y = g; c.rest = true; }
    }
    const k = c.t / SPLAT.chunkLife; if (k >= 1) { c.alive = false; c.m.visible = false; continue; }
    c.m.material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
  }
  for (let i = stains.length - 1; i >= 0; i--) {
    const s = stains[i]; s.t += dt; const k = s.t / SPLAT.stainLife;
    s.mesh.material.opacity = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
    if (k >= 1) { scene.remove(s.mesh); s.mesh.material.dispose(); stains.splice(i, 1); }
  }
}
/** 서버 눈 놀이 상태를 화면용으로 (바뀐 뒤 흐른 시간 t). 다 뭉치면 폴짝, 뭉치는 동안 눈가루 */
function syncSnow(c, p, dt) {
  const s = p?.snow ?? "";
  if (s !== c.snow.s) {
    if (c.snow.s === "scoop" && s === "ball") { c.hop = 0.45; if (c === player) sound.play("pop", 0.5); }
    if (c.snow.s === "ball" && s === "" && c.throwP == null && c.model) puff(c.model.snowBall.getWorldPosition(new THREE.Vector3()), { size: 0.06, life: 0.8, rise: 0.2, op: 0.8 });
    c.snow = { s, t: 0, puffT: 0 }; return;
  }
  c.snow.t += dt;
  if ((s === "scoop" || s === "stamp") && c.model && (c.snow.puffT -= dt) <= 0) { c.snow.puffT = 0.18; puff(new THREE.Vector3(c.pos.x, c.pos.y + 0.08, c.pos.z).addScaledVector(new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw)), SNOW_CROUCH.handZ), { size: 0.04, life: 0.6, rise: 0.25, op: 0.8 }); }
}

// ───────── 이모티콘 보내기: 쿨다운은 서버가 받아 준 내 마지막 이모티콘 틱 기준 (서버도 다시 확인) ─────────
function emoteCooldown() { const me = myView(); if (!me?.emoteTick) return 0; return Math.max(0, EMOTE_COOLDOWN_SEC - ((serverTick() - me.emoteTick) * TICK_MS) / 1000); }
function sendEmote(i) { const e = EMOTES[i]; closeEmotes(); if (!e || emoteCooldown() > 0) return; send(MSG.emote, { emote: e[0] }); }
function openEmotes() { $("emotePal").classList.toggle("hidden"); }
function closeEmotes() { $("emotePal").classList.add("hidden"); }
EMOTES.forEach(([, name], i) => { const b = document.createElement("button"); b.innerHTML = `<i style="background-position:${emoteFrame(i)}"></i><span>${name}</span>`; b.onclick = () => sendEmote(i); $("emotePal").append(b); });

// ───────── 렌더링: 원근 카메라 + 툰 음영 + 안개. 카메라는 걷는 쪽을 조금 앞서 보며 부드럽게 따라온다 ─────────
const camera = new THREE.PerspectiveCamera(30, 1, 0.3, 220);
const CAM_DIR = new THREE.Vector3();
const camTarget = state.pos.clone();
const ART = 0.75 / 32; // 폴짝·덜덜 흔들림 단위 (예전 도트 시트 1픽셀)
scene.background = new THREE.Color(0xdde2f2); scene.fog = new THREE.Fog(0xdde2f2, 30, 70);
const dayPalette = { sky: new THREE.Color(0xdde2f2), top: new THREE.Color(0xdfe4ff), ground: new THREE.Color(0x8a7fb0), sun: new THREE.Color(0xfff0dc) };
const nightPalette = { sky: new THREE.Color(0x29324a), top: new THREE.Color(0xbcc9eb), ground: new THREE.Color(0x7b7897), sun: new THREE.Color(0xc6d1ef) };
let daylightMode = "auto", daylight = parkDaylight(), nextDaylightUpdate = 0;
if (DEV_KEYS) {
  $("timePreview").classList.remove("hidden");
  const buttons = $("timePreview").querySelectorAll("button[data-time]");
  buttons.forEach((button) => { button.onclick = () => {
    daylightMode = button.dataset.time;
    buttons.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    nextDaylightUpdate = 0;
    updateDaylight(performance.now());
  }; });
}
function updateDaylight(nowMs) {
  if (nowMs < nextDaylightUpdate) return;
  nextDaylightUpdate = nowMs + 1000;
  daylight = daylightMode === "day" ? 1 : daylightMode === "night" ? 0 : parkDaylight();
  scene.background.copy(nightPalette.sky).lerp(dayPalette.sky, daylight);
  scene.fog.color.copy(scene.background);
  skyLight.color.copy(nightPalette.top).lerp(dayPalette.top, daylight);
  skyLight.groundColor.copy(nightPalette.ground).lerp(dayPalette.ground, daylight);
  skyLight.intensity = 0.31 + 0.24 * daylight; // 밤엔 어둡게 두고 밝기는 가로등이 맡는다 (낮 0.55 그대로)
  sun.color.copy(nightPalette.sun).lerp(dayPalette.sun, daylight);
  sun.intensity = 0.2 + 0.5 * daylight;
}
const camS = { yaw: Math.PI / 4, pitch: 0.62, dist: 13, off: 0 };
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, QUAL.dpr)); renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = w < h ? 40 : 30; camera.updateProjectionMatrix(); snow.uPx.value = renderer.getPixelRatio();
}
addEventListener("resize", resize);
sun.shadow.mapSize.set(QUAL.shadow, QUAL.shadow);
const camRight = new THREE.Vector3(), camUp = new THREE.Vector3(), tmp = new THREE.Vector3(), want = new THREE.Vector3(), lastPos = state.pos.clone(), vel = new THREE.Vector3();
let shadowTick = 0;
// 가림 막기: 캐릭터와 카메라 사이를 가게(포장마차·트럭) 모델이 가리면, 가린 곳 바로 앞까지 카메라를 당겨 캐릭터가 보이게 한다.
// 0.1초마다 발·가운데·머리 높이에서 실제 카메라 위치까지 광선을 쏴 보고, 가까워질 땐 빠르게·다시 물러날 땐 천천히 움직인다.
// 지붕 아래(포장마차 안 의자 등)에 들어가 있으면 카메라를 지붕보다 낮게 두되, 너무 코앞으로 붙지 않게 COMFY 거리만큼은 떨어지도록 내려다보는 각도를 낮춘다.
// 나무 등은 넣지 않는다 (숲에서 계속 들락거리지 않게)
const occl = { ray: new THREE.Raycaster(), dist: 13, want: 13, pitch: 0.62, pitchWant: 0.62, next: 0, MIN: 1.2, GAP: 0.35, COMFY: 3.2, LOW: 0.12, UP: new THREE.Vector3(0, 1, 0), LIFT: [-0.4, 0, 0.6], from: new THREE.Vector3(), dir: new THREE.Vector3(), eye: new THREE.Vector3() };
// 가게 모델은 정점 위치를 정수로 줄여 저장(KHR_mesh_quantization)해서, 이 three.js(r128) 의 광선 검사가 제자리를 못 읽는다.
// 모델을 다 불러오면 한 번만 실제 좌표(월드)로 풀어 낸 검사용 덩어리를 만들어 둔다 (화면에는 그리지 않는다). 비춰 보이는 비닐 막·전구 빛은 뺀다
function occlusionProxy(group) {
  group.updateMatrixWorld(true);
  const out = [], v = new THREE.Vector3();
  group.traverse((o) => {
    if (!o.isMesh || o.visible === false) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (m?.transparent && m.opacity < 0.6) return; // 비춰 보이는 비닐 막 등은 가리지 않는다
    const pos = o.geometry.attributes.position, index = o.geometry.index, arr = pos.isInterleavedBufferAttribute ? pos.data.array : pos.array;
    const k = !pos.normalized ? 1 : arr instanceof Int8Array ? 1 / 127 : arr instanceof Uint8Array ? 1 / 255 : arr instanceof Int16Array ? 1 / 32767 : arr instanceof Uint16Array ? 1 / 65535 : 1;
    const n = index ? index.count : pos.count;
    for (let t = 0; t < n; t++) {
      const i = index ? index.getX(t) : t;
      v.set(Math.max(-1, pos.getX(i) * k), Math.max(-1, pos.getY(i) * k), Math.max(-1, pos.getZ(i) * k)).applyMatrix4(o.matrixWorld);
      out.push(v.x, v.y, v.z);
    }
  });
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position", new THREE.Float32BufferAttribute(out, 3)); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); mesh.updateMatrixWorld(true);
  return mesh;
}
/** 지금 시점(yaw·pitch, 거리 maxDist)에서 가게에 가리지 않는 카메라 거리와 내려다보는 각도 */
function occludedView(maxDist, yaw, pitch) {
  const { ray, from, dir, eye } = occl, near = [];
  for (const tr of trucks) {
    const status = tr.group.userData.modelStatus ?? "none";
    if (!tr.occMesh || tr.occStatus !== status) { tr.occMesh?.geometry.dispose(); tr.occMesh = occlusionProxy(tr.group); tr.occStatus = status; }
    const sphere = tr.occMesh.geometry.boundingSphere;
    if (camTarget.distanceTo(sphere.center) <= sphere.radius + maxDist) near.push(tr.occMesh);
  }
  // 세 광선은 같은 카메라 위치에서 끝난다. 평행하게 쏘면 머리 위 지붕이나
  // 카메라 뒤 물체까지 가림으로 잡아, 정면이 뚫린 가게 앞에서도 확대된다.
  function visibleDistance(atPitch) {
    dir.set(Math.sin(yaw) * Math.cos(atPitch), Math.sin(atPitch), Math.cos(yaw) * Math.cos(atPitch));
    eye.copy(camTarget).addScaledVector(dir, maxDist);
    let best = maxDist;
    for (const lift of occl.LIFT) {
      from.copy(camTarget).y += lift;
      dir.subVectors(eye, from);
      const length = dir.length();
      dir.divideScalar(length);
      ray.set(from, dir); ray.near = 0.3; ray.far = length;
      for (const mesh of near) {
        if (!ray.ray.intersectsBox(mesh.geometry.boundingBox)) continue;
        const hit = ray.intersectObject(mesh)[0];
        if (hit) best = Math.min(best, hit.distance / length * maxDist - occl.GAP);
      }
    }
    return best;
  }
  let best = visibleDistance(pitch);
  if (best === maxDist) return { dist: maxDist, pitch };
  // 실제 시야가 막혔고 지붕 아래에 있을 때만 각도를 낮춘다.
  let roof = Infinity;
  for (const mesh of near) {
    const b = mesh.geometry.boundingBox;
    if (camTarget.x <= b.min.x || camTarget.x >= b.max.x || camTarget.z <= b.min.z || camTarget.z >= b.max.z) continue;
    ray.set(camTarget, occl.UP); ray.near = 0.2; ray.far = 8;
    const hit = ray.intersectObject(mesh)[0]; if (hit) roof = Math.min(roof, hit.distance);
  }
  if (roof < Infinity) {
    pitch = Math.max(occl.LOW, Math.min(pitch, Math.asin(Math.min(1, Math.max(0, roof - occl.GAP) / occl.COMFY))));
    best = visibleDistance(pitch);
  }
  return { dist: Math.max(occl.MIN, best), pitch };
}
/** 레이스 시점: 이 상태들에서 썰매 뒤 위 (기울기 rad·거리 m, 거리는 확대·축소로 바뀜), 썰매 방향을 따라 도는 빠르기 (평소 1.2) */
const RACE_CAM = { states: ["ready", "countdown", "running"], pitch: 0.82, dist: 10, follow: 0.9 };
const racingView = () => !!player.sled && player.heading != null && RACE_CAM.states.includes(myView()?.race);
function updateCamera(dt) {
  if (dt > 0) { tmp.subVectors(state.pos, lastPos).divideScalar(dt).setY(0); if (tmp.lengthSq() > 36) tmp.set(0, 0, 0); vel.lerp(tmp, 1 - Math.exp(-dt * 3)); } lastPos.copy(state.pos);
  const pick = state.mode === "pick", k = 1 - Math.exp(-dt * 6);
  // 고르는 동안은 얼굴 앞 가까이, 들어가면 공원 안쪽을 보는 시점으로 물러난다
  // view.lift: 바라보는 점을 캐릭터 위로 올린다 (큰 트리 전체를 화면에 담을 때. 평소 0)
  want.set(state.pos.x, state.pos.y + (pick ? 0.8 : 0.6) + (view.lift || 0), state.pos.z); if (!pick && state.mode !== "edit") want.addScaledVector(vel, 0.35);
  camTarget.lerp(want, 1 - Math.exp(-dt * (pick ? 6 : 4.5)));
  // 레이스 중(출발선~달리는 동안)에는 썰매 뒤 위에서 썰매가 보는 쪽을 보게 고정: 방향을 바꾸면 시점도 따라 돈다 (돌려 보기는 무시, 확대·축소는 RACE_CAM.dist)
  const race = !pick && racingView();
  camS.yaw = turn(camS.yaw, pick ? yawOf("down") : race ? player.heading + Math.PI : view.yawT, k * (race ? RACE_CAM.follow : 1.2));
  camS.pitch = ease(camS.pitch, pick ? 0.14 : race ? RACE_CAM.pitch : view.pitchT, k * 1.2);
  camS.dist = ease(camS.dist, pick ? 5.6 : race ? RACE_CAM.dist : view.distT, k); camS.off = ease(camS.off, pick ? 0.14 : 0, k);
  let camDist = camS.dist, camPitch = camS.pitch;
  if (state.mode === "play") {
    const nowMs = performance.now();
    if (nowMs >= occl.next) { occl.next = nowMs + 100; const v = occludedView(camS.dist, camS.yaw, Math.max(0.02, camS.pitch)); occl.want = v.dist; occl.pitchWant = v.pitch; }
    occl.dist = Math.min(camS.dist, ease(occl.dist, occl.want, 1 - Math.exp(-dt * (occl.want < occl.dist ? 12 : 2.5))));
    occl.pitch = Math.min(camS.pitch, ease(occl.pitch, occl.pitchWant, 1 - Math.exp(-dt * (occl.pitchWant < occl.pitch ? 8 : 2.5))));
    camDist = Math.min(camDist, occl.dist); camPitch = Math.min(camPitch, occl.pitch);
  } else { occl.dist = camS.dist; occl.pitch = camS.pitch; }
  // 올려다보기: 카메라 자리는 눈높이(기울기 0.02)에 두고, 모자란 만큼 고개만 위로 든다
  const lookUp = Math.max(0, 0.02 - camS.pitch); camPitch = Math.max(camPitch, 0.02);
  CAM_DIR.set(Math.sin(camS.yaw) * Math.cos(camPitch), Math.sin(camPitch), Math.cos(camS.yaw) * Math.cos(camPitch));
  VIEW_T.set(Math.sin(camS.yaw), Math.cos(camS.yaw)); VIEW_R.set(Math.cos(camS.yaw), -Math.sin(camS.yaw));
  camera.position.copy(camTarget).addScaledVector(CAM_DIR, camDist);
  // 낮게 내려 보면 카메라가 언덕·눈 둔덕 속으로 들어가지 않게 땅 위에 둔다
  camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 0.35); camera.lookAt(camTarget); if (lookUp > 0) camera.rotateX(lookUp);
  // 고르는 화면은 아래 판이 가리지 않게 인형을 화면 위쪽에 둔다
  if (camS.off > 0.002) camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * camS.off, innerWidth, innerHeight); else if (camera.view?.enabled) camera.clearViewOffset();
  camera.updateMatrixWorld(); camRight.setFromMatrixColumn(camera.matrixWorld, 0); camUp.setFromMatrixColumn(camera.matrixWorld, 1);
  // 멀리 볼수록 더 보이되 너무 먼 곳까지는 안 보이게 (가장 멀리 물러나도 약 100m)
  scene.fog.near = camS.dist * 1.3 + 5; scene.fog.far = camS.dist * 3.2 + 16;
  // 안개가 다 덮은 너머는 배경과 같은 색이라 그리지 않는다 (먼 나무·땅을 잘라 낸다)
  const far = Math.min(220, Math.ceil(scene.fog.far) + 2); if (camera.far !== far) { camera.far = far; camera.updateProjectionMatrix(); }
  // 그림자: 보이는 만큼만 좁게 잡고, 그림자 지도 한 칸 단위로 맞춰 걸을 때 떨리지 않게. '보통'은 두 프레임에 한 번 다시 그린다
  const R = Math.min(22, Math.max(9, camS.dist * 1.15)), sc = sun.shadow.camera;
  if (sc.right !== R) { Object.assign(sc, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 34 + R }); sc.updateProjectionMatrix(); }
  const st = 2 * R / QUAL.shadow, sx = Math.round(camTarget.x / st) * st, sz = Math.round(camTarget.z / st) * st, sy = Math.round(camTarget.y);
  sun.position.set(sx - 7, sy + 14, sz + 6); sun.target.position.set(sx, sy, sz); sun.target.updateMatrixWorld();
  if (++shadowTick % QUAL.every === 0) renderer.shadowMap.needsUpdate = true;
}

// ───────── 입력 ─────────
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function setRay(x, y) { ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); }
function groundPoint() { const o = ray.ray.origin, d = ray.ray.direction; if (d.y >= 0) return null; let tt = -o.y / d.y; for (let k = 0; k < 8; k++) tt = (heightAt(o.x + d.x * tt, o.z + d.z * tt) - o.y) / d.y; return new THREE.Vector3(o.x + d.x * tt, 0, o.z + d.z * tt); }
const scr = new THREE.Vector3();
/** 세계 위치 + 높이 → 화면 좌표 [x, y, 보이는지] */
function project(p, h) { scr.set(p.x, p.y + h, p.z).project(camera); return [(scr.x + 1) / 2 * innerWidth, (1 - scr.y) / 2 * innerHeight, scr.z < 1 && Math.abs(scr.x) < 1.1 && Math.abs(scr.y) < 1.1]; }
const nearScreen = (p, h, x, y, r) => { const [sx, sy, ok] = project(p, h); return ok && Math.hypot(x - sx, y - sy) < r; };
/**
 * 화면을 누름: 내 캐릭터 → 손에 든 간식, 고양이 → 쓰다듬기, 다른 사람 → 숨기기 메뉴, 트럭 → 주문, 벤치 → 앉기, 땅 → 걸어가기.
 * 앉아 있으면 먼저 일어나고(서버 응답 뒤) 그다음 할 일을 한다
 */
function tapAt(x, y) {
  if (state.mode !== "play") return;
  closeEmotes(); closePanels(); setRay(x, y);
  if (nearScreen(player.pos, 0.7, x, y, 34)) return openHandMenu();
  closeHandMenu();
  for (const [id, a] of animals) if (nearScreen(a.pos, 0.3, x, y, 36)) return petAnimal(id);
  for (const r of remotes.values()) if (!r.hidden && r.model && nearScreen(r.pos, 0.7, x, y, 30)) return openPlayerMenu(r.nickname, x, y);
  pending = null;
  const hits = ray.intersectObjects([...trucks.map((tr) => tr.group), ...SEATS.map((s) => s.group)], true);
  let seat = null, tr = null, at = null;
  if (hits.length) { let o = hits[0].object; while (o && !o.userData.truck && !o.userData.seat) o = o.parent; seat = o?.userData.seat || null; tr = trucks.find((k) => k.group === o) || null; at = hits[0].point; }
  if (tr) { if (sim.seated) { afterStand = () => interactTruck(tr, true); requestStand(); } else interactTruck(tr, true); return; }
  const g = at || groundPoint(); if (!g) return;
  const click = { x: g.x * 32, y: g.z * 32 }, def = seat ? SEAT_DEFS.get(seat.id) : null;
  const go = () => (def ? goSit(def, click) : walkTo(click) || toast(t("move.blocked"), 1400));
  if (sim.seated) { if (def && def.id === myView()?.seatId) return; afterStand = go; requestStand(); return; }
  go();
}
let steer = null, orbit = null;
const touches = new Map();
const clampPitch = (p) => Math.max(PITCH[0], Math.min(PITCH[1], p));
function rotateView(dYaw, dPitch) { if (state.mode === "play") questFlags.rotated = true; view.yawT += dYaw; view.pitchT = clampPitch(view.pitchT + dPitch); saveView(); }
function zoomBy(f) {
  // 레이스 중에는 레이스 시점 거리만 바꾼다 (다음 레이스에도 그대로, 평소 시점은 그대로)
  if (racingView()) { RACE_CAM.dist = Math.max(DIST[0], Math.min(DIST[1], RACE_CAM.dist * f)); return; }
  view.distT = Math.max(DIST[0], Math.min(DIST[1], view.distT * f)); saveView();
}
const saveView = () => { if (state.mode === "edit") return; try { localStorage.setItem("parkSdView", JSON.stringify({ yaw: view.yawT, pitch: view.pitchT, dist: view.distT })); } catch {} };
try { const v = JSON.parse(localStorage.getItem("parkSdView") || "null"); if (v && isFinite(v.yaw) && isFinite(v.pitch)) { view.yawT = v.yaw; view.pitchT = clampPitch(v.pitch); if (isFinite(v.dist)) view.distT = Math.max(DIST[0], Math.min(DIST[1], v.dist)); } } catch {}
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("wheel", (e) => { e.preventDefault(); if (state.mode === "play" || state.mode === "edit") zoomBy(Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * 0.0015)))); }, { passive: false });
const pinchDist = () => { const [a, b] = [...touches.values()]; return Math.hypot(b.x - a.x, b.y - a.y); };
// look: 오른쪽 아래를 끌어 시점 돌리기 (좌우 = 빙 돌기, 위아래 = 내려다보는 각도)
let swipe = null, look = null;
canvas.addEventListener("pointerdown", (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  if (state.mode === "pick") { swipe = { id: e.pointerId, x: e.clientX }; return; }
  if (state.mode !== "play") return;
  const zone = controlAt(e.clientX, e.clientY);
  // 조이스틱 손가락은 따로 센다: 걸으면서 다른 손으로 시점을 돌리거나 두 손가락으로 가까이·멀리 할 수 있게
  if (zone === "joy" && !joy && e.button === 0) { joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY, active: false }; return; }
  // 두 손가락(조이스틱 말고)은 벌리고 오므려 가까이·멀리만 한다 (돌리지 않는다)
  if (e.pointerType === "touch") { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2) { steer = look = null; orbit = { touch: true, d0: pinchDist() }; return; } }
  if (e.button === 1 || e.button === 2) { orbit = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
  if (orbit) return;
  if (zone === "look") { look = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, active: false }; return; }
  steer = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), active: false }; });
canvas.addEventListener("pointermove", (e) => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (orbit?.touch && touches.size === 2) { if (touches.has(e.pointerId)) { const d = pinchDist(); zoomBy(orbit.d0 / d); orbit.d0 = d; } if (!joy || joy.id !== e.pointerId) return; }
  if (orbit && orbit.id === e.pointerId) { rotateView(-(e.clientX - orbit.x) * 0.008, (e.clientY - orbit.y) * 0.004); orbit.x = e.clientX; orbit.y = e.clientY; return; }
  if (look && look.id === e.pointerId) {
    if (!look.active && Math.hypot(e.clientX - look.sx, e.clientY - look.sy) > 12) look.active = true;
    if (look.active) rotateView(-(e.clientX - look.x) * 0.008, (e.clientY - look.y) * 0.004);
    look.x = e.clientX; look.y = e.clientY; return;
  }
  if (joy && joy.id === e.pointerId) {
    joy.x = e.clientX; joy.y = e.clientY;
    if (!joy.active && Math.hypot(joy.x - joy.ox, joy.y - joy.oy) > 12) { joy.active = true; follower.cancel(); pending = null; closeHandMenu(); }
    drawJoy(); return;
  }
  if (!steer || steer.id !== e.pointerId) return; steer.x = e.clientX; steer.y = e.clientY;
  if (!steer.active && Math.hypot(steer.x - steer.sx, steer.y - steer.sy) > 12) startSteer(); });
function startSteer() { steer.active = true; follower.cancel(); pending = null; closeHandMenu(); }
function up(e) {
  if (swipe && swipe.id === e.pointerId) { const dx = e.clientX - swipe.x; swipe = null; if (Math.abs(dx) > 40) choosePreset(state.preset + (dx < 0 ? 1 : -1)); return; }
  touches.delete(e.pointerId); if (orbit && (orbit.id === e.pointerId || (orbit.touch && touches.size < 2))) { orbit = null; return; }
  // 끌지 않고 뗐으면 그냥 누르기 (그곳으로 걸어가기)
  if (joy && joy.id === e.pointerId) { if (!joy.active) tapAt(joy.x, joy.y); joy = null; drawJoy(); return; }
  if (look && look.id === e.pointerId) { if (!look.active) tapAt(look.x, look.y); look = null; return; }
  if (!steer || steer.id !== e.pointerId) return; if (!steer.active) tapAt(steer.x, steer.y); steer = null; }
canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
function updateSteer() { if (steer && !steer.active && performance.now() - steer.t > 250 && !nearScreen(player.pos, 0.7, steer.x, steer.y, 34)) startSteer(); }
addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT") return;
  const k = e.key.toLowerCase();
  if (state.mode === "pick") { if (k === "arrowleft") choosePreset(state.preset - 1); if (k === "arrowright") choosePreset(state.preset + 1); if (k === "enter") enterPark(); return; }
  if (state.mode === "edit") {
    // 편집 모드: 편집기 단축키, 아니면 시점 (Z·X·[·] 돌리기, +·- 확대, M 지도). WASD·방향키는 화면 옮기기
    if (["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) e.preventDefault();
    keys.add(k);
    if (!editor.key(k, e)) { if (k === "z" || k === "[") rotateView(-Math.PI / 4, 0); if (k === "x" || k === "]") rotateView(Math.PI / 4, 0); if (k === "=" || k === "+") zoomBy(0.8); if (k === "-") zoomBy(1.25); if (k === "m") openMap(); if (k === "escape") closeMap(); }
    return;
  }
  if (state.mode !== "play") return;
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault(); // 페이지가 스크롤되지 않게
  keys.add(k);
  // Esc: 도감 위에 겹친 창은 맨 위 하나만 (이름 짓기 → 자세히 → 도감)
  if (k === "escape" && !$("petNameDlg").classList.contains("hidden")) return closePetName();
  if (k === "escape" && !$("dexInfo").classList.contains("hidden")) return closeDexInfo();
  if (k === "escape") { closeMenu(); closeHandMenu(); closeMap(); closeHelp(); closePanels(); closeEmotes(); closeCredits(); closeRename(); closePetName(); closeDexInfo(); closeDex(); $("dress").classList.add("hidden"); }
  if (k === "f1" && DEV_KEYS) { e.preventDefault(); toggleCollisionView(); }
  if (k === "f2" && DEV_KEYS) { e.preventDefault(); toggleRaceCourse(); }
  if (sim.body) { if (k === "m") openMap(); if (k === "b" && !e.repeat) sledAction(); if (k === "z") rotateView(-Math.PI / 4, 0); if (k === "x") rotateView(Math.PI / 4, 0); if (k === "=" || k === "+") zoomBy(0.8); if (k === "-") zoomBy(1.25); return; } // 썰매: 꼬챙이 키는 fixedTick 이 읽는다
  if (k === " ") orderHere(); if (k === "q") eat(); if (k === "m") openMap(); if (k === "e") toggleSeat(); if (k === "f") petNearby(); if (k === "t" && !e.repeat) rollAction(); if (k === "g" && !e.repeat) carryAction(); if (k === "y" && !e.repeat) tongsAction(); if (k === "b" && !e.repeat) sledAction(); if (k === "r" && !e.repeat) { if (canThrow()) aim = { kind: "key" }; else if (canStamp()) stampDuck(); else scoopSnow(); }
  if (k === "z") rotateView(-Math.PI / 4, 0); if (k === "x") rotateView(Math.PI / 4, 0); if (k === "=" || k === "+") zoomBy(0.8); if (k === "-") zoomBy(1.25);
  // 숫자키 하나에 처리를 하나만: 트럭 메뉴 → 간식 고르기 → 이모티콘
  if (/^[1-9]$/.test(k)) { const i = +k - 1; if (menuTruck) $("foods").children[i]?.click(); else if (handSig !== null) $("handList").children[i]?.click(); else sendEmote(i); } });
addEventListener("keyup", (e) => { const k = e.key.toLowerCase(); keys.delete(k); if (k === "r" && aim?.kind === "key") finishAim(); });
addEventListener("blur", () => keys.clear());
addEventListener("pagehide", rememberSession);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  rememberSession();
  keys.clear(); follower.cancel(); pending = afterStand = null; steer = joy = look = null; drawJoy();
  sim.moving = false; sendInput(NO_INPUT);
});
// 휴대폰은 입력창 키보드·주소창 때문에 페이지가 스크롤된 채 남을 수 있다. 터치 좌표가 어긋나지 않게 되돌린다
for (const target of [window, window.visualViewport].filter(Boolean)) for (const ev of ["resize", "scroll"]) target.addEventListener(ev, () => { if (scrollX || scrollY) scrollTo(0, 0); });

// 클릭 이동 목적지 표시 (주황 고리)
const dest = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.035, 6, 24).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe8823a, transparent: true, opacity: 0.9 })); dest.visible = false; scene.add(dest);

// ───────── 지도 (가게 8곳 표시, 누르면 걸어감) + 오른쪽 위 작은 지도 (6-3) ─────────
const LANDMARKS = layer("landmarks").objects.map((o) => ({ name: prop(o, "label") || o.name, x: o.x / 32, z: o.y / 32 }));
const mapCv = $("mapCanvas"), MS = 4;
mapCv.width = MW * MS; mapCv.height = MH * MS;
const mapBase = document.createElement("canvas"); mapBase.width = MW * MS; mapBase.height = MH * MS;
drawMapBase();
/** 큰 지도·작은 지도의 바탕 (바닥색·장애물·높낮이 음영). 지도 편집 모드에서는 고칠 때마다 다시 그린다 */
function drawMapBase() {
  const g = mapBase.getContext("2d"), col = { [G.snow]: "#f2f5fb", [G.snow2]: "#eaeff8", [G.path]: "#d9cfc6", [G.plaza]: "#e6d9cc", [G.ice]: "#a9d3ee", [G.outside]: "#8f9bbd", [G.bridge]: "#b69b72", [G.stage]: "#c9c2b6" };
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const o = OBST[y * MW + x]; let c = window.ParkGround.byId.get(MAP.editor3d?.groundStyles?.[y * MW + x])?.color || col[groundAt(x, y)] || col[G.snow];
    if (o === G.tree) c = "#4f9b7c"; else if (o === G.garden) c = "#79b596"; else if (o === G.rock) c = "#a9a6b8"; else if (o === G.fence) c = "#b89070"; else if (o >= G.benchDown && o <= G.benchLeft) c = "#c8946a"; else if (o === G.wall && inside[y * MW + x]) c = "#f2786a";
    g.fillStyle = c; g.fillRect(x * MS, y * MS, MS, MS);
    // 높낮이 음영: 해가 비치는 서쪽·남쪽 비탈은 밝게, 반대쪽은 어둡게, 높은 곳은 조금 더 밝게
    const v = (heightAt(x + 1, y + 0.5) - heightAt(x, y + 0.5) + heightAt(x + 0.5, y) - heightAt(x + 0.5, y + 1)) * 1.4 + (heightAt(x + 0.5, y + 0.5) - 0.3) * 0.05;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${Math.min(0.4, v)})` : `rgba(40,30,80,${Math.min(0.3, -v)})`; g.fillRect(x * MS, y * MS, MS, MS);
  }
  // Play ground(눈 놀이 구역): 하늘색 타원
  if (SNOW_PLAY) {
    g.save(); g.fillStyle = "rgba(110,180,255,.22)"; g.strokeStyle = "rgba(60,130,220,.85)"; g.lineWidth = 3; g.setLineDash([10, 6]);
    g.beginPath(); g.ellipse(SNOW_PLAY.cx / 32 * MS, SNOW_PLAY.cy / 32 * MS, SNOW_PLAY.rx / 32 * MS, SNOW_PLAY.ry / 32 * MS, 0, 0, Math.PI * 2); g.fill(); g.stroke(); g.restore();
  }
}
/** 지도에 위치를 보여 줄 친구 (A-5d): 내 애정도 ♥4 이상. 이름은 지어 준 이름이 있으면 그것 */
const MAP_FRIEND_LEVEL = 4;
function mapFriends() {
  const out = [];
  for (const [id, a] of animals) if (affectionLevel(dex.love.get(id) ?? 0) >= MAP_FRIEND_LEVEL) out.push({ id, a, name: petOf(id).name || a.name, best: (dex.love.get(id) ?? 0) >= AFFECTION.max });
  return out;
}
function drawMap() {
  const g = mapCv.getContext("2d"); g.drawImage(mapBase, 0, 0);
  g.textAlign = "center"; g.textBaseline = "middle";
  g.font = '15px Jua, sans-serif'; g.fillStyle = "rgba(58,53,80,.55)";
  for (const l of LANDMARKS) g.fillText(l.name, l.x * MS, l.z * MS);
  for (const tr of trucks) {
    const x = tr.front.x * MS, y = (tr.front.z - 1.6) * MS;
    g.font = '17px Jua, sans-serif'; const tw = g.measureText(tr.name).width + 14;
    g.fillStyle = "#" + tr.color.toString(16).padStart(6, "0"); g.strokeStyle = "#3a3550"; g.lineWidth = 2;
    g.beginPath(); g.roundRect ? g.roundRect(x - tw / 2, y - 30, tw, 24, 8) : g.rect(x - tw / 2, y - 30, tw, 24); g.fill(); g.stroke();
    g.fillStyle = "#3a3550"; g.fillText(tr.name, x, y - 17);
    g.beginPath(); g.moveTo(x - 5, y - 6); g.lineTo(x + 5, y - 6); g.lineTo(x, y); g.fill();
  }
  // ♥4 이상 친구: 분홍 점(단짝은 진하게) + 이름
  for (const f of mapFriends()) {
    const x = f.a.pos.x * MS, y = f.a.pos.z * MS;
    g.fillStyle = f.best ? "#ff4f7e" : "#ff8fab"; g.strokeStyle = "#fff"; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.stroke();
    // 내 곁(3칸 안)에 와 있는 친구는 점만 ('나' 글자를 가리지 않게)
    if (Math.hypot(f.a.pos.x - state.pos.x, f.a.pos.z - state.pos.z) < 3) continue;
    g.font = '13px Jua, sans-serif'; g.lineWidth = 3; g.strokeStyle = "rgba(255,255,255,.9)"; g.strokeText(`💗${f.name}`, x, y - 14); g.fillStyle = "#c2335c"; g.fillText(`💗${f.name}`, x, y - 14);
  }
  g.fillStyle = "#5568b0"; g.strokeStyle = "#fff"; g.lineWidth = 2; for (const r of remotes.values()) { if (r.hidden) continue; g.beginPath(); g.arc(r.pos.x * MS, r.pos.z * MS, 5, 0, 7); g.fill(); g.stroke(); }
  g.fillStyle = "#e2584f"; g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.arc(state.pos.x * MS, state.pos.z * MS, 7, 0, 7); g.fill(); g.stroke();
  g.fillStyle = "#3a3550"; g.font = '14px Jua, sans-serif'; g.fillText("나", state.pos.x * MS, state.pos.z * MS - 16);
}
function openMap() { if (state.mode === "play") questFlags.map = true; drawMap(); $("mapModal").classList.remove("hidden"); }
function closeMap() { $("mapModal").classList.add("hidden"); }
mapCv.addEventListener("click", (e) => {
  const r = mapCv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * MW, z = (e.clientY - r.top) / r.height * MH;
  let best = null, bd = 6; for (const tr of trucks) { const d = Math.hypot(x - tr.front.x, z - (tr.front.z - 1.2)); if (d < bd) { bd = d; best = tr; } }
  // ♥4 이상 친구 점을 누르면 그 친구가 지금 있는 곳으로 (트럭보다 가까우면)
  let friend = null, fd = Math.min(3, bd); for (const f of mapFriends()) { const d = Math.hypot(x - f.a.pos.x, z - f.a.pos.z); if (d < fd) { fd = d; friend = f; } }
  closeMap(); if (state.mode === "edit") { state.pos.set(x, heightAt(x, z), z); return; } // 편집 모드: 누른 곳을 화면 가운데로
  if (state.mode !== "play") return;
  const go = () => { if (friend) { if (walkTo({ x: friend.a.pos.x * 32, y: friend.a.pos.z * 32 })) toast(t("map.toFriend", { name: friend.name }), 1600); else toast(t("move.blocked"), 1400); } else if (best) { toast(`${best.name}(으)로 가는 중`, 1600); interactTruck(best, true); } else if (walkTo({ x: x * 32, y: z * 32 })) toast("걸어가는 중", 1200); else toast(t("move.blocked"), 1400); };
  pending = null; if (sim.seated) { afterStand = go; requestStand(); } else go();
});
$("mapModal").addEventListener("click", (e) => { if (e.target.id === "mapModal") closeMap(); });
// 작은 지도: 공원 전체 + 나(깜빡이는 빨간 점) + 간식 트럭. 누르면 큰 지도
const mini = $("miniCanvas"), miniG = mini.getContext("2d");
function drawMini(now) {
  if ($("side").classList.contains("collapsed")) return;
  const h = Math.round(Math.max(100, Math.min(176, Math.min(innerWidth, innerHeight) * 0.3))), w = Math.round(h * MW / MH);
  if (mini.width !== w * 2) { mini.width = w * 2; mini.height = h * 2; mini.style.width = w + "px"; mini.style.height = h + "px"; }
  const sx = mini.width / MW, sz = mini.height / MH; miniG.drawImage(mapBase, 0, 0, mini.width, mini.height);
  // ♥4 이상 친구 (A-5d): 분홍 점
  for (const f of mapFriends()) { miniG.fillStyle = f.best ? "#ff4f7e" : "#ff8fab"; miniG.strokeStyle = "#fff"; miniG.lineWidth = 2; miniG.beginPath(); miniG.arc(f.a.pos.x * sx, f.a.pos.z * sz, 4, 0, 7); miniG.fill(); miniG.stroke(); }
  if (SNOW_PLAY) { miniG.font = `${Math.round(Math.max(14, sz * 8))}px Jua, sans-serif`; miniG.textAlign = "center"; miniG.textBaseline = "middle"; miniG.fillStyle = "rgba(40,80,150,.9)"; miniG.fillText(t("snow.zone"), SNOW_PLAY.cx / 32 * sx, SNOW_PLAY.cy / 32 * sz); }
  for (const tr of trucks) { const b = tr.place.box, x = b.left / 32 * sx, y = b.top / 32 * sz, bw = Math.max(8, (b.right - b.left) / 32 * sx), bh = Math.max(6, (b.bottom - b.top) / 32 * sz); miniG.fillStyle = "#5a3200"; miniG.fillRect(x - 1, y - 1, bw + 2, bh + 2); miniG.fillStyle = "#ffb020"; miniG.fillRect(x, y, bw, bh); }
  const px = state.pos.x * sx, pz = state.pos.z * sz, pulse = 0.5 + 0.5 * Math.sin(now * 5);
  miniG.strokeStyle = `rgba(255,255,255,${0.4 + 0.6 * pulse})`; miniG.lineWidth = 3; miniG.beginPath(); miniG.arc(px, pz, 8 + pulse * 2, 0, 7); miniG.stroke();
  miniG.fillStyle = "#e84545"; miniG.beginPath(); miniG.arc(px, pz, 5, 0, 7); miniG.fill();
}
/** 큰 지도가 열려 있으면 0.5초마다 다시 그린다 (친구·사람이 움직이므로) */
let mapDrawnAt = 0;
function redrawOpenMap(now) { if (!$("mapModal").classList.contains("hidden") && now - mapDrawnAt > 0.5) { mapDrawnAt = now; drawMap(); } }
$("mini").onclick = openMap;

// ───────── UI ─────────
const FINE = matchMedia("(pointer: fine)").matches; // 키보드·마우스가 있는 기기
let toastTimer;
function toast(text, ms, bar) { const el = $("toast"); el.textContent = text; if (bar) el.insertAdjacentHTML("beforeend", '<div class="barp"><i></i></div>'); el.classList.remove("off"); clearTimeout(toastTimer); if (ms) toastTimer = setTimeout(() => el.classList.add("off"), ms); }
const toScreen = (p, h) => { const [x, y] = project(p, h); return [x, y]; };
function popAt(text, pos, h, cls, dx = 0) { const [x, y] = toScreen(pos, h); const el = document.createElement("div"); el.className = "pop " + cls; el.textContent = text; el.style.left = x + dx * 40 + "px"; el.style.top = y + "px"; document.body.append(el); setTimeout(() => el.remove(), 1600); return el; }
function popText(text, pos, h, dx = 0) { const [x, y] = toScreen(pos, h); const el = document.createElement("div"); el.className = "pop"; el.textContent = text; el.style.left = x + dx * 40 + "px"; el.style.top = y + "px"; document.body.append(el); setTimeout(() => el.remove(), 1300); }
const ui = {};
function setText(id, text) { const el = $(id); if (ui[id] !== text) { ui[id] = text; el.textContent = text; } return el; }
function updateUI() {
  const me = myView(), hands = me ? Array.from(me.hands) : [];
  const tr = truckInFront(), shop = state.mode === "play" && canOrderHere() ? tr : null;
  if (shop !== ui.shop) { ui.shop = shop; $("btnShop").classList.toggle("hidden", !shop); if (shop) $("btnShop").lastChild.textContent = shop.name.replace(" 트럭", "") + " " + t("action.order"); }
  const h = hands.length && !hands.some((q) => q.eating) ? hands[0] : null, key = h ? h.item : "";
  if (key !== ui.eat) { ui.eat = key; $("btnEat").classList.toggle("hidden", !h); if (h) { $("btnEat").children[0].setAttribute("style", foodIcon(h.item)); $("btnEat").children[1].textContent = t("action.eat"); } }
  let near = null, nd = 9; for (const l of LANDMARKS) { const d = Math.hypot(state.pos.x - l.x, state.pos.z - l.z); if (d < nd) { nd = d; near = l; } }
  // 장소 이름: 채널 표시 옆에, 다른 곳에 들어설 때 1초 보이고 사라진다 (채널 표시가 뜬 뒤부터 센다 · 같은 곳 경계를 들락날락해도 다시 안 뜬다)
  const where = tr ? tr.name : near ? near.name : "", whereEl = setText("where", where);
  if (where && where !== ui.whereShown && $("status").offsetWidth) { ui.whereShown = where; ui.whereUntil = performance.now() + 1000; }
  if (where && performance.now() < ui.whereUntil + 500 && $("status").offsetWidth) { const st = $("status"), left = `${st.offsetLeft + st.offsetWidth + 6}px`; if (whereEl.style.left !== left) whereEl.style.left = left; }
  whereEl.classList.toggle("hidden", !where); whereEl.classList.toggle("gone", !where || performance.now() > (ui.whereUntil ?? 0));
  const sledBtn = canReturnHere() ? "sledReturn" : canRentSled() ? "sledRent" : ""; if (sledBtn !== ui.sled) { ui.sled = sledBtn; $("btnSled").classList.toggle("hidden", !sledBtn); if (sledBtn) $("btnSled").lastChild.textContent = t(`action.${sledBtn}`); }
  const rankBtn = canSeeRanking(); if (rankBtn !== ui.ranking) { ui.ranking = rankBtn; $("btnRanking").classList.toggle("hidden", !rankBtn); $("btnRanking").lastChild.textContent = t("action.raceRanking"); }
  const raceBtn = canRace(); if (raceBtn !== ui.race) { ui.race = raceBtn; $("btnRace").classList.toggle("hidden", !raceBtn); $("btnRace").lastChild.textContent = t("action.sledRace"); }
  const sitS = sim.seated ? "stand" : seatsInRange(sim.cur, SEAT_LIST).length ? "sit" : ""; if (sitS !== ui.sit) { ui.sit = sitS; $("btnSit").classList.toggle("hidden", !sitS); if (sitS) $("btnSit").lastChild.textContent = t(`action.${sitS}`); }
  // 간식(마실 것 말고)을 들고 있으면 쓰다듬기 대신 간식 주기
  const pet = !animalNear(PET_RANGE_PX) ? "" : treatIndex(hands) >= 0 ? "feed" : "pet"; if (pet !== ui.pet) { ui.pet = pet; $("btnPet").classList.toggle("hidden", !pet); if (pet) { $("btnPet").firstChild.textContent = pet === "feed" ? "🍪" : "🐾"; $("btnPet").lastChild.textContent = t(`action.${pet}`); } }
  const rollBtn = myView()?.snow === "roll" && online() ? "release" : canRoll() ? "roll" : ""; if (rollBtn !== ui.roll) { ui.roll = rollBtn; $("btnRoll").classList.toggle("hidden", !rollBtn); if (rollBtn) $("btnRoll").lastChild.textContent = t(`action.${rollBtn}`); }
  const tongsBtn = myView()?.snow === "tongs" && online() ? "dropTongs" : canPick() ? "pickTongs" : ""; if (tongsBtn !== ui.tongs) { ui.tongs = tongsBtn; $("btnTongs").classList.toggle("hidden", !tongsBtn); if (tongsBtn) $("btnTongs").lastChild.textContent = t(`action.${tongsBtn}`); }
  const carryBtn = myView()?.snow === "carry" && online() ? (canStackHere() ? "stack" : "put") : canLift() ? "lift" : ""; if (carryBtn !== ui.carry) { ui.carry = carryBtn; $("btnCarry").classList.toggle("hidden", !carryBtn); if (carryBtn) $("btnCarry").lastChild.textContent = t(`action.${carryBtn}`); }
  const snowBtn = canThrow() ? (aim?.active ? (aim.dir ? "aimRelease" : "aimCancel") : "throw") : canStamp() ? "duck" : canScoop() ? "scoop" : ""; if (snowBtn !== ui.snow) { ui.snow = snowBtn; $("btnSnow").classList.toggle("hidden", !snowBtn); if (snowBtn) { $("btnSnow").firstChild.textContent = snowBtn === "duck" ? "🦆" : "❄️"; $("btnSnow").lastChild.textContent = t(`action.${snowBtn}`); } }
  // 주문 상태 + 취소
  const ot = online() ? orderText() : ""; setText("orderText", ot); $("order").classList.toggle("hidden", !ot);
  // 이모티콘 쿨다운 중이면 흐리게
  const ready = emoteCooldown() <= 0; if (ready !== ui.ready) { ui.ready = ready; $("btnEmote").style.opacity = ready ? 1 : 0.5; document.querySelectorAll("#emotePal button").forEach((b) => (b.disabled = !ready)); }
  // 손에 든 간식이 바뀌었거나(받음·다 먹음·먹기 시작) 트럭 메뉴가 열리면 간식 고르기를 닫는다
  if (handSig !== null && (menuTruck || handSig !== player.handsKey)) closeHandMenu();
  updateStatus();
  // 이름표·말풍선 (창이 열려 있으면 이름표가 창 위로 비치지 않게 숨긴다)
  const showNames = getSettings().showNicknames && !document.querySelector(".modal:not(.hidden)");
  placeTag(player, showNames);
  for (const r of remotes.values()) placeTag(r, showNames && !r.hidden, r.hidden);
  for (const a of animals.values()) placePetTag(a, showNames);
  updateRaceHud();
}
/** 레이스 시간 m:ss.cc */
const raceClockText = (ms) => { const sec = Math.max(0, ms) / 1000; return `${Math.floor(sec / 60)}:${(sec % 60).toFixed(2).padStart(5, "0")}`; };
/**
 * 레이스 화면 (8-18): 출발선에 서면 머리 위 시작 버튼, 누르면 가운데 큰 3·2·1 → 출발!, 화면 위 시간 (서버 출발 틱부터),
 * 완주면 완주! + 기록, 실패면 재시도·나가기 선택 창
 */
function updateRaceHud() {
  const v = myView(), race = v?.race || "", serverNow = net.clock.toServer(performance.now()) ?? 0, since = serverNow - (v?.raceTick ?? 0) * TICK_MS;
  let go = race === "ready" && !!player.model;
  // 이름표(placeTag)와 같은 높이에서 이름표 위로 띄운다
  if (go) { const [x, y, ok] = project(player.pos, player.model.top + 0.14 + (player.seat ? 0.1 : 0)); go = ok; $("raceGo").style.left = x + "px"; $("raceGo").style.top = y - 24 + "px"; }
  if (go !== ui.raceGo) { ui.raceGo = go; $("raceGo").classList.toggle("hidden", !go); }
  const big = race === "countdown" ? String(Math.max(1, ICE_RACE_COUNTDOWN_SEC - Math.floor(since / 1000)))
    : race === "running" && since < 800 ? t("race.go")
    : race === "finish" ? `${t("race.finish")}\n${raceClockText(v.raceTime)}`
    : "";
  const kind = race === "finish" ? "win" : race === "fail" ? "lose" : "";
  if (big !== ui.raceBig || kind !== ui.raceKind) { ui.raceBig = big; ui.raceKind = kind; $("raceBig").textContent = big; $("raceBig").className = `raceBig ${kind}${big ? "" : " hidden"}`; }
  const clock = race === "running" ? raceClockText(since) : race === "finish" ? raceClockText(v.raceTime) : race === "ready" || race === "countdown" ? raceClockText(0) : "";
  if (clock !== ui.raceClock) { ui.raceClock = clock; $("raceClock").textContent = clock; $("raceClock").classList.toggle("hidden", !clock); }
  if (race === "finish" && ui.raceWas !== "finish") openRaceRecord(v.raceTime);
  const failed = state.mode === "play" && race === "fail";
  $("raceFailed").classList.toggle("hidden", !failed);
  if (failed && ui.raceWas !== "fail") {
    keys.clear(); follower.cancel(); pending = null; steer = joy = look = null; drawJoy();
    setText("raceFailedTitle", t("race.fail")); setText("raceRetry", t("race.retry")); setText("raceExit", t("race.exit"));
  }
  ui.raceWas = race;
}
$("raceRetry").onclick = () => { if (myView()?.race === "fail") send(MSG.sled, { act: "retry" }); };
$("raceExit").onclick = () => { if (myView()?.race === "fail") send(MSG.sled, { act: "exit" }); };
/**
 * 랭킹 등록 창 (8-19): 완주하면 뜬다. 이름은 처음엔 내 닉네임, 바꿀 수 있다 (닉네임 형식 규칙, 내 닉네임은 그대로).
 * 등록하면 서버가 1인 1기록으로 저장하고 순위를 알려 준다 (RACE_RECORDED). 닫으면 이번 기록은 등록하지 않는다
 */
const raceRecord = { busy: false, done: false };
function raceRecordHint(text, kind = "") { $("raceRecordMsg").textContent = text; $("raceRecordMsg").className = kind; }
function setRaceRecordLabel() { $("raceRecordGo").disabled = raceRecord.busy; $("raceRecordGo").textContent = t(raceRecord.done ? "race.recordClose" : raceRecord.busy ? "race.recordSaving" : "race.recordGo"); }
function openRaceRecord(time) {
  Object.assign(raceRecord, { busy: false, done: false });
  setText("raceRecordTitle", t("race.recordTitle")); setText("raceRecordLabel", t("race.recordName")); $("raceRecordTime").textContent = raceClockText(time);
  $("raceRecordNick").value = state.nick; $("raceRecordNick").maxLength = NICKNAME_MAX_LENGTH + 4; $("raceRecordName").classList.remove("hidden");
  raceRecordHint(t("race.recordHint")); setRaceRecordLabel(); keys.clear();
  $("raceRecord").classList.remove("hidden");
}
function closeRaceRecord() { $("raceRecord").classList.add("hidden"); $("raceRecordNick").blur(); }
function submitRaceRecord() {
  if (raceRecord.done) return closeRaceRecord();
  if (raceRecord.busy) return;
  const name = normalizeNickname($("raceRecordNick").value), fe = checkNicknameFormat(name);
  if (fe) { raceRecordHint(t(`error.${fe}`), "bad"); return $("raceRecordNick").focus(); }
  raceRecord.busy = true; setRaceRecordLabel();
  send(MSG.sled, { act: "record", name });
}
/** 서버 답: 등록됨(순위) 또는 쓸 수 없는 이름 */
function onRaceRecordNotice(n) {
  raceRecord.busy = false;
  if (n.code === "RACE_NAME_BAD") { raceRecordHint(t(`error.${n.error}`), "bad"); $("raceRecordNick").focus(); }
  else {
    raceRecord.done = true; $("raceRecordName").classList.add("hidden");
    raceRecordHint(n.race.saved ? t("race.recordRank", { rank: n.race.rank }) : t("race.recordSlower", { best: raceClockText(n.race.best), rank: n.race.rank }), "win");
  }
  setRaceRecordLabel();
}
/** 랭킹 게시판 창 (8-20): 상위 10명과 내 기록·순위. 열 때마다 서버에서 새로 받는다 */
let rankingReq = 0;
async function openRanking() {
  if (state.mode === "play") quests.mark("rank");
  const req = ++rankingReq, list = $("rankingList");
  setText("rankingTitle", t("race.rankingTitle")); list.replaceChildren(...rankingSlots()); $("rankingMe").replaceChildren(); $("rankingNote").textContent = t("race.rankingLoading");
  $("ranking").classList.remove("hidden"); keys.clear();
  let res;
  try { res = await fetchIceRaceRanking(net.token || undefined); } catch (err) { if (req === rankingReq) $("rankingNote").textContent = errorMessage(err); return; }
  if (req !== rankingReq) return;
  const mine = (e) => !!res.me && e.rank === res.me.rank && e.name === res.me.name && e.time === res.me.time;
  list.replaceChildren(...rankingSlots(res.top, mine));
  const me = $("rankingMe");
  if (res.me) me.replaceChildren(...rankRow(res.me.rank, `${t("race.rankingMe")} · ${res.me.name}`, raceClockText(res.me.time), "").childNodes);
  else if (net.token) me.replaceChildren(document.createTextNode(t("race.rankingNone")));
  me.classList.toggle("hidden", !me.childNodes.length);
  $("rankingNote").textContent = res.total ? t("race.rankingTotal", { total: res.total }) : t("race.rankingEmpty");
}
/** 기록이 없는 순위도 남겨 항상 1~10위 열 칸을 보여 준다. */
function rankingSlots(top = [], mine = () => false) {
  return Array.from({ length: 10 }, (_, i) => {
    const rank = i + 1, entry = top.find((e) => e.rank === rank);
    return entry ? rankRow(rank, entry.name, raceClockText(entry.time), mine(entry) ? "me" : "") : rankRow(rank, t("race.rankingVacant"), "—", "vacant");
  });
}
const RANK_MEDAL = ["🥇", "🥈", "🥉"];
function rankRow(rank, name, time, cls) {
  const li = document.createElement("li"); if (cls) li.className = cls;
  if (rank != null) { const r = document.createElement("span"); r.className = "rk"; r.textContent = RANK_MEDAL[rank - 1] ?? String(rank); li.append(r); }
  const n = document.createElement("span"); n.className = "nm"; n.textContent = name; li.append(n);
  if (time) { const m = document.createElement("span"); m.className = "tm"; m.textContent = time; li.append(m); }
  return li;
}
function closeRanking() { rankingReq++; $("ranking").classList.add("hidden"); }
$("btnRanking").onclick = openRanking; $("rankingClose").onclick = closeRanking;
$("ranking").addEventListener("click", (e) => { if (e.target.id === "ranking") closeRanking(); });
$("raceRecordForm").addEventListener("submit", (e) => { e.preventDefault(); submitRaceRecord(); });
$("raceRecordClose").onclick = closeRaceRecord;
function placeTag(c, showName, hideAll = false) {
  if (!c.model) return;
  const [x, y, ok] = project(c.pos, c.model.top + 0.14 + (c.seat ? 0.1 : 0)), far = c !== player && c.pos.distanceTo(camTarget) > 32;
  c.tag.style.display = showName && ok && !far ? "" : "none"; c.bubble.style.display = !hideAll && ok && !far ? "" : "none";
  if (ok) { c.tag.style.left = c.bubble.style.left = x + "px"; c.tag.style.top = y + "px"; c.bubble.style.top = (showName ? y - 22 : y) + "px"; }
}
$("btnSled").onclick = sledAction; $("btnRace").onclick = raceAction; $("raceGo").onclick = () => { if (myView()?.race === "ready") send(MSG.sled, { act: "start" }); }; $("btnShop").onclick = orderHere; $("btnEat").onclick = eat; $("btnSit").onclick = toggleSeat; $("btnPet").onclick = petNearby; $("btnRoll").onclick = rollAction; $("btnTongs").onclick = tongsAction; $("btnCarry").onclick = carryAction; $("btnSnow").onclick = () => { if (canThrow()) return; if (canStamp()) stampDuck(); else scoopSnow(); }; $("btnEmote").onclick = openEmotes; $("menuClose").onclick = closeMenu;
$("handClose").onclick = closeHandMenu; $("handMenu").addEventListener("click", (e) => { if (e.target.id === "handMenu") closeHandMenu(); });
$("orderCancel").onclick = () => send(MSG.cancelOrder);
$("menu").addEventListener("click", (e) => { if (e.target.id === "menu") closeMenu(); });
$("mapClose").onclick = closeMap;

// 접속 상태 (왼쪽 위): 채널 번호·인원, 끊겼으면 이유. 누르면 채널 목록 (6-4)
async function refreshHealth() { net.health = await checkHealth(); }
setInterval(() => void refreshHealth(), 3000); void refreshHealth();
function updateStatus() {
  let text = "", cls = "";
  if (!net.room) text = "";
  else if (online()) { text = t("status.channel", { channel: net.room.state?.channel || "…", players: remotes.size + 1 }); cls = "ok"; }
  else if (net.status === "reconnecting") { text = t("status.reconnecting"); cls = "waiting"; }
  else if (net.leaveReason === "duplicateLogin") { text = t("status.duplicateLogin"); cls = "bad"; }
  else if (net.leaveReason === "kicked") { text = t("status.kicked"); cls = "bad"; }
  else { text = t(net.health === "disconnected" ? "status.serverDown" : "status.disconnected"); cls = "bad"; }
  const el = setText("status", text); el.classList.toggle("hidden", !text); el.dataset.state = cls;
}
let channelTimer = 0, channelBusy = false;
function toggleChannels() { if ($("channels").classList.contains("hidden")) { closePanels(); $("channels").classList.remove("hidden"); void refreshChannels(); channelTimer = setInterval(() => void refreshChannels(), 3000); } else closePanels(); }
async function refreshChannels() {
  let list;
  try { list = await fetchChannels(); } catch { $("channels").innerHTML = `<small>${t("channels.error")}</small>`; return; }
  if ($("channels").classList.contains("hidden")) return;
  const here = net.room?.roomId, total = list.reduce((s, c) => s + c.players, 0);
  const box = $("channels"); box.innerHTML = `<small>${channelBusy ? t("channels.moving") : t("channels.title", { total })}</small>`;
  for (const c of list) {
    const isHere = c.id === here, full = c.players >= c.max, b = document.createElement("button");
    b.textContent = t(isHere ? "channels.rowHere" : full ? "channels.rowFull" : "channels.row", { channel: c.channel, players: c.players, max: c.max });
    b.className = isHere ? "here" : full ? "full" : ""; b.disabled = isHere || full || channelBusy || !net.token;
    b.onclick = () => void switchChannel(c.id); box.append(b);
  }
}
/**
 * 채널 목록에서 고른 채널로 옮긴다. 새 채널에 먼저 들어간 뒤 지금 채널을 떠난다.
 * 들어가지 못하면(꽉 참·없어진 채널·토큰 만료) 지금 채널에 그대로 있고 안내만. 손에 든 간식·주문은 이전 채널에 남는다(없어짐)
 */
async function switchChannel(roomId) {
  if (channelBusy || roomId === net.room?.roomId) return;
  channelBusy = true; void refreshChannels();
  let room;
  try { room = await joinChannel(net.token, roomId, lookKey(state.look)); }
  catch (err) { console.warn("[net] 채널 옮기기 실패", err); toast(t("channels.failed"), 3000); channelBusy = false; void refreshChannels(); return; }
  const old = net.room; clearWorld(); closeMenu(); closeHandMenu(); follower.cancel(); pending = afterStand = null; tickAcc = 0;
  attachRoom(room); void old?.leave(); channelBusy = false; closePanels();
}
$("status").onclick = toggleChannels;

// 같은 계정으로 다른 창에서 들어와 여기가 끊겼을 때 (서버 CLOSE_CODE.duplicateLogin): '여기서 계속하기' 로 캐릭터를 이 창으로 다시 가져온다.
// 들어가면 서버가 다른 창을 끊는다. 토큰이 만료됐으면 손님 계정은 다시 로그인해서 들어간다
function showDupLogin() {
  setText("dupTitle", t("dup.title")); setText("dupBody", t("dup.body")); setText("dupGo", t("dup.go"));
  $("dupGo").disabled = false; $("dupLogin").classList.remove("hidden");
}
async function resumeHere() {
  $("dupGo").disabled = true;
  try {
    let room;
    try { room = await joinPark(net.token, lookKey(state.look)); }
    catch (err) {
      const res = await guestLogin(); Object.assign(net, { user: res.user, token: res.token });
      room = await joinPark(res.token, lookKey(state.look));
      state.nick = res.user.nickname; $("tag").textContent = state.nick; profile.nickname = state.nick; saveProfile(profile);
      if (res.renamedFrom) toast(t("rename.busyOnEnter", { from: res.renamedFrom, nickname: state.nick }), 5000);
    }
    follower.cancel(); pending = afterStand = null; tickAcc = 0;
    attachRoom(room); $("dupLogin").classList.add("hidden");
  } catch (err) { console.warn("[net] 여기서 계속하기 실패", err); toast(t("dup.failed"), 4000); $("dupGo").disabled = false; }
}
$("dupGo").onclick = () => void resumeHere();

// 설정 (6-5): 내 이름 바꾸기·닉네임 표시·소리 크기·숨긴 사람 다시 보기 (6-6). 바꾸면 바로 적용되고 브라우저에 저장된다
function buildSettings() {
  const s = getSettings(), box = $("settings");
  box.innerHTML = `<header>${t("settings.title")}</header>
    <div class="srow me"><span></span><button data-act="rename">${t("settings.rename")}</button></div>
    <div class="srow"><span>${t("settings.nicknames")}</span><button data-act="names" class="${s.showNicknames ? "on" : ""}">${t(s.showNicknames ? "settings.on" : "settings.off")}</button></div>
    <div class="srow"><span>${t("settings.volume")}</span><span class="vol"><button data-act="vol-">−</button><b>${Math.round(s.volume * 100)}%</b><button data-act="vol+">+</button></span></div>
    <small>${t("settings.hidden", { count: s.hidden.length })}</small>`;
  if (!s.hidden.length) box.insertAdjacentHTML("beforeend", `<small class="none">${t("settings.hiddenNone")}</small>`);
  for (const n of s.hidden) { const row = document.createElement("div"); row.className = "srow"; row.innerHTML = `<span></span><button>${t("settings.unhide")}</button>`; row.firstChild.textContent = n; row.lastChild.onclick = () => { unhidePlayer(n); buildSettings(); }; box.append(row); }
  box.querySelector(".me span").textContent = state.nick;
  box.querySelector('[data-act="rename"]').onclick = () => { closePanels(); openRename(); };
  box.querySelector('[data-act="names"]').onclick = () => { updateSettings({ showNicknames: !s.showNicknames }); buildSettings(); };
  const vol = (d) => { updateSettings({ volume: Math.round(Math.max(0, Math.min(1, s.volume + d)) * 10) / 10 }); applySound(); buildSettings(); };
  box.querySelector('[data-act="vol-"]').onclick = () => vol(-0.1); box.querySelector('[data-act="vol+"]').onclick = () => vol(0.1);
  box.insertAdjacentHTML("beforeend", `<button class="credits">${t("settings.credits")}</button>`); box.lastChild.onclick = () => { closePanels(); openCredits(); };
}
$("settingsBtn").onclick = () => { const open = $("settings").classList.contains("hidden"); closePanels(); if (open) { buildSettings(); $("settings").classList.remove("hidden"); } };
// 이름 바꾸기: 처음엔 랜덤 닉네임으로 들어오고, 원하면 여기서 바꾼다. 다른 계정이 쓰는 이름이면 경고하고 다른 이름을 받는다.
// 서버가 DB 를 바꾸고 접속 중인 내 캐릭터 이름도 바로 바꾼다 (다른 사람 화면은 상태 동기화로)
const rename = { busy: false, timer: 0, abort: null };
function renameHint(text, bad = false) { $("renameMsg").textContent = text; $("renameMsg").classList.toggle("bad", bad); }
function setRenameLabel() { $("renameGo").disabled = rename.busy; $("renameGo").textContent = t(rename.busy ? "rename.saving" : "rename.save"); }
function openRename() {
  setText("renameTitle", t("rename.title")); $("renameCurrent").textContent = t("rename.current", { nickname: state.nick });
  $("renameNick").value = state.nick; $("renameNick").maxLength = NICKNAME_MAX_LENGTH + 4; renameHint(""); setRenameLabel(); keys.clear();
  $("rename").classList.remove("hidden"); $("renameNick").focus(); $("renameNick").select();
}
function closeRename() { clearTimeout(rename.timer); rename.abort?.abort(); $("rename").classList.add("hidden"); $("renameNick").blur(); }
/** 입력이 멈추면 형식·중복을 미리 알려 준다 (최종 판단은 서버) */
function scheduleRenameCheck(delay = 400) {
  clearTimeout(rename.timer); rename.abort?.abort(); renameHint("");
  const name = normalizeNickname($("renameNick").value); if (!name) return;
  rename.timer = setTimeout(async () => {
    const fe = checkNicknameFormat(name); if (fe) return renameHint(t(`error.${fe}`), true);
    if (nicknameKey(name) === nicknameKey(state.nick)) return renameHint(name === state.nick ? t("rename.same") : "");
    rename.abort = new AbortController();
    try { const { online } = await checkNickname(name, rename.abort.signal); renameHint(online ? t("rename.taken") : t("rename.available"), online); }
    catch (err) { if (err?.code === "NICKNAME_BANNED") renameHint(t("error.NICKNAME_BANNED"), true); }
  }, delay);
}
async function submitRename() {
  if (rename.busy) return;
  const nickname = normalizeNickname($("renameNick").value), fe = checkNicknameFormat(nickname);
  if (fe) { renameHint(t(`error.${fe}`), true); return $("renameNick").focus(); }
  if (nickname === state.nick) return closeRename();
  clearTimeout(rename.timer); rename.abort?.abort(); rename.busy = true; setRenameLabel();
  try {
    const res = await changeNickname(net.token, nickname);
    Object.assign(net, { user: res.user, token: res.token }); state.nick = res.user.nickname; $("tag").textContent = state.nick;
    profile.nickname = state.nick; saveProfile(profile);
    closeRename(); toast(t("rename.done", { nickname: state.nick }), 3000);
  } catch (err) {
    renameHint(err instanceof ApiFailure && err.code === "NICKNAME_TAKEN" ? t("rename.taken") : errorMessage(err), true);
    $("renameNick").focus(); $("renameNick").select();
  } finally { rename.busy = false; setRenameLabel(); }
}
$("renameNick").addEventListener("input", () => scheduleRenameCheck());
$("renameDice").onclick = async () => { try { $("renameNick").value = await fetchRandomNickname(); scheduleRenameCheck(0); } catch { renameHint(t("error.NETWORK"), true); } };
$("renameForm").addEventListener("submit", (e) => { e.preventDefault(); void submitRename(); });
$("renameClose").onclick = closeRename;
$("rename").addEventListener("click", (e) => { if (e.target.id === "rename") closeRename(); });
// 다른 사람을 누르면 닉네임 + 숨기기 (내 화면에서만 사라짐. 설정에서 다시 볼 수 있다)
let menuNick = "";
function openPlayerMenu(nickname, x, y) {
  closePanels(); menuNick = nickname; $("pmName").textContent = nickname;
  const el = $("playerMenu"); el.classList.remove("hidden");
  el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, x + 8)) + "px"; el.style.top = Math.max(8, Math.min(innerHeight - el.offsetHeight - 8, y - el.offsetHeight / 2)) + "px";
}
$("pmHide").onclick = () => { if (!menuNick) return; hidePlayer(menuNick); toast(t("player.hidden", { nickname: menuNick }), 3000); closePanels(); };
function closePanels() { for (const id of ["channels", "settings", "playerMenu"]) $(id).classList.add("hidden"); clearInterval(channelTimer); }
// ───────── 동물 도감: 쓰다듬어 준 친구가 계정마다 서버(animal_dex)에 남는다. 못 만난 친구는 그림자, 처음 쓰다듬으면 색이 돌아오며 들어온다 ─────────
// 목록·순서는 지도의 animals 레이어 그대로. 그림은 그 동물 3D 인형을 한 장씩 찍어 둔다 (처음 필요할 때)
const DEX = (() => { try { return animalsFromTiled(MAP, "animals", TILE_SIZE); } catch { return []; } })();
const dex = { met: new Set(), fresh: new Set(), pics: new Map(), newTimer: 0, love: new Map(), metAt: new Map(), seenAt: new Map(), favKnown: new Set(), today: new Map(), todayUntil: 0, info: null };
const dexBreed = (a) => (a.kind === "dog" ? DOG_COATS : CAT_COATS)[a.coat]?.label ?? t(`dex.${a.kind}`);
// 초상화: 앉기 클립이 있으면 앉히고, 없으면 선 인형을 앞쪽 비스듬히 위에서. 2배로 찍어 가장자리를 부드럽게
const DEX_PIC = { px: 160, ss: 2, fov: 30, yaw: -0.55, tilt: 0.32, pad: 1.12 };
const dexShot = (() => {
  const S = DEX_PIC.px * DEX_PIC.ss, sc = new THREE.Scene(), key = new THREE.DirectionalLight(0xfff4e6, 0.75);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x9a90c0, 0.75), key); key.position.set(1.2, 2.5, 2);
  return { S, scene: sc, cam: new THREE.PerspectiveCamera(DEX_PIC.fov, 1, 0.01, 50), rt: null, buf: new Uint8Array(S * S * 4) };
})();
/** 지금 자세 그대로의 크기. 뼈대 인형은 기본 상자가 묶기 전 자세라 정점을 실제로 움직여 본다 (몇 개 건너뛰며) */
function dexBounds(root) {
  const box = new THREE.Box3(), v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    if (!o.isSkinnedMesh) { box.expandByObject(o); return; }
    const pos = o.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 3000));
    for (let i = 0; i < pos.count; i += step) { v.fromBufferAttribute(pos, i); o.boneTransform(i, v); box.expandByPoint(v.applyMatrix4(o.matrixWorld)); }
  });
  return box;
}
function dexPicture(a) {
  if (dex.pics.has(a.id)) return dex.pics.get(a.id);
  let url = "";
  try {
    const R = dexShot, model = a.kind === "dog" ? DOGS.create(a.coat) : buildCat(a.coat);
    const c = { model, pos: new THREE.Vector3(), facing: "down", yaw: 0, action: model.gltf && !model.clips.includes("sit") ? "stand" : "sit", pp: { ...CP_SIT }, animT: 0 };
    poseCat(c, 1, 0); model.root.rotation.y = DEX_PIC.yaw; R.scene.add(model.root); model.root.updateMatrixWorld(true);
    const box = dexBounds(model.root), mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const d = Math.max(size.x, size.y, size.z) * DEX_PIC.pad / (2 * Math.tan(DEX_PIC.fov * Math.PI / 360)) + size.z / 2;
    R.cam.position.set(mid.x, mid.y + Math.sin(DEX_PIC.tilt) * d, mid.z + Math.cos(DEX_PIC.tilt) * d); R.cam.lookAt(mid);
    R.rt ??= new THREE.WebGLRenderTarget(R.S, R.S);
    const clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(R.rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(R.scene, R.cam);
    renderer.readRenderTargetPixels(R.rt, 0, 0, R.S, R.S, R.buf);
    renderer.setRenderTarget(null); renderer.setClearColor(clear, alpha);
    R.scene.remove(model.root); model.dispose?.();
    // 읽은 픽셀은 아래에서 위로라 뒤집어 담고, 절반 크기로 줄인다
    const big = document.createElement("canvas"); big.width = big.height = R.S;
    const img = big.getContext("2d").createImageData(R.S, R.S), row = R.S * 4;
    for (let y = 0; y < R.S; y++) img.data.set(R.buf.subarray((R.S - 1 - y) * row, (R.S - y) * row), y * row);
    big.getContext("2d").putImageData(img, 0, 0);
    const out = document.createElement("canvas"); out.width = out.height = DEX_PIC.px;
    out.getContext("2d").drawImage(big, 0, 0, DEX_PIC.px, DEX_PIC.px); url = out.toDataURL("image/png");
  } catch (err) { console.warn("dex picture", a.id, err); }
  dex.pics.set(a.id, url); return url;
}
function updateDexButton() { const b = $("dexBtn"); if (!b) return; b.lastChild.textContent = `${dex.met.size}/${DEX.length}`; b.classList.toggle("new", dex.fresh.size > 0); }
function dexCard(a) {
  const met = dex.met.has(a.id), card = document.createElement("div"), pic = document.createElement("div"), img = document.createElement("img");
  card.className = "dexCard"; card.dataset.id = a.id; pic.className = "dexPic"; img.alt = ""; img.src = dexPicture(a); pic.append(img);
  const nm = document.createElement("div"), br = document.createElement("div"); nm.className = "nm"; br.className = "br";
  const pet = petOf(a.id);
  nm.textContent = met ? pet.name || a.name : t("dex.unknown"); br.textContent = met ? dexBreed(a) : t(`dex.${a.kind}`);
  card.append(pic, nm, br);
  if (met) { const h = document.createElement("div"); h.className = "hearts"; h.textContent = heartsText(dex.love.get(a.id) ?? 0); h.title = `${dex.love.get(a.id) ?? 0} / ${AFFECTION.max}`; card.append(h); }
  // 단짝이 지어 준 이름 (A-4): 원래 이름·지은 사람·남은 날. 내가 단짝(♥5)이면 이름 짓기 (다른 단짝이 지은 기한 안이면 버튼 없음)
  if (met && pet.name) { const p = document.createElement("div"); p.className = "pname"; p.textContent = t("petName.was", { name: a.name }); card.append(p); }
  // 누르면 자세히 (A-5a). 이름을 지을 수 있으면 귀퉁이 표시 (이름 짓기 버튼은 자세히 창에). 개발 서버에서는 못 만난 친구도 (시험 도구)
  if (met || DEV_KEYS) {
    card.tabIndex = 0; card.setAttribute("role", "button");
    card.onclick = () => openDexInfo(a); card.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDexInfo(a); } };
    if (canName(a.id)) { const n = document.createElement("span"); n.className = "nameable"; n.textContent = `✏️ ${t("dex.nameable")}`; card.append(n); }
  }
  // 새로 만난 친구는 그림자로 그렸다가 다음 프레임에 색으로 (CSS 로 천천히 바뀜)
  if (met && dex.fresh.has(a.id)) { card.classList.add("fresh"); requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add("met"))); }
  else if (met) card.classList.add("met");
  return card;
}
// ───────── 동물 이름 (A-4): 단짝(♥5)이 지어 준 이름은 모든 채널 공통 (AnimalState.petName·petBy·petUntil) ─────────
const DAY_MS = 86_400_000;
/** 그 동물의 지어 준 이름·지은 사람·주인으로 남은 날(0 이면 주인 없음)·내가 주인인지 */
function petOf(id) {
  const s = net.room?.state?.animals?.get(id), name = s?.petName || "", by = s?.petBy || "";
  const days = name ? Math.max(0, Math.ceil(((s.petUntil || 0) - Date.now()) / DAY_MS)) : 0;
  return { name, by, days, mine: !!name && by === state.nick };
}
/** 내가 지금 이름을 지을 수 있는지: 단짝(♥5)이고, 다른 단짝이 지은 기한 안이 아님 */
const canName = (id) => (dex.love.get(id) ?? 0) >= AFFECTION.max && !(petOf(id).days > 0 && !petOf(id).mine);
const petName = { animal: null, busy: false, keep: null };
/** 이름 지키기 (주인, 보호 기간이 끝난 뒤): 지금 이름 그대로 다시 holdDays 보호 */
function keepPetName(a) { petName.keep = a.id; send(MSG.nameAnimal, { animal: a.id, name: "", keep: true }); }
function openPetName(a) {
  Object.assign(petName, { animal: a, busy: false });
  const pet = petOf(a.id);
  setText("petNameTitle", t("petName.title", { name: pet.name || a.name })); setText("petNameLabel", t("petName.label")); setText("petNameGo", t("petName.go"));
  setText("petNameInfo", pet.mine && pet.days > 0 ? t("petName.infoOwner", { days: pet.days }) : t("petName.info", { days: ANIMAL_NAME.holdDays }));
  $("petNameInput").value = pet.mine ? pet.name : ""; $("petNameInput").maxLength = NICKNAME_MAX_LENGTH + 4;
  petNameHint(""); keys.clear(); $("petNameDlg").classList.remove("hidden"); $("petNameInput").focus();
}
function closePetName() { $("petNameDlg").classList.add("hidden"); $("petNameInput").blur(); petName.animal = null; }
function petNameHint(text, kind = "") { const el = $("petNameMsg"); el.textContent = text; el.className = kind; }
function submitPetName() {
  if (!petName.animal || petName.busy) return;
  const name = normalizeNickname($("petNameInput").value), fe = checkNicknameFormat(name);
  if (fe) { petNameHint(t(`petName.error.${fe}`), "bad"); return $("petNameInput").focus(); }
  petName.busy = true; send(MSG.nameAnimal, { animal: petName.animal.id, name });
}
/** 서버 답 (NameAnimalResult): 지었으면 창을 닫고 알림, 아니면 이유 */
function onNameAnimal(m) {
  petName.busy = false;
  const kept = petName.keep === m?.animal; if (kept) petName.keep = null;
  if (m?.ok) {
    if (petName.animal?.id === m.animal) closePetName();
    toast(t(kept ? "petName.kept" : "petName.done", { name: m.name, days: ANIMAL_NAME.holdDays }), 3500);
    // 이 답이 이름 상태(AnimalState.petName) 갱신보다 먼저 올 수 있어, 다음 상태 갱신 뒤에 도감을 다시 그린다
    setTimeout(refreshDex, 300);
    return;
  }
  if (kept) return toast(t(`petName.error.${m?.error || "NAME_UNKNOWN"}`, { days: m?.daysLeft ?? 0 }), 3000);
  if (petName.animal?.id === m?.animal) petNameHint(t(`petName.error.${m.error || "NAME_UNKNOWN"}`, { days: m.daysLeft ?? 0 }), "bad");
}
$("petNameForm").addEventListener("submit", (e) => { e.preventDefault(); submitPetName(); });
$("petNameClose").onclick = closePetName;
$("petNameInput").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); closePetName(); } });
$("petNameDlg").addEventListener("click", (e) => { if (e.target.id === "petNameDlg") closePetName(); });
/** 머리 위 이름표: 지어 준 이름이 있는 동물만 (닉네임 보기 설정을 따른다) */
function placePetTag(a, showName) {
  const name = petOf(a.id).name;
  if (!a.petTag) { if (!name) return; a.petTag = document.createElement("div"); a.petTag.className = "tag pet"; document.body.append(a.petTag); }
  if (a.petTag.dataset.name !== name) { a.petTag.dataset.name = name; a.petTag.textContent = name ? `🐾 ${name}` : ""; }
  const [x, y, ok] = name && a.model ? project(a.pos, a.kind === "dog" ? 0.62 : 0.56) : [0, 0, false], far = a.pos.distanceTo(camTarget) > 24;
  a.petTag.style.display = showName && ok && !far ? "" : "none";
  if (ok) { a.petTag.style.left = x + "px"; a.petTag.style.top = y + "px"; }
}
function openDex() {
  closeDexNew(); if (state.mode === "play") quests.mark("dex");
  setText("dexTitle", t("dex.title")); setText("dexCount", t("dex.count", { met: dex.met.size, total: DEX.length }));
  $("dexBar").firstChild.style.width = `${DEX.length ? dex.met.size / DEX.length * 100 : 0}%`;
  $("dexGrid").replaceChildren(...DEX.map(dexCard));
  setText("dexNote", t(dex.met.size >= DEX.length ? "dex.done" : "dex.hint"));
  $("dex").classList.remove("hidden"); keys.clear();
  dex.fresh.clear(); updateDexButton();
}
function closeDex() { $("dex").classList.add("hidden"); closeDexInfo(); }
/** 도감·자세히 창이 열려 있으면 다시 그린다 (애정도·이름이 바뀌었을 때) */
function refreshDex() {
  if (!$("dex").classList.contains("hidden")) $("dexGrid").replaceChildren(...DEX.map(dexCard));
  if (dex.info && !$("dexInfo").classList.contains("hidden")) renderDexInfo(dex.info);
}
// ───────── 도감 자세히 (A-5a): 애정도 막대·오늘 더 오를 수 있는 양·처음 만난 날·지어 준 이름 ─────────
function openDexInfo(a) { dex.info = a; renderDexInfo(a); $("dexInfo").classList.remove("hidden"); keys.clear(); $("dexInfoClose").focus(); }
function closeDexInfo() { $("dexInfo").classList.add("hidden"); dex.info = null; }
/** 오늘 그 동물에게서 오른 양 (서버가 알려 준 날이 지났으면 0) */
const todayGot = (id) => (Date.now() < dex.todayUntil ? dex.today.get(id) ?? 0 : 0);
function renderDexInfo(a) {
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const row = (label, value) => { const r = el("div", "row"); r.append(el("b", "", label), el("span", "", value)); return r; };
  const bar = (frac, cls = "", marks = []) => { const b = el("div", `meter ${cls}`), i = el("i"); i.style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`; b.append(i); for (const m of marks) { const s = el("s"); s.style.left = `${m * 100}%`; b.append(s); } return b; };
  const pet = petOf(a.id), points = dex.love.get(a.id) ?? 0, lv = affectionLevel(points), max = AFFECTION.max;
  setText("dexInfoTitle", t("dex.infoTitle"));
  const top = el("div", "top"), pic = el("div", "dexPic"), img = el("img"), who = el("div");
  img.alt = ""; img.src = dexPicture(a); pic.append(img);
  who.append(el("div", "nm", pet.name || a.name), el("div", "br", pet.name ? `${dexBreed(a)} · ${t("petName.was", { name: a.name })}` : dexBreed(a)), el("div", "hearts", heartsText(points)));
  top.append(pic, who);
  const next = AFFECTION_LEVELS[lv + 1];
  const body = [top, row(t("dex.love"), `${points} / ${max}`), bar(points / max, "", AFFECTION_LEVELS.slice(1, -1).map((v) => v / max)), el("div", "sub", next === undefined ? t("dex.best") : t("dex.toNext", { n: next - points }))];
  // 하루 상한: 단짝(최대)이면 더 오르지 않는다
  const got = todayGot(a.id), left = Math.max(0, Math.min(AFFECTION.dailyCap - got, max - points));
  body.push(row(t("dex.today"), points >= max ? t("dex.todayBest") : left > 0 ? t("dex.todayLeft", { n: left }) : t("dex.todayFull")));
  if (points < max) body.push(bar(got / AFFECTION.dailyCap, "today"), el("div", "sub", `${got} / ${AFFECTION.dailyCap}`));
  const at = dex.metAt.get(a.id);
  if (at) {
    const d = new Date(at), day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const n = Math.round((day0(new Date()) - day0(d)) / DAY_MS) + 1, args = { month: d.getMonth() + 1, day: d.getDate(), n };
    body.push(row(t("dex.met"), t(n > 1 ? "dex.metDay" : "dex.metToday", args)));
  }
  // 마지막으로 만난 날 (A-5c): 24시간이 지나면 애정도가 조금씩 줄어든다
  const seen = dex.seenAt.get(a.id);
  if (seen && points > 0) {
    const hours = (Date.now() - seen) / 3_600_000, days = Math.floor(hours / 24);
    body.push(row(t("dex.seen"), hours < 1 ? t("dex.seenNow") : days < 1 ? t("dex.seenHours", { n: Math.floor(hours) }) : t("dex.seenDays", { n: days })));
    if (hours >= AFFECTION_DECAY.graceHours) body.push(el("div", "sub warn", t("dex.decaying", { n: AFFECTION_DECAY.perDay })));
  }
  // 좋아하는 간식 (A-5b): ♥3 부터 공개
  const fav = MENU.get(favoriteTreat(a.id));
  const favOpen = fav && (lv >= FAVORITE_TREAT.revealLevel || dex.favKnown.has(a.id));
  body.push(row(t("dex.favorite"), favOpen ? t(dex.favKnown.has(a.id) ? "dex.favoriteFound" : "dex.favoriteIs", { item: localized(fav.name), bonus: AFFECTION.favorite }) : t("dex.favoriteHidden", { lv: FAVORITE_TREAT.revealLevel })));
  if (bondActive() && bond.animal === a.id) { const left = Math.max(0, bond.until - Date.now()), hh = Math.floor(left / 3_600_000), mm = Math.floor(left / 60_000) % 60; body.push(row("💝 1일 단짝", `${hh}시간 ${mm}분 남음 · 끝나면 원래 사이로 (단짝권으로 지은 이름도)`)); }
  body.push(row(t("dex.name"), pet.name ? `🐾 ${pet.name} · ${pet.days > 0 ? t("petName.heldBy", { by: pet.by, days: pet.days }) : t("petName.free", { by: pet.by })}` : t("dex.noName")));
  // 내가 주인인데 보호 기간이 끝났으면: 지금 이름 그대로 다시 보호 (다른 단짝이 먼저 새로 지으면 그 사람이 주인)
  if (pet.mine && pet.days === 0) {
    if (points >= max) { const k = el("button", "nameBtn keep", t("petName.keep", { days: ANIMAL_NAME.holdDays })); k.type = "button"; k.onclick = () => keepPetName(a); body.push(k); }
    body.push(el("p", "tip", t(points >= max ? "petName.keepInfo" : "petName.keepHint", { days: ANIMAL_NAME.holdDays })));
  }
  if (canName(a.id)) {
    const b = el("button", "nameBtn", t(pet.mine ? "petName.rename" : "petName.button")); b.type = "button";
    b.onclick = () => openPetName(a); body.push(b);
  } else body.push(el("p", "tip", lv < AFFECTION_LEVELS.length - 1 ? t("dex.nameHint") : t("dex.nameHeld", { by: pet.by, days: pet.days })));
  body.push(el("p", "tip", t("dex.tip", { pet: AFFECTION.pet, feed: AFFECTION.feed, near: AFFECTION.nearMin, cap: AFFECTION.dailyCap })));
  body.push(el("p", "tip", t("dex.decayTip", { h: AFFECTION_DECAY.graceHours, lv: AFFECTION_DECAY.reunionLevel, days: AFFECTION_DECAY.reunionDays })));
  if (DEV_KEYS) body.push(devAnimalBox(a, points, pet));
  $("dexInfoBody").replaceChildren(...body);
}
/** 개발 서버 시험 도구 (서버 MSG.devAnimal, 운영 서버는 무시): 내 애정도 바로 정하기·오늘 오른 양 0·주인 기한 끝내기·이름 지우기 */
function devAnimalBox(a, points, pet) {
  const box = document.createElement("div"), head = document.createElement("div"), row = document.createElement("div");
  box.className = "dev"; head.textContent = "🛠 개발 서버 시험"; row.className = "btns"; box.append(head, row);
  const btn = (label, msg, nameOp = false) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.onclick = () => { send(MSG.devAnimal, { animal: a.id, ...msg }); if (nameOp) setTimeout(refreshDex, 300); }; row.append(b); };
  AFFECTION_LEVELS.forEach((v, lv) => btn(`♥${lv} (${v})`, { op: "love", points: v }));
  btn("−10", { op: "love", points: points - 10 }); btn("+10", { op: "love", points: points + 10 });
  btn("오늘 양 0", { op: "today0" });
  // 못 만난 것으로 (줄어들기·다시 만나기 시험): 그 친구에게 가까이 가면 크게 반긴다 (♥3 이상, 2일 넘게)
  btn("1일 못 만남", { op: "away", days: 1 }); btn("3일 못 만남", { op: "away", days: 3 }); btn("10일 못 만남", { op: "away", days: 10 });
  if (pet.name) { btn("보호 기간 끝내기", { op: "expire" }, true); btn("이름 지우기", { op: "unname" }, true); }
  // 첫걸음 퀘스트·1일 단짝권 시험
  btn("단짝권 끝내기", { op: "bondEnd" }, true); btn("단짝권 다시 받기", { op: "bondReset" }, true);
  const qb = (label, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.onclick = fn; row.append(b); };
  qb("퀘스트 다 하기", () => { closeDexInfo(); closeDex(); for (const q of QUESTS) quests.mark(q.id); }); qb("퀘스트 처음부터", () => quests.reset());
  return box;
}
$("dexInfoClose").onclick = closeDexInfo;
$("dexInfo").addEventListener("click", (e) => { if (e.target.id === "dexInfo") closeDexInfo(); });
/** 처음 만난 친구: 화면 위에 그림자 그림 → 색으로 바뀌는 카드, 도감 버튼이 통통 */
function showDexNew(a) {
  const el = $("dexNew"), img = el.querySelector("img");
  setText("dexNewTitle", t("dex.newTitle")); setText("dexNewName", t("dex.newCard", { name: a.name, breed: dexBreed(a) }));
  img.src = dexPicture(a); el.classList.remove("met", "out", "hidden"); void el.offsetWidth;
  setTimeout(() => el.classList.add("met"), 350);
  const b = $("dexBtn"); b?.classList.remove("bump"); void b?.offsetWidth; b?.classList.add("bump");
  sound.play("ready", 0.6);
  clearTimeout(dex.newTimer); dex.newTimer = setTimeout(closeDexNew, 4200);
}
function closeDexNew() { const el = $("dexNew"); clearTimeout(dex.newTimer); if (el.classList.contains("hidden")) return; el.classList.add("out"); dex.newTimer = setTimeout(() => el.classList.add("hidden"), 400); }
/** 서버가 알려 준 도감 (DexMessage): 들어오면 전부, 처음 쓰다듬으면 하나 (fresh) */
function onDex(m) {
  if (!Array.isArray(m?.animals)) return;
  if (!m.fresh) { dex.met.clear(); dex.metAt.clear(); dex.favKnown.clear(); }
  // 좋아하는 간식을 먹여 봐서 알아낸 친구 (A-5b): ♥ 단계와 상관없이 도감에 적힌다
  if (Array.isArray(m.fav)) for (const id of m.fav) if (typeof id === "string") dex.favKnown.add(id);
  if (m.favFresh && typeof m.fav?.[0] === "string") setTimeout(() => toast(t("favorite.learned", { name: withGa(petOf(m.fav[0]).name || (DEX.find((q) => q.id === m.fav[0])?.name ?? "")) }), 3500), 3200);
  if (m.fav) refreshDex();
  if (m.met && typeof m.met === "object") for (const [id, at] of Object.entries(m.met)) if (typeof at === "number") dex.metAt.set(id, at);
  for (const id of m.animals) {
    // 지도에서 빠진 동물은 DB 에 남아 있어도 세지 않는다 (다시 돌아오면 그대로 보임)
    const a = typeof id === "string" && !dex.met.has(id) && DEX.find((q) => q.id === id);
    if (!a) continue;
    dex.met.add(id);
    if (m.fresh) { dex.fresh.add(id); showDexNew(a); }
  }
  updateDexButton();
}
// ───────── 애정도 (A-1): 간식·쓰다듬기·곁에 함께 있기로 오른다 (서버 AffectionSystem). 동물 머리 위 💗+n, 하트 단계가 오르면 안내 ─────────
/** 이름 + 와/과 (마지막 글자 받침에 따라) */
/** 이름 + 이/가 */
const withGa = (name) => { const c = name.charCodeAt(name.length - 1) - 0xac00; return name + (c >= 0 && c < 11172 && c % 28 ? "이" : "가"); };
const withWa = (name) => { const c = name.charCodeAt(name.length - 1) - 0xac00; return name + (c >= 0 && c < 11172 && c % 28 ? "과" : "와"); };
const heartsText = (points) => { const lv = affectionLevel(points); return "♥".repeat(lv) + "♡".repeat(AFFECTION_LEVELS.length - 1 - lv); };
/** 서버가 알려 준 애정도 (AffectionMessage): 들어오면 전부, 오르면 그 동물 하나 (gain) */
/** 들어온 뒤 한 번: 내가 주인인 친구 중 보호 기간이 끝난 이름이 있으면 알려 준다 (도감에서 지킬 수 있게) */
const keepNoticed = new Set();
function noticeExpiredNames() {
  for (const a of DEX) { const pet = petOf(a.id); if (pet.mine && pet.days === 0 && !keepNoticed.has(a.id)) { keepNoticed.add(a.id); toast(t("petName.expired", { name: pet.name }), 5000); return; } }
}
function onAffection(m) {
  if (!m || typeof m.points !== "object") return;
  // 전부(들어올 때): gain 없이 todayUntil 이 온다. 만났다는 알림(seen 하나)은 그 동물만
  const full = !m.gain && typeof m.todayUntil === "number";
  if (full) setTimeout(noticeExpiredNames, 2500);
  if (full) { dex.love.clear(); dex.today.clear(); dex.seenAt.clear(); }
  if (m.today && typeof m.today === "object") for (const [id, n] of Object.entries(m.today)) if (typeof n === "number") dex.today.set(id, n);
  if (m.seen && typeof m.seen === "object") for (const [id, at] of Object.entries(m.seen)) if (typeof at === "number") dex.seenAt.set(id, at);
  // 들어올 때: 오래 못 만나서 줄어든 친구 (가장 많이 줄어든 친구 이름으로 한 번)
  if (m.decayed && typeof m.decayed === "object") {
    const list = Object.entries(m.decayed).filter(([, n]) => typeof n === "number" && n > 0).sort((x, y) => y[1] - x[1]);
    if (list.length) { const [id, n] = list[0], nm = petOf(id).name || (DEX.find((q) => q.id === id)?.name ?? ""); setTimeout(() => toast(t(list.length > 1 ? "affection.decayedMany" : "affection.decayed", { name: list.length > 1 ? withWa(nm) : nm, n, more: list.length - 1 }), 4000), 1800); }
  }
  // 오랜만에 다시 만남 (A-5c): 크게 반긴다
  if (m.reunion && typeof m.reunion.animal === "string") {
    const id = m.reunion.animal, a = animals.get(id), nm = petOf(id).name || (DEX.find((q) => q.id === id)?.name ?? "");
    toast(t("affection.reunion", { name: withGa(nm), days: m.reunion.days }), 4000);
    if (a) { popAt(t("affection.reunionPop"), a.pos, 1.45, "heart love fav"); setTimeout(() => popAt("💗💗💗", a.pos, 1.2, "heart love", 0.4), 300); setTimeout(() => popAt("💗💗", a.pos, 1.1, "heart love", -0.4), 700); }
    sound.play("ready", 0.5);
  }
  if (typeof m.todayUntil === "number") dex.todayUntil = m.todayUntil;
  // 1일 단짝권 (퀘스트 보상): 들어올 때·바뀔 때·끝날 때
  if (m.bond !== undefined) Object.assign(bond, m.bond ? { animal: m.bond.animal, until: m.bond.until } : { animal: "", until: 0 });
  const g = m.gain, before = g ? dex.love.get(g.animal) ?? 0 : 0;
  for (const [id, points] of Object.entries(m.points)) if (typeof points === "number") dex.love.set(id, points);
  if (g) {
    const a = animals.get(g.animal), info = DEX.find((q) => q.id === g.animal), name = info?.name ?? a?.name ?? "";
    if (a) popAt(`💗+${g.amount}`, a.pos, 1.05, "heart love", g.reason === "near" ? 0.3 : 0);
    // 좋아하는 간식을 받아먹으면 한 번 더 크게
    if (a && g.reason === "favorite") { popAt(t("favorite.pop"), a.pos, 1.4, "heart love fav"); setTimeout(() => popAt("💗💗💗", a.pos, 1.2, "heart love", -0.4), 350); }
    const lv = affectionLevel(dex.love.get(g.animal) ?? 0);
    if (lv > affectionLevel(before)) { toast(t(lv >= AFFECTION_LEVELS.length - 1 ? "affection.max" : "affection.levelUp", { name: withWa(name), hearts: heartsText(dex.love.get(g.animal)) }), 3500); sound.play("ready", 0.5); }
    else if (g.reason === "favorite") toast(t("favorite.toast", { name: withGa(petOf(g.animal).name || name), item: localized(MENU.get(favoriteTreat(g.animal))?.name ?? { ko: "" }) }), 3000);
    else if (g.capped) toast(t("affection.capped", { name: withWa(name) }), 2500);
  }
  refreshDex();
}
$("dexClose").onclick = closeDex;
$("dex").addEventListener("click", (e) => { if (e.target.id === "dex") closeDex(); });
$("dexNew").onclick = openDex;
// 키보드 조작은 ? 안내 안에만 (키보드·마우스가 있는 기기)
$("helpKeys").classList.toggle("hidden", !FINE);

document.body.style.setProperty("--emotes", `url(${SPR.emotes})`); document.body.style.setProperty("--emote-btn", `url(${SPR["emote-button"]})`);
$("top").innerHTML = `<button id="helpBtn" aria-label="조작 안내">?</button><button id="dexBtn" aria-label="동물 도감">📖 <span class="lbl">${t("dex.button")}</span><b></b></button><button id="questBtn" class="hidden" aria-label="첫걸음 퀘스트">🌱 <span class="qlbl"></span></button>`;
$("dexBtn").onclick = openDex; updateDexButton();
const openHelp = () => $("help").classList.remove("hidden"), closeHelp = () => {
  const was = !$("help").classList.contains("hidden");
  $("help").classList.add("hidden"); try { localStorage.setItem("parkSdHelp", "1"); } catch {}
  // 안내를 닫으면 도감 버튼이 몇 번 반짝인다 (안내에서 말한 버튼이 여기라는 걸 보여 줌)
  const b = $("dexBtn"); if (was && b) { b.classList.remove("hint"); void b.offsetWidth; b.classList.add("hint"); b.addEventListener("animationend", (e) => { if (e.animationName === "dexHint") b.classList.remove("hint"); }); }
};
// 안내 다음에는 화면 조작 안내: 조이스틱·시점 구역을 실제 CONTROL_ZONE 그대로 화면에 칠해 보여 준다
const ctrlGuide = $("ctrlGuide");
ctrlGuide.style.setProperty("--zx", `${CONTROL_ZONE.x * 100}%`); ctrlGuide.style.setProperty("--zy", `${CONTROL_ZONE.y * 100}%`);
$("ctrlPc").classList.toggle("hidden", !FINE);
ctrlGuide.onclick = () => ctrlGuide.classList.add("hidden");
$("helpBtn").onclick = openHelp; $("helpClose").onclick = closeHelp; $("helpGo").onclick = () => { closeHelp(); ctrlGuide.classList.remove("hidden"); };
// 크레딧 (저작자 표기): 라이선스가 요구하는 곡·작가·라이선스·원본·바꾼 점. 설정 창과 도움말에서 연다
function openCredits() {
  $("creditsTitle").textContent = t("credits.title"); $("creditsMusic").textContent = t("credits.music"); $("creditsGo").textContent = t("credits.close");
  $("creditsNote").textContent = t("credits.changes", { changes: CREDITS_CHANGES });
  const list = $("creditsList"); list.replaceChildren();
  for (const c of CREDITS) {
    const li = document.createElement("li"), link = (href, text) => { const a = document.createElement("a"); a.href = href; a.target = "_blank"; a.rel = "noopener"; a.textContent = text; return a; };
    const title = document.createElement("b"); title.textContent = `“${c.title}”`;
    li.append(title, ` · ${t("credits.by", { author: c.author })}`, document.createElement("br"), link(c.licenseUrl, c.license), " · ", link(c.url, `${t("credits.source")} (OpenGameArt)`));
    list.append(li);
  }
  $("credits").classList.remove("hidden");
}
const closeCredits = () => $("credits").classList.add("hidden");
$("creditsClose").onclick = closeCredits; $("creditsGo").onclick = closeCredits;
$("credits").addEventListener("click", (e) => { if (e.target.id === "credits") closeCredits(); });
$("helpCredits").onclick = (e) => { e.preventDefault(); openCredits(); };

// ───────── 입장 (3-6): 인형 고르기 + 로그인(닉네임·PIN) / 처음이에요(가입) → 받은 토큰으로 채널 접속 ─────────
// 들어온 뒤 '친구' 단추로 다시 열면 모습만 바꾼다 (닉네임은 계정이라 그대로)
const profile = loadProfile();
const lobby = { busy: false, changing: false };
state.preset = Math.max(0, DOLL_PICKS.findIndex((p) => dollKind(p.look) === dollKind(state.look)));
function choosePreset(i) {
  state.preset = (i + DOLL_PICKS.length) % DOLL_PICKS.length; const p = DOLL_PICKS[state.preset];
  for (const b of $("genderTabs").children) b.setAttribute("aria-checked", String(Number(b.dataset.i) === state.preset));
  if (lookKey(p.look) !== lookKey(state.look)) { state.look = { ...p.look }; dressPlayer(); player.hop = 0.45; }
}
const setEnterLabel = () => { $("enter").disabled = lobby.busy; $("enter").textContent = state.mode === "pick" && lobby.changing ? "이 친구로 할게요" : lobby.busy ? t("lobby.entering") : t("lobby.enter"); };
function lobbyError(text) { $("lobbyMsg").textContent = text; }
function errorMessage(err) {
  if (err?.message === JOIN_ERROR_BANNED) return t("error.BANNED");
  if (!(err instanceof ApiFailure)) { console.warn("[lobby] 채널 접속 실패", err); return t("error.JOIN_FAILED"); }
  if (err.code === "LOCKED") return t("error.LOCKED", { minutes: Math.max(1, Math.ceil((err.detail.retryAfterSec ?? 600) / 60)) });
  return translate(`error.${err.code}`) ?? t("error.SERVER_ERROR");
}
function openPick(kind) {
  lobby.changing = kind === "change";
  $("raceFailed").classList.add("hidden");
  state.mode = "pick"; document.body.classList.add("picking"); $("pick").classList.remove("hidden"); $("lobby").hidden = lobby.changing;
  follower.cancel(); pending = null; keys.clear(); closeMenu(); closeHandMenu(); closePanels(); closeEmotes();
  choosePreset(state.preset); setEnterLabel();
}
async function enterPark() {
  if (lobby.changing) {
    // 모습만 바꾸기: 저장하고 서버에 알린다
    save(); send(MSG.look, { look: lookKey(state.look) }); return startPlay();
  }
  if (lobby.busy) return;
  return enterAsGuest();
}
// 손님 입장: 처음엔 서버가 랜덤 이름으로 계정을 만들고, 이 기기는 계정 번호 + 비밀값(화면에 안 보임)을 기억해 다음부터 그걸로 들어온다.
// 기억한 계정이 없거나 맞지 않으면(서버 자료를 지운 경우) 새로 만든다. 기억한 이름을 지금 다른 사람이 쓰고 있으면 서버가 랜덤 이름으로 바꿔 준다 (renamedFrom)
const GUEST_KEY = "parkGuest";
async function guestLogin() {
  let g = null; try { g = JSON.parse(localStorage.getItem(GUEST_KEY) || "null"); } catch {}
  // 예전 저장값 { nickname, pin } 은 처음 한 번 그대로 보내면 서버가 비밀값을 새로 준다
  const saved = g && typeof g.secret === "string" && typeof g.userId === "number" ? { userId: g.userId, secret: g.secret }
    : g && typeof g.nickname === "string" && PIN_PATTERN.test(String(g.pin)) ? { nickname: g.nickname, secret: String(g.pin) } : {};
  const res = await guestEnter({ ...saved, gender: profile.gender, face: profile.face, outfit: profile.outfit });
  if (res.secret) try { localStorage.setItem(GUEST_KEY, JSON.stringify({ userId: res.user.userId, secret: res.secret })); } catch {}
  return res;
}
async function enterAsGuest() {
  lobbyError(""); lobby.busy = true; setEnterLabel(); save();
  let renamedFrom;
  try {
    const res = await guestLogin();
    Object.assign(profile, { nickname: res.user.nickname, gender: res.user.gender, face: res.user.face, outfit: res.user.outfit }); saveProfile(profile);
    const room = await joinPark(res.token, lookKey(state.look));
    Object.assign(net, { user: res.user, token: res.token }); state.nick = res.user.nickname; $("tag").textContent = state.nick;
    attachRoom(room);
    renamedFrom = res.renamedFrom;
  } catch (err) { lobby.busy = false; lobbyError(errorMessage(err)); setEnterLabel(); return; }
  lobby.busy = false; startPlay();
  let seen = false; try { seen = !!localStorage.getItem("parkSdHelp"); } catch {}
  if (!seen) openHelp();
  if (renamedFrom) toast(t("rename.busyOnEnter", { from: renamedFrom, nickname: state.nick }), 5000);
  else if (seen) toast(`${state.nick}, 어서 와요! 바닥을 누르면 걸어요`, 3000);
}
function startPlay() {
  state.mode = "play"; document.body.classList.remove("picking"); $("pick").classList.add("hidden");
  // 선택 화면의 정면 시점이나 저장된 회전값과 무관하게, 입장할 때는 항상 안쪽을 본다.
  sim.facing = player.facing = ENTRANCE_FACING;
  player.yaw = yawOf(ENTRANCE_FACING); player.model.root.rotation.y = player.yaw;
  const direction = facingDirection(ENTRANCE_FACING);
  view.yawT = Math.atan2(-direction.x, -direction.y); view.pitchT = 0.62;
  Object.assign(camS, { yaw: view.yawT, pitch: view.pitchT, dist: view.distT, off: 0 });
  placePlayer(1); camTarget.copy(player.pos).y += 0.6; lastPos.copy(player.pos); vel.set(0, 0, 0);
  updateCamera(0); renderer.shadowMap.needsUpdate = true;
  player.hop = 0.45; sound.start();
}
// ───────── 첫걸음 퀘스트: 처음 온 사람이 놀거리를 한 번씩 해 보게. 기록은 이 브라우저에 (quests.js) ─────────
// 안내는 화면 속 노란 ! 표시(동물·트럭·벤치·놀이마당·집게·대여소·게시판)와 반짝이는 버튼, 완료하면 그 자리에서 ✨ 효과.
// 완료는 서버 상태(내 PlayerState·동물·눈덩이·눈오리·눈사람)와 화면 동작(지도·도감·랭킹 열기)으로 판정
const questFlags = { rotated: false, map: false };
const qHasFood = () => treatIndex(Array.from(myView()?.hands ?? [])) >= 0;
/** 1일 단짝권 (퀘스트 보상, 서버 BondMessage): used = 이 계정이 이미 씀, animal·until = 쓰는 중 */
const bond = { used: null, animal: "", until: 0, busy: false, pick: "" };
const bondActive = () => !!bond.animal && Date.now() < bond.until;
const quests = createQuests({
  $, toast, sound: () => sound.play("ready", 0.6), go: questGo, fx: questFx,
  ticketReady: () => bond.used === false, openTicket: openBondPick,
  hintOf(q) {
    const v = myView(), hands = Array.from(v?.hands ?? []);
    if (q.id === "seatEat") return !hands.length ? "! 가 있는 간식 트럭에서 아무거나 주문해요" : !v.seatId ? "간식을 들고 ! 가 있는 벤치나 의자에 앉아요" : "앉은 채로 먹기 — 반짝이는 먹기 버튼이나 Q";
    if (q.id === "treat" && !qHasFood()) return "먼저 ! 가 있는 트럭에서 붕어빵·호떡처럼 먹을 간식을 사 와요 (마실 것은 못 줘요)";
    return q.hint;
  },
});
const qDist = (p) => Math.hypot(p.x - sim.cur.x, p.y - sim.cur.y);
const qNearest = (list, at = (x) => x) => list.reduce((best, x) => (!best || qDist(at(x)) < qDist(at(best)) ? x : best), null);
/** 그 지점이 막혀 있으면 둘레의 빈칸으로 걸어간다 */
function qWalkNear(p) {
  if (walkTo(p)) return true;
  const c = tileOf(p, TILE_SIZE);
  for (let r = 1; r <= 5; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || isBlockedTile(myGrid(), c.col + dx, c.row + dy)) continue;
    if (walkTo(tileCenter({ col: c.col + dx, row: c.row + dy }, TILE_SIZE))) return true;
  }
  return false;
}
function qGoTruck(foodOnly) { const tr = qNearest(trucks.filter((x) => x.place && (!foodOnly || x.place.def.menu.some((id) => MENU.get(id)?.kind === "food"))), (x) => truckFrontPoint(x.place)); if (tr) { interactTruck(tr, true); toast("📍 가까운 간식 트럭으로 가요", 1800); } }
function qGoAnimal(kind) {
  const ids = [...animals.keys()].filter((id) => !kind || (DEX.find((q) => q.id === id)?.kind === kind && !dex.met.has(id)));
  const id = qNearest(ids, (i) => animals.get(i).px); if (id) { petAnimal(id); toast("📍 가까운 동물 친구에게 가요", 1800); } else toast("근처에 동물 친구가 없어요", 1800);
}
function questGo(go) {
  if (state.mode !== "play" || !online()) return;
  if (go === "emote") return openEmotes();
  if (go === "map") return openMap();
  if (go === "dex") return openDex();
  if (sim.body) return toast("썰매에서 먼저 내려요 (B · 썰매 내리기)", 2200);
  const v = myView();
  if (go === "seatEat") {
    if (!v?.hands?.length) return qGoTruck();
    if (v.seatId) return eat();
    const def = qNearest(SEAT_LIST, (d) => ({ x: (d.box.left + d.box.right) / 2, y: (d.box.top + d.box.bottom) / 2 }));
    if (def) { goSit(def, { x: (def.box.left + def.box.right) / 2, y: (def.box.top + def.box.bottom) / 2 }); toast("📍 가까운 벤치로 가요", 1800); }
    return;
  }
  if (sim.seated) { requestStand(); qw.goAfterStand = go; return; }
  let ok = true;
  if (go === "animal") return qGoAnimal();
  if (go === "treat") return qHasFood() ? qGoAnimal() : qGoTruck(true);
  if (go === "catdog") {
    const metKind = (k) => DEX.some((a) => a.kind === k && dex.met.has(a.id));
    return qGoAnimal(!metKind("cat") ? "cat" : !metKind("dog") ? "dog" : undefined);
  }
  if (go === "snow" || go === "tongs") {
    const free = [];
    if (go === "tongs") net.room?.state?.tongs?.forEach((t) => { if (!t.holder) free.push({ x: t.x, y: t.y }); });
    const p = qNearest(free) ?? (SNOW_PLAY && { x: SNOW_PLAY.cx, y: SNOW_PLAY.cy });
    if (p) { ok = qWalkNear(p); if (ok) toast(free.length ? "📍 가까운 눈오리 집게로 가요" : "📍 설원 놀이마당으로 가요", 1800); }
  } else if (go === "rental") {
    const r = qNearest(SLED_RENTALS, (x) => x.access);
    if (r) { ok = qWalkNear(r.access); if (ok) toast("📍 가까운 썰매 대여소로 가요", 1800); }
  } else if (go === "rank") {
    const b = qNearest(rankBoardSpots());
    if (b) { ok = qWalkNear(b); if (ok) toast("📍 랭킹 게시판으로 가요", 1800); }
  }
  if (!ok) toast("길을 찾지 못했어요. 지도(M)에서 찾아가 봐요", 2200);
}
const qw = { intro: false, goAfterStand: "", sid: "", emoteTick: 0, sledAt: null, sledDist: 0, duckAt: 0, ducks: null, manAt: 0, men: null };
function watchQuests(nowMs) {
  const v = myView(), rs = net.room?.state, me = net.room?.sessionId;
  quests.setActive(state.mode === "play" && !!v && $("help").classList.contains("hidden") && ctrlGuide.classList.contains("hidden"));
  // 처음 한 번: ! 표시 안내
  if (quests.active && !qw.intro) { qw.intro = true; let seen = false; try { seen = !!localStorage.getItem("parkQuestIntro"); localStorage.setItem("parkQuestIntro", "1"); } catch {} if (!seen) setTimeout(() => toast("🌱 노란 ! 를 따라 공원을 둘러봐요 · 다 마치면 🎁 선물!", 4500), 1500); }
  if (!v || !rs || !me) return;
  if (qw.sid !== me) Object.assign(qw, { sid: me, emoteTick: v.emoteTick, sledAt: null, sledDist: 0, duckAt: 0, manAt: 0 });
  const mark = quests.mark;
  if (v.emoteTick !== qw.emoteTick) mark("emote");
  if (questFlags.map) mark("look");
  if (v.seatId && Array.from(v.hands).some((h) => h.eating)) mark("seatEat");
  if (dex.met.size) mark("pet");
  if (DEX.some((a) => a.kind === "cat" && dex.met.has(a.id)) && DEX.some((a) => a.kind === "dog" && dex.met.has(a.id))) mark("catdog");
  rs.animals.forEach((a) => { if (a.feeder === me && a.treatTick) mark("treat"); });
  if (v.snow === "ball") mark("scoop");
  rs.snowballs.forEach((b) => { if (b.owner === me) mark("throw"); });
  // 눈오리·눈사람은 누가 만들었는지 상태에 없어서: 찍기·들기를 하던 중(또는 막 끝낸 뒤) 내 곁에 새로 생기면 내 것
  const near = (o, r) => Math.hypot(o.x - sim.cur.x, o.y - sim.cur.y) < r;
  if (v.snow === "stamp") { if (!qw.ducks) { qw.ducks = new Set(); rs.ducks.forEach((_, id) => qw.ducks.add(id)); } qw.duckAt = nowMs; }
  if (qw.ducks) { rs.ducks.forEach((d, id) => { if (!qw.ducks.has(id) && near(d, 96)) mark("duck"); }); if (nowMs - qw.duckAt > 4000) qw.ducks = null; }
  if (v.snow === "carry") { if (!qw.men) { qw.men = new Set(); rs.snowmen.forEach((_, id) => qw.men.add(id)); } qw.manAt = nowMs; }
  if (qw.men) { rs.snowmen.forEach((m, id) => { if (!qw.men.has(id) && near(m, 128)) mark("snowman"); }); if (nowMs - qw.manAt > 4000) qw.men = null; }
  if (v.sled) {
    if (qw.sledAt) qw.sledDist += Math.hypot(v.x - qw.sledAt.x, v.y - qw.sledAt.y);
    qw.sledAt = { x: v.x, y: v.y };
    if (qw.sledDist >= 6 * TILE_SIZE) mark("sled");
  } else { qw.sledAt = null; qw.sledDist = 0; }
  if (v.race === "finish") mark("race");
  // 앉아 있을 때 📍 를 누르면 일어난 뒤에 이어서 간다
  if (qw.goAfterStand && !sim.seated && !v.seatId) { const go = qw.goAfterStand; qw.goAfterStand = ""; questGo(go); }
  quests.refresh(); quests.checkGraduate();
}
// ── 퀘스트 ! 표시: 아직 안 한 퀘스트의 대상 위에 통통 튀는 노란 ! (DOM, 매 프레임 화면 위치로). 버튼 대상은 반짝임 ──
const qMarkPool = [];
/** 퀘스트 ! : 금빛 그라데이션에 진한 테두리·하이라이트 (뒤에 빛 번짐, 아래 그림자는 CSS) */
const Q_MARK_SVG = `<span class="glow"></span><svg viewBox="0 0 40 72" aria-hidden="true"><defs><linearGradient id="qmg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff7c2"/><stop offset=".45" stop-color="#ffd23f"/><stop offset="1" stop-color="#f08a12"/></linearGradient></defs>
<g stroke="#4a2608" stroke-width="3.2" stroke-linejoin="round" fill="url(#qmg)"><path d="M9 6 Q20 0 31 6 L26 43 Q20 47 14 43 Z"/><circle cx="20" cy="59" r="7.5"/></g>
<path d="M13.5 9 Q16 7 18 7 L16.5 36" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none" opacity=".75"/><circle cx="17.3" cy="56.5" r="2.2" fill="#fff" opacity=".8"/></svg><span class="shadow"></span>`;
const pxPoint = (x, y) => new THREE.Vector3(x / 32, heightAt(x / 32, y / 32), y / 32);
let qStatic = null, qWorldReady = false;
world.modelsReady?.then(() => { qStatic = null; setTimeout(() => { qWorldReady = true; }, 600); }, () => { qWorldReady = true; });
/** 움직이지 않는 대상의 3D 위치 (처음 한 번) */
function questStatics() {
  if (qStatic) return qStatic;
  const center = (b) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });
  // 가게는 실제 3D 모델의 지붕 위 가운데 (모델을 다 읽으면 다시 잰다)
  const truckPts = trucks.filter((tr) => tr.place).map((tr) => {
    const px = center(tr.place.box), q = { key: `truck:${tr.id}`, size: "shop", food: tr.place.def.menu.some((id) => MENU.get(id)?.kind === "food"), px, h: 3.1 };
    const box = tr.group && new THREE.Box3().setFromObject(tr.group);
    // 주문 창 앞, 차양 위 높이 (지붕 꼭대기는 6~7m 라 평소 시점에서는 화면 밖)
    if (box && !box.isEmpty()) { const f = tr.front ?? box.getCenter(new THREE.Vector3()), g = heightAt(f.x, f.z); q.p = new THREE.Vector3(f.x, g, f.z); q.h = Math.min(box.max.y - g, 3.1); }
    return q;
  });
  const seatPts = SEAT_LIST.map((d) => ({ key: `seat:${d.id}`, px: center(d.box), h: 1.3 }));
  const signPts = !SNOW_PLAY ? [] : [Math.PI / 2 + 0.12, Math.PI, 0].map((ang, i) => ({ key: `sign:${i}`, size: "small", px: { x: SNOW_PLAY.cx + Math.cos(ang) * SNOW_PLAY.rx * 1.03, y: SNOW_PLAY.cy + Math.sin(ang) * SNOW_PLAY.ry * 1.03 }, h: 2.0 }));
  const rentalPts = SLED_RENTALS.map((r) => ({ key: `rental:${r.id}`, size: "place", px: { x: r.x, y: r.y }, h: 3.6 }));
  for (const list of [truckPts, seatPts, signPts, rentalPts]) for (const q of list) q.p ??= pxPoint(q.px.x, q.px.y);
  return (qStatic = { truckPts, seatPts, signPts, rentalPts });
}
/** 지금 보여 줄 ! 대상들과 반짝일 버튼들 */
function questTargets() {
  const out = new Map(), glow = new Set(), P = new Set(quests.pending());
  if (!P.size || !quests.active) return { out, glow };
  const v = myView(), hands = Array.from(v?.hands ?? []), S = questStatics(), snow = v?.snow ?? "";
  const add = (key, p, h, size = "small") => out.set(key, { p, h, size });
  const addAnimals = (kind) => { for (const [id, a] of animals) if (a.pos && a.model && (!kind || DEX.find((q) => q.id === id)?.kind === kind)) add(`animal:${id}`, a.pos, a.kind === "dog" ? 1.25 : 1.0); };
  const addTrucks = (foodOnly) => { const q = qNearest(S.truckPts.filter((x) => !foodOnly || x.food), (x) => x.px); if (q) add(q.key, q.p, q.h, "shop"); }; // 가장 가까운 가게 하나만 (여럿이 겹쳐 보이지 않게)
  if (P.has("emote")) glow.add("btnEmote");
  if (P.has("look")) glow.add($("side").classList.contains("collapsed") ? "sideToggle" : "mini");
  if (P.has("dex")) glow.add("dexBtn");
  if (P.has("seatEat") && !sim.body) {
    if (!hands.length) addTrucks(false);
    else if (!v.seatId) { glow.add("btnSit"); S.seatPts.filter((q) => qDist(q.px) < 30 * 32).sort((x, y) => qDist(x.px) - qDist(y.px)).slice(0, 4).forEach((q) => add(q.key, q.p, q.h)); }
    else glow.add("btnEat");
  }
  if (P.has("pet")) addAnimals();
  else if (P.has("catdog")) { const met = (k) => DEX.some((a) => a.kind === k && dex.met.has(a.id)); addAnimals(!met("cat") ? "cat" : !met("dog") ? "dog" : undefined); }
  if (P.has("treat")) { if (qHasFood()) { addAnimals(); glow.add("btnPet"); } else if (!P.has("seatEat") || hands.length) addTrucks(true); }
  const snowLeft = ["scoop", "throw", "duck", "snowman"].filter((id) => P.has(id));
  if (snowLeft.length && !sim.body) {
    if (!inSnowPlay()) for (const q of S.signPts) add(q.key, q.p, q.h);
    else {
      if (P.has("scoop") || P.has("throw") || (P.has("duck") && holdsTongs(snow))) glow.add("btnSnow");
      if (P.has("duck") && !holdsTongs(snow)) { glow.add("btnTongs"); net.room?.state?.tongs?.forEach((t, id) => { if (!t.holder) add(`tongs:${id}`, pxPoint(t.x, t.y), 0.9); }); }
      if (P.has("snowman")) { glow.add("btnRoll"); glow.add("btnCarry"); }
    }
  }
  if (P.has("sled") || P.has("race")) {
    if (!v?.sled) for (const q of S.rentalPts) add(q.key, q.p, q.h, "place");
    if (P.has("sled")) glow.add("btnSled");
    if (P.has("race")) glow.add("btnRace");
  }
  if (P.has("rank")) { rankBoardSpots().forEach((b, i) => add(`board:${i}`, pxPoint(b.x, b.y), 2.4)); glow.add("btnRanking"); }
  return { out, glow };
}
let qGlowing = new Set();
function placeQuestMarks() {
  const { out, glow } = state.mode === "play" ? questTargets() : { out: new Map(), glow: new Set() };
  let i = 0;
  // 지도(가게 모델)를 다 읽기 전에는 ! 를 띄우지 않는다 (빈 화면에 ! 만 보이지 않게)
  if (!qWorldReady) out.clear();
  for (const { p, h, size } of out.values()) {
    const [x, y, ok] = project(p, h);
    if (!ok) continue;
    let el = qMarkPool[i];
    if (!el) { el = document.createElement("div"); el.innerHTML = Q_MARK_SVG; document.body.append(el); qMarkPool.push(el); }
    // 크기는 대상에 맞게 (가게 > 대여소 > 동물·벤치·집게·팻말), 멀어지면 조금 작아짐
    const d = camera.position.distanceTo(p), k = Math.max(0.65, Math.min(1.1, 11 / d));
    el.className = `qmark ${size}`;
    el.style.display = ""; el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.setProperty("--k", k.toFixed(2));
    i++;
  }
  for (; i < qMarkPool.length; i++) qMarkPool[i].style.display = "none";
  for (const id of qGlowing) if (!glow.has(id)) $(id)?.classList.remove("qglow");
  for (const id of glow) if (!qGlowing.has(id)) $(id)?.classList.add("qglow");
  qGlowing = glow;
}
/** 완료 효과: 버튼 퀘스트는 그 버튼에서, 동물 퀘스트는 그 동물에서, 나머지는 내 머리 위에서 ✨ + 퀘스트 완료! */
function questBurst(x, y) {
  const el = document.createElement("div"); el.className = "qburst"; el.style.left = `${x}px`; el.style.top = `${y}px`;
  el.innerHTML = '<span class="ring"></span><span class="msg">퀘스트 완료!</span>';
  for (let k = 0; k < 9; k++) { const b = document.createElement("b"), a = k / 9 * Math.PI * 2; b.textContent = k % 3 ? "✨" : "⭐"; b.style.setProperty("--dx", `${Math.cos(a) * 58}px`); b.style.setProperty("--dy", `${Math.sin(a) * 58}px`); el.append(b); }
  document.body.append(el); setTimeout(() => el.remove(), 1700);
}
function questFx(id) {
  const btnOf = { emote: "btnEmote", look: $("side").classList.contains("collapsed") ? "sideToggle" : "mini", dex: "dexBtn" }[id];
  const el = btnOf && $(btnOf);
  if (el && el.offsetParent) { const r = el.getBoundingClientRect(); questBurst(r.left + r.width / 2, r.top + r.height / 2); return; }
  let at = player.pos, h = 1.7;
  if (id === "pet" || id === "catdog" || id === "treat") { const near = animalNear(4 * 32); const a = near && animals.get(near); if (a?.pos) { at = a.pos; h = a.kind === "dog" ? 1.25 : 1.0; } }
  const [x, y] = project(at, h); questBurst(x, y);
}

// ── 1일 단짝권 (퀘스트 보상): 도감에서 만난 친구 중 하나를 골라 24시간 단짝 (서버 BondTickets) ──
const BOND_ERRORS = { BOND_USED: "이미 단짝권을 썼어요 (한 계정에 한 번)", BOND_UNKNOWN: "지금 공원에 없는 친구예요", BOND_ALREADY_BEST: "이미 단짝인 친구예요. 다른 친구를 골라요", BOND_BUSY: "잠시 뒤에 다시 눌러 주세요" };
const nameOfAnimal = (id) => petOf(id).name || (DEX.find((q) => q.id === id)?.name ?? "");
function onBond(m) {
  if (!m || typeof m.used !== "boolean") return;
  bond.used = m.used; bond.busy = false;
  if (typeof m.animal === "string" && typeof m.until === "number") Object.assign(bond, { animal: m.animal, until: m.until });
  else if (m.ended || m.ok === undefined) Object.assign(bond, { animal: "", until: 0 });
  if (m.ok === true) {
    $("bondPick").classList.add("hidden");
    const nm = nameOfAnimal(m.animal), a = animals.get(m.animal);
    toast(`💝 ${withWa(nm)} 하루 단짝! 도감에서 이름도 지어요`, 4500); sound.play("ready", 0.7);
    if (a) { popAt("💝 단짝!", a.pos, 1.45, "heart love fav"); setTimeout(() => popAt("💗💗💗", a.pos, 1.2, "heart love", 0.4), 300); }
  } else if (m.ok === false) { toast(BOND_ERRORS[m.error] ?? "단짝권을 쓰지 못했어요", 3000); renderBondPick(); }
  if (m.ended) toast(`💝 ${withWa(nameOfAnimal(m.ended))}의 1일 단짝이 끝났어요. 원래 사이로 돌아가요`, 4500);
  refreshDex(); quests.refresh();
}
function renderBondPick() {
  const grid = $("bondGrid"); grid.replaceChildren();
  const list = DEX.filter((a) => dex.met.has(a.id));
  for (const a of list) {
    const b = document.createElement("button"), img = document.createElement("img"), nm = document.createElement("span");
    b.type = "button"; img.alt = ""; img.src = dexPicture(a); nm.textContent = nameOfAnimal(a.id);
    const best = (dex.love.get(a.id) ?? 0) >= AFFECTION.max;
    b.disabled = best || bond.busy; if (best) nm.textContent += " (이미 단짝)";
    b.classList.toggle("sel", bond.pick === a.id);
    b.append(img, nm); b.onclick = () => { bond.pick = a.id; renderBondPick(); };
    grid.append(b);
  }
  if (!list.length) grid.textContent = "아직 만난 친구가 없어요. 동물 친구를 쓰다듬으면 도감에 들어와요";
  const go = $("bondGo"), ok = !!bond.pick && dex.met.has(bond.pick) && !bond.busy;
  go.disabled = !ok; go.textContent = bond.busy ? "잠시만요…" : ok ? `💝 ${withWa(nameOfAnimal(bond.pick))} 하루 단짝 되기` : "친구를 골라요";
}
function openBondPick() {
  if (bond.used !== false) return toast(bond.used ? BOND_ERRORS.BOND_USED : "잠시 뒤에 다시 눌러 주세요", 2500);
  bond.pick = ""; renderBondPick(); $("bondPick").classList.remove("hidden"); keys.clear();
}
$("bondGo").onclick = () => { if (!bond.pick || bond.busy) return; bond.busy = true; renderBondPick(); send(MSG.bond, { animal: bond.pick }); setTimeout(() => { if (bond.busy) { bond.busy = false; renderBondPick(); } }, 5000); };
$("bondPickClose").onclick = () => $("bondPick").classList.add("hidden");
$("bondPick").addEventListener("click", (e) => { if (e.target.id === "bondPick") $("bondPick").classList.add("hidden"); });
$("muteBtn").onclick = () => { updateSettings({ muted: !getSettings().muted }); applySound(); };
applySound(); void refreshToday(); setInterval(() => void refreshToday(), 60_000);
for (const b of $("genderTabs").children) b.onclick = () => choosePreset(Number(b.dataset.i));
$("lobbyForm").addEventListener("submit", (e) => { e.preventDefault(); void enterPark(); });

// ───────── 개발용: ?debug=1 오버레이(FPS·좌표·네트워크) + 서버 위치 고스트, F1 막힌 칸·자리·경로 표시 ─────────
if (DEBUG) { ghost = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0x80c0ff, transparent: true, opacity: 0.6 })); scene.add(ghost); $("debug").classList.remove("hidden"); }
let collisionView = null, fps = 0;
function toggleCollisionView() {
  if (collisionView) { scene.remove(collisionView.group); collisionView = null; return; }
  const group = new THREE.Group(), tiles = [];
  for (let r = 0; r < GRID.rows; r++) for (let c = 0; c < GRID.cols; c++) if (GRID.blocked[r * GRID.cols + c]) tiles.push([c, r]);
  const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.35, depthWrite: false }), tiles.length), m4 = new THREE.Matrix4();
  tiles.forEach(([c, r], i) => im.setMatrixAt(i, m4.makeTranslation(c + 0.5, heightAt(c + 0.5, r + 0.5) + 0.06, r + 0.5))); im.frustumCulled = false; group.add(im);
  const line = (pts, color) => group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color })));
  const rect = (l, tp, r, b, color) => line([[l, tp], [r, tp], [r, b], [l, b]].map(([x, z]) => new THREE.Vector3(x / 32, heightAt(x / 32, z / 32) + 0.08, z / 32)), color);
  for (const s of SEAT_LIST) { rect(s.box.left, s.box.top, s.box.right, s.box.bottom, 0xffd400); rect(s.box.left - SIT_RANGE_PX, s.box.top - SIT_RANGE_PX, s.box.right + SIT_RANGE_PX, s.box.bottom + SIT_RANGE_PX, 0x998000); }
  const path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x3080ff })); group.add(path);
  collisionView = { group, path }; scene.add(group);
}
// 얼음썰매 레이스 코스 선 (8-16). 처음 보일 때 만든다. 레이스 중(내 race 상태)이면 보이고, 개발용 F2 로도 켜고 끈다.
// 물길 입구 가로막는 선·물길 화살표는 내 진행 단계(내려갈 때 보라, 올라올 때 연두)만 보인다. 진행 정도는 출발선에 서면 처음부터
let raceCourse = null, raceField = null, raceCourseDev = false, raceProgress = 0, raceWas = "";
function updateRaceCourse() {
  const race = myView()?.race || "", on = !!race || raceCourseDev;
  if (race && (!raceWas || race === "ready")) raceProgress = 0;
  raceWas = race;
  if (!on && !raceCourse) return;
  if (!raceCourse) { raceField ??= iceRaceFieldFromTiled(MAP); raceCourse = buildRaceCourse(THREE, world.iceHeightAt, raceField, heightAt); scene.add(raceCourse.group); }
  raceCourse.group.visible = on;
  if (!on) return;
  const n = raceField.course().points.length;
  raceProgress = player.sled ? raceField.progress(sim.cur, raceProgress) % n : 0;
  raceCourse.setPhase(raceField.phaseAt(raceProgress));
}
function toggleRaceCourse() { raceCourseDev = !raceCourseDev; }
function updateDebug(dt) {
  if (collisionView) { const pts = [sim.cur, ...follower.remaining].map((p) => new THREE.Vector3(p.x / 32, heightAt(p.x / 32, p.y / 32) + 0.1, p.y / 32)); collisionView.path.geometry.setFromPoints(pts); }
  if (!DEBUG) return;
  fps = fps * 0.95 + (dt > 0 ? 1 / dt : 0) * 0.05;
  const tile = tileOf(sim.cur, TILE_SIZE), r = net.room;
  $("debug").textContent = [
    `FPS    ${Math.round(fps)}`, `view   ${innerWidth}x${innerHeight}  dist ${view.distT.toFixed(1)}`,
    `pos    ${sim.cur.x.toFixed(1)}, ${sim.cur.y.toFixed(1)}`, `tile   ${tile.col}, ${tile.row}  ground=${GROUND[tile.row * MW + tile.col]} obstacle=${OBST[tile.row * MW + tile.col]}`,
    `facing ${sim.facing}${sim.moving ? " (moving)" : ""}${sim.seated ? " (seated)" : ""}`, `path   남은 경유점 ${follower.remaining.length}`, `F1     충돌·경로 표시 ${collisionView ? "켜짐" : "꺼짐"}`, `F2     레이스 코스 선 ${raceCourse?.group.visible ? `켜짐 (${raceField.phaseAt(raceProgress)} ${raceProgress})` : "꺼짐"}`,
    `net    ${net.status} room=${r?.roomId ?? "-"} me=${r?.sessionId ?? "-"}${net.leaveCode !== undefined ? ` (code ${net.leaveCode})` : ""}`,
    `sync   lag=${LAG_MS}ms 대기입력=${net.prediction.pendingCount} 보정=${net.corrections}회 (마지막 ${net.lastCorrection.toFixed(2)}px)`,
    `interp 다른 사람 지연 ${Math.round(net.clock.interpolationDelay)}ms (자동)`,
  ].join("\n");
}

// ───────── 루프 ─────────
const clock = new THREE.Clock();
let pickWave = 0, miniT = 0;
/** 다른 사람·고양이: 서버 시간 기준으로 조금 과거(보간 지연)를 그린다 */
function renderOthers(now, dt) {
  const serverNow = net.clock.toServer(now), at = serverNow === null ? null : serverNow - net.clock.interpolationDelay;
  for (const [id, r] of remotes) {
    const s = at === null ? null : r.buffer.sample(at);
    if (s) { r.px = { x: s.x, y: s.y }; r.facing = s.facing; r.moving = s.moving && !s.seated; r.seat = s.seated ? SEATS.find((q) => q.id === s.seatId) || null : null; r.sled = s.sled; r.strokeVals = [s.strokeL, s.strokeR, s.strokeB];
      if (r.seenBump === undefined) r.seenBump = s.bumpTick; else if (s.bumpTick !== r.seenBump) { r.seenBump = s.bumpTick; if (r.sled) sledBumpFx(r, s.bumpPower); }
      r.heading = r.heading == null ? s.heading : turn(r.heading, s.heading, dt * 14); }
    r.pos.set(r.px.x / 32, standY(r.px.x / 32, r.px.y / 32, r.sled), r.px.y / 32);
    r.walkT = r.moving ? r.walkT + dt * speedOf(id) / WALK_SPEED : 0; // 무거우면 걸음도 느리게 r.hop = Math.max(0, r.hop - dt);
    r.hidden = isHidden(r.nickname); // 레이스 중에도 서로 보인다 (부딪히지만 않음: othersLatest)
    if (r.model) { r.model.root.visible = !r.hidden; r.shadow.visible = !r.hidden; }
    // 손에 든 간식은 위치처럼 보간할 필요가 없어서 최신 상태를 그대로
    const before = syncHands(r, net.room?.state?.players?.get(id)?.hands); if (!r.hidden) foodFx(r, dt, before);
    syncSnow(r, net.room?.state?.players?.get(id), dt);
    updateEmoteOf(r, dt);
  }
  for (const a of animals.values()) {
    const s = at === null ? null : a.buffer.sample(at);
    if (s) {
      a.px = { x: s.x, y: s.y }; a.facing = s.facing; a.seat = s.seat; a.house = s.house; a.srvAction = s.action;
      if (s.fxTick > a.shownFx) { a.shownFx = s.fxTick; if ([...CAT_FX, ...DOG_FX].includes(s.fx)) catFx(a, s.fx); }
      if (s.treatTick > a.shownTreat) { a.shownTreat = s.treatTick; startTreat(a, s); }
      if (s.petTick > a.shownPet) { a.shownPet = s.petTick; startPet(a, s); }
    }
    // 벤치에 올라간 고양이(A-4b): 눈 덮인 좌판 높이로 폴짝 (천천히 오르내린다)
    a.lift = (a.lift ?? 0) + ((a.seat ? BENCH_TOP : 0) - (a.lift ?? 0)) * Math.min(1, dt * 10);
    a.pos.set(a.px.x / 32, heightAt(a.px.x / 32, a.px.y / 32) + a.lift, a.px.y / 32);
    // 동물 쉼터: 걸어 들어가고 나오는 동안은 그 길과 걷기·폴짝, 안에서는 수면 자리에 누운 방향 그대로
    const den = petHouses.place(a, a.house || "", dt);
    if (den) a.pos.copy(den.pos);
    a.yawLock = den ? den.yaw : undefined;
    const act = den?.action ?? a.srvAction ?? a.action;
    if (act !== a.action) { a.action = act; a.animT = 0; }
    a.animT += dt;
    if (a.action === "sleep" && (a.zzz -= dt) <= 0) { a.zzz = 1.4; animalFeedback.emit(a.id, "sleep"); }
  }
  animalFeedback.update();
}
// 144Hz 모니터에서도 초당 60번만 그린다 (같은 PC 의 다른 창·탭이 GPU 를 나눠 쓸 수 있게)
const FRAME_MS = 1000 / 60;
let lastFrame = 0, noRender = false;
// 프레임 단위 렌더 (개발용 __park.setManual): 켜져 있으면 실시간으로 그리지 않고, 자동 스크립트가 stepFrame 으로 한 장씩 진행시킨다
let manual = null;
let destHidden = false; // 목적지 고리 숨기기 (개발용 __park.setDestRing)
function frame(t) {
  if (manual) { requestAnimationFrame(frame); return; }
  if (t - lastFrame < FRAME_MS - 2) { requestAnimationFrame(frame); return; }
  lastFrame = Math.max(lastFrame + FRAME_MS, t - FRAME_MS); // 16.7ms 눈금에 맞춰 평균 60 (144Hz 에서도 48 로 떨어지지 않게)
  const dt = Math.min(clock.getDelta(), 0.05);
  update(dt, clock.elapsedTime, performance.now());
  // 개발용 __park.setRender(false): 여러 창을 띄울 때 보지 않는 창은 그리기를 쉬어 GPU 를 아낀다 (움직임·통신은 그대로)
  if (!noRender) { renderer.setRenderTarget(null); renderer.render(scene, camera); }
  requestAnimationFrame(frame);
}
const bridgeRay = new THREE.Ray(), bridgeHit = new THREE.Vector3();
/** 한 프레임의 게임 진행 (그리기 전까지) */
let nextSessionSave = 0;
function update(dt, now, nowMs) {
  updateDaylight(nowMs);
  // 접속해 있는 동안 몇 초마다 '마지막으로 살아 있던 시각'을 적어 둔다 (휴대폰이 페이지를 지운 뒤 3분 안에 돌아왔는지 가늠)
  if (nowMs >= nextSessionSave) { nextSessionSave = nowMs + 5000; rememberSession(); }
  world.update(now, 1 - daylight, camTarget);
  if (state.mode === "edit") return updateEdit(dt, now);
  // 고정 틱: 서버와 같은 간격으로 입력을 읽고, 예측 이동하고, 서버로 보낸다 (탭이 멈췄다 돌아와도 한 번에 5틱까지만)
  tickAcc = Math.min(tickAcc + dt * 1000, TICK_MS * 5);
  while (tickAcc >= TICK_MS) { tickAcc -= TICK_MS; fixedTick(); }
  // 고르는 동안 가끔 손을 흔든다
  if (state.mode === "pick" && !player.act && (pickWave += dt) > 3.2) { pickWave = 0; player.act = { kind: "wave", t: 0 }; }
  syncSeat(); arrivePending(); sendOrderWait(); updateSteer();
  player.sled = myView()?.sled || "";
  updateRaceCourse();
  { const bt = myView()?.bumpTick ?? 0; if (player.seenBump === undefined) player.seenBump = bt; else if (bt !== player.seenBump) { player.seenBump = bt; if (player.sled) sledBumpFx(player, myView().bumpPower); } }
  placePlayer(tickAcc / TICK_MS);
  if (sim.body) { const a = tickAcc / TICK_MS, d = Math.atan2(Math.sin(sim.body.heading - sim.prevH), Math.cos(sim.body.heading - sim.prevH)); player.heading = sim.prevH + d * a; player.strokeVals = [sim.body.strokeL, sim.body.strokeR, sim.body.strokeB]; }
  Object.assign(player, { facing: sim.facing, moving: sim.moving });
  player.walkT = sim.moving ? player.walkT + dt * mySpeed() / WALK_SPEED : 0; player.hop = Math.max(0, player.hop - dt);
  foodFx(player, dt, syncHands(player, myView()?.hands)); updateSnowballs(nowMs, dt); updateSnowmen(dt); updateBigBalls(dt); updateTongs(now); updateDucks(dt); updateAim(); updateDizzy(nowMs); syncSnow(player, myView(), dt); updateEmoteOf(player, dt);
  watchQuests(nowMs); renderOthers(nowMs, dt); updateTreats(dt); updatePets(dt); updateTrucks(dt); updateUI(); updateSound(dt); updatePlayZone(nowMs);
  dest.visible = follower.active && state.mode === "play" && !destHidden; // 개발용 __park.setDestRing(false) 로 끌 수 있다
  if ((miniT -= dt) <= 0) { miniT = 0.1; drawMini(now); redrawOpenMap(now); }
  for (const p of puffs) { if (!p.alive) continue; p.t += dt; const k = p.t / p.life; if (k >= 1) { p.alive = false; p.m.visible = false; continue; } p.m.position.x += p.dx * dt; p.m.position.z += p.dz * dt; p.m.position.y += p.rise * dt; p.m.scale.setScalar(p.size * (0.6 + k)); p.m.material.opacity = p.op * (1 - k); }
  snow.uTime.value = now; snow.uCenter.value.set(camTarget.x, camTarget.y - 1, camTarget.z);
  updateCamera(dt); placeQuestMarks();
  // 썰매를 탄 채 다리 밑에 있거나 다리가 카메라와 나 사이를 가리면 다리를 반투명하게 (다리 위를 걸을 땐 그대로)
  world.setBridgeSeeThrough(!!player.sled && (world.bridgeBox.containsPoint(camTarget) || bridgeRay.set(camTarget, tmp.subVectors(camera.position, camTarget).normalize()).intersectBox(world.bridgeBox, bridgeHit) !== null && bridgeHit.distanceTo(camTarget) < camera.position.distanceTo(camTarget)));
  posePerson(player, dt, now);
  for (const r of remotes.values()) if (r.model && !r.hidden) posePerson(r, dt, now);
  for (const a of animals.values()) poseCat(a, dt, now);
  updateSplats(dt);
  placeShadow(player); for (const r of remotes.values()) placeShadow(r); for (const a of animals.values()) placeShadow(a);
  updateDebug(dt);
}
/** 지도 편집 모드의 한 프레임: 편집기(화면 옮기기·다시 세우기) + 눈 + 카메라. 사람·서버는 없다 */
function updateEdit(dt, now) {
  editor.update(dt);
  for (const p of puffs) { if (!p.alive) continue; p.t += dt; const k = p.t / p.life; if (k >= 1) { p.alive = false; p.m.visible = false; continue; } p.m.position.y += p.rise * dt; p.m.scale.setScalar(p.size * (0.6 + k)); p.m.material.opacity = p.op * (1 - k); }
  snow.uTime.value = now; snow.uCenter.value.set(camTarget.x, camTarget.y - 1, camTarget.z);
  updateCamera(dt);
  if ((miniT -= dt) <= 0) { miniT = 0.1; drawMini(now); redrawOpenMap(now); }
}
let editor = null;
/** 지도 편집 모드 시작: 로그인·채널 없이 같은 3D 공원 위에 도구 막대. 시작 위치 위에서 넓게 내려다본다 */
function startEdit() {
  state.mode = "edit"; document.body.classList.add("edit");
  // 편집기는 공원을 넓게: 더 멀리(DIST), 바로 위에서도(PITCH) 볼 수 있게
  DIST[1] = 120; PITCH[1] = 85 * Math.PI / 180; view.distT = 26;
  state.pos = new THREE.Vector3(spawn.x / 32, 0, spawn.y / 32); state.pos.y = heightAt(state.pos.x, state.pos.z); camTarget.copy(state.pos); lastPos.copy(state.pos);
  editor = startEditor({
    THREE, $, scene, canvas, MAP, layer, prop, G, MW, MH, GROUND, OBST, inside: () => inside, heightAt, M, cyl, SPH, glowM, toast, TRUCK_DEF,
    rebuildWorld, redrawMap: drawMapBase, setRay, groundPoint, keys, VIEW_T, VIEW_R, focus: state.pos,
    setPitch: (deg) => { view.pitchT = clampPitch(deg * Math.PI / 180); },
  });
  toast("지도 편집 모드 · 클릭으로 하나씩 설치하고, 오른쪽 버튼으로 끌어 화면을 옮겨요", 4000);
}
resize(); if (EDIT_MODE) startEdit(); else if (!(await resumeSavedSession())) openPick("enter");
requestAnimationFrame(frame);
// 첫 그림이 나온 뒤 불러오는 화면을 걷는다
requestAnimationFrame(() => { $("boot").classList.add("done"); setTimeout(() => $("boot").remove(), 500); });
// 개발 서버에서만: 콘솔·자동 시험에서 상태를 볼 수 있게
if (import.meta.env.DEV) window.__park = { quests, questFlags, advance: (sec) => { for (let i = 0; i < sec / 0.05; i++) update(0.05, clock.elapsedTime, performance.now()); }, project, state, sim, net, player, dressPlayer, remotes, animals, trucks, SEATS, heightAt, view, walkTo, enterPark, choosePreset, openPick, switchChannel, myView,
  // 자동 시험·녹화 스크립트가 쓰는 동작: 트럭까지 걸어가 메뉴 열기, 먹기, 이모트
  interactTruck, eat, sendEmote, truckFrontPoint,
  // 모델 확인 스크립트가 원하는 카메라로 따로 그릴 때 (예: SD 고양이 동작 여러 시점)
  renderer, scene,
  // 레이스 코스 선 보이기 (편집 모드는 update 를 건너뛰니 바로 만든다)
  showRaceCourse: () => { raceCourseDev = true; updateRaceCourse(); },
  setRender: (on) => { noRender = !on; },
  setDestRing: (on) => { destHidden = !on; },
  // 프레임 단위 렌더: 게임 시간을 dt 씩 넘기며 한 장씩 그린다. 무거운 장면도 PC 성능과 상관없이 고르게 찍힌다
  setManual: (on) => { manual = on ? { t: clock.elapsedTime, ms: performance.now() } : null; if (!on) clock.getDelta(); },
  stepFrame: (dt) => { if (!manual) return; manual.t += dt; manual.ms += dt * 1000; update(dt, manual.t, manual.ms); renderer.setRenderTarget(null); renderer.render(scene, camera); },
  // 3D 해상도 배율 (평소 최대 1.5). 프레임 단위 렌더에서는 시간이 남으니 화면 배율(3)까지 올려 선명하게
  setDpr: (d) => { QUAL.dpr = d; resize(); },
  setDaylight: (mode) => { daylightMode = mode; nextDaylightUpdate = 0; updateDaylight(performance.now()); }, // "auto" | "day" | "night"
  canStand: (p) => { const t = tileOf(p, TILE_SIZE); return !isBlockedTile(GRID, t.col, t.row); } };
}
