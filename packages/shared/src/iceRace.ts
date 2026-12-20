// 얼음썰매 레이스 코스 (8-16~). 서버(탈락·완주 판정)와 클라이언트(코스 선)가 같은 코스를 쓴다.
// 코스 = 호수 물가에서 ICE_RACE_BAND 안쪽 얼음 띠. 바깥선은 물가, 안쪽선은 물가에서 ICE_RACE_BAND 떨어진 곳 (어디서나 같은 폭).
// 한 바퀴 (시계 방향): 북쪽 대여소 앞 출발선 → 북쪽 연못 동쪽 → 물길(내려감) → 남쪽 연못 → 물길(올라옴) → 북쪽 연못 서쪽 → 출발선.
// 두 연못 사이 물길은 폭이 좁아 통째로 띠 안이고, 내려갈 때·올라올 때 같은 길을 쓴다.
// 대신 물길 입구(북쪽·남쪽)마다 섬 끝(안쪽선)에서 물가까지 가로막는 선을 진행 단계(ICE_RACE_PHASES)에 따라 하나씩 켠다:
//   내려갈 때(down, 보라) = 섬 끝 → 입구 서쪽 물가: 북쪽에서는 물길로 들어가게, 남쪽에서는 동쪽(시계 방향)으로 돌게
//   올라올 때(up, 연두)   = 섬 끝 → 입구 동쪽 물가: 남쪽에서는 물길로 들어가게, 북쪽에서는 서쪽으로 나가게
// 물가는 화면 얼음(world.js 물 마스크)과 같게: 물 칸(얼음·목교)=1, 땅=0 을 칸 가운데 값으로 이어 보간한 값이 0.5 인 선.
// 중심선(제어점을 잇는 닫힌 곡선)은 띠 가운데쯤을 지나며 출발선 자리·방향 화살표·진행 정도(progress)에 쓴다

import type { Vec2 } from "./movement";
import { sledForward, sledLeft } from "./sled";

/** 레이스를 하는 연못·출발하는 대여소 (landmarks name) */
export const ICE_RACE_RENTAL = "sled-north";
/** 코스 폭: 물가에서 이 거리(px)까지가 코스. 넘으면 탈락 */
export const ICE_RACE_BAND = 160;
/** 바깥선은 물가에서 이만큼(px) 얼음 쪽에 그린다 (물가 둑에 묻히지 않게) */
export const ICE_RACE_OUTER_INSET = 6;
/** 물길 가운데 (칸, 북 → 남, 물길 얼음 가운데). 내려갈 때는 이 순서로, 올라올 때는 거꾸로 중심선이 지난다 */
export const ICE_RACE_CHANNEL: readonly (readonly [number, number])[] = [
  [105, 94.5], [105.1, 96.5], [105.3, 97.5], [105.6, 98.5], [106.6, 99.5], [107.1, 100.5], [107.6, 101.5], [108.1, 102.5], [109.1, 103.5], [109.1, 104.5], [108.6, 105.5], [107.6, 106.5],
  // 목교 밑은 넓어 물길을 따라 비스듬히
  [106.5, 107.8], [104.5, 109.2], [102.5, 110.4], [101.2, 111.5], [101.1, 112.5], [100.6, 113.5], [100.6, 114.5], [100.5, 115.5],
];
/** 물길 입구 (칸): 가로막는 선은 가장 가까운 섬 끝(안쪽선 점)에서 이 점을 지나 물길을 가로지르는 방향(along 의 수직)으로 양쪽 물가까지.
 *  곧은 선이 아니라 연못 쪽으로 BARRIER_BOW 만큼 부푼 곡선 */
const GATES: readonly { at: readonly [number, number]; along: readonly [number, number] }[] = [
  { at: [105.1, 96.5], along: [0.1, 1] }, // 북쪽 연못 → 물길
  { at: [100.6, 113.5], along: [-0.2, 1] }, // 물길 → 남쪽 연못
];
/** 중심선 제어점 (칸). 연못에서는 물가에서 띠 한가운데쯤(약 2.5칸). 물길은 ICE_RACE_CHANNEL.
 *  NORTH_OUT 첫 점이 출발선이고 둘째 점 쪽으로 달린다. scripts/check-ice-race.ts 가 모두 코스 띠 안쪽에 여유 있게 있는지 본다 */
