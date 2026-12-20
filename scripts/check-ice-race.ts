// 얼음썰매 레이스 코스 점검 (8-16): 중심선이 모두 썰매로 다닐 수 있는 얼음 위이고 코스 띠(물가 ~ 안쪽선) 안에 여유 있게 있는지,
// 물길 입구의 가로막는 선(내려갈 때 보라·올라올 때 연두)이 섬 끝에서 물가까지 이어지고 중심선이 그 단계의 선을 넘지 않는지,
// 진행 정도가 물길에서 내려가는 길·올라오는 길을 헷갈리지 않고 한 바퀴를 따라가는지, 출발선이 레이스 대여소 가까이인지. pnpm check:ice-race
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ICE_RACE_BAND, ICE_RACE_NORTH_BACK, ICE_RACE_NORTH_OUT, ICE_RACE_OUTER_INSET, ICE_RACE_RENTAL, ICE_RACE_SOUTH_LOOP, iceRaceFieldFromTiled, sledGridFromTiled, sledRentalsFromTiled, type Vec2 } from "../packages/shared/src/index";

/** 중심선은 물가에서 적어도 MIN_SHORE(px) (물길은 3~4칸이라 가운데도 물가에서 1칸 남짓), 안쪽선에서 적어도 MIN_INNER(px) 떨어진다 */
const MIN_SHORE = 14, MIN_INNER = 24;
/** 출발선은 대여소 썰매 놓는 자리에서 이만큼(칸) 안 */
const START_NEAR = 6;
/** 방향 화살표 간격 (px, race-course.js 와 같게) */
const ARROW_GAP = 224;

const map = JSON.parse(readFileSync("assets/maps/park.json", "utf8")), T = map.tilewidth as number;
const rental = sledRentalsFromTiled(map).find((r) => r.id === ICE_RACE_RENTAL);
assert.ok(rental, `레이스 대여소 ${ICE_RACE_RENTAL} 가 지도에 없음`);
const grid = sledGridFromTiled(map, rental), field = iceRaceFieldFromTiled(map);
const open = (p: Vec2) => { const c = Math.floor(p.x / T), r = Math.floor(p.y / T); return c >= 0 && r >= 0 && c < grid.cols && r < grid.rows && !grid.blocked[r * grid.cols + c]; };
const tiles = (p: Vec2) => `(${(p.x / T).toFixed(1)}, ${(p.y / T).toFixed(1)})`;
const { outer, inner } = field.lines(), barriers = field.barriers();

// 선: 바깥선 한 줄, 안쪽선 연못마다 하나, 가로막는 선은 단계마다 입구 두 곳. 한 끝은 안쪽선(섬 끝), 다른 끝은 물가
assert.equal(outer.length, 1, "바깥선은 두 연못과 물길을 도는 한 줄");
assert.equal(inner.length, 2, "안쪽선은 연못마다 하나 (물길에는 없음)");
for (const phase of ["down", "up"] as const) {
  assert.equal(barriers[phase].length, 2, `${phase} 가로막는 선은 물길 입구 두 곳`);
  for (const curve of barriers[phase]) { const tip = curve[0]!, shore = curve[curve.length - 1]!;
    assert.ok(Math.abs(field.shoreDistance(tip) - ICE_RACE_BAND) < 2, `${phase} 선 ${tiles(tip)} 이 섬 끝에서 시작하지 않음`);
    assert.ok(field.shoreDistance(shore) < ICE_RACE_OUTER_INSET + 4, `${phase} 선 ${tiles(shore)} 이 물가에 닿지 않음`);
  }
}

// 제어점 (연못 구간)
const handPoints = [...ICE_RACE_NORTH_OUT, ...ICE_RACE_SOUTH_LOOP, ...ICE_RACE_NORTH_BACK].map(([x, y]) => ({ x: x * T, y: y * T }));
const bad = handPoints.filter((p) => !open(p) || !field.inside(p) || field.shoreDistance(p) < MIN_SHORE || field.shoreDistance(p) > ICE_RACE_BAND - MIN_INNER);
assert.deepEqual(bad.map((p) => `${tiles(p)} 물가에서 ${(field.shoreDistance(p) / T).toFixed(1)}칸`), [], "제어점이 코스 띠 가운데쪽이 아님");

