import { AFFECTION, AFFECTION_DECAY, TICK_RATE, affectionLevel, decayedPoints, type AffectionMessage } from "@park/shared";
import type { AffectionRepo, AffectionRow } from "../db";
import { createLogger } from "../logger";
import type { ParkState } from "../schema/ParkState";
import { dayOf } from "./stats";

const log = createLogger("affection");
const DAY_MS = 86_400_000;

type Reason = NonNullable<AffectionMessage["gain"]>["reason"];

interface Member {
  userId: number;
  /** DB 에서 다 읽기 전에는 null (그동안 오른 건 버린다) */
  rows: Map<string, AffectionRow> | null;
  /** 동물 id → 곁에 함께 있은 초 (1분이 차면 nearMin 만큼 오른다) */
  near: Map<string, number>;
  /** 동물 id → 쓰다듬기로 마지막으로 오른 틱 */
  petTick: Map<string, number>;
  /** 동물 id → seenPx 안에 계속 있은 초 (seenSec 이 차면 만났다) */
  seeing: Map<string, number>;
  /** 이번 접속에 이미 만난 동물 */
  seen: Set<string>;
  /** 오랜만에 다시 만날 동물 → 못 본 날수 (들어올 때 정하고, 이번 접속 내내 그 동물의 첫 인사가 커진다) */
  reunion: Map<string, number>;
  /** 1일 단짝권: until 까지 이 동물은 단짝(AFFECTION.max)으로 친다 (DB 점수는 그대로) */
  bond: { animal: string; until: number } | null;
}

/**
 * 애정도 (A-1). 계정마다 동물마다 0–AFFECTION.max 를 DB 에 남긴다.
 * 간식을 받아먹거나 쓰다듬기를 받아 주거나 곁에 함께 있으면 오르고, 한 동물에게서 하루 dailyCap 까지만 오른다.
 * 들어오면 전부, 오를 때마다 그 사람에게만 알린다 (MSG.affection)
 */
export class AffectionSystem {
  private readonly members = new Map<string, Member>();
  /** 오늘(서버 시간대)이 끝나는 시각 캐시 */
  private dayEnd = { day: "", at: 0 };

  constructor(
    private readonly state: ParkState,
    private readonly repo: AffectionRepo | undefined,
    private readonly sendRaw: (sessionId: string, msg: AffectionMessage) => void,
    private readonly now: () => number = Date.now,
  ) {}

  /** 보내기 전에 단짝권 동물은 단짝 점수로 */
  private send(sessionId: string, msg: AffectionMessage): void {
    const b = this.bondOf(this.members.get(sessionId));
    if (b && msg.points[b.animal] !== undefined) msg.points[b.animal] = Math.max(msg.points[b.animal]!, AFFECTION.max);
    this.sendRaw(sessionId, msg);
  }

  private bondOf(m: Member | undefined): Member["bond"] {
    return m?.bond && this.now() < m.bond.until ? m.bond : null;
  }

  /** 1일 단짝권을 쓰거나(bond) 끝남(null): 전부 다시 보낸다 */
  setBond(sessionId: string, bond: { animal: string; until: number } | null): void {
    const m = this.members.get(sessionId);
    if (!m) return;
    m.bond = bond;
    if (m.rows) this.send(sessionId, this.everything(m));
  }

  join(sessionId: string, userId: number): void {
    const member: Member = { userId, rows: null, near: new Map(), petTick: new Map(), seeing: new Map(), seen: new Set(), reunion: new Map(), bond: null };
    this.members.set(sessionId, member);
    if (!this.repo) { member.rows = new Map(); return; }
    this.repo.list(userId).then(
      (rows) => {
        if (this.members.get(sessionId) !== member) return;
        member.rows = new Map(rows.map((r) => [r.animal, r]));
        // 오래 못 만났으면 줄어든 점수로 (DB 에는 만날 때 남긴다), ♥3 이상을 2일 넘게 못 봤으면 다시 만날 때 크게 반긴다
        const decayed: Record<string, number> = {}, at = this.now();
        for (const r of member.rows.values()) this.applyAway(member, r, at, decayed);
        this.send(sessionId, { ...this.everything(member), ...(Object.keys(decayed).length > 0 && { decayed }) });
      },
      (err) => log.error(`list #${userId}: ${String(err)}`),
    );
  }

