import {
  SNOWMAN_KEEP_SEC,
  SNOWMAN_KINDS,
  SNOWMAN_MAX,
  SNOW_BIG_KEEP_SEC,
  SNOW_BIG_MAX,
  SNOW_DUCK_FRONT_PX,
  SNOW_DUCK_GAP_PX,
  SNOW_DUCK_KEEP_SEC,
  SNOW_DUCK_MAX,
  SNOW_DUCK_STAMP_SEC,
  SNOW_GRAB_PX,
  SNOW_HIT_RADIUS_PX,
  SNOW_KNOCKDOWN_R,
  SNOW_ROLL_DETACH_PX,
  SNOW_ROLL_GAP,
  SNOW_ROLL_START_R,
  SNOW_ROLL_STEP_PX,
  SNOW_SCOOP_SEC,
  SNOW_SPLAT_KEEP_SEC,
  SNOW_THROW_MIN_PX,
  SNOW_TONGS_COUNT,
  SNOW_TONGS_DROP_PX,
  SNOW_TONGS_PICK_PX,
  SNOW_TONGS_SPACING_PX,
  SNOW_THROW_RANGE_PX,
  SNOW_THROW_START_PX,
  SNOW_THROW_WINDUP_SEC,
  TICK_RATE,
  facingDirection,
  facingFromDirection,
  isDizzy,
  canRollTo,
  canStackOn,
  grownRadius,
  holdsTongs,
  isInSnowPlay,
  planSnowFlight,
  rollTarget,
  snowballBlockAt,
  snowballTouches,
  snowmanHeight,
  snowballDist,
  snowballReachesBody,
  snowballSec,
  throwRange,
  walkSpeed,
  type CollisionGrid,
  type Facing,
  type NoticeMessage,
  type SnowPlayZone,
  type SnowTerrain,
  type Vec2,
} from "@park/shared";
import { createLogger } from "../logger";
import { BigBallState, DuckState, SnowballState, SnowmanState, TongsState, type ParkState, type PlayerState } from "../schema/ParkState";

const log = createLogger("snow");

const SCOOP_TICKS = Math.round(SNOW_SCOOP_SEC * TICK_RATE);
const WINDUP_TICKS = Math.round(SNOW_THROW_WINDUP_SEC * TICK_RATE);
const SPLAT_KEEP_TICKS = Math.round(SNOW_SPLAT_KEEP_SEC * TICK_RATE);
const BIG_KEEP_TICKS = Math.round(SNOW_BIG_KEEP_SEC * TICK_RATE);
const SNOWMAN_KEEP_TICKS = Math.round(SNOWMAN_KEEP_SEC * TICK_RATE);
const STAMP_TICKS = Math.round(SNOW_DUCK_STAMP_SEC * TICK_RATE);
const DUCK_KEEP_TICKS = Math.round(SNOW_DUCK_KEEP_SEC * TICK_RATE);
/**
 * 뭉치기를 시작한 자리에서 이만큼(px) 넘게 움직이면 그만둔다.
 * 걷다가 멈추고 바로 누르면 아직 처리하지 않은 이동 입력이 몇 틱 남아 있어서 moving 만 보면 곧바로 취소된다
 */
const SCOOP_MOVE_PX = 8;
/** 날아가는 길을 이 간격(px)으로 나눠 장애물을 확인한다 (한 틱에 16px 날아가므로 나무 한 칸을 건너뛰지 않게) */
const PATH_STEP_PX = 4;

