import {
  EMOTE_BY_ID,
  TICK_RATE,
  facingToward,
  findPath,
  isAtTruckFront,
  isBlockedTile,
  seatStandPoint,
  tileCenter,
  tileOf,
  truckFrontPoint,
  type Axis,
  type CollisionGrid,
  type Facing,
  type Seat,
  type TruckPlacement,
  type Vec2,
} from "@park/shared";
import { createLogger } from "../logger";
import type { ParkState, PlayerState } from "../schema/ParkState";

const log = createLogger("npc");

/**
 * 임시 손님 (사람이 적을 때 공원이 휑해 보이지 않게). 실제 손님과 같은 PlayerState 로 들어가서
 * 같은 걷기·충돌·트럭·벤치 규칙으로 움직인다. 자리(무리)마다 2~3명이 그 근처를 돌아다니며
 * 산책·이모티콘·간식 사 먹기·벤치에 앉기·동물 구경을 번갈아 한다.
 * 접속자 수·채널 목록에는 손님처럼 보이고, 통계·랭킹·도감·애정도에는 들어가지 않는다 (ParkRoom 이 거른다).
 */

/** 무리: 사는 곳(타일)·돌아다니는 범위(타일)·하는 일 비중 */
interface Group {
  name: string;
  home: { col: number; row: number };
  radius: number;
  size: number;
  /** 하는 일 비중 (산책·쉬기·간식·벤치·동물 구경) */
  weights: { walk: number; idle: number; snack: number; bench: number; animal: number };
  /** 이 무리가 주로 쓰는 이모티콘 */
  emotes: readonly string[];
}

const GROUPS: readonly Group[] = [
  { name: "입구 광장", home: { col: 67, row: 155 }, radius: 7, size: 2, weights: { walk: 4, idle: 3, snack: 0.5, bench: 2, animal: 0.5 }, emotes: ["hello", "heart", "haha"] },
  { name: "간식 거리", home: { col: 69, row: 118 }, radius: 10, size: 3, weights: { walk: 2, idle: 2, snack: 4, bench: 2, animal: 1 }, emotes: ["yummy", "haha", "heart"] },
  { name: "정원", home: { col: 60, row: 92 }, radius: 12, size: 2, weights: { walk: 3, idle: 2, snack: 1, bench: 2, animal: 4 }, emotes: ["heart", "hello", "haha"] },
  { name: "설원 놀이마당", home: { col: 104, row: 28 }, radius: 12, size: 2, weights: { walk: 4, idle: 3, snack: 0, bench: 1, animal: 2 }, emotes: ["cold", "haha", "hello"] },
  { name: "얼음 호수", home: { col: 108, row: 130 }, radius: 9, size: 1, weights: { walk: 3, idle: 3, snack: 0, bench: 3, animal: 1 }, emotes: ["cold", "heart", "hello"] },
];

/** 꾸미기 값 (shared isLookKey). 인형은 머리 모양 칸으로 정해진다: 한 무리 안에서는 서로 다른 인형 */
const DOLLS = ["curly", "long", "penguin", "alpaca", "sheep", "owl", "mouse", "ghost"] as const;
const OUTFIT_COLORS = ["mint", "red", "cream", "navy", "pink"];
const lookOf = (hair: string, i: number) => `${hair}.coat.milk.${OUTFIT_COLORS[i % OUTFIT_COLORS.length]}.pompom.red.cream.wrap.knit`;

/** 한 걸음에 이만큼(px) 안이면 그 축은 다 온 것으로 친다 */
const ARRIVE_PX = 3;
/** 이 시간(초) 동안 4px 도 못 움직이면 막힌 것: 길을 다시 찾고, 두 번째면 포기 */
const STUCK_SEC = 1.5;
/** 실제 손님이 이만큼(px) 안에 오면 쳐다보고 인사 (한 사람에게 GREET_AGAIN_SEC 에 한 번) */
const GREET_PX = 3 * 32;
const GREET_AGAIN_SEC = 120;
/** 주문한 간식을 이만큼(초) 기다려도 안 나오면 취소 */
const FOOD_WAIT_SEC = 40;
/** 나갈 때 입구까지 이만큼(초) 안에 못 가면 그 자리에서 사라진다 */
const LEAVE_SEC = 60;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const sec = (s: number) => Math.round(s * TICK_RATE);

