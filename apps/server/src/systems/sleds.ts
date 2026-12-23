import { checkNicknameFormat, ICE_RACE_COUNTDOWN_SEC, normalizeNickname, ICE_RACE_RENTAL, ICE_RACE_RESULT_SEC, TICK_MS, TICK_RATE, facingFromHeading, iceRaceFrozen, type IceRaceField, returnRentalNear, sledBumpKick, type SledBump, headingFromFacing, rentalInReach, sledStartSpot, sledStep, TICK_SEC, type CollisionGrid, type InputMessage, type NoticeMessage, type SledRental, type Vec2 } from "@park/shared";
import { createLogger } from "../logger";
import { isBannedNickname } from "../nickname/filter";
import type { ParkState, PlayerState } from "../schema/ParkState";

const log = createLogger("sled");
const BACK = { up: "down", down: "up", left: "right", right: "left" } as const;
function stopSled(player: PlayerState, heading: number): void {
  Object.assign(player, { vx: 0, vy: 0, heading, spin: 0, strokeL: 0, strokeR: 0, strokeB: 0 });
}

/** 레이스 중인 사람마다: 레이스 버튼을 누른 대여소(끝나면 그 카운터 앞으로), 진행 정도(IceRaceField.progress) */
interface RaceRun {
  from: string;
  progress: number;
  origin: Pick<PlayerState, "x" | "y" | "sled" | "heading" | "facing">;
}

/**
 * 얼음 썰매 빌리기·내리기 (8-13).
 * 빌리면 서버가 캐릭터를 그 연못 얼음 위 썰매 놓는 자리(다른 썰매와 떨어진 곳)로 옮기고, 탄 동안은 그 연못 격자로만 움직인다 (gridOf).
 * 꼬챙이를 양손에 쥐므로 손이 비어 있어야 한다. 내리기는 빌린 곳이 아니어도 가까운 대여소 어디서나 되고, 그 대여소 카운터 앞 물가에 세운다. 접속이 끊겨 나가면 썰매도 함께 사라진다.
 * 레이스 (8-17~): 대여소 카운터 앞이나 썰매를 탄 상태에서 race 를 보내면 레이스 출발선(북쪽 대여소 앞)에 코스 방향을 보게 놓고
 * race = "ready". 두 연못은 한 썰매장이라 레이스 썰매는 출발선 대여소(ICE_RACE_RENTAL) 것으로 친다.
 * start 를 보내면 3·2·1(countdown) 뒤 running: 이때부터 시간을 재고, 물가 벽에 부딪히거나 썰매가 통째로 안쪽선 너머로 나가거나 그 단계의 가로막는 선을 넘으면 fail,
 * 한 바퀴를 돌아 출발선을 지나면 finish (raceTime), ICE_RACE_RESULT_SEC 뒤 대여소로 돌아간다. 실패하면 retry 로 출발선에 다시 서거나 exit 로 최초 진입 전 위치·썰매로 돌아간다.
 * 레이스 중인 사람은 다른 썰매와 부딪히지 않는다 (화면에는 서로 보인다). 내리면 레이스도 끝난다
 * 완주하면 그 기록을 남겨 두었다가 record(이름) 를 보내면 랭킹에 등록한다 (8-19, 한 번만. 다음 레이스를 시작하면 버린다)
 */
export class SledSystem {
  private readonly rentals = new Map<string, SledRental>();
  private readonly races = new Map<string, RaceRun>();
  /** sessionId → 랭킹에 아직 등록하지 않은 완주 기록 (ms) */
  private readonly finished = new Map<string, number>();

