import type { Vec2 } from "@park/shared";
import type { ParkState } from "../schema/ParkState";

/**
 * 겹치지 않기 (A-5c): 고양이·강아지가 같이 보는 "가려는 자리". 한 사람 곁에 여럿이 모여도 서로 다른 자리를 고른다.
 * 자리를 고를 때 다른 동물이 지금 있거나 가려는 곳에서 ANIMAL_GAP 안이면 건너뛴다.
 */
export const ANIMAL_GAP = 30;
const claims = new WeakMap<ParkState, Map<string, Vec2>>();
const of = (state: ParkState) => { let m = claims.get(state); if (!m) claims.set(state, (m = new Map())); return m; };

/** 이 동물이 가려는 자리 (없으면 지움) */
export function claimSpot(state: ParkState, id: string, q: Vec2 | undefined): void {
  if (q) of(state).set(id, { x: q.x, y: q.y }); else of(state).delete(id);
}

/** q 가 다른 동물(지금 있는 곳, withClaims 면 가려는 곳도)과 gap 안이면 true. partner(같이 노는·곁에 눕는 상대)는 빼고 */
export function crowded(state: ParkState, selfId: string, q: Vec2, gap = ANIMAL_GAP, withClaims = true, partner?: object): boolean {
  let partnerId = "";
  // 벤치 위에 올라앉은 고양이는 높이가 달라 겹쳐 보이지 않는다
  for (const [id, a] of state.animals) {
    if (a === partner) { partnerId = id; continue; }
    if (id !== selfId && !a.seat && Math.hypot(a.x - q.x, a.y - q.y) < gap) return true;
  }
  if (withClaims) for (const [id, c] of of(state)) if (id !== selfId && id !== partnerId && Math.hypot(c.x - q.x, c.y - q.y) < gap) return true;
  return false;
}

/** 걸어가는 바로 앞(dir 쪽 ahead px 안)에 다른 동물이 있으면 true: 뒤에서 들이받아 겹치지 않게 잠깐 늦춘다 */
export function blockedAhead(state: ParkState, selfId: string, dir: { x: number; y: number }, ahead = 24): boolean {
  const me = state.animals.get(selfId), len = Math.hypot(dir.x, dir.y);
  if (!me || len === 0) return false;
  for (const [id, a] of state.animals) {
    if (id === selfId || a.seat) continue;
    const dx = a.x - me.x, dy = a.y - me.y, d = Math.hypot(dx, dy);
    if (d < ahead && (dx * dir.x + dy * dir.y) / len > d * 0.5) return true;
  }
  return false;
}

/** 지금 자리에 다른 동물이 겹쳐 있어서 비켜야 하는지: 둘 다 비키지 않도록 id 가 뒤인 쪽만 */
export function shouldStepAside(state: ParkState, selfId: string, gap = ANIMAL_GAP - 2): boolean {
  const me = state.animals.get(selfId);
  if (!me || me.seat) return false;
  for (const [id, a] of state.animals) if (id !== selfId && id < selfId && !a.seat && Math.hypot(a.x - me.x, a.y - me.y) < gap) return true;
  return false;
}
