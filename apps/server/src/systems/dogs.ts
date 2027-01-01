import { DOG_BEHAVIOR as B, FAVORITE_TREAT, FEED_FOLLOW, FOLLOW_BY_LEVEL, favoriteTreat, PET_RANGE_PX, TICK_RATE, TICK_SEC, facingToward, findPath, petHouseSize, petHouseToMap, tileCenter, tileOf, isBlockedTile, type AnimalPlacement, type CollisionGrid, type DogAction, type Facing, type PetHouseRoom, type Vec2 } from "@park/shared";
import { blockedAhead, claimSpot, crowded, shouldStepAside } from "./animalSpots";
import type { PetHouseRooms } from "./petHouses";
import { AnimalState, type ParkState } from "../schema/ParkState";

const sec = (n: number) => Math.round(n * TICK_RATE);
const gap = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
type Mode = "den" | "rest" | "wander" | "approach" | "follow" | "paw" | "petted" | "sniffDog" | "bark" | "bow" | "play" | "cat" | "flee" | "cuddleApproach" | "cuddle";
interface Dog {
  place: AnimalPlacement; state: AnimalState; mode: Mode; until: number; path: Vec2[]; speed: number;
  focus?: string; partner?: Dog; cat?: AnimalState; nextSocial: number; nextMeet: number; nextPath: number; socialUntil: number;
  /** Whoever last gave a treat, and until when the dog keeps following them. */
  fedBy?: string; fedUntil: number;
  /** The piece lands at eatFrom; the dog eats it off the ground until eatUntil. */
  eatFrom: number; eatUntil: number;
  /** 좋아하는 간식(A-5b)을 다 먹고 나서 이때까지 빙글 돌고 꼬리를 흔들며 좋아한다 */
  favUntil?: number;
  /** 겹친 자리에서 옆으로 비키는 중 (A-5c) */
  aside?: boolean;
  /** 곁에서 자다가 깨는 중: 이때까지 기지개 / 자는 동안 곁의 사람이 앉아 있던 자리 */
  wakeUntil?: number; sleepSeat?: string;
  /** sessionId → 이번 접속에 반긴 틱 (♥5 는 처음 한 번 뛰어오르며 반긴다) */
  greeted: Map<string, number>;
  /** 주인(A-4b)이 썰매를 타기 전 마지막으로 걷던 자리. 썰매를 타는 동안 여기서 기다린다 */
  ownerSeen?: Vec2;
  /** 동물 쉼터: 예약한 방(문 앞까지 걷는 동안 mode "den"), 안에 들어갔는지, 안에서 잘 초 */
  den?: { room: PetHouseRoom; inside: boolean; sleepSec: number };
  /** 쉼터에서 이 사람 때문에 깼다: 나오자마자 기지개 없이 반기러 달려간다 */
  denCall?: string;
}

/**
 * 애정도 단계(♥0–5)마다: 쓰다듬거나 반긴 뒤 따라다니는 초 (♥2 25초, ♥4 간식 없이도 1분, ♥5 3분),
 * 알아보는 거리(♥3 부터 멀리서 뛰어옴), 포기하는 거리(♥4 부터 더 멀리까지 따라옴)
 */
/** 곁에서 자다 깰 때 기지개 켜는 초 */
const WAKE_SEC = 1.6;
/** 동물 쉼터에서 깨어 문 앞으로 걸어 나오는 초 (그다음 기지개) · 잘 때 근처 쉼터에 들어가는 확률 (너무 자주 숨으면 사람들이 못 만난다) */
const DEN_EXIT_SEC = 2.4, DEN_CHANCE = 0.5;
/** 쉼터에서 자다가도 이 애정도(♥) 이상인 사람이 알아보는 거리 안에 오면 깨어 나와 달려간다 (같은 사람은 DEN_WAKE_AGAIN_SEC 마다) */
const DEN_WAKE_LEVEL = 3, DEN_WAKE_AGAIN_SEC = 60;
const LEVEL_FOLLOW_SEC = [12, 12, 25, 25, 60, 180] as const;
const levelNotice = (lv: number) => lv >= 3 ? 400 : B.notice;
/** 애정도가 높을수록 멀리까지 따라온다 (FOLLOW_BY_LEVEL.dog) */
const levelGiveUp = (lv: number) => FOLLOW_BY_LEVEL.dog.giveUpPx[lv] ?? B.giveUp;