  constructor(
    private readonly state: ParkState,
    rentals: readonly SledRental[],
    private readonly grids: ReadonlyMap<string, CollisionGrid>,
    private readonly iceRace: IceRaceField,
    private readonly notify: (sessionId: string, msg: NoticeMessage) => void,
    /** 랭킹 등록 (이름은 검사한 뒤). 결과 알림(RACE_RECORDED)은 받는 쪽이 보낸다 */
    private readonly record: (sessionId: string, timeMs: number, name: string) => void,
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
   * 다른 썰매와 부딪히면 (8-15) 상대 썰매에도 튕기는 빠르기를 더하고 두 사람 모두 쿵 효과. 멈춰 있던 상대는 그 사람 화면이 새 빠르기를 받아 다시 미끄러진다.
   * 레이스 출발 전·끝난 뒤에는 밀 수 없고, 달리는 중에는 판정한다 (8-18)
   */
  ride(sessionId: string, player: PlayerState, input: InputMessage, walking: CollisionGrid, tick: number): void {
    if (iceRaceFrozen(player.race)) return;
    const others: PlayerState[] = [];
    if (!player.race) this.state.players.forEach((p) => { if (p !== player && p.sled && !p.race) others.push(p); });
    const bumps: SledBump[] = [], wall = { hit: false }, prev = { x: player.x, y: player.y };
    const body = sledStep(player, { l: input.l === 1, r: input.r === 1, b: input.b === 1 }, TICK_SEC, this.gridOf(player, walking), others, bumps, wall);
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
    if (player.race === "running") this.judge(sessionId, player, prev, wall.hit, tick);
  }

  /** 달리는 중 판정: 진행 정도를 늘리고, 한 바퀴면 완주, 물가 벽에 부딪히거나 썰매가 통째로 안쪽선 너머이거나 가로막는 선을 넘으면 실패 */
  private judge(sessionId: string, player: PlayerState, prev: Vec2, hitWall: boolean, tick: number): void {
    const run = this.races.get(sessionId);
    if (!run) return;
    const lap = this.iceRace.course().points.length, phase = this.iceRace.phaseAt(run.progress);
    const why = hitWall ? "물가에 부딪힘" : this.iceRace.sledPastInner(player) ? "안쪽선 너머" : this.iceRace.crossesBarrier(prev, player, phase) ? `${phase} 선을 넘음` : "";
    if (why) { this.end(player, "fail", tick); log.debug(`race fail ${player.nickname}: ${why}`); return; }
    run.progress = this.iceRace.progress(player, run.progress);
    if (run.progress >= lap) {
      player.raceTime = (tick - player.raceTick) * TICK_MS;
      this.end(player, "finish", tick);
      this.finished.set(sessionId, player.raceTime);
      log.debug(`race finish ${player.nickname} ${player.raceTime}ms`);
    }
  }

  private end(player: PlayerState, result: "finish" | "fail", tick: number): void {
    player.race = result;
    player.raceTick = tick;
    stopSled(player, player.heading);
  }

  /** 틱마다: 3·2·1 이 끝나면 출발, 완주를 보여 준 뒤 대여소로. 실패는 선택을 기다린다. */
  tick(tick: number): void {
    this.state.players.forEach((player, sessionId) => {
      if (!player.race) return;
      const since = tick - player.raceTick;
      if (player.race === "countdown" && since >= ICE_RACE_COUNTDOWN_SEC * TICK_RATE) { player.race = "running"; player.raceTick = tick; }
      else if (player.race === "finish" && since >= ICE_RACE_RESULT_SEC * TICK_RATE) {
        const rental = this.rentals.get(this.races.get(sessionId)?.from ?? "") ?? this.rentals.get(ICE_RACE_RENTAL);
        if (rental) this.getOff(player, rental);
        this.races.delete(sessionId);
      }
    });
  }

  /** 나가면 레이스 기록도 지운다 */
  leave(sessionId: string): void {
    this.races.delete(sessionId);
    this.finished.delete(sessionId);
  }

  handle(sessionId: string, message: unknown, busy: (player: PlayerState) => boolean): void {
    const player = this.state.players.get(sessionId);
    const act = typeof message === "object" && message !== null ? (message as Record<string, unknown>).act : undefined;
    if (!player) return;
    if (act === "rent") this.rent(sessionId, player, busy, false);
    else if (act === "race") this.rent(sessionId, player, busy, true);
    else if (act === "start") this.start(sessionId, player);
    else if (act === "retry") this.retry(sessionId, player);
    else if (act === "exit") this.exit(sessionId, player);
    else if (act === "record") this.submit(sessionId, (message as Record<string, unknown>).name);
    else if (act === "return") this.giveBack(sessionId, player);
  }

  /** 방금 완주한 기록을 그 이름으로 랭킹에. 이름이 규칙에 맞지 않으면 기록은 그대로 두고 RACE_NAME_BAD */
  private submit(sessionId: string, raw: unknown): void {
    const time = this.finished.get(sessionId);
    if (time === undefined || typeof raw !== "string") return;
    const name = normalizeNickname(raw.slice(0, 40)), error = checkNicknameFormat(name) ?? (isBannedNickname(name) ? "NICKNAME_BANNED" : null);
    if (error) { this.notify(sessionId, { code: "RACE_NAME_BAD", error }); return; }
    this.finished.delete(sessionId);
    this.record(sessionId, time, name);
  }

  private start(sessionId: string, player: PlayerState): void {
    const run = this.races.get(sessionId);
    if (player.race !== "ready" || !run) return;
    this.finished.delete(sessionId);
    run.progress = 0;
    player.race = "countdown";
    player.raceTick = this.state.tick;
    log.debug(`race start ${sessionId}`);
  }

  private rent(sessionId: string, player: PlayerState, busy: (player: PlayerState) => boolean, race: boolean): void {
    if (player.race || (this.isRiding(player) && !race) || busy(player)) return;
    const counter = player.sled ? this.rentals.get(player.sled) : rentalInReach(player, [...this.rentals.values()]);
    if (!counter) return; // 걷는 중에는 카운터 앞에서만, 탑승 중에는 빌린 대여소를 사용한다
    const rental = race ? this.rentals.get(ICE_RACE_RENTAL) : counter;
    if (!rental) return;
    if (player.hands.length > 0 || player.snow !== "") { this.notify(sessionId, { code: "SLED_HANDS_BUSY" }); return; }
    const grid = this.grids.get(rental.id);
    if (!grid) return;
    // 레이서는 부딪히지 않지만 서로 보이니, 출발선에 서 있는 다른 레이서와 겹치지 않게 출발선을 따라 옆으로
    const taken: Vec2[] = [];
    this.state.players.forEach((p, id) => {
      if (id !== sessionId && p.sled === rental.id && (race ? p.race === "ready" || p.race === "countdown" : !p.race)) taken.push({ x: p.x, y: p.y });
    });
    const spot = race ? this.iceRace.startSpot(taken) : { ...sledStartSpot(rental, grid, taken), heading: headingFromFacing(rental.facing) };
    const origin = { x: player.x, y: player.y, sled: player.sled, heading: player.heading, facing: player.facing };
    player.sled = rental.id;
    player.race = race ? "ready" : "";
    player.raceTick = this.state.tick;
    player.raceTime = 0;
    if (race) this.races.set(sessionId, { from: counter.id, progress: 0, origin });
    player.x = spot.x;
    player.y = spot.y;
    player.facing = facingFromHeading(spot.heading);
    player.moving = false;
    stopSled(player, spot.heading);
    log.debug(`${race ? "race" : "rent"} ${sessionId} ${rental.id}`);
  }

  private retry(sessionId: string, player: PlayerState): void {
    const run = this.races.get(sessionId);
    if (player.race !== "fail" || !run) return;
    const taken: Vec2[] = [];
    this.state.players.forEach((p, id) => {
      if (id !== sessionId && (p.race === "ready" || p.race === "countdown")) taken.push({ x: p.x, y: p.y });
    });
    const spot = this.iceRace.startSpot(taken);
    run.progress = 0;
    Object.assign(player, { x: spot.x, y: spot.y, race: "ready", raceTick: this.state.tick, raceTime: 0, moving: false, facing: facingFromHeading(spot.heading) });
    stopSled(player, spot.heading);
  }

  private exit(sessionId: string, player: PlayerState): void {
    const run = this.races.get(sessionId);
    if (player.race !== "fail" || !run) return;
    Object.assign(player, run.origin, { race: "", raceTick: 0, raceTime: 0, moving: false });
    stopSled(player, run.origin.heading);
    this.races.delete(sessionId);
  }

  private giveBack(sessionId: string, player: PlayerState): void {
    if (player.race === "fail") return;
    const grid = this.grids.get(player.sled);
    const rental = grid ? returnRentalNear(player, [...this.rentals.values()], grid) : null;
    if (!rental) return;
    this.getOff(player, rental);
    this.races.delete(sessionId);
    log.debug(`return ${sessionId} ${rental.id}`);
  }

  /** 썰매에서 내려 그 대여소 카운터 앞에 카운터를 보고 선다 (레이스도 끝) */
  private getOff(player: PlayerState, rental: SledRental): void {
    player.sled = "";
    player.race = "";
    player.x = rental.access.x;
    player.y = rental.access.y;
    player.facing = BACK[rental.front]; // 카운터를 보고 선다
    player.moving = false;
    stopSled(player, 0);
  }
}
