import { ANIMAL_NAME, checkNicknameFormat, normalizeNickname, type NameAnimalError } from "@park/shared";
import type { AnimalNameRepo, AnimalNameRow } from "../db";
import { createLogger } from "../logger";
import { isBannedNickname } from "../nickname/filter";

const log = createLogger("animal-names");
const DAY_MS = 86_400_000;

/** 이름 짓기 결과 (성공이면 지은 줄, 실패면 이유) */
export type RenameResult = { ok: true; row: AnimalNameRow } | { ok: false; error: NameAnimalError; daysLeft?: number };

/**
 * 동물 이름 (A-4). 서버 하나에 하나: 모든 채널(방)이 같은 이름을 보고, 바뀌면 구독한 방마다 알린다.
 * 단짝(♥5)만 지을 수 있고, 지은 사람이 주인이다. 이름과 주인은 다른 단짝이 새로 지을 때까지 그대로 (2026-12-23).
 * 지은 뒤 ANIMAL_NAME.holdDays 동안은 다른 단짝도 못 바꾸고(보호 기간), 그 뒤에는 다른 단짝이 새로 지으면 그 사람이 새 주인.
 * 주인은 언제든 이름을 고칠 수 있다. 보호 기간 안에 고치면 기간은 늘지 않고, 지난 뒤 고치면 그때부터 다시 보호
 */
export class AnimalNames {
  private readonly rows = new Map<string, AnimalNameRow>();
  private readonly listeners = new Set<(animal: string, row: AnimalNameRow | undefined) => void>();
  /** DB 에서 다 읽으면 끝난다 (그 전에 들어온 방은 끝난 뒤 전부 받는다) */
  readonly ready: Promise<void>;

  constructor(private readonly repo?: AnimalNameRepo, private readonly now: () => number = Date.now) {
    this.ready = (repo?.list() ?? Promise.resolve([])).then(
      (rows) => { for (const r of rows) this.rows.set(r.animal, r); },
      (err) => log.error(`list: ${String(err)}`),
    );
  }

  get(animal: string): AnimalNameRow | undefined {
    return this.rows.get(animal);
  }

  all(): AnimalNameRow[] {
    return [...this.rows.values()];
  }

  /** 보호 기간이 끝나는 시각 (ms). 이 뒤로는 다른 단짝이 새로 지을 수 있다 (이름·주인은 그대로) */
  heldUntil(row: AnimalNameRow): number {
    return row.heldFrom + ANIMAL_NAME.holdDays * DAY_MS;
  }

  /** 지금 주인 (계정 id). 이름이 없으면 undefined. 다른 단짝이 새로 지을 때까지 그대로 */
  ownerOf(animal: string): number | undefined {
    return this.rows.get(animal)?.ownerId;
  }

  /** 바뀔 때마다 부른다 (row 가 없으면 이름이 지워짐). 돌려준 함수로 그만 듣기 */
  subscribe(fn: (animal: string, row: AnimalNameRow | undefined) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 이름 짓기. best = 이 사람이 그 동물의 단짝(♥5)인지 (애정도는 방이 안다) */
  rename(animal: string, raw: string, user: { id: number; nickname: string }, best: boolean): RenameResult {
    if (!best) return { ok: false, error: "NAME_NOT_BEST" };
    const name = normalizeNickname(String(raw).slice(0, 40));
    const format = checkNicknameFormat(name);
    if (format) return { ok: false, error: format };
    if (isBannedNickname(name)) return { ok: false, error: "NICKNAME_BANNED" };
    const at = this.now(), old = this.rows.get(animal), held = old && at < this.heldUntil(old);
    if (held && old.ownerId !== user.id) return { ok: false, error: "NAME_HELD", daysLeft: Math.ceil((this.heldUntil(old) - at) / DAY_MS) };
    if (old && old.name === name && (held || old.ownerId === user.id)) return { ok: false, error: "NAME_SAME" };
    // 주인이 보호 기간 안에 고치면 기간은 그대로, 아니면(새 주인·기간 지난 뒤) 지금부터
    const row: AnimalNameRow = { animal, name, ownerId: user.id, ownerNick: user.nickname, namedAt: at, heldFrom: held ? old.heldFrom : at };
    this.rows.set(animal, row);
    this.repo?.save({ ...row }).catch((err) => log.error(`save ${animal}: ${String(err)}`));
    log.info(`${animal} → ${name} by #${user.id}`);
    for (const fn of this.listeners) fn(animal, row);
    return { ok: true, row };
  }

  /** 이름 지키기: 주인이 보호 기간이 끝난 뒤 지금 이름 그대로 지금부터 다시 보호 (단짝이어야) */
  keep(animal: string, user: { id: number; nickname: string }, best: boolean): RenameResult {
    const old = this.rows.get(animal), at = this.now();
    if (!old) return { ok: false, error: "NAME_UNKNOWN" };
    if (old.ownerId !== user.id) return { ok: false, error: "NAME_NOT_OWNER" };
    if (!best) return { ok: false, error: "NAME_NOT_BEST" };
    if (at < this.heldUntil(old)) return { ok: false, error: "NAME_KEEP_EARLY", daysLeft: Math.ceil((this.heldUntil(old) - at) / DAY_MS) };
    const row: AnimalNameRow = { ...old, ownerNick: user.nickname, heldFrom: at };
    this.rows.set(animal, row);
    this.repo?.save({ ...row }).catch((err) => log.error(`save ${animal}: ${String(err)}`));
    log.info(`${animal} ${row.name} kept by #${user.id}`);
    for (const fn of this.listeners) fn(animal, row);
    return { ok: true, row };
  }

  /** 1일 단짝권이 끝나 단짝권으로 지은 이름을 되돌림: 그 전 이름(없었으면 지움)으로 */
  restore(animal: string, prev: AnimalNameRow | null): void {
    if (prev) { this.rows.set(animal, { ...prev }); this.repo?.save({ ...prev }).catch((err) => log.error(`save ${animal}: ${String(err)}`)); }
    else { this.rows.delete(animal); this.repo?.remove(animal).catch((err) => log.error(`remove ${animal}: ${String(err)}`)); }
    log.info(`${animal} restored → ${prev ? prev.name : "(이름 없음)"}`);
    for (const fn of this.listeners) fn(animal, prev ?? undefined);
  }

  /** 개발 서버 시험 도구: 보호 기간 끝내기(expire, 이름·주인은 그대로, 다른 단짝이 새로 지을 수 있게) 또는 이름 지우기(remove). 이름이 없으면 false */
  devEdit(animal: string, op: "expire" | "remove"): boolean {
    const old = this.rows.get(animal);
    if (!old) return false;
    if (op === "expire") {
      const row = { ...old, heldFrom: Math.min(old.heldFrom, this.now() - ANIMAL_NAME.holdDays * DAY_MS) };
      this.rows.set(animal, row);
      this.repo?.save({ ...row }).catch((err) => log.error(`save ${animal}: ${String(err)}`));
      for (const fn of this.listeners) fn(animal, row);
    } else {
      this.rows.delete(animal);
      this.repo?.remove(animal).catch((err) => log.error(`remove ${animal}: ${String(err)}`));
      for (const fn of this.listeners) fn(animal, undefined);
    }
    log.info(`dev ${animal} ${op}`);
    return true;
  }
}