// 중심선: 띠 안, 물가·안쪽선에서 여유, 그 단계의 가로막는 선을 넘지 않음
const course = field.course();
let near = Infinity, far = 0;
course.points.forEach((p, i) => {
  const d = field.shoreDistance(p), q = course.points[(i + 1) % course.points.length]!, phase = field.phaseAt(i);
  assert.ok(open(p) && field.inside(p), `중심선 ${tiles(p)} 이 코스 밖`);
  assert.ok(d >= MIN_SHORE && d <= ICE_RACE_BAND - MIN_INNER, `중심선 ${tiles(p)} 이 물가에서 ${(d / T).toFixed(1)}칸`);
  assert.ok(!field.crossesBarrier(p, q, phase), `중심선 ${tiles(p)} 에서 ${phase} 가로막는 선을 넘음`);
  near = Math.min(near, d); far = Math.max(far, d);
});
assert.ok(course.channelDown[0] < course.channelDown[1] && course.channelDown[1] < course.turn && course.turn < course.channelUp[0] && course.channelUp[0] < course.channelUp[1], "구간 순서: 물길 내려감 → 남쪽 연못 아래 → 물길 올라옴");

// 진행 정도: 중심선을 따라 한 바퀴 가면 물길에서 겹치는 길로 건너뛰지 않고 차례로 늘어난다
let idx = 0;
course.points.forEach((p, i) => { idx = field.progress(p, idx); assert.equal(idx, i, `진행 정도가 ${tiles(p)} 에서 ${i} 가 아닌 ${idx}`); });
assert.equal(field.progress(course.points[0]!, idx), course.points.length, "출발선을 다시 지나면 한 바퀴");

const start = course.points[0]!, fromBoard = Math.hypot(start.x - rental.board.x, start.y - rental.board.y) / T;
assert.ok(fromBoard <= START_NEAR, `출발선이 대여소에서 ${fromBoard.toFixed(1)}칸 떨어짐`);
const [a, b] = field.startLine(), startWidth = Math.hypot(b.x - a.x, b.y - a.y);
assert.ok(startWidth > ICE_RACE_BAND * 0.8, `출발선이 짧음 ${(startWidth / T).toFixed(1)}칸`);
const arrows = field.arrows(ARROW_GAP), count = (phase: string) => arrows.filter((r) => r.phase === phase).length, inChannel = arrows.filter((r) => r.channel).length;
assert.ok(arrows.length >= course.length / ARROW_GAP - 2 && count("down") > 0 && count("up") > 0, "방향 화살표가 모자람");

// 단계별로 보이는 선: 내려갈 때 북쪽 연못 서쪽(귀환)은 안 보이고, 올라올 때 북쪽 연못 동쪽(지난 길)은 안 보이고, 물길은 둘 다 보인다
const at = (i: number) => course.points[Math.round(i)]!, idxOf = (along: number) => course.along.findIndex((a) => a >= along);
const shown = (i: number) => field.trackShown(at(i));
assert.deepEqual(shown(idxOf(course.channelDown[0]) / 2), { down: true, up: false }, "북쪽 연못 동쪽");
assert.deepEqual(shown((idxOf(course.channelUp[1]) + course.points.length) / 2), { down: false, up: true }, "북쪽 연못 서쪽");
assert.deepEqual(shown((idxOf(course.channelDown[0]) + idxOf(course.channelDown[1])) / 2), { down: true, up: true }, "물길");
const length = (ls: Vec2[][]) => ls.reduce((s, l) => s + l.slice(1).reduce((t, p, i) => t + Math.hypot(p.x - l[i]!.x, p.y - l[i]!.y), 0), 0) / T;
console.log(JSON.stringify({ lapTiles: +(course.length / T).toFixed(1), turnTiles: +(course.turn / T).toFixed(1), bandTiles: ICE_RACE_BAND / T, centerShoreTiles: [+(near / T).toFixed(1), +(far / T).toFixed(1)], startFromBoardTiles: +fromBoard.toFixed(1), startLineTiles: +(startWidth / T).toFixed(1), outerTiles: +length(outer).toFixed(1), innerTiles: +length(inner).toFixed(1), barrierTiles: { down: barriers.down.map((l) => +length([l]).toFixed(1)), up: barriers.up.map((l) => +length([l]).toFixed(1)) }, arrows: { down: count("down"), up: count("up"), channel: inChannel } }));
console.log("✓ 레이스 코스 점검 통과");