  /** 마지막으로 만난 뒤 지난 시간만큼 줄이고, 오랜만이면 다시 만나기를 준비한다 */
  private applyAway(m: Member, r: AffectionRow, at: number, decayed?: Record<string, number>): void {
    const before = r.points;
    r.points = decayedPoints(r.points, r.seenAt, at);
    if (r.points < before) { if (decayed) decayed[r.animal] = before - r.points; log.info(`#${m.userId} ${r.animal} ${before} → ${r.points} (못 만난 지 ${((at - r.seenAt) / DAY_MS).toFixed(1)}일)`); }
    const days = r.seenAt ? Math.floor((at - r.seenAt) / DAY_MS) : 0;
    if (days >= AFFECTION_DECAY.reunionDays && affectionLevel(r.points) >= AFFECTION_DECAY.reunionLevel) m.reunion.set(r.animal, days);
    else m.reunion.delete(r.animal);
  }

  /** 이번 접속에 이 동물과 오랜만에 다시 만나는 중인지 (동물이 첫 인사를 크게 한다) */
  isReunion(sessionId: string, animal: string): boolean {
    return this.members.get(sessionId)?.reunion.has(animal) ?? false;
  }

  /** 만났다 (가까이 있거나 쓰다듬기·간식): 이번 접속에 처음이면 마지막으로 만난 시각을 남기고, 오랜만이면 알린다 */
  private meet(sessionId: string, m: Member, animal: string): void {
    if (!m.rows || m.seen.has(animal)) return;
    m.seen.add(animal);
    const row = m.rows.get(animal);
    if (!row) return; // 아직 친해진 적 없는 동물
    const at = this.now();
    row.seenAt = at;
    this.repo?.save(m.userId, { ...row }, at).catch((err) => log.error(`save #${m.userId} ${animal}: ${String(err)}`));
    const days = m.reunion.get(animal);
    if (days !== undefined) log.info(`#${m.userId} ${animal} 다시 만남 (${days}일 만에)`);
    this.send(sessionId, { points: { [animal]: row.points }, seen: { [animal]: at }, ...(days !== undefined && { reunion: { animal, days } }) });
  }

  leave(sessionId: string): void {
    this.members.delete(sessionId);
  }

  /** 다시 접속(새로고침 등)한 사람에게 전부 다시 보낸다. 아직 DB 에서 읽는 중이면 읽은 뒤 join 이 보낸다 */
  resend(sessionId: string): void {
    const m = this.members.get(sessionId);
    if (m?.rows) this.send(sessionId, this.everything(m));
  }

  /** 개발 서버 시험 도구: 점수를 정하거나(points) 오늘 오른 양을 0 으로. 바꾼 뒤 전부 다시 보낸다 */
  devSet(sessionId: string, animal: string, change: { points?: number; resetToday?: boolean; awayDays?: number }): void {
    const m = this.members.get(sessionId);
    if (!m?.rows || !this.state.animals.has(animal)) return;
    const at = this.now(), day = dayOf(at);
    const row = m.rows.get(animal) ?? { animal, points: 0, day, today: 0, seenAt: at };
    if (change.points !== undefined) { row.points = Math.max(0, Math.min(AFFECTION.max, Math.round(change.points))); row.seenAt = at; }
    if (change.resetToday) { row.day = day; row.today = 0; }
    // days 일 동안 못 만난 것으로: 그만큼 줄이고, 다시 들어온 것처럼 다시 만나기를 준비
    if (change.awayDays !== undefined) {
      row.seenAt = at - change.awayDays * DAY_MS;
      m.seen.delete(animal); m.seeing.delete(animal);
      const decayed: Record<string, number> = {};
      this.applyAway(m, row, at, decayed);
      m.rows.set(animal, row);
      this.repo?.save(m.userId, { ...row }, at).catch((err) => log.error(`save #${m.userId} ${animal}: ${String(err)}`));
      this.send(sessionId, { ...this.everything(m), decayed });
      return;
    }
    m.rows.set(animal, row);
    this.repo?.save(m.userId, { ...row }, at).catch((err) => log.error(`save #${m.userId} ${animal}: ${String(err)}`));
    log.info(`dev #${m.userId} ${animal} → ${row.points} (today ${row.today})`);
    this.send(sessionId, this.everything(m));
  }

  /** 들어올 때 보내는 것: 모든 점수와 오늘 오른 양 */
  private everything(m: Member): AffectionMessage {
    const at = this.now(), day = dayOf(at), rows = [...m.rows!.values()];
    const today = Object.fromEntries(rows.filter((r) => r.day === day && r.today > 0).map((r) => [r.animal, r.today]));
    const seen = Object.fromEntries(rows.filter((r) => r.seenAt > 0).map((r) => [r.animal, r.seenAt]));
    const points: Record<string, number> = Object.fromEntries(rows.map((r) => [r.animal, r.points]));
    const bond = this.bondOf(m);
    if (bond) points[bond.animal] = Math.max(points[bond.animal] ?? 0, AFFECTION.max);
    return { points, today, todayUntil: this.todayUntil(at), seen, bond: bond ? { ...bond } : null };
  }