/**
 * 설원 놀이마당 눈 놀이 (Phase 8).
 * 8-1 눈 뭉치기: 놀이마당 안에서 손이 비어 있으면 쭈그려 앉아 SNOW_SCOOP_SEC 동안 뭉쳐 눈덩이를 든다.
 * 뭉치는 중에 걷거나 앉으면 그만두고, 눈덩이를 든 채 놀이마당을 벗어나면 녹는다.
 * 8-2 던지기: 조준한 방향·거리로 (조준이 없으면 보는 방향으로 끝까지) 던진다. 팔을 젖히는 시간 뒤에 손을 떠나 날아가고, 막힌 칸(나무·바위…)에 부딪히거나
 * SNOW_THROW_RANGE_PX 를 가면 떨어진다. 화면은 같은 식(snowflight.ts)으로 그리므로 위치는 보내지 않는다.
 * 8-10 중력 눈덩이: 던질 때 손 높이·떨어질 자리 땅 높이로 궤적(planSnowFlight)을 정해 보낸다. 날아가는 동안 눈덩이 높이로 판정한다:
 * 울타리·바위처럼 낮은 것은 넘어가고, 언덕 비탈에 닿으면 거기서 퍼지고, 사람은 몸 키(SNOW_BODY_M) 안을 지날 때만 맞는다.
 * 8-11 맞은 자리: 눈사람·놓아둔 큰 눈덩이에도 맞고, 무엇에 맞았는지(obj)를 보내 화면이 맞은 것에 따라 크게 터뜨린다.
 * 8-3 맞히기: 날아가는 길에 놀이마당 안의 다른 사람(서 있는)이 있으면 맞고, SNOW_DIZZY_SEC 동안 헤롱헤롱하며 움직이지도
 * 눈 놀이를 하지도 못한다. 이미 헤롱헤롱 중인 사람은 눈덩이만 맞고 시간이 늘지 않는다.
 * 안고 있던 큰 눈덩이도 던질 수 있다: 클수록 가까이(throwRange) 가고, 크기만큼 맞는 범위가 넓다. SNOW_KNOCKDOWN_R 이상에 맞으면
 * 넘어져서 SNOW_KNOCKDOWN_SEC 동안 헤롱헤롱한다 (헤롱헤롱 중이어도 넘어지는 것은 새로 시작).
 * 8-4 굴리기: 들고 있던 눈덩이를 발 앞에 내려놓고 (빈손이면 가까이 놓인 큰 눈덩이를 잡고) 밀며 걸으면 굴린 거리만큼 커진다.
 * 눈덩이는 보는 방향 앞(rollTarget)을 한 틱에 SNOW_ROLL_STEP_PX 까지 따라간다. 다음 자리가 놀이마당 밖·막힌 칸(나무·바위…)이면
 * 그 자리에서 바로 놓는다 (SNOW_ROLL_BLOCKED). 걸린 채 따라오거나 나중에 빠지는 일 없이 한 가지로. 다시 잡으면 이어서 굴릴 수 있다.
 * 앉거나 맞거나 (순간이동 등으로) 너무 멀어져도 놓는다.
 * 들기: 빈손으로 놓아둔 큰 눈덩이를 안아 들고 다닌다 (공중이라 나무 위도 지나간다). 내려놓을 때 발 앞이 막힌 칸이면 거절하고,
 * 놀이마당 밖으로는 못 가져가서 경계를 넘으면 마지막으로 내려놓을 수 있었던 자리에 놓는다. 앉거나 맞아도 그 자리에 떨어뜨린다.
 * 8-5 눈사람: 내려놓을 때 발 앞에 놓아둔 큰 눈덩이가 닿으면 그 위에 올려 눈사람을 세운다 (종류는 무작위, 위가 더 크면 거꾸로).
 * 두 눈덩이는 없어지고 눈사람 하나가 된다. 채널마다 SNOWMAN_MAX 개, SNOWMAN_KEEP_SEC 뒤 녹는다.
 * 8-6 눈오리 집게: 채널이 열릴 때 놀이마당 곳곳에 SNOW_TONGS_COUNT 개를 뿌린다. 빈손으로 주워 들고 다니다 발 앞에 내려놓는다.
 * 든 동안은 다른 눈 놀이를 못 한다. 놀이마당 밖으로는 못 가져가서 경계를 넘으면 마지막 안쪽 자리에, 맞거나 나가면 그 자리에 떨어진다.
 * 8-7 눈오리: 집게를 든 사람이 쭈그려 앉아 SNOW_DUCK_STAMP_SEC 동안 눌러 발 앞에 눈오리를 찍는다 (걸으면 취소, 끝나면 다시 집게를 든 상태).
 * 발 앞이 막혔거나 다른 눈오리와 너무 붙으면 SNOW_DUCK_BLOCKED. 채널마다 SNOW_DUCK_MAX 마리, SNOW_DUCK_KEEP_SEC 뒤 녹는다. 놓아둔 것은 SNOW_BIG_KEEP_SEC 동안 안 건드리면 녹는다
 */
export class SnowSystem {
  /** sessionId → 뭉치기 시작한 자리 */
  private readonly scoopAt = new Map<string, Vec2>();
  private nextId = 1;
  private nextBigId = 1;
  private nextSnowmanId = 1;
  private nextDuckId = 1;
  /** sessionId → 안고 다니는 눈덩이를 마지막으로 내려놓을 수 있었던 자리 */
  private readonly carryGood = new Map<string, Vec2>();