type Step =
  | { kind: "go"; to: Vec2; near: number; path?: Vec2[]; tries?: number; check?: { at: number; x: number; y: number } }
  | { kind: "wait"; until: number }
  | { kind: "face"; to: Vec2 }
  | { kind: "emote"; id: string }
  | { kind: "order"; truck: TruckPlacement }
  | { kind: "waitFood"; until: number }
  | { kind: "sit"; seat: string }
  | { kind: "eat" }
  | { kind: "stand" }
  | { kind: "vanish" };

interface Bot {
  id: string;
  player: PlayerState;
  group: Group;
  steps: Step[];
  greeted: Map<string, number>;
  leaving: boolean;
  leaveBy: number;
  /** 지난번에 사 먹은 트럭·간식 (다음엔 다른 가게의 다른 간식으로) */
  lastTruck: string;
  lastItem: string;
  /** 👋 안녕을 하는 사람인지 (절반만: 다가온 손님에게 인사, 이모티콘에도 안녕이 섞임) */
  friendly: boolean;
}

/** ParkRoom 이 넘겨 주는 것: 실제 손님과 같은 처리(이동 입력·트럭·자리·먹기·이모티콘) */
export interface NpcHooks {
  move(id: string, x: Axis, y: Axis): void;
  order(id: string, truck: string, item: string): void;
  cancelOrder(id: string): void;
  sit(id: string, seat: string): void;
  stand(id: string): void;
  eat(id: string): void;
  emote(id: string, emote: string): void;
  /** 다른 손님·계정과 겹치지 않는 랜덤 닉네임 */
  nickname(): Promise<string>;
  /** 새 PlayerState 를 만들어 state.players 에 넣는다 (실제 손님 입장과 같은 기본값) */
  add(id: string, nickname: string, look: string, at: Vec2): PlayerState;
  remove(id: string): void;
}

export class NpcSystem {
  private readonly bots = new Map<string, Bot>();
  /** 아직 들어오지 않은 자리 (무리, 인형) */
  private readonly slots: { group: Group; hair: string; n: number; friendly: boolean }[] = [];
  private spawning = false;
  private nextChange = 0;
  private nextId = 1;
  private target: number;

  constructor(
    private readonly state: ParkState,
    private readonly grid: CollisionGrid,
    private readonly entrance: Vec2,
    private readonly trucks: readonly TruckPlacement[],
    private readonly seats: readonly Seat[],
    private readonly hooks: NpcHooks,
    count: number,
  ) {
    let n = 0;
    for (const group of GROUPS) {
      const hairs = [...DOLLS].sort(() => Math.random() - 0.5);
      for (let i = 0; i < group.size; i++) { this.slots.push({ group, hair: hairs[i % hairs.length]!, n, friendly: n % 2 === 0 }); n++; }
    }
    this.slots.splice(count);
    this.target = this.slots.length;
  }

  isBot(id: string): boolean {
    return this.bots.has(id);
  }

  get count(): number {
    return this.bots.size;
  }

  /** 이 닉네임 키를 쓰는 임시 손님이 있는지 */
  hasNickname(key: (nickname: string) => string, k: string): boolean {
    for (const b of this.bots.values()) if (key(b.player.nickname) === k) return true;
    return false;
  }

  /** 처음 채널이 열릴 때: 모두 자기 자리에 이미 와 있는 것처럼 */
  async fill(): Promise<void> {
    while (this.bots.size < this.target && this.slots.length > 0) await this.spawn(true);
  }