export const ICE_RACE_NORTH_OUT: readonly (readonly [number, number])[] = [
  [101, 69.5], [108, 70.5], [114.5, 73.5], [118.5, 77.5], [120.5, 83], [118, 88], [112, 91.5], [107.5, 93.5],
];
/** 남쪽 연못 한 바퀴 (물길에서 나와 동쪽 → 아래 → 서쪽 → 물길로). 가운데 점(아래쪽)을 지나면 올라오는 단계 */
export const ICE_RACE_SOUTH_LOOP: readonly (readonly [number, number])[] = [
  [103.5, 118], [107, 120], [109, 123], [107, 127.5], [100.5, 129.5], [94, 126], [93, 123], [95, 119], [97.5, 117.5],
];
const SOUTH_TURN = 4;
/** 올라오는 단계에서 숨기는 남쪽 연못 구간: 들어온 곳부터 남쪽 연못 한 바퀴의 이만큼 */
const SOUTH_HIDE = 0.25;
/** 물길에서 나와 북쪽 연못 서쪽 물가를 따라 출발선으로 */
export const ICE_RACE_NORTH_BACK: readonly (readonly [number, number])[] = [
  [102.5, 93.5], [98, 92], [90.5, 88.5], [86.5, 83.5], [88, 79], [90.5, 74.5], [96, 71.5],
];
/**
 * 레이스 상태 (PlayerState.race, 바뀐 틱은 raceTick): "" = 안 함, ready = 출발선에 섬(시작 버튼), countdown = 3·2·1,
 * running = 달리는 중 (시간은 raceTick 부터), finish = 완주 (raceTime), fail = 실패. finish·fail 은 ICE_RACE_RESULT_SEC 뒤 레이스 버튼을 누른 대여소 카운터 앞으로
 */
export const ICE_RACE_STATES = ["", "ready", "countdown", "running", "finish", "fail"] as const;
/** 3·2·1 (초) · 완주·실패를 보여 주고 대여소로 돌아가기까지 (초) */
export const ICE_RACE_COUNTDOWN_SEC = 3;
/** 썰매 바닥 반 크기 (px): 앞뒤 반 길이·좌우 반 폭 (park3d/sled-rental.js buildSled 의 날·난간 약 0.8m × 0.44m, 1칸 = 1m) */
export const ICE_RACE_SLED_HALF = { length: 13, width: 7 };
export const ICE_RACE_RESULT_SEC = 3;
/** 썰매를 밀 수 없는 레이스 상태 (출발 전·끝난 뒤) */
export const iceRaceFrozen = (race: string): boolean => race !== "" && race !== "running";
export type IceRaceState = (typeof ICE_RACE_STATES)[number];
/** 진행 단계: down = 출발 ~ 남쪽 연못 아래쪽 (보라 선), up = 그 뒤 ~ 도착 (연두 선) */
export const ICE_RACE_PHASES = ["down", "up"] as const;
export type IceRacePhase = (typeof ICE_RACE_PHASES)[number];
/** 진행 정도: 지난 중심선 점에서 뒤로 BACK, 앞으로 AHEAD 개 안에서만 가장 가까운 점을 찾는다 (물길에서 내려가는 길·올라오는 길을 헷갈리지 않게) */
const PROGRESS = { back: 8, ahead: 40 };
/** 가로막는 선이 연못 쪽으로 부푸는 정도 (섬 끝 ~ 물가 길이에 곱한다) · 곡선을 나누는 점 수 */
const BARRIER_BOW = 0.22, BARRIER_PARTS = 16;
/** 출발선에 썰매를 놓을 때 다른 썰매와 이만큼(px) 떨어진 자리를 찾는다 (sled SLED_SPACING_PX 와 같게) */
const START_SPACING = 28;
/** 중심선을 이 간격(px) 쯤으로 나눈다 */
export const ICE_RACE_STEP = 16;
/** 물 칸 ground gid (얼음·목교). 화면 물 마스크와 같다 */
const WATER_GIDS: readonly number[] = [5, 15];

export interface IceRaceCourse {
  /** 중심선 점 (px). 닫힌 곡선이라 마지막 점 다음은 첫 점 */
  points: Vec2[];
  /** 첫 점에서 각 점까지 중심선 길이 (px) */
  along: number[];
  /** 한 바퀴 길이 (px) */
  length: number;
  /** 이 길이(along)부터 올라오는 단계 (남쪽 연못 아래쪽) */
  turn: number;
  /** 물길 구간 (along): 내려가는 길 [from, to), 올라오는 길 [from, to) */
  channelDown: readonly [number, number];
  channelUp: readonly [number, number];
}