  constructor(
    private readonly state: ParkState,
    private readonly zone: SnowPlayZone | null,
    private readonly grid: CollisionGrid,
    private readonly terrain: SnowTerrain,
    private readonly notify: (sessionId: string, msg: NoticeMessage) => void,
  ) {
    this.scatterTongs();
  }

  /** 놀이마당 안 갈 수 있는 칸 가운데 서로 SNOW_TONGS_SPACING_PX 이상 떨어진 자리에 집게를 뿌린다 */
  private scatterTongs(): void {
    const zone = this.zone;
    if (!zone) return;
    const placed: Vec2[] = [];
    for (let attempt = 0; attempt < 2000 && placed.length < SNOW_TONGS_COUNT; attempt++) {
      const a = Math.random() * Math.PI * 2, k = Math.sqrt(Math.random()) * 0.9;
      const t = this.grid.tileSize, p = { x: zone.cx + Math.cos(a) * zone.rx * k, y: zone.cy + Math.sin(a) * zone.ry * k };
      const at = { x: (Math.floor(p.x / t) + 0.5) * t, y: (Math.floor(p.y / t) + 0.5) * t };
      const spacing = attempt < 1000 ? SNOW_TONGS_SPACING_PX : SNOW_TONGS_SPACING_PX / 2; // 자리가 모자라면 조금 가까이
      if (!canRollTo(zone, this.grid, at) || placed.some((q) => Math.hypot(q.x - at.x, q.y - at.y) < spacing)) continue;
      placed.push(at);
    }
    placed.forEach((at, i) => {
      const tongs = new TongsState();
      Object.assign(tongs, { x: at.x, y: at.y, holder: "" });
      this.state.tongs.set(`tongs${i + 1}`, tongs);
    });
    log.info(`tongs scattered: ${placed.length}`);
  }

  /** 클라이언트 메시지 (SnowMessage) */
  handle(sessionId: string, message: unknown): void {
    const player = this.state.players.get(sessionId);
    const act = parseAct(message);
    if (!player) return;
    if (act === "scoop") this.scoop(sessionId, player);
    else if (act === "throw") this.throw(sessionId, player, parseAim(message));
    else if (act === "roll") this.roll(sessionId, player);
    else if (act === "release" && player.snow === "roll") this.release(sessionId, player);
    else if (act === "lift") this.lift(sessionId, player);
    else if (act === "put" && player.snow === "carry") this.put(sessionId, player);
    else if (act === "pick") this.pickTongs(sessionId, player);
    else if (act === "drop" && player.snow === "tongs") this.dropTongs(sessionId, player, true);
    else if (act === "duck" && player.snow === "tongs") this.startStamp(sessionId, player);
  }

  /** 걷는 빠르기 (ParkRoom). 큰 눈덩이를 안거나 굴리면 느리다 */
  walkSpeedOf(sessionId: string, player: PlayerState): number {
    const r = player.snow === "carry" || player.snow === "roll" ? (this.ballOf(sessionId)?.r ?? 0) : 0;
    return walkSpeed(player.snow, r);
  }

  /** 헤롱헤롱 중이면 이동 입력을 버린다 (ParkRoom) */
  isDizzy(player: PlayerState): boolean {
    return isDizzy(player.dizzyTick, this.state.tick, player.knockdown);
  }

  private scoop(sessionId: string, player: PlayerState): void {
    if (this.isDizzy(player)) return;
    if (player.snow !== "" || player.seatId !== "" || !isInSnowPlay(this.zone, player)) return; // 클라이언트도 놀이마당에서 빈손일 때만 보낸다
    if (player.hands.length > 0 || player.orderTruck !== "") {
      this.notify(sessionId, { code: "SNOW_HANDS_BUSY" });
      return;
    }
    this.set(player, "scoop");
    this.scoopAt.set(sessionId, { x: player.x, y: player.y });
    log.debug(`scoop ${sessionId}`);
  }