  /**
   * 실제 손님 수에 맞춰 늘리고 줄인다. real >= leaveAt 이면 하나씩 입구로 걸어 나가고, real <= backAt 이면 하나씩 입구로 들어온다.
   * 한 번에 한 명씩, 몇 초 간격으로
   */
  balance(real: number, leaveAt: number, backAt: number): void {
    const total = this.slots.length + this.bots.size;
    if (real >= leaveAt) this.target = 0;
    else if (real <= backAt) this.target = total;
    const tick = this.state.tick;
    if (tick < this.nextChange || this.spawning) return;
    const staying = [...this.bots.values()].filter((b) => !b.leaving);
    if (staying.length > this.target) {
      this.leave(pick(staying));
      this.nextChange = tick + sec(rand(4, 9));
    } else if (this.bots.size < this.target && this.slots.length > 0) {
      void this.spawn(false);
      this.nextChange = tick + sec(rand(6, 14));
    }
  }

  tick(): void {
    const tick = this.state.tick;
    for (const bot of this.bots.values()) {
      if (!this.state.players.has(bot.id)) continue;
      if (bot.leaving && tick > bot.leaveBy) bot.steps = [{ kind: "vanish" }];
      if (!bot.leaving && bot.friendly && tick % 10 === 0) this.greet(bot);
      if (bot.steps.length === 0 && !bot.leaving) bot.steps = this.plan(bot);
      const step = bot.steps[0];
      if (!step) { this.hooks.move(bot.id, 0, 0); continue; }
      if (this.run(bot, step)) bot.steps.shift();
    }
  }

  removeAll(): void {
    for (const id of [...this.bots.keys()]) this.drop(id);
  }

  private async spawn(atHome: boolean): Promise<void> {
    const slot = this.slots.shift();
    if (!slot) return;
    this.spawning = true;
    try {
      const nickname = await this.hooks.nickname();
      const id = `npc${this.nextId++}`;
      const at = atHome ? this.randomSpot(slot.group) ?? this.entrance : this.entrance;
      const player = this.hooks.add(id, nickname, lookOf(slot.hair, slot.n), at);
      const bot: Bot = { id, player, group: slot.group, steps: [], greeted: new Map(), leaving: false, leaveBy: 0, lastTruck: "", lastItem: "", friendly: slot.friendly };
      // 입구로 들어오면 먼저 자기 자리로 걸어간다
      if (!atHome) { const home = this.randomSpot(slot.group); if (home) bot.steps.push({ kind: "go", to: home, near: 8 }); }
      bot.steps.push({ kind: "wait", until: this.state.tick + sec(rand(1, 6)) });
      this.bots.set(id, bot);
      log.info(`npc in "${nickname}" (${slot.group.name}, ${slot.hair})`);
    } catch (err) {
      this.slots.unshift(slot);
      log.error(`npc spawn: ${String(err)}`);
    } finally {
      this.spawning = false;
    }
  }

  private leave(bot: Bot): void {
    bot.leaving = true;
    bot.leaveBy = this.state.tick + sec(LEAVE_SEC);
    this.hooks.cancelOrder(bot.id);
    bot.steps = [{ kind: "stand" }, { kind: "go", to: this.entrance, near: 24 }, { kind: "vanish" }];
  }

  private drop(id: string): void {
    const bot = this.bots.get(id);
    if (!bot) return;
    this.bots.delete(id);
    this.hooks.remove(id);
    // 다시 들어올 수 있게 자리를 돌려준다 (이름은 다음에 새로)
    this.slots.push({ group: bot.group, hair: bot.player.look.split(".")[0]!, n: this.nextId, friendly: bot.friendly });
    log.info(`npc out "${bot.player.nickname}"`);
  }