  /** at 이 속한 날(서버 시간대 dayOf)이 끝나는 시각: 15분씩 넘겨 보다가 1분씩 */
  private todayUntil(at: number): number {
    const day = dayOf(at);
    if (this.dayEnd.day === day) return this.dayEnd.at;
    let t = at - (at % 60_000);
    while (dayOf(t + 900_000) === day) t += 900_000;
    while (dayOf(t) === day) t += 60_000;
    this.dayEnd = { day, at: t };
    return t;
  }

  /** 지금 애정도 (아직 못 읽었으면 0) */
  pointsOf(sessionId: string, animal: string): number {
    const m = this.members.get(sessionId), real = m?.rows?.get(animal)?.points ?? 0;
    return this.bondOf(m)?.animal === animal ? AFFECTION.max : real;
  }

  /** DB 에 있는 진짜 애정도 (단짝권 빼고) */
  realPointsOf(sessionId: string, animal: string): number {
    return this.members.get(sessionId)?.rows?.get(animal)?.points ?? 0;
  }

  /** 간식을 받아먹음 (좋아하는 간식이면 더) */
  fed(sessionId: string, animal: string, favorite = false): void {
    this.add(sessionId, animal, AFFECTION.feed + (favorite ? AFFECTION.favorite : 0), favorite ? "favorite" : "feed");
  }

  /** 쓰다듬기를 받아 줌. 같은 동물을 연달아 쓰다듬으면 petCooldownSec 에 한 번만 오른다 */
  petted(sessionId: string, animal: string): void {
    const m = this.members.get(sessionId);
    if (!m) return;
    const last = m.petTick.get(animal);
    if (last !== undefined && this.state.tick - last < AFFECTION.petCooldownSec * TICK_RATE) return;
    m.petTick.set(animal, this.state.tick);
    this.add(sessionId, animal, AFFECTION.pet, "pet");
  }

  /** 1초마다: 사람마다 곁(nearPx 안)에 있는 동물과 함께한 시간을 센다 */
  tick(tick: number): void {
    if (tick % TICK_RATE !== 0) return;
    for (const [sessionId, m] of this.members) {
      // 단짝권 시간이 지나면 원래 애정도로 (이름 되돌리기는 BondTickets.sweep)
      if (m.bond && this.now() >= m.bond.until) this.setBond(sessionId, null);
      const p = this.state.players.get(sessionId);
      if (!p || !m.rows) continue;
      for (const [id, a] of this.state.animals) {
        const d = Math.hypot(a.x - p.x, a.y - p.y);
        if (!m.seen.has(id)) {
          const s = d <= AFFECTION_DECAY.seenPx ? (m.seeing.get(id) ?? 0) + 1 : 0;
          m.seeing.set(id, s);
          if (s >= AFFECTION_DECAY.seenSec) this.meet(sessionId, m, id);
        }
        if (d > AFFECTION.nearPx) continue;
        const sec = (m.near.get(id) ?? 0) + 1;
        if (sec < 60) { m.near.set(id, sec); continue; }
        m.near.set(id, 0);
        this.add(sessionId, id, AFFECTION.nearMin, "near");
      }
    }
  }

  private add(sessionId: string, animal: string, amount: number, reason: Reason): void {
    const m = this.members.get(sessionId);
    if (!m?.rows || !this.state.animals.has(animal)) return;
    this.meet(sessionId, m, animal);
    const at = this.now(), day = dayOf(at);
    const row = m.rows.get(animal) ?? { animal, points: 0, day, today: 0, seenAt: at };
    if (row.day !== day) { row.day = day; row.today = 0; }
    const gained = Math.min(amount, AFFECTION.dailyCap - row.today, AFFECTION.max - row.points);
    if (gained <= 0) {
      // 더 오르지 않아도 함께 있었으니 만난 시각은 새로 (한 시간에 한 번만 남긴다)
      if (m.rows.has(animal) && at - row.seenAt > 3_600_000) { row.seenAt = at; this.repo?.save(m.userId, { ...row }, at).catch((err) => log.error(`save #${m.userId} ${animal}: ${String(err)}`)); }
      return;
    }
    const level = affectionLevel(row.points);
    row.points += gained; row.today += gained; row.seenAt = at;
    m.rows.set(animal, row);
    this.repo?.save(m.userId, { ...row }, at).catch((err) => log.error(`save #${m.userId} ${animal}: ${String(err)}`));
    this.send(sessionId, { points: { [animal]: row.points }, gain: { animal, amount: gained, reason, capped: row.today >= AFFECTION.dailyCap }, today: { [animal]: row.today }, todayUntil: this.todayUntil(at) });
    if (affectionLevel(row.points) !== level) log.info(`#${m.userId} ${animal} → ${row.points} (♥${affectionLevel(row.points)})`);
  }
}
