import { facingFromHeading, returnRentalNear, sledBumpKick, type SledBump, headingFromFacing, rentalInReach, sledStartSpot, sledStep, TICK_SEC, type CollisionGrid, type InputMessage, type NoticeMessage, type SledRental, type Vec2 } from "@park/shared";
import { createLogger } from "../logger";
import type { ParkState, PlayerState } from "../schema/ParkState";

const log = createLogger("sled");
const BACK = { up: "down", down: "up", left: "right", right: "left" } as const;
function stopSled(player: PlayerState, heading: number): void {
  Object.assign(player, { vx: 0, vy: 0, heading, spin: 0, strokeL: 0, strokeR: 0, strokeB: 0 });
}

/**
 * 얼음 썰매 빌리기·내리기 (8-13).
 * 빌리면 서버가 캐릭터를 그 연못 얼음 위 썰매 놓는 자리(다른 썰매와 떨어진 곳)로 옮기고, 탄 동안은 그 연못 격자로만 움직인다 (gridOf).
 * 꼬챙이를 양손에 쥐므로 손이 비어 있어야 한다. 내리기는 빌린 곳이 아니어도 가까운 대여소 어디서나 되고, 그 대여소 카운터 앞 물가에 세운다. 접속이 끊겨 나가면 썰매도 함께 사라진다
 */
export class SledSystem {
  private readonly rentals = new Map<string, SledRental>();

  constructor(
    private readonly state: ParkState,
    rentals: readonly SledRental[],
    private readonly grids: ReadonlyMap<string, CollisionGrid>,
    private readonly notify: (sessionId: string, msg: NoticeMessage) => void,
  ) {
    for (const rental of rentals) this.rentals.set(rental.id, rental);
  }

  isRiding(player: PlayerState): boolean {
    return player.sled !== "";
  }

  /** 이동 판정 격자: 썰매를 타면 그 연못 얼음만 열린 격자 */
  gridOf(player: PlayerState, walking: CollisionGrid): CollisionGrid {
    return (player.sled && this.grids.get(player.sled)) || walking;
  }

  /**
   * 썰매 한 틱 (8-14): 꼬챙이 버튼으로 밀고 돌며, 얼음 마찰로 느려진다.
   * 다른 썰매와 부딪히면 (8-15) 상대 썰매에도 튕기는 빠르기를 더하고 두 사람 모두 쿵 효과. 멈춰 있던 상대는 그 사람 화면이 새 빠르기를 받아 다시 미끄러진다
   */
  ride(player: PlayerState, input: InputMessage, walking: CollisionGrid, tick: number): void {
    const others: PlayerState[] = [];
    this.state.players.forEach((p) => { if (p !== player && p.sled) others.push(p); });
    const bumps: SledBump[] = [];
    const body = sledStep(player, { l: input.l === 1, r: input.r === 1, b: input.b === 1 }, TICK_SEC, this.gridOf(player, walking), others, bumps);
    Object.assign(player, body);
    player.facing = facingFromHeading(body.heading);
    player.moving = false;
    for (const bump of bumps) {
      const other = others[bump.other]!;
      Object.assign(other, sledBumpKick(bump, other));
      const power = Math.min(255, Math.round(bump.closing));
      for (const p of [player, other]) { p.bumpTick = tick; p.bumpPower = power; }
      log.debug(`bump ${player.nickname} → ${other.nickname} ${power}px/s ${bump.selfFaster ? "밀어냄" : "튕겨 나감"}`);
    }
  }

  handle(sessionId: string, message: unknown, busy: (player: PlayerState) => boolean): void {
    const player = this.state.players.get(sessionId);
    const act = typeof message === "object" && message !== null ? (message as Record<string, unknown>).act : undefined;
    if (!player) return;
    if (act === "rent") this.rent(sessionId, player, busy);
    else if (act === "return") this.giveBack(sessionId, player);
  }

  private rent(sessionId: string, player: PlayerState, busy: (player: PlayerState) => boolean): void {
    if (this.isRiding(player) || busy(player)) return;
    const rental = rentalInReach(player, [...this.rentals.values()]);
    if (!rental) return; // 클라이언트도 카운터 앞에서만 보낸다
    if (player.hands.length > 0 || player.snow !== "") { this.notify(sessionId, { code: "SLED_HANDS_BUSY" }); return; }
    const grid = this.grids.get(rental.id);
    if (!grid) return;
    const taken: Vec2[] = [];
    this.state.players.forEach((p, id) => { if (id !== sessionId && p.sled === rental.id) taken.push({ x: p.x, y: p.y }); });
    const spot = sledStartSpot(rental, grid, taken);
    player.sled = rental.id;
    player.x = spot.x;
    player.y = spot.y;
    player.facing = rental.facing;
    player.moving = false;
    stopSled(player, headingFromFacing(rental.facing));
    log.debug(`rent ${sessionId} ${rental.id}`);
  }

  private giveBack(sessionId: string, player: PlayerState): void {
    const grid = this.grids.get(player.sled);
    const rental = grid ? returnRentalNear(player, [...this.rentals.values()], grid) : null;
    if (!rental) return;
    player.sled = "";
    player.x = rental.access.x;
    player.y = rental.access.y;
    player.facing = BACK[rental.front]; // 카운터를 보고 선다
    player.moving = false;
    stopSled(player, 0);
    log.debug(`return ${sessionId} ${rental.id}`);
  }
}