  /** 다음에 할 일 하나 (몇 단계) */
  private plan(bot: Bot): Step[] {
    const w = bot.group.weights, tick = this.state.tick;
    const choices: [keyof Group["weights"], number][] = Object.entries(w) as [keyof Group["weights"], number][];
    let r = Math.random() * choices.reduce((s, [, v]) => s + v, 0);
    let kind: keyof Group["weights"] = "walk";
    for (const [k, v] of choices) { if ((r -= v) <= 0) { kind = k; break; } }
    const rest: Step = { kind: "wait", until: tick + sec(rand(3, 10)) };
    if (kind === "snack" && bot.player.hands.length === 0) {
      const truck = this.nextTruck(bot);
      if (truck) {
        const front = truckFrontPoint(truck);
        const steps: Step[] = [{ kind: "go", to: front, near: 6 }, { kind: "face", to: { x: (truck.box.left + truck.box.right) / 2, y: (truck.box.top + truck.box.bottom) / 2 } }, { kind: "order", truck }, { kind: "waitFood", until: 0 }];
        if (Math.random() < 0.4) steps.push({ kind: "emote", id: "thanks" });
        // 자리는 트럭 앞 기준으로 고른다. 포장마차 간이 의자가 가까이 있으면 대개 거기 앉아 먹는다
        const seat = (Math.random() < 0.8 ? this.freeSeat(front, 6, "stool") : undefined) ?? this.freeSeat(front, bot.group.radius + 3);
        if (seat) steps.push(...this.sitSteps(seat.seat, seat.slot), { kind: "eat" }, { kind: "emote", id: Math.random() < 0.5 ? "yummy" : "full" }, { kind: "wait", until: 0 }, { kind: "stand" });
        else steps.push({ kind: "eat" }, { kind: "emote", id: "yummy" });
        return steps;
      }
    }
    if (kind === "bench") {
      const seat = this.freeSeat(bot.player, bot.group.radius + 4);
      if (seat) return [...this.sitSteps(seat.seat, seat.slot), { kind: "wait", until: tick + sec(rand(12, 35)) }, ...(Math.random() < 0.4 ? [{ kind: "emote", id: this.emoteOf(bot) } as Step] : []), { kind: "wait", until: tick + sec(rand(5, 15)) }, { kind: "stand" }];
    }
    if (kind === "animal") {
      const animal = this.nearAnimal(bot);
      if (animal) {
        const spot = this.spotNear(animal, 2);
        if (spot) return [{ kind: "go", to: spot, near: 10 }, { kind: "face", to: animal }, { kind: "wait", until: 0 }, { kind: "emote", id: Math.random() < 0.7 || !bot.friendly ? "heart" : "hello" }, { kind: "wait", until: 0 }];
      }
    }
    if (kind === "idle") {
      // 같은 무리 친구 쪽을 보고 잠깐 서 있다가, 가끔 이모티콘
      const mate = [...this.bots.values()].find((b) => b !== bot && b.group === bot.group);
      const steps: Step[] = mate ? [{ kind: "face", to: mate.player }] : [];
      steps.push({ kind: "wait", until: tick + sec(rand(2, 6)) });
      if (Math.random() < 0.5) steps.push({ kind: "emote", id: this.emoteOf(bot) });
      steps.push(rest);
      return steps;
    }
    const spot = this.randomSpot(bot.group);
    return spot ? [{ kind: "go", to: spot, near: 8 }, rest] : [rest];
  }

  /** 무리 이모티콘 하나 (안녕은 friendly 인 사람만) */
  private emoteOf(bot: Bot): string {
    const list = bot.friendly ? bot.group.emotes : bot.group.emotes.filter((e) => e !== "hello");
    return pick(list);
  }

  private sitSteps(seat: Seat, slot: number): Step[] {
    return [{ kind: "go", to: seatStandPoint(seat, slot, this.grid), near: 6 }, { kind: "sit", seat: seat.id }];
  }