  private throw(sessionId: string, player: PlayerState, aim: { dir: Vec2; dist: number } | null): void {
    if ((player.snow !== "ball" && player.snow !== "carry") || player.seatId !== "" || this.isDizzy(player)) return;
    // 안고 있던 큰 눈덩이: 놓아둔 목록에서 빼고 그 크기로 던진다
    let r = 0;
    if (player.snow === "carry") {
      const big = this.ballOf(sessionId);
      this.release(sessionId, player);
      if (!big) return;
      r = big.r;
      this.state.bigballs.forEach((b, id) => { if (b === big) this.state.bigballs.delete(id); });
    }
    const dir = aim?.dir ?? facingDirection(player.facing as Facing);
    if (aim) player.facing = facingFromDirection(dir);
    const ball = new SnowballState(), max = throwRange(r);
    const start = { x: player.x + dir.x * (SNOW_THROW_START_PX + r), y: player.y + dir.y * (SNOW_THROW_START_PX + r) };
    Object.assign(ball, planSnowFlight(this.terrain, start, dir, Math.min(aim?.dist ?? max, max), r));
    ball.owner = sessionId;
    ball.launchTick = this.state.tick + WINDUP_TICKS;
    this.state.snowballs.set(String(this.nextId++), ball);
    this.set(player, "");
    log.debug(`throw ${sessionId} ${player.facing}`);
  }

  /** 굴리기 시작: 들고 있던 눈덩이를 발 앞에 내려놓거나, 빈손이면 가까이 놓인 큰 눈덩이를 잡는다 */
  private roll(sessionId: string, player: PlayerState): void {
    if (player.seatId !== "" || this.isDizzy(player) || !isInSnowPlay(this.zone, player)) return;
    if (player.snow === "ball") {
      const at = rollTarget(player, player.facing as Facing, SNOW_ROLL_START_R);
      if (!canRollTo(this.zone, this.grid, at)) return; // 바로 앞이 나무·놀이마당 끝이면 내려놓지 않는다 (클라이언트는 그대로 들고 있음)
      this.makeRoom();
      const ball = new BigBallState();
      Object.assign(ball, { x: at.x, y: at.y, r: SNOW_ROLL_START_R, roller: sessionId, tick: this.state.tick });
      this.state.bigballs.set(String(this.nextBigId++), ball);
    } else if (player.snow === "" && player.hands.length === 0 && player.orderTruck === "") {
      const ball = this.grabbable(player);
      if (!ball) return;
      ball.roller = sessionId;
      ball.tick = this.state.tick;
    } else return;
    this.set(player, "roll");
    log.debug(`roll ${sessionId}`);
  }

  /** 빈손으로 가까이 놓인 큰 눈덩이를 안아 든다 */
  private lift(sessionId: string, player: PlayerState): void {
    if (player.snow !== "" || player.hands.length > 0 || player.orderTruck !== "") return;
    if (player.seatId !== "" || this.isDizzy(player) || !isInSnowPlay(this.zone, player)) return;
    const ball = this.grabbable(player);
    if (!ball) return;
    ball.roller = sessionId;
    ball.carried = true;
    ball.tick = this.state.tick;
    this.carryGood.set(sessionId, { x: ball.x, y: ball.y });
    this.set(player, "carry");
    log.debug(`lift ${sessionId}`);
  }

  /** 빈손으로 가까이 놓인 집게를 줍는다 */
  private pickTongs(sessionId: string, player: PlayerState): void {
    if (player.snow !== "" || player.hands.length > 0 || player.orderTruck !== "") return;
    if (player.seatId !== "" || this.isDizzy(player) || !isInSnowPlay(this.zone, player)) return;
    let best: TongsState | null = null, bestD = SNOW_TONGS_PICK_PX;
    this.state.tongs.forEach((t) => {
      const d = Math.hypot(t.x - player.x, t.y - player.y);
      if (t.holder === "" && d <= bestD) { best = t; bestD = d; }
    });
    if (!best) return;
    (best as TongsState).holder = sessionId;
    this.set(player, "tongs");
    log.debug(`pick tongs ${sessionId}`);
  }

  /** 눈오리가 생길 발 앞 자리. 막혔거나 다른 눈오리와 너무 붙었으면 null */
  private duckSpot(player: PlayerState): Vec2 | null {
    const dir = facingDirection(player.facing as Facing), at = { x: player.x + dir.x * SNOW_DUCK_FRONT_PX, y: player.y + dir.y * SNOW_DUCK_FRONT_PX };
    if (!canRollTo(this.zone, this.grid, at)) return null;
    for (const d of this.state.ducks.values()) if (Math.hypot(d.x - at.x, d.y - at.y) < SNOW_DUCK_GAP_PX) return null;
    return at;
  }

