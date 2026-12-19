/**
 * 공원 길 정돈안 (센트럴파크식 길 위계). 좌표는 모두 칸 단위 (1칸 = 32px).
 * scripts/apply-park-paths.ts 가 이 선을 park.json 칸으로 옮기고, park-map-check.ts 가 순환로 고리를 점검한다.
 *
 * - drive  순환 드라이브: 공원 가장자리를 크게 감싸는 아스팔트 (가운데 점선)
 * - mall   더 몰: 입구 → 중앙 트리 → 원형 무대 앞으로 곧게 가는 화강암 판석 대로 (양옆 가로수)
 * - walk   산책로: 명소끼리 잇는 회색 육각 블록
 * - dirt   연못 둘레길: 두 연못을 8자로 도는 다진 흙길. 개울은 기존 나무 다리로만 건넌다
 * - forest 피톤치드 숲길: 원형 무대 서쪽 → 서쪽 숲 → 겨울 숲 → 입구 쪽. 붉은 화산송이 + 나무 데크, 양옆 삼나무
 * - plaza  광장: 길이 모이는 곳
 */
export type PathKind = "drive" | "mall" | "walk" | "dirt" | "forest";
export type Pt = readonly [number, number];
export interface PathLine { kind: PathKind; w: number; closed?: boolean; main?: boolean; trees?: boolean; pts: readonly Pt[] }
export interface Plaza { center: Pt; r: number }

export const PATHS: readonly PathLine[] = [
  { kind: "drive", closed: true, w: 5, pts: [[60,148],[48,150],[34,149],[24,144],[21,134],[21,122],[25,111],[29,100],[29,89],[26,79],[28,69],[31,59],[29,49],[31,38],[35,27],[42,19],[50,15],[60,12],[71,15],[76,26],[77,38],[84,47],[100,49],[117,51],[127,58],[132,70],[133,84],[130,95],[121,103],[121,114],[119,125],[115,135],[106,143],[92,147],[76,148]] },
  { kind: "dirt", w: 3.2, pts: [[111,109],[112.6,107],[113.2,104],[113,100],[119,96],[125,91],[127,82],[125,73],[118,66],[106,63],[95,64],[89,65.5],[80,76],[80,85],[80,95],[84,101],[91,105],[98,109]] },
  { kind: "dirt", w: 3.2, pts: [[98,109],[93,113],[89,119],[88,126],[91,133],[99,137],[108,135],[114.2,128],[113.9,121],[113,115],[112,111.5],[111,109]] },
  { kind: "mall", w: 6.5, trees: true, pts: [[63,150],[63,130],[64,108]] },
  { kind: "mall", w: 5, trees: true, pts: [[63,81],[58,70],[53,62.5],[52,57]] },
  { kind: "walk", w: 3.2, pts: [[77,97],[80,98]] },
  { kind: "walk", w: 3.2, pts: [[111,109],[116,110],[120,112]] },
  { kind: "walk", w: 3.2, pts: [[64,130],[74,131.5],[82,130.5],[88.5,127]] },
  { kind: "walk", w: 3.2, pts: [[57,71],[66,68.5],[72.5,66],[73.5,60],[78,54],[84,48]] },
  { kind: "walk", w: 3, pts: [[92,48],[92,42.5]] },
  { kind: "walk", w: 3, pts: [[110,50],[110,42.5]] },
  { kind: "forest", w: 2.8, main: true, pts: [[32,40],[35,46],[35,53],[37,60],[41,66],[36,72],[42,79],[37,86],[35,93],[37,100],[34,107],[40,114],[36,120],[30,127],[35,134],[29,140],[36,145],[44,142],[41,134],[47,129],[51,137],[56,146]] },
  { kind: "forest", w: 2.6, pts: [[37,100],[44,99.6],[51,97]] },
];
export const PLAZAS: readonly Plaza[] = [
  { center: [64, 94], r: 13 },    // 중앙 트리 둘레
  { center: [52, 55.3], r: 3.6 }, // 원형 무대 앞
  { center: [120, 112], r: 3.4 }, // 전망대
  { center: [62, 151.5], r: 3.6 },// 입구 앞
];
/** 피톤치드 숲길(main) 중 나무 데크 구간 (길이 비율) */
export const DECKS: readonly (readonly [number, number])[] = [[0.1, 0.2], [0.42, 0.5], [0.66, 0.74], [0.9, 0.96]];
/** 원형 무대(객석 줄·통로·양옆 광장): 손대지 않는다 */
export const STAGE_ZONE = { x0: 39.5, x1: 63, y0: 28, y1: 52 } as const;
export const inStage = (x: number, y: number, m = 0) => x >= STAGE_ZONE.x0 - m && x < STAGE_ZONE.x1 + m && y >= STAGE_ZONE.y0 - m && y < STAGE_ZONE.y1 + m;
/** 간식 가게 새 자리 (칸, 왼쪽 위). 옆을 보는 가게는 가로·세로를 바꿔 적는다 (docs/map-editor.md) */
export const SHOPS: Record<string, { x: number; y: number; facing: "down" | "up" | "left" | "right" }> = {
  eomuk: { x: 61, y: 60, facing: "down" },
  bungeoppang: { x: 81, y: 108, facing: "right" },
  hotteok: { x: 69, y: 118, facing: "left" },
  drink: { x: 69, y: 135, facing: "left" },
};