/** 제어점을 지나는 Catmull-Rom 곡선을 step 간격 쯤으로 나눈 점들. closed 가 아니면 양 끝을 지난다. starts[i] = i 번째 제어점의 점 번호 */
function spline(ctrl: readonly Vec2[], closed: boolean, step: number, starts: number[] = []): Vec2[] {
  const n = ctrl.length, get = (i: number) => (closed ? ctrl[(i + n) % n]! : ctrl[Math.max(0, Math.min(n - 1, i))]!), out: Vec2[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    starts[i] = out.length;
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    const parts = Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / step));
    for (let k = 0; k < parts; k++) {
      const t = k / parts, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  if (!closed) out.push(ctrl[n - 1]!);
  return out;
}

/** i 번째 중심선 점에서 달리는 쪽 단위 벡터 */
export function iceRaceDirection(i: number, course: IceRaceCourse): Vec2 {
  const pts = course.points, n = pts.length, a = pts[(i - 1 + n) % n]!, b = pts[(i + 1) % n]!, d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
}

/** 두 선분 a-b, c-d 가 서로 지나는지 */
function segmentsCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const side = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = side(c, d, a), d2 = side(c, d, b), d3 = side(a, b, c), d4 = side(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

type Segment = readonly [Vec2, Vec2];

/** 점에서 선분까지 거리 */
function segmentDistance(p: Vec2, [a, b]: Segment): number {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/**
 * 격자 점 값 f(c, r) 의 level 등고선 선분 (marching squares). 격자 점 (c, r) 의 자리는 at(c, r).
 * 이웃 칸과 같은 자리에서 끝나는 선분끼리는 끝점이 똑같아 chain 으로 이을 수 있다
 */
function contour(cols: number, rows: number, f: (c: number, r: number) => number, level: number, at: (c: number, r: number) => Vec2): Segment[] {
  const out: Segment[] = [];
  const cross = (c0: number, r0: number, c1: number, r1: number): Vec2 => {
    const a = f(c0, r0), b = f(c1, r1), t = (level - a) / (b - a), p = at(c0, r0), q = at(c1, r1);
    return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
  };
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    // 네 꼭짓점: 0 = (c, r), 1 = (c+1, r), 2 = (c+1, r+1), 3 = (c, r+1)
    const k = (f(c, r) >= level ? 1 : 0) | (f(c + 1, r) >= level ? 2 : 0) | (f(c + 1, r + 1) >= level ? 4 : 0) | (f(c, r + 1) >= level ? 8 : 0);
    if (k === 0 || k === 15) continue;
    const top = () => cross(c, r, c + 1, r), right = () => cross(c + 1, r, c + 1, r + 1), bottom = () => cross(c, r + 1, c + 1, r + 1), left = () => cross(c, r, c, r + 1);
    switch (k) {
      case 1: case 14: out.push([left(), top()]); break;
      case 2: case 13: out.push([top(), right()]); break;
      case 3: case 12: out.push([left(), right()]); break;
      case 4: case 11: out.push([right(), bottom()]); break;
      case 6: case 9: out.push([top(), bottom()]); break;
      case 7: case 8: out.push([left(), bottom()]); break;
      case 5: out.push([left(), top()], [right(), bottom()]); break;
      case 10: out.push([top(), right()], [left(), bottom()]); break;
    }
  }
  return out;
}

/** 끝점이 같은 선분끼리 이어 선(점 목록)으로 */
function chain(segments: readonly Segment[]): Vec2[][] {
  const key = (p: Vec2) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`, ends = new Map<string, number[]>(), used = new Uint8Array(segments.length);
  // 격자 점 값이 level 과 꼭 같으면 길이 0 선분이 생긴다: 잇지 않고 버린다
  segments.forEach(([a, b], i) => { if (key(a) === key(b)) { used[i] = 1; return; } for (const p of [a, b]) { const k = key(p); ends.set(k, [...(ends.get(k) ?? []), i]); } });
  const lines: Vec2[][] = [];
  const grow = (line: Vec2[]) => {
    for (;;) {
      const tail = line[line.length - 1]!, next = (ends.get(key(tail)) ?? []).find((j) => !used[j]);
      if (next === undefined) return;
      used[next] = 1;
      const [a, b] = segments[next]!;
      line.push(key(a) === key(tail) ? b : a);
    }
  };
  segments.forEach(([a, b], i) => {
    if (used[i]) return;
    used[i] = 1;
    const line = [a, b]; grow(line); line.reverse(); grow(line);
    lines.push(line);
  });
  return lines;
}

/**
 * 코스 판정·선 그리기용 물가 정보. 지도에서 한 번 만들어 둔다 (서버·클라이언트 같음).
 * shoreDistance 는 물가 선분을 칸 묶음으로 나눠 두어 가까운 것만 본다
 */
export class IceRaceField {
  private readonly shore: Segment[];
  private readonly buckets = new Map<number, Segment[]>();
  /** shoreDistance 가 정확히 재는 거리 (이보다 멀면 이 값) */
  private readonly cap: number;

  constructor(private readonly ground: readonly number[], private readonly cols: number, private readonly rows: number, private readonly tile = 32) {
    this.cap = ICE_RACE_BAND + tile * 2;
    // 물 마스크 값은 칸 가운데에 있고 그 사이는 선형 보간 (화면 LinearFilter 와 같다). 지도 밖은 땅
    this.shore = contour(cols + 2, rows + 2, (c, r) => this.wetTile(c - 1, r - 1), 0.5, (c, r) => ({ x: (c - 0.5) * tile, y: (r - 0.5) * tile }));
    for (const s of this.shore) {
      const k = this.bucket((s[0].x + s[1].x) / 2, (s[0].y + s[1].y) / 2), list = this.buckets.get(k);
      if (list) list.push(s); else this.buckets.set(k, [s]);
    }
  }

  private wetTile(c: number, r: number): number {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows && WATER_GIDS.includes(this.ground[r * this.cols + c]!) ? 1 : 0;
  }

  private bucket(x: number, y: number): number {
    return Math.floor(y / this.tile) * (this.cols + 2) + Math.floor(x / this.tile);
  }

  /** 물 마스크 값 (0 땅 ~ 1 물). 0.5 넘으면 얼음 위 */
  wetAt(p: Vec2): number {
    const fx = p.x / this.tile - 0.5, fy = p.y / this.tile - 0.5, c = Math.floor(fx), r = Math.floor(fy), tx = fx - c, ty = fy - r;
    const top = this.wetTile(c, r) * (1 - tx) + this.wetTile(c + 1, r) * tx, bottom = this.wetTile(c, r + 1) * (1 - tx) + this.wetTile(c + 1, r + 1) * tx;
    return top * (1 - ty) + bottom * ty;
  }

  /** 물가 선까지 거리 (px). 얼음 위든 땅 위든 양수, ICE_RACE_BAND + 2칸 보다 멀면 그 값 */
  shoreDistance(p: Vec2): number {
    const reach = Math.ceil(this.cap / this.tile) + 1, c0 = Math.floor(p.x / this.tile), r0 = Math.floor(p.y / this.tile);
    let best = this.cap;
    for (let r = r0 - reach; r <= r0 + reach; r++) for (let c = c0 - reach; c <= c0 + reach; c++) {
      for (const s of this.buckets.get(r * (this.cols + 2) + c) ?? []) best = Math.min(best, segmentDistance(p, s));
    }
    return best;
  }

  /** 얼음 위면 물가까지 거리, 땅 위면 그 음수 (px) */
  signedDistance(p: Vec2): number {
    const d = this.shoreDistance(p);
    return this.wetAt(p) >= 0.5 ? d : -d;
  }

  /** 코스 띠 안인지: 바깥선(물가에서 ICE_RACE_OUTER_INSET)과 안쪽선(ICE_RACE_BAND) 사이. 물가 칸 모서리는 벽에 닿지 않고도 바깥선을 넘을 수 있다 */
  inside(p: Vec2): boolean {
    const d = this.signedDistance(p);
    return d >= ICE_RACE_OUTER_INSET && d <= ICE_RACE_BAND;
  }

  /**
   * 썰매가 안쪽선 너머(섬 쪽)로 통째로 나갔는지: 썰매 네 귀퉁이가 모두 물가에서 ICE_RACE_BAND 보다 먼 얼음 위. 선에 걸쳐 있으면 아직 괜찮다.
   * 바깥선(물가 쪽)은 선이 아니라 실제 물가 벽에 부딪혀야 실패 (sledStep wall)
   */
  sledPastInner(body: Vec2 & { heading: number }): boolean {
    const f = sledForward(body.heading), l = sledLeft(body.heading), { length, width } = ICE_RACE_SLED_HALF;
    return [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, b]) =>
      this.signedDistance({ x: body.x + f.x * length * a! + l.x * width * b!, y: body.y + f.y * length * a! + l.y * width * b! }) > ICE_RACE_BAND);
  }

  private drawn: { outer: Vec2[][]; inner: Vec2[][] } | null = null;
  private gates: Record<IceRacePhase, Vec2[][]> | null = null;
  private loop: IceRaceCourse | null = null;

  /**
   * 화면에 그릴 선 (px, 처음 부를 때 계산해 둔다): outer = 물가에서 ICE_RACE_OUTER_INSET 안쪽 (두 연못과 물길을 도는 한 줄),
   * inner = 물가에서 ICE_RACE_BAND (연못마다 하나)
   */
  lines(): { outer: Vec2[][]; inner: Vec2[][] } {
    if (this.drawn) return this.drawn;
    // 거리를 재는 격자 (물가 둘레만, 칸의 1/4 간격)
    const step = this.tile / 4;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [a] of this.shore) { x0 = Math.min(x0, a.x); y0 = Math.min(y0, a.y); x1 = Math.max(x1, a.x); y1 = Math.max(y1, a.y); }
    if (x0 > x1) return (this.drawn = { outer: [], inner: [] });
    x0 -= this.tile; y0 -= this.tile; x1 += this.tile; y1 += this.tile;
    const cols = Math.ceil((x1 - x0) / step) + 1, rows = Math.ceil((y1 - y0) / step) + 1, at = (c: number, r: number) => ({ x: x0 + c * step, y: y0 + r * step });
    const field = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) field[r * cols + c] = this.signedDistance(at(c, r));
    const f = (c: number, r: number) => field[r * cols + c]!;
    return (this.drawn = { outer: chain(contour(cols, rows, f, ICE_RACE_OUTER_INSET, at)), inner: chain(contour(cols, rows, f, ICE_RACE_BAND, at)) });
  }

  /**
   * 물길 입구를 가로막는 곡선 (px 점 목록, 섬 끝 → 물가). down(보라) = 입구 서쪽 물가까지, up(연두) = 동쪽 물가까지.
   * 섬 끝과 물가를 잇는 곡선이 물길 반대쪽(연못 쪽)으로 살짝 부푼다. 그 단계에서만 보이고, 넘으면 탈락
   */
  barriers(): Record<IceRacePhase, Vec2[][]> {
    if (this.gates) return this.gates;
    const inner = this.lines().inner.flat(), out: Record<IceRacePhase, Vec2[][]> = { down: [], up: [] };
    for (const g of GATES) {
      const p = { x: g.at[0] * this.tile, y: g.at[1] * this.tile }, len = Math.hypot(g.along[0], g.along[1]), dx = g.along[0] / len, dy = g.along[1] / len;
      const tip = inner.reduce((best, q) => (Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? q : best), inner[0] ?? p);
      // 남쪽(+y)으로 내려갈 때 왼쪽 = 동쪽 = (dy, -dx)
      for (const [phase, side] of [["up", 1], ["down", -1]] as const) {
        let shore = p;
        for (let t = 2; t < ICE_RACE_BAND; t += 2) {
          const q = { x: p.x + dy * side * t, y: p.y - dx * side * t };
          if (this.signedDistance(q) < ICE_RACE_OUTER_INSET) break;
          shore = q;
        }
        // 2차 베지어: 조절점 = 가운데에서 입구 점(p) 반대쪽으로 BARRIER_BOW 만큼
        const mx = (tip.x + shore.x) / 2, my = (tip.y + shore.y) / 2, lx = shore.x - tip.x, ly = shore.y - tip.y, l = Math.hypot(lx, ly) || 1;
        let nx = -ly / l, ny = lx / l;
        if (nx * (p.x - mx) + ny * (p.y - my) > 0) { nx = -nx; ny = -ny; }
        const c = { x: mx + nx * l * BARRIER_BOW, y: my + ny * l * BARRIER_BOW }, curve: Vec2[] = [];
        for (let k = 0; k <= BARRIER_PARTS; k++) {
          const t = k / BARRIER_PARTS, u = 1 - t;
          curve.push({ x: u * u * tip.x + 2 * u * t * c.x + t * t * shore.x, y: u * u * tip.y + 2 * u * t * c.y + t * t * shore.y });
        }
        out[phase].push(curve);
      }
    }
    return (this.gates = out);
  }

  /** 선분 a-b(이번 틱에 움직인 길)가 그 단계의 가로막는 선을 넘는지 (넘으면 탈락) */
  crossesBarrier(a: Vec2, b: Vec2, phase: IceRacePhase): boolean {
    return this.barriers()[phase].some((curve) => curve.slice(1).some((d, i) => segmentsCross(a, b, curve[i]!, d)));
  }

  /**
   * 선 위 점 p 가 단계마다 보이는지. 내려갈 때 = 출발 ~ 남쪽 연못 (북쪽 연못 서쪽 귀환 구간은 안 보임),
   * 올라올 때 = 남쪽 연못 한 바퀴의 1/4 지점(SOUTH_HIDE) ~ 도착 (이미 지난 북쪽 연못 동쪽·남쪽 연못 들어온 쪽 1/4 은 안 보임. 단계가 바뀌는 아래쪽까지 숨기면 절반이 갑자기 사라져 어색하다).
   * 가장 가까운 중심선 점으로 정하되, 물길은 그 단계의 길(내려갈 때는 내려가는 길)로 본다. 그 점과의 사이를 그 단계의 가로막는 선이 가르면 안 보인다
   */
  trackShown(p: Vec2): Record<IceRacePhase, boolean> {
    const c = this.course();
    const nearest = (skip: readonly [number, number]) => {
      let best = 0, bestD = Infinity;
      c.points.forEach((q, i) => { const a = c.along[i]!; if (a >= skip[0] && a < skip[1]) return; const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bestD) { bestD = d; best = i; } });
      return best;
    };
    // 그 단계의 가로막는 선 너머(섬 끝에서 삐져나온 선 조각)는 가까운 중심선이 그 단계 길이어도 안 보인다
    const shown = (phase: IceRacePhase, i: number, ok: boolean) => ok && !this.crossesBarrier(p, c.points[i]!, phase);
    const down = nearest(c.channelUp), up = nearest(c.channelDown);
    const upFrom = c.channelDown[1] + (c.channelUp[0] - c.channelDown[1]) * SOUTH_HIDE;
    return { down: shown("down", down, c.along[down]! < c.channelUp[0]), up: shown("up", up, c.along[up]! >= upFrom) };
  }

  /** 코스 중심선 (한 바퀴): 북쪽 출발 → 물길(내려감) → 남쪽 연못 → 물길(올라옴) → 북쪽 귀환 */
  course(): IceRaceCourse {
    if (this.loop) return this.loop;
    const px = (list: readonly (readonly [number, number])[]) => list.map(([x, y]) => ({ x: x * this.tile, y: y * this.tile }));
    const parts = [px(ICE_RACE_NORTH_OUT), px(ICE_RACE_CHANNEL), px(ICE_RACE_SOUTH_LOOP), px(ICE_RACE_CHANNEL).reverse(), px(ICE_RACE_NORTH_BACK)];
    const first = parts.map((_, k) => parts.slice(0, k).reduce((n, l) => n + l.length, 0)), starts: number[] = [];
    const points = spline(parts.flat(), true, ICE_RACE_STEP, starts), along = [0];
    for (let i = 1; i < points.length; i++) along.push(along[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y));
    const last = points[points.length - 1]!, length = along[along.length - 1]! + Math.hypot(points[0]!.x - last.x, points[0]!.y - last.y);
    const ctrlAlong = (k: number) => along[starts[k]!]!;
    return (this.loop = {
      points, along, length,
      turn: ctrlAlong(first[2]! + SOUTH_TURN),
      channelDown: [ctrlAlong(first[1]!), ctrlAlong(first[2]!)],
      channelUp: [ctrlAlong(first[3]!), ctrlAlong(first[4]!)],
    });
  }

  /** 진행 정도: 지난 중심선 점 번호 last 앞뒤(PROGRESS)에서 pos 에 가장 가까운 중심선 점 번호. 한 바퀴를 넘으면 points.length 를 더한 값 */
  progress(pos: Vec2, last: number): number {
    const pts = this.course().points, n = pts.length;
    let best = last, bestD = Infinity;
    for (let i = Math.max(0, last - PROGRESS.back); i <= last + PROGRESS.ahead; i++) {
      const q = pts[i % n]!, d = Math.hypot(q.x - pos.x, q.y - pos.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  /** 진행 정도(progress 값)의 단계 */
  phaseAt(index: number): IceRacePhase {
    const c = this.course();
    return index < c.points.length && c.along[index]! < c.turn ? "down" : "up";
  }

  /** 출발선 양 끝 (px): 출발점에서 달리는 쪽에 수직으로, 바깥선에서 안쪽선까지 */
  startLine(): [Vec2, Vec2] {
    const course = this.course(), s = course.points[0]!, d = iceRaceDirection(0, course), ends: Vec2[] = [];
    for (const side of [1, -1]) {
      let q = s;
      for (let t = 2; t < ICE_RACE_BAND * 2; t += 2) {
        const next = { x: s.x - d.y * side * t, y: s.y + d.x * side * t }, sd = this.signedDistance(next);
        if (sd < ICE_RACE_OUTER_INSET || sd > ICE_RACE_BAND) break;
        q = next;
      }
      ends.push(q);
    }
    return [ends[0]!, ends[1]!];
  }

  /**
   * 출발선에 썰매를 놓을 자리 (px)와 앞쪽 각도 (shared SledBody.heading: 0 = +y, π/2 = +x).
   * 출발선 가운데부터 양쪽으로 START_SPACING 씩 벌려 가며 taken(다른 썰매)과 떨어진 첫 자리. 자리가 없으면 가운데
   */
  startSpot(taken: readonly Vec2[]): { x: number; y: number; heading: number } {
    const [a, b] = this.startLine(), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, d = iceRaceDirection(0, this.course()), heading = Math.atan2(d.x, d.y);
    // 출발선 바로 뒤(달리는 쪽 반대)에 세워 출발하면 곧 선을 지난다
    const back = { x: mid.x - d.x * 12, y: mid.y - d.y * 12 };
    for (let k = 0; k * START_SPACING <= len / 2 - 12; k++) for (const side of k ? [1, -1] : [1]) {
      const p = { x: back.x + ux * side * k * START_SPACING, y: back.y + uy * side * k * START_SPACING };
      if (taken.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= START_SPACING)) return { ...p, heading };
    }
    return { ...back, heading };
  }

  /**
   * 방향 화살표 자리 (px)와 달리는 쪽: 중심선을 따라 gap(px) 마다, 출발선 앞뒤 skip(px) 는 비운다.
   * phase = 그 화살표가 보이는 단계 (남쪽 연못 아래쪽 전은 down, 뒤는 up). channel = 물길 안 (단계 색으로 그린다)
   */
  arrows(gap: number, skip = gap / 2): { at: Vec2; dir: Vec2; phase: IceRacePhase; channel: boolean }[] {
    const c = this.course(), out: { at: Vec2; dir: Vec2; phase: IceRacePhase; channel: boolean }[] = [];
    const inRange = (a: number, [from, to]: readonly [number, number]) => a >= from && a < to;
    let next = skip;
    c.points.forEach((p, i) => {
      const a = c.along[i]!;
      if (a < next || a > c.length - skip) return;
      out.push({ at: p, dir: iceRaceDirection(i, c), phase: a < c.turn ? "down" : "up", channel: inRange(a, c.channelDown) || inRange(a, c.channelUp) });
      next = a + gap;
    });
    return out;
  }


}

interface TiledLike {
  width: number;
  height: number;
  tilewidth: number;
  layers: { name: string; type: string; data?: number[] }[];
}

/** 지도에서 코스 물가 정보 */
export function iceRaceFieldFromTiled(map: TiledLike): IceRaceField {
  const ground = map.layers.find((l) => l.name === "ground" && l.type === "tilelayer")?.data;
  if (!ground) throw new Error('맵에 타일 레이어 "ground" 이(가) 없습니다');
  return new IceRaceField(ground, map.width, map.height, map.tilewidth);
}
