import { BOND_TICKET, type BondError } from "@park/shared";
import type { BondRepo, BondRow } from "../db";
import { createLogger } from "../logger";
import type { AnimalNames } from "./animalNames";

const log = createLogger("bond");

export type ClaimResult = { ok: true; row: BondRow } | { ok: false; error: BondError };

/**
 * 1일 단짝권 (첫걸음 퀘스트 보상). 서버 하나에 하나 (모든 채널 공통).
 * 계정마다 한 번, 고른 동물과 BOND_TICKET.hours 동안 단짝으로 친다 (애정도 점수는 건드리지 않고 방의 AffectionSystem 이 보이는 값만 올린다).
 * 단짝권으로 이름을 지었으면, 끝날 때 그 이름이 아직 그 사람 것이면 짓기 전 이름으로 되돌린다
 */
export class BondTickets {
  /** userId → 아직 정리 안 된 단짝권 */
  private readonly rows = new Map<number, BondRow>();
  private readonly listeners = new Set<(row: BondRow) => void>();
  private readonly claiming = new Set<number>();
  readonly ready: Promise<void>;

  constructor(private readonly repo: BondRepo | undefined, private readonly names: AnimalNames | undefined, private readonly now: () => number = Date.now) {
    this.ready = (repo?.active() ?? Promise.resolve([])).then(
      (rows) => { for (const r of rows) this.rows.set(r.userId, r); },
      (err) => log.error(`list: ${String(err)}`),
    );
  }

  /** 지금 쓰는 중인 단짝권 (끝났으면 undefined) */
  activeOf(userId: number): BondRow | undefined {
    const r = this.rows.get(userId);
    return r && !r.done && this.now() < r.until ? r : undefined;
  }

  /** 이 계정이 이미 썼는지 (쓰는 중 포함) */
  async used(userId: number): Promise<boolean> {
    if (this.rows.has(userId)) return true;
    return !!(await this.repo?.get(userId));
  }

  /** 끝날 때마다 부른다 (방이 그 사람 화면을 원래 애정도로) */
  subscribe(fn: (row: BondRow) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 단짝권 쓰기. alreadyBest = 이미 진짜 단짝이라 쓸 필요 없음 */
  async claim(userId: number, animal: string, alreadyBest: boolean): Promise<ClaimResult> {
    if (alreadyBest) return { ok: false, error: "BOND_ALREADY_BEST" };
    if (this.claiming.has(userId)) return { ok: false, error: "BOND_BUSY" };
    this.claiming.add(userId);
    try {
      if (await this.used(userId)) return { ok: false, error: "BOND_USED" };
      const at = this.now();
      const row: BondRow = { userId, animal, grantedAt: at, until: at + BOND_TICKET.hours * 3_600_000, named: false, prevName: null, done: false };
      if (this.repo && !(await this.repo.create(row))) return { ok: false, error: "BOND_USED" };
      this.rows.set(userId, row);
      log.info(`#${userId} → ${animal} 단짝권 (${BOND_TICKET.hours}시간)`);
      return { ok: true, row };
    } finally {
      this.claiming.delete(userId);
    }
  }

  /** 이름 짓기 직전: 단짝권으로 처음 짓는 거면 지금 이름을 남겨 둔다 (끝날 때 되돌리려고) */
  beforeRename(userId: number, animal: string): void {
    const r = this.activeOf(userId);
    if (!r || r.animal !== animal || r.named) return;
    r.named = true; r.prevName = this.names?.get(animal) ?? null;
    this.repo?.save({ ...r }).catch((err) => log.error(`save #${userId}: ${String(err)}`));
  }

  /** 개발 서버 시험 도구: 지금 끝내기(end, 정리까지) 또는 아예 지워서 다시 쓸 수 있게(reset) */
  async devEdit(userId: number, op: "end" | "reset"): Promise<void> {
    const r = this.rows.get(userId);
    if (r) { r.until = Math.min(r.until, this.now()); this.sweep(); }
    if (op === "reset") await this.repo?.remove(userId);
    log.info(`dev #${userId} bond ${op}`);
  }

  /** 끝난 단짝권 정리 (주기적으로): 단짝권으로 지은 이름이 아직 그 사람 것이면 되돌리고 알린다 */
  sweep(): void {
    const at = this.now();
    for (const r of [...this.rows.values()]) {
      if (r.done || at < r.until) continue;
      if (r.named && this.names) {
        const cur = this.names.get(r.animal);
        if (cur && cur.ownerId === r.userId && cur.namedAt >= r.grantedAt) this.names.restore(r.animal, r.prevName);
      }
      r.done = true; this.rows.delete(r.userId);
      this.repo?.save({ ...r }).catch((err) => log.error(`save #${r.userId}: ${String(err)}`));
      log.info(`#${r.userId} ${r.animal} 단짝권 끝`);
      for (const fn of this.listeners) fn(r);
    }
  }
}