  /** 한 단계 진행. 끝났으면 true */
  private run(bot: Bot, step: Step): boolean {
    const p = bot.player, tick = this.state.tick;
    switch (step.kind) {
      case "go": return this.walk(bot, step);
      case "wait":
        this.hooks.move(bot.id, 0, 0);
        if (step.until === 0) step.until = tick + sec(rand(2, 5));
        return tick >= step.until;
      case "face":
        if (!p.seatId) p.facing = facingToward(step.to.x - p.x, step.to.y - p.y, p.facing as Facing);
        return true;
      case "emote":
        if (EMOTE_BY_ID.has(step.id)) this.hooks.emote(bot.id, step.id);
        return true;
      case "order": {
        if (!isAtTruckFront(p, step.truck)) { bot.steps = []; return false; }
        const menu = step.truck.def.menu.filter((m) => m !== bot.lastItem);
        const item = pick(menu.length > 0 ? menu : step.truck.def.menu);
        bot.lastTruck = step.truck.def.id;
        bot.lastItem = item;
        this.hooks.order(bot.id, step.truck.def.id, item);
        if (!p.orderTruck) bot.steps = []; // 손이 꽉 찼거나 해서 주문이 안 됨: 다른 일로
        return true;
      }
      case "waitFood":
        this.hooks.move(bot.id, 0, 0);
        if (step.until === 0) step.until = tick + sec(FOOD_WAIT_SEC);
        if (p.hands.length > 0) return true;
        if (!p.orderTruck || tick >= step.until) { this.hooks.cancelOrder(bot.id); bot.steps = []; }
        return false;
      case "sit":
        this.hooks.sit(bot.id, step.seat);
        if (!p.seatId) { bot.steps = p.hands.length > 0 ? [{ kind: "eat" }] : []; return false; } // 그새 누가 앉았다
        return true;
      case "eat":
        if (p.hands.length === 0) return true;
        this.hooks.eat(bot.id);
        return false;
      case "stand":
        if (p.seatId) this.hooks.stand(bot.id);
        return true;
      case "vanish":
        this.drop(bot.id);
        return true;
    }
  }

  /** 길을 따라 한 틱 걷기. 다 왔거나 포기하면 true */
  private walk(bot: Bot, step: Extract<Step, { kind: "go" }>): boolean {
    const p = bot.player, tick = this.state.tick;
    if (p.seatId) { this.hooks.stand(bot.id); return false; }
    if (Math.hypot(step.to.x - p.x, step.to.y - p.y) <= step.near) { this.hooks.move(bot.id, 0, 0); return true; }
    if (!step.path) {
      const tiles = findPath(this.grid, tileOf(p, this.grid.tileSize), tileOf(step.to, this.grid.tileSize));
      if (!tiles) { this.hooks.move(bot.id, 0, 0); return true; }
      step.path = tiles.map((t) => tileCenter(t, this.grid.tileSize));
      // 마지막 칸은 칸 가운데 대신 원래 목표점
      if (step.path.length > 0) step.path[step.path.length - 1] = step.to; else step.path.push(step.to);
      step.check = { at: tick, x: p.x, y: p.y };
    }
    let wp = step.path[0];
    while (wp && Math.abs(wp.x - p.x) <= ARRIVE_PX && Math.abs(wp.y - p.y) <= ARRIVE_PX) { step.path.shift(); wp = step.path[0]; }
    if (!wp) { this.hooks.move(bot.id, 0, 0); return true; }
    const dx = wp.x - p.x, dy = wp.y - p.y;
    this.hooks.move(bot.id, (Math.abs(dx) > ARRIVE_PX ? Math.sign(dx) : 0) as Axis, (Math.abs(dy) > ARRIVE_PX ? Math.sign(dy) : 0) as Axis);
    // 막혔는지 (다른 사람이 길에 서 있는 등): 길을 다시 찾고, 두 번째면 그만
    const c = step.check!;
    if (tick - c.at >= sec(STUCK_SEC)) {
      const moved = Math.hypot(p.x - c.x, p.y - c.y);
      step.check = { at: tick, x: p.x, y: p.y };
      if (moved < 4) {
        step.tries = (step.tries ?? 0) + 1;
        if (step.tries >= 3) { this.hooks.move(bot.id, 0, 0); return true; }
        step.path = undefined;
      }
    }
    return false;
  }

  /** 실제 손님이 가까이 오면 쳐다보고 👋 (걷는 중이 아닐 때만) */
  private greet(bot: Bot): void {
    const step = bot.steps[0];
    if (step && step.kind !== "wait") return;
    const tick = this.state.tick, p = bot.player;
    for (const [id, other] of this.state.players) {
      if (this.bots.has(id) || Math.hypot(other.x - p.x, other.y - p.y) > GREET_PX) continue;
      if (tick - (bot.greeted.get(id) ?? -Infinity) < sec(GREET_AGAIN_SEC)) continue;
      bot.greeted.set(id, tick);
      bot.steps.unshift({ kind: "face", to: { x: other.x, y: other.y } }, { kind: "wait", until: tick + sec(rand(0.4, 1)) }, { kind: "emote", id: "hello" }, { kind: "wait", until: tick + sec(rand(1.5, 3)) });
      return;
    }
  }