/** Server owns all social choices, pair reservations and collision-aware movement. */
export class DogSystem {
  private dogs: Dog[] = [];
  private now = 0;
  constructor(
    private state: ParkState, placements: readonly AnimalPlacement[], private grid: CollisionGrid,
    /** sessionId, 동물 id → 애정도 단계 0–5 */
    private levelOf: (sessionId: string, animalId: string) => number = () => 0,
    /** 동물 id → 이 방에 있는 주인(A-4b, 이름을 지어 준 사람)의 sessionId */
    private ownerOf: (animalId: string) => string | undefined = () => undefined,
    /** sessionId, 동물 id → 오랜만에 다시 만나는 중 (A-5c, 첫 인사가 커진다) */
    private reunionOf: (sessionId: string, animalId: string) => boolean = () => false,
    /** 동물 쉼터 방 (고양이와 함께 예약). 없으면 늘 밖에서 잔다 */
    private houses?: PetHouseRooms,
  ) {
    for (const place of placements.filter(p => p.kind === "dog")) {
      const home = this.openNear(place.home, 0) ?? this.openNear(place.home, 32);
      if (!home) throw new Error(`No open dog spawn: ${place.id}`);
      const state = new AnimalState();
      Object.assign(state, { kind: "dog", coat: place.coat, name: place.name, x: home.x, y: home.y, action: "sit", facing: "down" });
      this.state.animals.set(place.id, state);
      this.dogs.push({ place: { ...place, home }, state, mode: "rest", until: sec(rand(2, 5)), path: [], speed: B.walk, nextSocial: 0, nextMeet: 0, nextPath: 0, socialUntil: 0, fedUntil: 0, eatFrom: 0, eatUntil: 0, greeted: new Map() });
    }
  }
  modeOf(id: string): string | undefined { return this.dogs.find(d => d.place.id === id)?.mode; }
  /** 테스트용: 지금 하는 일이 끝나는 틱 */
  untilOf(id: string): number { return this.dogs.find(d => d.place.id === id)?.until ?? 0; }
  pet(id: string, animalId: unknown): boolean {
    const p = this.state.players.get(id), d = this.dogs.find(d => d.place.id === animalId);
    if (!p || !d || d.den?.inside || gap(p, d.state) > PET_RANGE_PX + 14 || d.mode === "flee" || !this.clear(d.state, p)) return false;
    this.release(d); d.cat = undefined; d.focus = id; d.socialUntil = Math.max(this.now + sec(LEVEL_FOLLOW_SEC[this.level(d, id)] ?? 12), this.fedUntil(d, id));
    // ♥4 부터는 가끔 등으로 누워 배를 보인다
    this.set(d, "petted", this.level(d, id) >= 4 && Math.random() < .35 ? "belly" : "petted", 4); this.fx(d, "heart");
    Object.assign(d.state, { petter: id, petTick: this.now });
    return true;
  }
  /** A treat wakes the dog, which waits for the piece, eats it off the ground, then follows the giver for a while. */
  feed(id: string, animalId: unknown, item: string): boolean {
    const p = this.state.players.get(id), d = this.dogs.find(d => d.place.id === animalId);
    if (!p || !d || d.den?.inside || gap(p, d.state) > PET_RANGE_PX + 14 || d.mode === "flee" || !this.clear(d.state, p)) return false;
    const from = Math.max(this.now, this.fedUntil(d, id));
    // 좋아하는 간식(A-5b)이면 더 오래 따라다닌다
    const fav = item === favoriteTreat(d.place.id);
    d.fedBy = id; d.fedUntil = Math.min(from + sec(FEED_FOLLOW.sec * (fav ? FAVORITE_TREAT.followMul : 1)), this.now + sec(FEED_FOLLOW.maxSec));
    this.release(d); d.cat = undefined; d.focus = id; d.socialUntil = d.fedUntil;
    this.face(d, p); this.set(d, "petted", "sit", FEED_FOLLOW.giveSec + FEED_FOLLOW.eatSec + (fav ? FAVORITE_TREAT.delightSec : 0)); this.fx(d, "heart");
    d.eatFrom = this.now + sec(FEED_FOLLOW.giveSec); d.eatUntil = d.eatFrom + sec(FEED_FOLLOW.eatSec);
    if (fav) d.favUntil = d.until;
    Object.assign(d.state, { treat: item, feeder: id, treatTick: this.now });
    return true;
  }
  onEmote(id: string, emote: string): void {
    if (!["heart", "hello", "thanks"].includes(emote)) return;
    const p = this.state.players.get(id); if (!p) return;
    for (const d of this.dogs) if (gap(d.state, p) <= B.notice && ["rest", "wander"].includes(d.mode) && d.state.action !== "sleep" && this.now >= d.nextSocial) this.greet(d, id);
  }
  /** 개발 시험 도구: 이 사람을 이번 접속에 아직 반기지 않은 것으로 (다시 만나기 시험) */
  forgetGreeting(id: string, animalId: string): void {
    const d = this.dogs.find(d => d.place.id === animalId);
    if (d) { d.greeted.delete(id); if (d.focus === id && !d.fedBy) this.finish(d); }
  }
  onLeave(id: string): void { for (const d of this.dogs) { d.greeted.delete(id); if (d.fedBy === id) d.fedBy = undefined; if (d.focus === id) this.finish(d); } }
  tick(tick: number): void {
    this.now = tick;
    for (const d of this.dogs) {
      // 동물 쉼터: 안에서는 깰 때까지 잔다. 문 앞에 닿으면 들어가고, 가다가 다른 일을 하게 되면 예약을 놓는다
      if (d.den) {
        if (d.den.inside) { this.inDen(d); continue; }
        if (d.mode !== "den") this.leaveDen(d);
        else if (!d.path.length) {
          if (gap(d.state, d.den.room.front) <= 12) this.enterDen(d); else { this.leaveDen(d); this.finish(d); }
          continue;
        }
      }
      if (d.mode === "flee") { this.move(d); if (tick >= d.until || !d.path.length) this.finish(d); continue; }
      // After a scare a fed dog goes back to the person who fed it.
      if (!d.focus && d.fedBy && this.fedUntil(d, d.fedBy) > tick) { d.focus = d.fedBy; d.socialUntil = d.fedUntil; d.mode = "follow"; d.nextPath = 0; }
      // Hissing always interrupts investigation, play or an attempted cuddle.
      const hissing = [...this.state.animals.values()].find(c => c.kind === "cat" && c.action.startsWith("hiss") && gap(c, d.state) < 100 && this.clear(d.state, c));
      if (hissing) { this.release(d); d.focus = undefined; d.cat = undefined; this.set(d, "flee", "run", 5); this.fx(d, "startle"); this.away(d, hissing); continue; }
      // 주인(A-4b): 들어와 있으면 하던 일을 그만두고 달려가 나갈 때까지 곁에 있고 (반기기·간식은 그대로), 썰매를 타는 동안은 마지막 자리에서 기다린다
      const owner = this.ownerOf(d.place.id), op = owner ? this.state.players.get(owner) : undefined;
      if (owner && op?.sled) { this.waitForOwner(d); this.move(d); continue; }
      if (owner && op) {
        d.ownerSeen = { x: op.x, y: op.y };
        if (d.focus !== owner && !(d.fedBy && this.fedUntil(d, d.fedBy) > tick)) { this.release(d); d.cat = undefined; d.focus = owner; d.nextPath = 0; this.set(d, "approach", "run", 2); }
        if (d.focus === owner) d.socialUntil = Math.max(d.socialUntil, tick + sec(5));
      }
      if (d.focus) { this.person(d); this.move(d); continue; }
      if (d.partner) { this.pair(d); this.move(d); continue; }
      if (d.cat) { this.withCat(d); this.move(d); continue; }
      // 자고 있어도 오랜만에 다시 만나는 사람(A-5c)이 오면 깨어 반긴다
      if (tick >= d.nextSocial && tick % sec(1) === 0 && (d.state.action !== "sleep" || [...this.state.players].some(([id, p]) => !d.greeted.has(id) && this.reunionOf(id, d.place.id) && gap(p, d.state) < levelNotice(this.level(d, id))))) {
        // 친한 사람일수록 멀리서도 알아보고, 여럿이면 가장 친한 사람을 먼저 반긴다
        const p = [...this.state.players].filter(([id,p]) => gap(p, d.state) < levelNotice(this.level(d, id)))
          .sort((a,b) => this.level(d, b[0]) - this.level(d, a[0]) || gap(a[1],d.state)-gap(b[1],d.state))[0];
        if (p) { this.greet(d, p[0]); this.person(d); this.move(d); continue; }
      }
      if (tick >= d.nextMeet && tick % sec(1) === 0 && ["rest", "wander"].includes(d.mode) && d.state.action !== "sleep") this.meet(d);
      if (d.partner || d.cat) continue;
      this.move(d);
      if (tick >= d.until) this.decide(d);
    }
  }
  private greet(d: Dog, id: string): void {
    this.release(d); d.cat = undefined; d.focus = id; d.socialUntil = this.now + sec(Math.max(22, LEVEL_FOLLOW_SEC[this.level(d, id)] ?? 0)); d.nextPath = 0;
    this.set(d, "approach", "walk", 22); this.fx(d, "heart");
  }
  private person(d: Dog): void {
    // With people there is no home range; the dog only walks home again once it is alone.
    const p = this.state.players.get(d.focus!), fed = this.fedUntil(d, d.focus!) > this.now, lv = this.level(d, d.focus!), owned = d.focus === this.ownerOf(d.place.id);
    // 곁에서 자다가 그 사람이 일어나거나 멀어지면: 💤! 하고 기지개를 켠 뒤에 움직인다 (자는 채로 미끄러지지 않게)
    if (d.wakeUntil) { if (this.now < d.wakeUntil) { d.path = []; return; } d.wakeUntil = 0; d.sleepSeat = undefined; this.set(d, "follow", "stand", .3); }
    else if (d.state.action === "sleep" && !d.path.length) {
      if (p?.seatId) d.sleepSeat = p.seatId;
      if (!p || gap(d.state, p) > B.near + 60 || (d.sleepSeat && p.seatId !== d.sleepSeat)) {
        if (p) this.face(d, p);
        this.set(d, "paw", "stretch", WAKE_SEC); d.wakeUntil = d.until; this.fx(d, "wake"); d.sleepSeat = undefined;
        d.socialUntil = Math.max(d.socialUntil, d.until + sec(1));
        return;
      }
    } else d.sleepSeat = undefined;
    // 주인은 아무리 멀어도 따라간다
    if (!p || (!owned && gap(d.state, p) > (fed ? Math.max(FEED_FOLLOW.giveUpPx, levelGiveUp(lv)) : levelGiveUp(lv))) || this.now >= d.socialUntil) { d.fedBy = undefined; return this.finish(d); }
    // Stay with the piece on the ground until it is eaten, even if the person steps away.
    if (this.now < d.eatUntil) { d.path = []; d.state.action = this.now >= d.eatFrom ? "eat" : "sit"; return; }
    // 좋아하는 간식을 다 먹으면: 빙글빙글 돌고 나서 엉덩이까지 꼬리를 흔든다
    if (d.favUntil && this.now < d.favUntil) {
      d.path = [];
      const act = this.now < d.eatUntil + sec(FAVORITE_TREAT.spinSec) ? "spin" : "wiggle";
      if (d.state.action !== act) { d.state.action = act; this.fx(d, "heart"); }
      return;
    }
    this.face(d, p);
    // 벤치에 앉은 사람의 자리는 막힌 칸이라, 벤치 앞 바닥(발치)을 기준으로 다가가고 곁인지 본다
    const at = p.seatId ? this.seatFront(p) : p;
    // Petting reaches a little further than "near": hold still while still within petting reach instead of walking in.
    if (d.mode === "petted" && this.now < d.until && gap(d.state,p) <= PET_RANGE_PX + 14) { d.path = []; return; }
    // 옆으로 비키는 중이면 다 걸을 때까지
    if (d.aside) { if (d.path.length) return; d.aside = false; }
    if (gap(d.state,at) <= B.near + 8 && this.clear(d.state,at)) {
      // 곁에 왔어도 다른 동물과 겹쳐 있으면 (id 가 뒤인 쪽이) 옆 빈자리로 비킨다 (A-5c)
      if (d.path.length === 0 && this.now >= d.nextPath && shouldStepAside(this.state, d.place.id) && this.stepAside(d, at)) return;
      // ♥4 부터: 벤치에 앉아 있으면 발치에 엎드려 있다가 잠들고, 앉아 있는 동안은 계속 곁에 있다
      if (p.seatId && lv >= 4) {
        d.socialUntil = Math.max(d.socialUntil, this.now + sec(10));
        // 엎드려 앞발에 턱을 괴고 있다가 가끔 잠든다
        if (d.mode !== "paw" || (d.state.action !== "chinRest" && d.state.action !== "sleep")) this.set(d, "paw", "chinRest", rand(8, 14));
        else if (this.now >= d.until) this.set(d, "paw", Math.random() < .5 ? "sleep" : "chinRest", rand(10, 20));
        return;
      }
      // 옆에 오면 반긴다: ♥5 가 이번 접속에 처음이면 뛰어오르며 반기고 빙글빙글, ♥1 이상은 꼬리·엉덩이를 흔들고, 낯설면 폴짝.
      // 그 뒤로는 앉았다 다시 반기기를 오가고, ♥3 이상은 사람이 가만히 서 있으면 가끔 엎드려 놀자고 조른다
      const act = d.state.action, still = !p.moving && !p.seatId;
      if (d.mode !== "paw") {
        // 오랜만에 다시 만나면(A-5c) ♥3·4 여도 뛰어오르며 반기고 짖고, 더 오래 곁에 있는다
        const reunion = !d.greeted.has(d.focus!) && this.reunionOf(d.focus!, d.place.id);
        const first = (lv >= 5 || reunion) && !d.greeted.has(d.focus!);
        d.greeted.set(d.focus!, this.now);
        this.set(d, "paw", first ? "jumpGreet" : lv >= 1 ? "wiggle" : "paw", first ? (reunion ? 3.2 : 2.4) : lv >= 1 ? 2 : 4); this.fx(d, reunion ? "bark" : "heart");
        if (reunion) d.socialUntil = Math.max(d.socialUntil, this.now + sec(90));
      } else if (this.now >= d.until) {
        if (act === "jumpGreet") this.set(d, "paw", "spin", 1.6);
        else if (lv >= 3 && still && act === "sit" && Math.random() < .35) { this.set(d, "paw", "playBow", 2.4); this.fx(d, "play"); }
        else if (act !== "sit") this.set(d, "paw", "sit", 3);
        else this.set(d, "paw", lv >= 1 && Math.random() < .5 ? "wiggle" : "paw", lv >= 1 ? 2 : 3);
      }
    } else if (this.now >= d.nextPath) {
      // 앉은 사람이면 벤치 앞 발치 바로 그 자리가 먼저 (다른 강아지가 없으면)
      // 발치는 이 강아지 자리라, 다른 동물이 지금 거기 있을 때만 양보한다 (지나가려는 고양이는 무시)
      const target = p.seatId && this.open(at) && !crowded(this.state, d.place.id, at, undefined, false) ? at : this.openNear(at, B.near - 6, d);
      d.nextPath = this.now + sec(.65);
      // 간식 준 사람·주인은 멀어도 길을 나눠 걸어가고, 길이 막혀도 포기하지 않는다
      if (!target || !this.go(d,target,gap(d.state,p) > 80 ? B.run : B.walk,fed || owned)) { if (!fed && !owned) return this.finish(d); }
      d.mode = d.mode === "approach" ? "approach" : "follow";
    }
  }
  private meet(d: Dog): void {
    const other = this.dogs.find(o => o !== d && !o.partner && !o.focus && !o.cat && this.now >= o.nextMeet && ["rest", "wander"].includes(o.mode) && o.state.action !== "sleep" && gap(o.state,d.state) < B.meet && this.clear(d.state,o.state));
    if (other) {
      for (const [a,b] of [[d,other],[other,d]]) { this.set(a!, "sniffDog", "sniff", 4); a!.partner = b; }
      return;
    }
    const cat = [...this.state.animals.values()].find(c => c.kind === "cat" && !c.house && c.action !== "sleep" && gap(c,d.state) < B.meet && this.clear(d.state,c));
    if (cat) { this.set(d,"cat","sniff",6); d.cat = cat; d.nextPath = 0; this.fx(d,"curious"); }
  }
  private pair(d: Dog): void {
    const p = d.partner!;
    if (this.now >= d.until) {
      if (d.mode === "sniffDog") {
        if (gap(d.state,p.state) > 48) { this.finish(d); return; }
        const barking = Math.random() < .25;
        for (const a of [d,p]) { this.set(a,barking ? "bark" : "bow",barking ? "bark" : "playBow",barking ? 1.5 : 2); this.fx(a,barking ? "bark" : "play"); }
      } else if (d.mode === "bow") {
        for (const a of [d,p]) { this.set(a,"play","run",rand(6,10)); a.nextPath = 0; }
        // One shared deadline keeps the pair together until play ends.
        p.until = d.until;
      } else { this.finish(d); return; }
    }
    if (d.mode === "sniffDog") {
      this.face(d,p.state);
      if (gap(d.state,p.state) > 40 && this.now >= d.nextPath) { const q=this.openNear(p.state,34,d); if(q) this.go(d,q,22); d.nextPath=this.now+sec(1); }
      if (gap(d.state,p.state) <= 40) { d.path=[]; d.state.action="sniff"; }
    } else if (d.mode === "play" && this.now >= d.nextPath) {
      const q=d.place.id < p.place.id ? this.randomSpot(d, d.state, 100) : this.openNear(p.state, 32,d); if(q) this.go(d,q,B.run); d.nextPath=this.now+sec(1.5);
    } else if (d.mode !== "play") this.face(d,p.state);
  }
  private withCat(d: Dog): void {
    const c = d.cat!;
    if (this.now >= d.until || (d.mode !== "cat" && c.action !== "sleep") || gap(c,d.state) > B.notice) return this.finish(d);
    const cuddle = d.mode !== "cat", radius = cuddle ? B.cuddleGap : B.catGap;
    if (gap(c,d.state) <= radius + 4) {
      if (cuddle && d.mode !== "cuddle") { this.set(d,"cuddle","sleep",rand(18,30)); d.state.facing=c.facing; }
      else if (!cuddle) { d.path=[]; d.state.action="sniff"; this.face(d,c); }
    } else if (this.now >= d.nextPath) {
      const q=this.openNear(c,radius,d); d.nextPath=this.now+sec(1);
      if (!q || !this.go(d,q,cuddle ? 16 : 22)) this.finish(d);
    }
  }
  private decide(d: Dog): void {
    // 쉼터에서 친한 사람 때문에 깨어 나왔으면 기지개 없이 곧장 반기러 간다
    const call = d.denCall; d.denCall = undefined;
    if (call && this.state.players.has(call)) { this.greet(d, call); return; }
    if (d.state.action === "sleep") { this.set(d,"rest","stretch",2); return; }
    if (gap(d.state,d.place.home) > d.place.roamPx * .85) {
      this.set(d,"wander","walk",15); if(this.go(d,d.place.home,B.walk,true)) return;
    }
    const n=Math.random();
    if (n < .36) { this.set(d,"wander","walk",8); const q=this.randomSpot(d,d.state,160); if(q) this.go(d,q,Math.random()<.2 ? B.run : B.walk); }
    else if (n < .56) this.set(d,"rest","sit",rand(5,10));
    else if (n < .7) this.set(d,"rest","curl",rand(6,12));
    else if (n < .88) {
      const c=[...this.state.animals.values()].find(c=>c.kind==="cat" && !c.house && c.action==="sleep" && gap(c,d.state)<200 && this.clear(d.state,c));
      if (!c) return this.sleepSomewhere(d, rand(20,35));
      this.set(d,"cuddleApproach","walk",16); d.cat=c; d.nextPath=0;
    } else if (n < .94) {
      const alone = ![...this.state.players.values()].some(p=>gap(p,d.state)<80)
        && !this.dogs.some(other=>other!==d && gap(other.state,d.state)<B.meet);
      const howl = n < .895 && alone;
      this.set(d,"rest","bark",howl ? 3 : 1.2); this.fx(d,howl ? "howl" : "bark");
    }
    else this.set(d,"rest","stand",rand(3,6));
  }
  // ---- 동물 쉼터 (shared petHouses): 근처 빈 방 예약 → 문 앞까지 걷기 → 안에서 잠 → 깨면 문 앞으로 나와 기지개 ----
  /** 잘 때: 근처에 빈 쉼터 방이 있으면 거기 가서 자고, 없으면 그 자리에서 잔다 */
  private sleepSomewhere(d: Dog, seconds: number): void {
    const room = Math.random() < DEN_CHANCE ? this.houses?.reserve(d.place.id, "dog", d.place.coat, d.state, d.place.home, d.place.roamPx) : undefined;
    if (room) {
      this.set(d, "den", "walk", 30);
      if (this.go(d, room.front, B.walk)) { d.den = { room, inside: false, sleepSec: seconds }; return; }
      this.houses!.release(d.place.id);
    }
    this.set(d, "rest", "sleep", seconds);
  }
  private enterDen(d: Dog): void {
    const den = d.den!, spot = den.room.room.sleep[petHouseSize("dog", d.place.coat)];
    if (!spot) { this.leaveDen(d); return this.set(d, "rest", "sleep", den.sleepSec); }
    den.inside = true;
    this.set(d, "rest", "sleep", den.sleepSec);
    const at = petHouseToMap(den.room.house, spot.at[0], spot.at[2], this.grid.tileSize);
    Object.assign(d.state, { x: at.x, y: at.y, house: den.room.key, facing: den.room.house.front });
  }
  /** 쉼터 안: 다 자거나, 주인이 들어왔거나, 친한 사람(♥3 이상)·오랜만에 다시 만나는 사람(A-5c)이 근처에 오면 깨어 나온다 */
  private inDen(d: Dog): void {
    const owner = this.ownerOf(d.place.id);
    let wake = this.now >= d.until || (!!owner && this.state.players.has(owner));
    if (!wake && this.now % sec(1) === 0) {
      const friend = [...this.state.players].filter(([id, p]) => {
        const lv = this.level(d, id), last = d.greeted.get(id);
        const fresh = last === undefined || this.now - last >= sec(DEN_WAKE_AGAIN_SEC);
        return gap(p, d.state) < levelNotice(lv) && fresh && (lv >= DEN_WAKE_LEVEL || (!d.greeted.has(id) && this.reunionOf(id, d.place.id)));
      }).sort((a, b) => this.level(d, b[0]) - this.level(d, a[0]) || gap(a[1], d.state) - gap(b[1], d.state))[0];
      if (friend) { wake = true; d.denCall = friend[0]; this.fx(d, "bark"); }
    }
    if (wake) this.leaveDen(d);
  }
  /** 예약을 놓는다. 안에 있었으면 문 앞으로 나와(그동안 자는 자세) 기지개를 켠다 */
  private leaveDen(d: Dog): void {
    const den = d.den;
    d.den = undefined;
    this.houses?.release(d.place.id);
    if (!den?.inside) return;
    Object.assign(d.state, { x: den.room.front.x, y: den.room.front.y, house: "", facing: den.room.house.front });
    this.set(d, "rest", "sleep", DEN_EXIT_SEC);
  }
  /** 주인이 썰매를 타는 동안: 마지막으로 걷던 자리로 달려가 턱 괴고 엎드리거나 앉아서 기다린다 */
  private waitForOwner(d: Dog): void {
    if (d.focus || d.partner || d.cat) { this.release(d); d.focus = undefined; d.cat = undefined; this.set(d, "rest", "sit", 1); }
    const spot = d.ownerSeen ?? d.state;
    if (gap(d.state, spot) > B.near + 20) {
      if (this.now >= d.nextPath) { d.nextPath = this.now + sec(1.5); const q = this.openNear(spot, B.near - 6, d) ?? spot; this.go(d, q, gap(d.state, spot) > 80 ? B.run : B.walk, true); d.mode = "wander"; }
      return;
    }
    if (d.path.length) return;
    if (d.mode !== "rest" || this.now >= d.until) this.set(d, "rest", Math.random() < .5 ? "chinRest" : Math.random() < .5 ? "sit" : "curl", rand(6, 14));
  }
  private level(d: Dog, id: string): number { return Math.max(0, Math.min(LEVEL_FOLLOW_SEC.length - 1, Math.floor(this.levelOf(id, d.place.id)))); }
  private fedUntil(d: Dog, id: string): number { return d.fedBy === id ? d.fedUntil : 0; }
  private finish(d: Dog): void {
    this.release(d); d.focus=undefined; d.cat=undefined; d.nextSocial=this.now+sec(10); d.nextMeet=this.now+sec(15);
    this.set(d,"rest","sit",rand(3,6));
  }
  private release(d: Dog): void {
    const p=d.partner; d.partner=undefined;
    if(p) { p.partner=undefined; p.nextMeet=this.now+sec(15); p.nextSocial=this.now+sec(5); this.set(p,"rest","sit",4); }
  }
  private set(d: Dog, mode: Mode, action: DogAction, seconds: number): void { claimSpot(this.state, d.place.id, undefined); d.aside=false; d.eatUntil=0; d.favUntil=0; d.mode=mode; d.state.action=action; d.until=this.now+sec(seconds); d.path=[]; }
  private fx(d: Dog, value: string): void { d.state.fx=value; d.state.fxTick=this.now; }
  private face(d: Dog, p: Vec2): void { d.state.facing=facingToward(p.x-d.state.x,p.y-d.state.y,d.state.facing as Facing); }
  private open(p: Vec2): boolean { const t=tileOf(p,this.grid.tileSize); return t.col>=0 && t.row>=0 && t.col<this.grid.cols && t.row<this.grid.rows && !isBlockedTile(this.grid,t.col,t.row); }
  private clear(a: Vec2,b: Vec2): boolean { const n=Math.max(1,Math.ceil(gap(a,b)/4)); for(let i=1;i<=n;i++) if(!this.open({x:a.x+(b.x-a.x)*i/n,y:a.y+(b.y-a.y)*i/n})) return false; return true; }
  /** Approach from the dog's side; reserve room around a person or sleeping cat. */
  /** 앉은 사람 발치: 벤치 앞 바닥 (앉으면 벤치 방향을 본다) */
  private seatFront(p: Vec2 & { facing: string }): Vec2 {
    const f = ({ down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] } as Record<string, number[]>)[p.facing] ?? [0, 1];
    return { x: p.x + f[0]! * 30, y: p.y + f[1]! * 30 };
  }
  /** p 둘레 r 의 빈자리. dog 가 고르면 다른 동물 자리는 피한다 (p 가 같이 노는 상대·곁에 누울 고양이면 그 상대는 빼고) */
  private openNear(p: Vec2, r: number, dog?: Dog): Vec2 | undefined {
    const base = dog ? Math.atan2(dog.state.y-p.y, dog.state.x-p.x) : 0;
    // 다른 동물(강아지·고양이)이 있거나 가려는 자리는 건너뛰고, 자리가 없으면 한 겹 바깥으로 (A-5c 겹치지 않기)
    for (const ring of dog ? [r, r + 26, r + 52] : [r]) for (let i=0; i<16; i++) {
      const a=base+(i%2 ? 1 : -1)*Math.ceil(i/2)*Math.PI/8, q={x:p.x+Math.cos(a)*ring,y:p.y+Math.sin(a)*ring};
      if (!this.open(q) || (dog && !this.clear(q,p))) continue;
      if (dog && crowded(this.state, dog.place.id, q, undefined, true, p)) continue;
      return q;
    }
  }
  private randomSpot(d: Dog,p: Vec2,r: number): Vec2 | undefined { for(let i=0;i<20;i++) { const a=rand(0,Math.PI*2),q={x:p.x+Math.cos(a)*r,y:p.y+Math.sin(a)*r}; if(this.open(q) && gap(q,d.place.home)<=d.place.roamPx) return q; } }
  private away(d: Dog,p: Vec2): void { const angle=Math.atan2(d.state.y-p.y,d.state.x-p.x); for(const turn of [0,.6,-.6,1.2,-1.2,Math.PI]) { const q={x:d.state.x+Math.cos(angle+turn)*140,y:d.state.y+Math.sin(angle+turn)*140}; if(this.go(d,q,B.run)) return; } }
  /** partial: a far goal is walked in legs of 32 tiles instead of being refused. */
  /** 겹친 자리에서 옆 빈자리로 걸어서 비킨다. 못 비키면 false */
  private stepAside(d: Dog, at: Vec2): boolean {
    d.nextPath = this.now + sec(.65);
    const q = this.openNear(at, B.near - 6, d);
    if (!q || !this.go(d, q, B.walk)) return false;
    d.aside = true; d.mode = "follow"; d.state.action = "walk";
    return true;
  }
  private go(d: Dog,p: Vec2,speed: number,partial=false): boolean {
    if(!this.open(p)) return false;
    let tiles=findPath(this.grid,tileOf(d.state,this.grid.tileSize),tileOf(p,this.grid.tileSize));
    const far=!!tiles && tiles.length>32;
    if(!tiles || (far && !partial)) return false;
    if(far) tiles=tiles.slice(0,32);
    const points=tiles.map(t=>tileCenter(t,this.grid.tileSize)); if(!far) { if(points.length) points[points.length-1]=p; else points.push(p); }
    // Check every segment, including the off-center first/last waypoint.
    let prev: Vec2=d.state; for(const q of points) { if(!this.clear(prev,q)) return false; prev=q; }
    d.path=points; d.speed=speed; claimSpot(this.state, d.place.id, points[points.length-1]); return true;
  }
  private move(d: Dog): void {
    let budget=d.speed*TICK_SEC;
    // 바로 앞에 다른 동물이 있으면 천천히 (뒤에서 들이받아 겹치지 않게, A-5c)
    const next=d.path[0];
    if (next && d.mode!=="flee" && d.mode!=="play" && blockedAhead(this.state,d.place.id,{x:next.x-d.state.x,y:next.y-d.state.y})) budget*=.25;
    while(d.path.length && budget>0) {
      const q=d.path[0]!,distance=gap(d.state,q); this.face(d,q);
      if(distance<=budget) { d.state.x=q.x; d.state.y=q.y; budget-=distance; d.path.shift(); }
      else { d.state.x+=(q.x-d.state.x)/distance*budget; d.state.y+=(q.y-d.state.y)/distance*budget; budget=0; }
      d.state.action=d.speed>=B.run ? "run" : "walk";
    }
    if (!d.path.length) {
      claimSpot(this.state, d.place.id, undefined);
      // No translation means no walk/run loop, including pauses between play paths.
      if (d.state.action==="walk" || d.state.action==="run") {
        d.state.action=d.mode==="cat" || d.mode==="sniffDog" ? "sniff" : d.mode==="cuddle" ? "sleep" : "stand";
      }
      if (d.mode==="wander") d.until=this.now;
    }
  }
}