// ── 곡선: Catmull-Rom → 3차 베지어 (미리보기 시안과 같은 식)
type Seg = [Pt, Pt, Pt, Pt];
function segs(pts: readonly Pt[], closed: boolean): Seg[] {
  const n = pts.length, get = (i: number) => closed ? pts[(i + n) % n]! : pts[Math.max(0, Math.min(n - 1, i))]!, out: Seg[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
    out.push([p1, [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6], p2]);
  }
  return out;
}
export interface Sample { x: number; y: number; len: number; dx: number; dy: number }
/** 선을 촘촘히(구간당 steps 점) 나눈 점들과 누적 길이 */
export function sampleLine(line: PathLine, steps = 60): { pts: Sample[]; len: number } {
  const pts: Sample[] = []; let len = 0, prev: [number, number] | null = null;
  for (const [a, b, c, d] of segs(line.pts, !!line.closed)) for (let k = prev ? 1 : 0; k <= steps; k++) {
    const t = k / steps, u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    const p: [number, number] = [0, 1].map((j) => w[0]! * a[j]! + w[1]! * b[j]! + w[2]! * c[j]! + w[3]! * d[j]!) as [number, number];
    if (prev) len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    pts.push({ x: p[0], y: p[1], len, dx: 0, dy: 0 }); prev = p;
  }
  for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!, m = Math.hypot(b.x - a.x, b.y - a.y) || 1; pts[i]!.dx = (b.x - a.x) / m; pts[i]!.dy = (b.y - a.y) / m; }
  return { pts, len };
}
/** 점에서 선까지 가장 가까운 거리와 그 자리 (누적 길이 비율) */
export function nearest(s: { pts: Sample[]; len: number }, x: number, y: number) {
  let best = Infinity, at = 0;
  for (let i = 1; i < s.pts.length; i++) {
    const a = s.pts[i - 1]!, b = s.pts[i]!, vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / l2)), d = Math.hypot(a.x + vx * t - x, a.y + vy * t - y);
    if (d < best) { best = d; at = (a.len + (b.len - a.len) * t) / (s.len || 1); }
  }
  return { d: best, t: at };
}
/** 순환로 위 점검점 (park-map-check: 포장된 칸만으로 고리가 이어지는지) */
export const LOOP_CHECKPOINTS: readonly Pt[] = PATHS[0]!.pts.filter((_, i) => i % 2 === 0).map(([x, y]) => [Math.floor(x), Math.floor(y)] as const);