  /** 눈오리 찍기 시작: 쭈그려 앉아 집게로 누른다 */
  private startStamp(sessionId: string, player: PlayerState): void {
    if (player.seatId !== "" || this.isDizzy(player)) return;
    if (!this.duckSpot(player)) {
      this.notify(sessionId, { code: "SNOW_DUCK_BLOCKED" });
      return;
    }
    this.set(player, "stamp");
    this.scoopAt.set(sessionId, { x: player.x, y: player.y });
  }

  /** 다 눌렀으면 발 앞에 눈오리. 그새 자리가 막혔으면 안내만 */
  private finishStamp(sessionId: string, player: PlayerState): void {
    this.set(player, "tongs");
    const at = this.duckSpot(player);
    if (!at) {
      this.notify(sessionId, { code: "SNOW_DUCK_BLOCKED" });
      return;
    }
    if (this.state.ducks.size >= SNOW_DUCK_MAX) {
      let oldest: string | null = null, oldestTick = Infinity;
      this.state.ducks.forEach((d, id) => { if (d.tick < oldestTick) { oldest = id; oldestTick = d.tick; } });
      if (oldest !== null) this.state.ducks.delete(oldest);
    }
    const dir = facingDirection(player.facing as Facing), duck = new DuckState();
    Object.assign(duck, { x: at.x, y: at.y, yaw: Math.atan2(dir.x, dir.y), tick: this.state.tick });
    this.state.ducks.set(String(this.nextDuckId++), duck);
    log.debug(`duck ${sessionId}`);
  }

  /** 들고 있던 집게를 놓는다. front = 발 앞 (갈 수 있는 칸이면), 아니면 지금 자리 (마지막으로 놀이마당 안에 있던 자리) */
  private dropTongs(sessionId: string, player: PlayerState | undefined, front: boolean): void {
    this.state.tongs.forEach((t) => {
      if (t.holder !== sessionId) return;
      if (front && player) {
        const dir = facingDirection(player.facing as Facing), at = { x: player.x + dir.x * SNOW_TONGS_DROP_PX, y: player.y + dir.y * SNOW_TONGS_DROP_PX };
        if (canRollTo(this.zone, this.grid, at)) Object.assign(t, at);
      }
      t.holder = "";
    });
    if (player && holdsTongs(player.snow)) this.set(player, "");
  }

  /** 안고 있던 눈덩이를 발 앞에 내려놓는다. 발 앞에 놓아둔 큰 눈덩이가 닿으면 그 위에 올려 눈사람. 발 앞이 막혔으면 SNOW_PUT_BLOCKED */
  private put(sessionId: string, player: PlayerState): void {
    const ball = this.ballOf(sessionId);
    if (!ball) return this.release(sessionId, player);
    const at = rollTarget(player, player.facing as Facing, ball.r);
    const base = this.stackBase(at, ball);
    if (base) return this.buildSnowman(sessionId, player, base, ball);
    if (!canRollTo(this.zone, this.grid, at)) {
      this.notify(sessionId, { code: "SNOW_PUT_BLOCKED" });
      return;
    }
    ball.x = at.x;
    ball.y = at.y;
    this.release(sessionId, player);
  }

  /** 안고 다니는 눈덩이 한 틱: 사람 앞 공중을 따라간다. 놀이마당을 벗어나거나 앉거나 맞으면 마지막으로 괜찮았던 자리에 놓는다 */
  private carryTick(sessionId: string, player: PlayerState, ball: BigBallState): void {
    const want = rollTarget(player, player.facing as Facing, ball.r), good = this.carryGood.get(sessionId);
    const edge = !isInSnowPlay(this.zone, want);
    if (player.seatId !== "" || this.isDizzy(player) || edge) {
      if (good) Object.assign(ball, good);
      this.release(sessionId, player);
      if (edge) this.notify(sessionId, { code: "SNOW_CARRY_EDGE" });
      return;
    }
    ball.x = want.x;
    ball.y = want.y;
    ball.tick = this.state.tick;
    if (canRollTo(this.zone, this.grid, want)) this.carryGood.set(sessionId, want);
  }

