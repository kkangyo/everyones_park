import { DOG_BEHAVIOR as B, FEED_FOLLOW, PET_RANGE_PX, TICK_RATE, TICK_SEC, facingToward, findPath, tileCenter, tileOf, isBlockedTile, type AnimalPlacement, type CollisionGrid, type DogAction, type Facing, type Vec2 } from "@park/shared";
import { AnimalState, type ParkState } from "../schema/ParkState";

const sec = (n: number) => Math.round(n * TICK_RATE);
const gap = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
type Mode = "rest" | "wander" | "approach" | "follow" | "paw" | "petted" | "sniffDog" | "bark" | "bow" | "play" | "cat" | "flee" | "cuddleApproach" | "cuddle";
interface Dog {
  place: AnimalPlacement; state: AnimalState; mode: Mode; until: number; path: Vec2[]; speed: number;
  focus?: string; partner?: Dog; cat?: AnimalState; nextSocial: number; nextMeet: number; nextPath: number; socialUntil: number;
  /** Whoever last gave a treat, and until when the dog keeps following them. */
  fedBy?: string; fedUntil: number;
  /** The piece lands at eatFrom; the dog eats it off the ground until eatUntil. */
  eatFrom: number; eatUntil: number;
}

/** Server owns all social choices, pair reservations and collision-aware movement. */
export class DogSystem {
  private dogs: Dog[] = [];
  private now = 0;
  constructor(private state: ParkState, placements: readonly AnimalPlacement[], private grid: CollisionGrid) {
    for (const place of placements.filter(p => p.kind === "dog")) {
      const home = this.openNear(place.home, 0) ?? this.openNear(place.home, 32);
      if (!home) throw new Error(`No open dog spawn: ${place.id}`);
      const state = new AnimalState();
      Object.assign(state, { kind: "dog", coat: place.coat, name: place.name, x: home.x, y: home.y, action: "sit", facing: "down" });
      this.state.animals.set(place.id, state);
      this.dogs.push({ place: { ...place, home }, state, mode: "rest", until: sec(rand(2, 5)), path: [], speed: B.walk, nextSocial: 0, nextMeet: 0, nextPath: 0, socialUntil: 0, fedUntil: 0, eatFrom: 0, eatUntil: 0 });
    }
  }
  modeOf(id: string): string | undefined { return this.dogs.find(d => d.place.id === id)?.mode; }
  pet(id: string, animalId: unknown): void {
    const p = this.state.players.get(id), d = this.dogs.find(d => d.place.id === animalId);
    if (!p || !d || gap(p, d.state) > PET_RANGE_PX + 14 || d.mode === "flee" || !this.clear(d.state, p)) return;
    this.release(d); d.cat = undefined; d.focus = id; d.socialUntil = Math.max(this.now + sec(12), this.fedUntil(d, id));
    this.set(d, "petted", "petted", 4); this.fx(d, "heart");
    Object.assign(d.state, { petter: id, petTick: this.now });
  }
  /** A treat wakes the dog, which waits for the piece, eats it off the ground, then follows the giver for a while. */
  feed(id: string, animalId: unknown, item: string): boolean {
    const p = this.state.players.get(id), d = this.dogs.find(d => d.place.id === animalId);
    if (!p || !d || gap(p, d.state) > PET_RANGE_PX + 14 || d.mode === "flee" || !this.clear(d.state, p)) return false;
    const from = Math.max(this.now, this.fedUntil(d, id));
    d.fedBy = id; d.fedUntil = Math.min(from + sec(FEED_FOLLOW.sec), this.now + sec(FEED_FOLLOW.maxSec));
    this.release(d); d.cat = undefined; d.focus = id; d.socialUntil = d.fedUntil;
    this.face(d, p); this.set(d, "petted", "sit", FEED_FOLLOW.giveSec + FEED_FOLLOW.eatSec); this.fx(d, "heart");
    d.eatFrom = this.now + sec(FEED_FOLLOW.giveSec); d.eatUntil = d.until;
    Object.assign(d.state, { treat: item, feeder: id, treatTick: this.now });
    return true;
  }
  onEmote(id: string, emote: string): void {
    if (!["heart", "hello", "thanks"].includes(emote)) return;
    const p = this.state.players.get(id); if (!p) return;
    for (const d of this.dogs) if (gap(d.state, p) <= B.notice && ["rest", "wander"].includes(d.mode) && d.state.action !== "sleep" && this.now >= d.nextSocial) this.greet(d, id);
  }
  onLeave(id: string): void { for (const d of this.dogs) { if (d.fedBy === id) d.fedBy = undefined; if (d.focus === id) this.finish(d); } }
  tick(tick: number): void {
    this.now = tick;
    for (const d of this.dogs) {
      if (d.mode === "flee") { this.move(d); if (tick >= d.until || !d.path.length) this.finish(d); continue; }
      // After a scare a fed dog goes back to the person who fed it.
      if (!d.focus && d.fedBy && this.fedUntil(d, d.fedBy) > tick) { d.focus = d.fedBy; d.socialUntil = d.fedUntil; d.mode = "follow"; d.nextPath = 0; }
      // Hissing always interrupts investigation, play or an attempted cuddle.
      const hissing = [...this.state.animals.values()].find(c => c.kind === "cat" && c.action.startsWith("hiss") && gap(c, d.state) < 100 && this.clear(d.state, c));
      if (hissing) { this.release(d); d.focus = undefined; d.cat = undefined; this.set(d, "flee", "run", 5); this.fx(d, "startle"); this.away(d, hissing); continue; }
      if (d.focus) { this.person(d); this.move(d); continue; }
      if (d.partner) { this.pair(d); this.move(d); continue; }
      if (d.cat) { this.withCat(d); this.move(d); continue; }
      if (tick >= d.nextSocial && d.state.action !== "sleep" && tick % sec(1) === 0) {
        const p = [...this.state.players].filter(([,p]) => gap(p, d.state) < B.notice).sort((a,b) => gap(a[1],d.state)-gap(b[1],d.state))[0];
        if (p) { this.greet(d, p[0]); this.person(d); this.move(d); continue; }
      }
      if (tick >= d.nextMeet && tick % sec(1) === 0 && ["rest", "wander"].includes(d.mode) && d.state.action !== "sleep") this.meet(d);
      if (d.partner || d.cat) continue;
      this.move(d);
      if (tick >= d.until) this.decide(d);
    }
  }
  private greet(d: Dog, id: string): void {
    this.release(d); d.cat = undefined; d.focus = id; d.socialUntil = this.now + sec(22); d.nextPath = 0;
    this.set(d, "approach", "walk", 22); this.fx(d, "heart");
  }
  private person(d: Dog): void {
    // With people there is no home range; the dog only walks home again once it is alone.
    const p = this.state.players.get(d.focus!), fed = this.fedUntil(d, d.focus!) > this.now;
    if (!p || gap(d.state, p) > (fed ? FEED_FOLLOW.giveUpPx : B.giveUp) || this.now >= d.socialUntil) { d.fedBy = undefined; return this.finish(d); }
    // Stay with the piece on the ground until it is eaten, even if the person steps away.
    if (this.now < d.eatUntil) { d.path = []; d.state.action = this.now >= d.eatFrom ? "eat" : "sit"; return; }
    this.face(d, p);
    // Petting reaches a little further than "near": hold still while still within petting reach instead of walking in.
    if (d.mode === "petted" && this.now < d.until && gap(d.state,p) <= PET_RANGE_PX + 14) { d.path = []; return; }
    if (gap(d.state,p) <= B.near + 8 && this.clear(d.state,p)) {
      if (d.mode !== "paw") { this.set(d, "paw", "paw", 4); this.fx(d, "heart"); }
      else if (this.now >= d.until) this.set(d, "paw", d.state.action === "paw" ? "sit" : "paw", 3);
    } else if (this.now >= d.nextPath) {
      const target = this.openNear(p, B.near - 6, d);
      d.nextPath = this.now + sec(.65);
      if (!target || !this.go(d,target,gap(d.state,p) > 80 ? B.run : B.walk,fed)) { if (!fed) return this.finish(d); }
      d.mode = d.mode === "approach" ? "approach" : "follow";
    }
  }
  private meet(d: Dog): void {
    const other = this.dogs.find(o => o !== d && !o.partner && !o.focus && !o.cat && this.now >= o.nextMeet && ["rest", "wander"].includes(o.mode) && o.state.action !== "sleep" && gap(o.state,d.state) < B.meet && this.clear(d.state,o.state));
    if (other) {
      for (const [a,b] of [[d,other],[other,d]]) { this.set(a!, "sniffDog", "sniff", 4); a!.partner = b; }
      return;
    }
    const cat = [...this.state.animals.values()].find(c => c.kind === "cat" && c.action !== "sleep" && gap(c,d.state) < B.meet && this.clear(d.state,c));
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
    if (d.state.action === "sleep") { this.set(d,"rest","stretch",2); return; }
    if (gap(d.state,d.place.home) > d.place.roamPx * .85) {
      this.set(d,"wander","walk",15); if(this.go(d,d.place.home,B.walk,true)) return;
    }
    const n=Math.random();
    if (n < .36) { this.set(d,"wander","walk",8); const q=this.randomSpot(d,d.state,160); if(q) this.go(d,q,Math.random()<.2 ? B.run : B.walk); }
    else if (n < .56) this.set(d,"rest","sit",rand(5,10));
    else if (n < .7) this.set(d,"rest","curl",rand(6,12));
    else if (n < .88) {
      const c=[...this.state.animals.values()].find(c=>c.kind==="cat" && c.action==="sleep" && gap(c,d.state)<200 && this.clear(d.state,c));
      this.set(d,c ? "cuddleApproach" : "rest",c ? "walk" : "sleep",c ? 16 : rand(20,35)); d.cat=c; d.nextPath=0;
    } else if (n < .94) {
      const alone = ![...this.state.players.values()].some(p=>gap(p,d.state)<80)
        && !this.dogs.some(other=>other!==d && gap(other.state,d.state)<B.meet);
      const howl = n < .895 && alone;
      this.set(d,"rest","bark",howl ? 3 : 1.2); this.fx(d,howl ? "howl" : "bark");
    }
    else this.set(d,"rest","stand",rand(3,6));
  }
  private fedUntil(d: Dog, id: string): number { return d.fedBy === id ? d.fedUntil : 0; }
  private finish(d: Dog): void {
    this.release(d); d.focus=undefined; d.cat=undefined; d.nextSocial=this.now+sec(10); d.nextMeet=this.now+sec(15);
    this.set(d,"rest","sit",rand(3,6));
  }
  private release(d: Dog): void {
    const p=d.partner; d.partner=undefined;
    if(p) { p.partner=undefined; p.nextMeet=this.now+sec(15); p.nextSocial=this.now+sec(5); this.set(p,"rest","sit",4); }
  }
  private set(d: Dog, mode: Mode, action: DogAction, seconds: number): void { d.eatUntil=0; d.mode=mode; d.state.action=action; d.until=this.now+sec(seconds); d.path=[]; }
  private fx(d: Dog, value: string): void { d.state.fx=value; d.state.fxTick=this.now; }
  private face(d: Dog, p: Vec2): void { d.state.facing=facingToward(p.x-d.state.x,p.y-d.state.y,d.state.facing as Facing); }
  private open(p: Vec2): boolean { const t=tileOf(p,this.grid.tileSize); return t.col>=0 && t.row>=0 && t.col<this.grid.cols && t.row<this.grid.rows && !isBlockedTile(this.grid,t.col,t.row); }
  private clear(a: Vec2,b: Vec2): boolean { const n=Math.max(1,Math.ceil(gap(a,b)/4)); for(let i=1;i<=n;i++) if(!this.open({x:a.x+(b.x-a.x)*i/n,y:a.y+(b.y-a.y)*i/n})) return false; return true; }
  /** Approach from the dog's side; reserve room around a person or sleeping cat. */
  private openNear(p: Vec2, r: number, dog?: Dog): Vec2 | undefined {
    const base = dog ? Math.atan2(dog.state.y-p.y, dog.state.x-p.x) : 0;
    for (let i=0; i<16; i++) {
      const a=base+i*Math.PI/8, q={x:p.x+Math.cos(a)*r,y:p.y+Math.sin(a)*r};
      if (!this.open(q) || (dog && !this.clear(q,p))) continue;
      if (dog && this.dogs.some(other => other!==dog && (
        gap(other.state,q)<16 || (other.path.length>0 && gap(other.path[other.path.length-1]!,q)<16)
      ))) continue;
      return q;
    }
  }
  private randomSpot(d: Dog,p: Vec2,r: number): Vec2 | undefined { for(let i=0;i<20;i++) { const a=rand(0,Math.PI*2),q={x:p.x+Math.cos(a)*r,y:p.y+Math.sin(a)*r}; if(this.open(q) && gap(q,d.place.home)<=d.place.roamPx) return q; } }
  private away(d: Dog,p: Vec2): void { const angle=Math.atan2(d.state.y-p.y,d.state.x-p.x); for(const turn of [0,.6,-.6,1.2,-1.2,Math.PI]) { const q={x:d.state.x+Math.cos(angle+turn)*140,y:d.state.y+Math.sin(angle+turn)*140}; if(this.go(d,q,B.run)) return; } }
  /** partial: a far goal is walked in legs of 32 tiles instead of being refused. */
  private go(d: Dog,p: Vec2,speed: number,partial=false): boolean {
    if(!this.open(p)) return false;
    let tiles=findPath(this.grid,tileOf(d.state,this.grid.tileSize),tileOf(p,this.grid.tileSize));
    const far=!!tiles && tiles.length>32;
    if(!tiles || (far && !partial)) return false;
    if(far) tiles=tiles.slice(0,32);
    const points=tiles.map(t=>tileCenter(t,this.grid.tileSize)); if(!far) { if(points.length) points[points.length-1]=p; else points.push(p); }
    // Check every segment, including the off-center first/last waypoint.
    let prev: Vec2=d.state; for(const q of points) { if(!this.clear(prev,q)) return false; prev=q; }
    d.path=points; d.speed=speed; return true;
  }
  private move(d: Dog): void {
    let budget=d.speed*TICK_SEC;
    while(d.path.length && budget>0) {
      const q=d.path[0]!,distance=gap(d.state,q); this.face(d,q);
      if(distance<=budget) { d.state.x=q.x; d.state.y=q.y; budget-=distance; d.path.shift(); }
      else { d.state.x+=(q.x-d.state.x)/distance*budget; d.state.y+=(q.y-d.state.y)/distance*budget; budget=0; }
      d.state.action=d.speed>=B.run ? "run" : "walk";
    }
    if (!d.path.length) {
      // No translation means no walk/run loop, including pauses between play paths.
      if (d.state.action==="walk" || d.state.action==="run") {
        d.state.action=d.mode==="cat" || d.mode==="sniffDog" ? "sniff" : d.mode==="cuddle" ? "sleep" : "stand";
      }
      if (d.mode==="wander") d.until=this.now;
    }
  }
}