  private randomSpot(group: Group): Vec2 | undefined {
    for (let i = 0; i < 20; i++) {
      const col = Math.round(group.home.col + rand(-1, 1) * group.radius), row = Math.round(group.home.row + rand(-1, 1) * group.radius);
      if (isBlockedTile(this.grid, col, row) || !this.open(col, row)) continue;
      return tileCenter({ col, row }, this.grid.tileSize);
    }
    return undefined;
  }

  /** 어떤 점 가까이(타일) 서 있을 만한 칸 */
  private spotNear(at: Vec2, tiles: number): Vec2 | undefined {
    const base = tileOf(at, this.grid.tileSize);
    for (let i = 0; i < 16; i++) {
      const col = base.col + Math.round(rand(-tiles, tiles)), row = base.row + Math.round(rand(-tiles, tiles));
      if ((col === base.col && row === base.row) || isBlockedTile(this.grid, col, row) || !this.open(col, row)) continue;
      return tileCenter({ col, row }, this.grid.tileSize);
    }
    return undefined;
  }

  /** 둘레 칸이 막혀 있지 않은 칸 (벽에 딱 붙어 서지 않게) */
  private open(col: number, row: number): boolean {
    let free = 0;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (!isBlockedTile(this.grid, col + dc, row + dr)) free++;
    return free >= 3;
  }

  /** 무리 근처(60칸 안) 트럭 가운데 지난번과 다른 가게 하나 */
  private nextTruck(bot: Bot): TruckPlacement | undefined {
    const home = tileCenter(bot.group.home, this.grid.tileSize);
    const near = this.trucks.filter((t) => { const f = truckFrontPoint(t); return Math.hypot(f.x - home.x, f.y - home.y) < 60 * this.grid.tileSize; });
    const other = near.filter((t) => t.def.id !== bot.lastTruck);
    return other.length > 0 ? pick(other) : near[0];
  }

  /** 가까운 빈 자리 칸 (실제 손님이 근처에 있는 자리는 비워 둔다) */
  private freeSeat(at: Vec2, radiusTiles: number, kind?: Seat["kind"]): { seat: Seat; slot: number } | undefined {
    const max = radiusTiles * this.grid.tileSize, taken = new Set<string>(), people: Vec2[] = [];
    for (const [id, p] of this.state.players) { if (p.seatId) taken.add(`${p.seatId}#${p.seatSlot}`); if (!this.bots.has(id)) people.push(p); }
    const list = this.seats
      .map((seat) => ({ seat, d: Math.hypot(seat.slots[0]!.x - at.x, seat.slots[0]!.y - at.y) }))
      .filter(({ seat, d }) => d < max && (!kind || seat.kind === kind) && !people.some((q) => Math.hypot(q.x - seat.slots[0]!.x, q.y - seat.slots[0]!.y) < 3 * this.grid.tileSize))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    for (const { seat } of list.sort(() => Math.random() - 0.5)) {
      const slots = seat.slots.map((_, i) => i).filter((i) => !taken.has(`${seat.id}#${i}`));
      if (slots.length > 0) return { seat, slot: pick(slots) };
    }
    return undefined;
  }

  /** 무리 근처(범위 + 6칸) 동물 하나 (지금 서 있는 곳) */
  private nearAnimal(bot: Bot): Vec2 | undefined {
    const home = tileCenter(bot.group.home, this.grid.tileSize), max = (bot.group.radius + 6) * this.grid.tileSize;
    const near: Vec2[] = [];
    this.state.animals.forEach((a) => { if (Math.hypot(a.x - home.x, a.y - home.y) < max) near.push({ x: a.x, y: a.y }); });
    return near.length > 0 ? pick(near) : undefined;
  }
}