  /** 안고 있는 눈덩이를 올릴 수 있는 가장 가까운 놓아둔 큰 눈덩이 */
  private stackBase(at: Vec2, carried: BigBallState): [string, BigBallState] | null {
    let best: [string, BigBallState] | null = null, bestD = Infinity;
    this.state.bigballs.forEach((b, id) => {
      const d = Math.hypot(b.x - at.x, b.y - at.y);
      if (b !== carried && b.roller === "" && canStackOn(at, carried.r, b) && d < bestD) { best = [id, b]; bestD = d; }
    });
    return best;
  }

  /** 두 눈덩이를 눈사람 하나로. 만든 사람 쪽을 본다 */
  private buildSnowman(sessionId: string, player: PlayerState, [baseId, base]: [string, BigBallState], carried: BigBallState): void {
    if (this.state.snowmen.size >= SNOWMAN_MAX) {
      let oldest: string | null = null, oldestTick = Infinity;
      this.state.snowmen.forEach((s, id) => { if (s.tick < oldestTick) { oldest = id; oldestTick = s.tick; } });
      if (oldest !== null) this.state.snowmen.delete(oldest);
    }
    const man = new SnowmanState();
    Object.assign(man, {
      x: base.x, y: base.y, bottom: base.r, top: carried.r, upside: carried.r > base.r, tick: this.state.tick,
      kind: SNOWMAN_KINDS[Math.floor(Math.random() * SNOWMAN_KINDS.length)],
      yaw: Math.atan2(player.x - base.x, player.y - base.y),
    });
    this.state.snowmen.set(String(this.nextSnowmanId++), man);
    this.state.bigballs.delete(baseId);
    this.state.bigballs.forEach((b, id) => { if (b === carried) this.state.bigballs.delete(id); });
    this.carryGood.delete(sessionId);
    this.set(player, "");
    log.debug(`snowman ${sessionId} ${man.kind}${man.upside ? " (upside)" : ""} ${Math.round(base.r)}+${Math.round(carried.r)}`);
  }

  private ballOf(sessionId: string): BigBallState | null {
    let found: BigBallState | null = null;
    this.state.bigballs.forEach((b) => { if (b.roller === sessionId) found = b; });
    return found;
  }

  /** 빈손으로 잡을 수 있는 가장 가까운 놓아둔 큰 눈덩이 */
  grabbable(player: Vec2): BigBallState | null {
    let best: BigBallState | null = null, bestD = Infinity;
    this.state.bigballs.forEach((b) => {
      const d = Math.hypot(b.x - player.x, b.y - player.y) - b.r;
      if (b.roller === "" && d <= SNOW_GRAB_PX && d < bestD) { best = b; bestD = d; }
    });
    return best;
  }

  private release(sessionId: string, player: PlayerState | undefined): void {
    this.state.bigballs.forEach((b) => {
      if (b.roller !== sessionId) return;
      b.roller = "";
      b.carried = false;
      b.tick = this.state.tick;
    });
    this.carryGood.delete(sessionId);
    if (player?.snow === "roll" || player?.snow === "carry") this.set(player, "");
  }

  /** 큰 눈덩이가 SNOW_BIG_MAX 개면 가장 오래 안 건드린 놓아둔 것을 녹인다 */
  private makeRoom(): void {
    if (this.state.bigballs.size < SNOW_BIG_MAX) return;
    let oldest: string | null = null, oldestTick = Infinity;
    this.state.bigballs.forEach((b, id) => {
      if (b.roller === "" && b.tick < oldestTick) { oldest = id; oldestTick = b.tick; }
    });
    if (oldest !== null) this.state.bigballs.delete(oldest);
  }

  /** 굴리는 눈덩이 한 틱: 사람 앞을 따라가고 (막히면 그대로), 움직인 만큼 커진다. 너무 멀어지면 놓는다 */
  private rollTick(sessionId: string, player: PlayerState, ball: BigBallState): void {
    if (player.seatId !== "" || this.isDizzy(player)) return this.release(sessionId, player);
    const want = rollTarget(player, player.facing as Facing, ball.r), dx = want.x - ball.x, dy = want.y - ball.y, l = Math.hypot(dx, dy);
    if (l > 0.01) {
      const step = Math.min(l, SNOW_ROLL_STEP_PX), next = { x: ball.x + (dx / l) * step, y: ball.y + (dy / l) * step };
      if (!canRollTo(this.zone, this.grid, next)) {
        this.release(sessionId, player);
        this.notify(sessionId, { code: "SNOW_ROLL_BLOCKED" });
        return;
      }
      ball.x = next.x;
      ball.y = next.y;
      ball.r = grownRadius(ball.r, step);
      ball.tick = this.state.tick;
    }
    if (Math.hypot(player.x - ball.x, player.y - ball.y) - ball.r > SNOW_ROLL_GAP + SNOW_ROLL_DETACH_PX) this.release(sessionId, player);
  }

  tick(tick: number): void {
    this.state.players.forEach((player, sessionId) => {
      if (player.snow === "scoop") {
        const at = this.scoopAt.get(sessionId);
        if (!at || player.seatId !== "" || Math.hypot(player.x - at.x, player.y - at.y) > SCOOP_MOVE_PX) this.set(player, "");
        else if (tick - player.snowTick >= SCOOP_TICKS) this.set(player, "ball");
      } else if (player.snow === "stamp") {
        const at = this.scoopAt.get(sessionId);
        if (!at || player.seatId !== "" || Math.hypot(player.x - at.x, player.y - at.y) > SCOOP_MOVE_PX) this.set(player, "tongs");
        else if (tick - player.snowTick >= STAMP_TICKS) this.finishStamp(sessionId, player);
      } else if (player.snow === "ball" && !isInSnowPlay(this.zone, player)) {
        this.set(player, "");
        this.notify(sessionId, { code: "SNOW_MELTED" });
      }
    });
    const gone: string[] = [];
    this.state.snowballs.forEach((ball, id) => {
      if (ball.endTick > 0) {
        if (tick - ball.endTick >= SPLAT_KEEP_TICKS) gone.push(id);
        return;
      }
      if (tick <= ball.launchTick) return;
      const from = snowballDist(ball, snowballSec(ball.launchTick, tick - 1)), to = snowballDist(ball, snowballSec(ball.launchTick, tick));
      for (let d = from; d <= to; d = d < to ? Math.min(to, d + PATH_STEP_PX) : to + 1) {
        const hit = this.playerAt(ball, d);
        const obj = hit ? "" : this.objectAt(ball, d) || snowballBlockAt(this.terrain, ball, d) || (d >= ball.range ? "ground" : "");
        if (hit || obj) {
          ball.dist = d;
          ball.endTick = tick;
          ball.obj = obj;
          if (hit) this.hit(ball, hit, tick);
          break;
        }
      }
    });
    for (const id of gone) this.state.snowballs.delete(id);

    const melted: string[] = [], rolling = new Set<string>();
    this.state.bigballs.forEach((ball, id) => {
      if (ball.roller !== "") rolling.add(ball.roller);
      if (ball.roller === "") {
        if (tick - ball.tick >= BIG_KEEP_TICKS) melted.push(id);
        return;
      }
      const player = this.state.players.get(ball.roller);
      if (!player || player.snow !== (ball.carried ? "carry" : "roll")) Object.assign(ball, { roller: "", carried: false });
      else if (ball.carried) this.carryTick(ball.roller, player, ball);
      else this.rollTick(ball.roller, player, ball);
    });
    for (const id of melted) this.state.bigballs.delete(id);
    // 집게: 든 사람 발밑을 따라간다 (놀이마당 안 갈 수 있는 칸만). 놀이마당을 벗어나면 마지막 자리에 떨어뜨린다
    this.state.tongs.forEach((t) => {
      if (t.holder === "") return;
      const player = this.state.players.get(t.holder);
      if (!player || !holdsTongs(player.snow)) { t.holder = ""; return; }
      if (player.seatId !== "") return this.dropTongs(t.holder, player, false); // 앉으면 그 자리에 내려놓는다
      if (!isInSnowPlay(this.zone, player)) {
        const holder = t.holder;
        this.dropTongs(holder, player, false);
        this.notify(holder, { code: "SNOW_TONGS_EDGE" });
        return;
      }
      if (canRollTo(this.zone, this.grid, player)) { t.x = player.x; t.y = player.y; }
    });
    const oldDucks: string[] = [];
    this.state.ducks.forEach((d, id) => { if (tick - d.tick >= DUCK_KEEP_TICKS) oldDucks.push(id); });
    for (const id of oldDucks) this.state.ducks.delete(id);
    const old: string[] = [];
    this.state.snowmen.forEach((s, id) => { if (tick - s.tick >= SNOWMAN_KEEP_TICKS) old.push(id); });
    for (const id of old) this.state.snowmen.delete(id);
    // 굴리던 눈덩이가 없어졌으면 (그럴 일은 없지만) 굴리기 상태도 끝낸다
    this.state.players.forEach((player, sessionId) => {
      if ((player.snow === "roll" || player.snow === "carry") && !rolling.has(sessionId)) this.set(player, "");
      if (holdsTongs(player.snow) && ![...this.state.tongs.values()].some((t) => t.holder === sessionId)) this.set(player, "");
    });
  }

  onLeave(sessionId: string): void {
    this.scoopAt.delete(sessionId);
    this.release(sessionId, undefined);
    this.dropTongs(sessionId, undefined, false);
  }

  /** 그 거리에서 눈덩이에 닿는 사람 (던진 사람, 앉은 사람, 놀이마당 밖의 사람, 눈덩이가 머리 위로 지나가는 사람은 빼고). 가장 가까운 한 명 */
  private playerAt(ball: SnowballState, d: number): [string, PlayerState] | null {
    const x = ball.x + ball.dx * d, y = ball.y + ball.dy * d;
    let best: [string, PlayerState] | null = null, bestD = SNOW_HIT_RADIUS_PX + ball.r;
    this.state.players.forEach((p, id) => {
      if (id === ball.owner || p.seatId !== "" || !isInSnowPlay(this.zone, p) || !snowballReachesBody(this.terrain, ball, d, p)) return;
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist <= bestD) { bestD = dist; best = [id, p]; }
    });
    return best;
  }

  /** 그 거리에서 눈덩이에 닿는 놓인 사물 (8-11): 눈사람 · 놓아둔 큰 눈덩이. 없으면 "" */
  private objectAt(ball: SnowballState, d: number): "" | "snowman" | "ball" {
    let obj: "" | "snowman" | "ball" = "";
    this.state.snowmen.forEach((s) => {
      if (!obj && snowballTouches(this.terrain, ball, d, { x: s.x, y: s.y, radius: s.bottom, height: snowmanHeight(s.bottom, s.top) })) obj = "snowman";
    });
    this.state.bigballs.forEach((b) => {
      if (!obj && b.roller === "" && snowballTouches(this.terrain, ball, d, { x: b.x, y: b.y, radius: b.r, height: (2 * b.r) / this.grid.tileSize })) obj = "ball";
    });
    return obj;
  }

  private hit(ball: SnowballState, [sessionId, player]: [string, PlayerState], tick: number): void {
    ball.hit = sessionId;
    const knockdown = ball.r >= SNOW_KNOCKDOWN_R;
    if (this.isDizzy(player) && (!knockdown || player.knockdown)) return;
    player.dizzyTick = tick;
    player.knockdown = knockdown;
    player.moving = false;
    if (player.snow === "scoop") this.set(player, "");
    if (player.snow === "roll") this.release(sessionId, player);
    if (holdsTongs(player.snow)) this.dropTongs(sessionId, player, false);
    if (player.snow === "carry") {
      const ball = this.ballOf(sessionId), good = this.carryGood.get(sessionId);
      if (ball && good) Object.assign(ball, good);
      this.release(sessionId, player);
    }
    log.debug(`hit ${ball.owner} → ${sessionId}`);
  }

  private set(player: PlayerState, snow: string): void {
    player.snow = snow;
    player.snowTick = this.state.tick;
  }
}

/** 던지기 조준. 방향이 없거나 틀리면 null (= 보는 방향으로 끝까지). 거리는 MIN ~ RANGE 로 자르고, 없으면 끝까지 */
function parseAim(message: unknown): { dir: Vec2; dist: number } | null {
  if (typeof message !== "object" || message === null) return null;
  const { dx, dy, dist } = message as Record<string, unknown>;
  if (typeof dx !== "number" || typeof dy !== "number" || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  const l = Math.hypot(dx, dy);
  if (l < 1e-3) return null;
  const want = typeof dist === "number" && Number.isFinite(dist) ? dist : SNOW_THROW_RANGE_PX;
  return { dir: { x: dx / l, y: dy / l }, dist: Math.min(SNOW_THROW_RANGE_PX, Math.max(SNOW_THROW_MIN_PX, want)) };
}

function parseAct(message: unknown): string | null {
  if (typeof message !== "object" || message === null) return null;
  const { act } = message as Record<string, unknown>;
  return typeof act === "string" ? act : null;
}
