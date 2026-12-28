import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import BetterSqlite3 from "better-sqlite3";
import { DEFAULT_APPEARANCE, readAppearance } from "@park/shared";
import { createLogger } from "../logger";
import { type AffectionRepo, type AnimalNameRepo, type AnimalNameRow, type BondRepo, type BondRow, type Database, type DexRepo, type NewUser, type RaceRepo, type StatsRepo, type User, type UserRepo } from "./types";

const log = createLogger("db");

/**
 * 마이그레이션. 순서대로 한 번씩만 실행되고, 실행한 개수는 PRAGMA user_version 에 남는다.
 * **이미 배포한 항목은 고치지 말고** 새 항목을 뒤에 추가한다.
 */
const MIGRATIONS: readonly string[] = [
  // 1: 계정 (3-1)
  `CREATE TABLE users (
     id            INTEGER PRIMARY KEY AUTOINCREMENT,
     nickname      TEXT    NOT NULL,
     nickname_key  TEXT    NOT NULL UNIQUE,
     pin_hash      TEXT    NOT NULL,
     gender        TEXT    NOT NULL,
     outfit        TEXT    NOT NULL,
     created_at    INTEGER NOT NULL
   ) STRICT`,
  // 2: 얼굴 선택. 예전 계정은 '' (읽을 때 옷에 맞는 얼굴로 채움)
  `ALTER TABLE users ADD COLUMN face TEXT NOT NULL DEFAULT ''`,
  // 3: 통계 (7-3). 방문(들어옴~나감)과 날짜별 간식 완성 개수
  `CREATE TABLE visits (
     id         INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id    INTEGER NOT NULL,
     day        TEXT    NOT NULL,
     joined_at  INTEGER NOT NULL,
     left_at    INTEGER
   ) STRICT;
   CREATE INDEX visits_day ON visits (day);
   CREATE TABLE snack_counts (
     day    TEXT    NOT NULL,
     item   TEXT    NOT NULL,
     count  INTEGER NOT NULL,
     PRIMARY KEY (day, item)
   ) STRICT`,
  // 4: 얼음썰매 레이스 랭킹 (8-19). 계정마다 최고 기록 하나, 이름은 랭킹 등록 창에서 쓴 것
  `CREATE TABLE ice_race_records (
     user_id  INTEGER PRIMARY KEY,
     name     TEXT    NOT NULL,
     time_ms  INTEGER NOT NULL,
     at       INTEGER NOT NULL
   ) STRICT;
   CREATE INDEX ice_race_records_time ON ice_race_records (time_ms, at)`,
  // 5: 닉네임은 화면 이름일 뿐 계정마다 유일하지 않다 (손님은 userId + 비밀값으로 들어오고, 중복은 접속한 사람끼리만 막는다)
  `CREATE TABLE users_new (
     id            INTEGER PRIMARY KEY AUTOINCREMENT,
     nickname      TEXT    NOT NULL,
     nickname_key  TEXT    NOT NULL,
     pin_hash      TEXT    NOT NULL,
     gender        TEXT    NOT NULL,
     outfit        TEXT    NOT NULL,
     created_at    INTEGER NOT NULL,
     face          TEXT    NOT NULL DEFAULT ''
   ) STRICT;
   INSERT INTO users_new (id, nickname, nickname_key, pin_hash, gender, outfit, created_at, face)
     SELECT id, nickname, nickname_key, pin_hash, gender, outfit, created_at, face FROM users;
   DROP TABLE users;
   ALTER TABLE users_new RENAME TO users;
   CREATE INDEX users_nickname_key ON users (nickname_key)`,
  // 6: 동물 도감. 계정마다 쓰다듬어 준 동물 (맵의 동물 id), 처음 만난 시각
  `CREATE TABLE animal_dex (
     user_id  INTEGER NOT NULL,
     animal   TEXT    NOT NULL,
     at       INTEGER NOT NULL,
     PRIMARY KEY (user_id, animal)
   ) STRICT`,
  // 7: 애정도. 계정마다 동물마다 점수, 하루 상한을 세려고 마지막으로 오른 날짜(STATS_TZ)와 그날 오른 양
  `CREATE TABLE animal_affection (
     user_id     INTEGER NOT NULL,
     animal      TEXT    NOT NULL,
     points      INTEGER NOT NULL,
     day         TEXT    NOT NULL,
     today       INTEGER NOT NULL,
     updated_at  INTEGER NOT NULL,
     PRIMARY KEY (user_id, animal)
   ) STRICT`,
  // 8: 동물 이름 (모든 채널 공통). 지은 사람(주인)은 held_from 부터 ANIMAL_NAME.holdDays 동안
  `CREATE TABLE animal_names (
     animal      TEXT    PRIMARY KEY,
     name        TEXT    NOT NULL,
     owner_id    INTEGER NOT NULL,
     owner_nick  TEXT    NOT NULL,
     named_at    INTEGER NOT NULL,
     held_from   INTEGER NOT NULL
   ) STRICT`,
  // 9: 좋아하는 간식을 알아낸 친구 (A-5b). 계정마다, 그 동물에게 좋아하는 간식을 처음 먹인 시각
  `CREATE TABLE animal_favorite_known (
     user_id  INTEGER NOT NULL,
     animal   TEXT    NOT NULL,
     at       INTEGER NOT NULL,
     PRIMARY KEY (user_id, animal)
   ) STRICT`,
  // 10: 애정도에 마지막으로 만난 시각 (A-5c 줄어들기·다시 만나기). 있던 줄은 마지막으로 오른 시각으로
  `ALTER TABLE animal_affection ADD COLUMN seen_at INTEGER NOT NULL DEFAULT 0;
   UPDATE animal_affection SET seen_at = updated_at`,
  // 11: 1일 단짝권 (첫걸음 퀘스트 보상, 계정마다 한 번). prev_name = 단짝권으로 이름을 짓기 직전의 이름 JSON (없었으면 'null')
  `CREATE TABLE bond_tickets (
     user_id     INTEGER PRIMARY KEY,
     animal      TEXT    NOT NULL,
     granted_at  INTEGER NOT NULL,
     until       INTEGER NOT NULL,
     named       INTEGER NOT NULL DEFAULT 0,
     prev_name   TEXT,
     done        INTEGER NOT NULL DEFAULT 0
   ) STRICT`,
];

interface UserRow {
  id: number;
  nickname: string;
  nickname_key: string;
  pin_hash: string;
  gender: string;
  face: string;
  outfit: string;
  created_at: number;
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    nickname: row.nickname,
    nicknameKey: row.nickname_key,
    pinHash: row.pin_hash,
    // 목록에서 빠진 얼굴·옷이면 기본값 (응답할 때 api toAuthUser 가 성별 기본값으로 다시 맞춘다)
    ...(readAppearance(row) ?? { ...DEFAULT_APPEARANCE, gender: row.gender === "female" ? "female" : "male" }),
    createdAt: row.created_at,
  };
}

export function openSqlite(path: string): Database {
  mkdirSync(dirname(path), { recursive: true });
  const db = new BetterSqlite3(path);
  // WAL: 읽기와 쓰기가 서로 막지 않음. 폰의 느린 저장장치에서도 쓰기가 빠르다
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);

  const findByKey = db.prepare<[string], UserRow>("SELECT * FROM users WHERE nickname_key = ?");
  const findById = db.prepare<[number], UserRow>("SELECT * FROM users WHERE id = ?");
  const insert = db.prepare<[string, string, string, string, string, string, number]>(
    "INSERT INTO users (nickname, nickname_key, pin_hash, gender, face, outfit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  const updateNickname = db.prepare<[string, string, number]>("UPDATE users SET nickname = ?, nickname_key = ? WHERE id = ?");
  const updatePinHash = db.prepare<[string, number]>("UPDATE users SET pin_hash = ? WHERE id = ?");

  const users: UserRepo = {
    async findByNicknameKey(key) {
      const row = findByKey.get(key);
      return row ? toUser(row) : undefined;
    },
    async findById(id) {
      const row = findById.get(id);
      return row ? toUser(row) : undefined;
    },
    async create(u: NewUser) {
      const createdAt = Date.now();
      const { lastInsertRowid } = insert.run(u.nickname, u.nicknameKey, u.pinHash, u.gender, u.face, u.outfit, createdAt);
      return { ...u, id: Number(lastInsertRowid), createdAt };
    },
    async updateNickname(id, nickname, key) {
      updateNickname.run(nickname, key, id);
    },
    async updatePinHash(id, pinHash) {
      updatePinHash.run(pinHash, id);
    },
  };

  // 서버가 갑자기 꺼져서 끝나지 않은 방문은 체류 시간을 알 수 없으므로 0 으로 닫는다 (평균에서 빠짐)
  const orphaned = db.prepare("UPDATE visits SET left_at = joined_at WHERE left_at IS NULL").run().changes;
  if (orphaned > 0) log.info(`closed ${orphaned} unfinished visits from the previous run`);

  const insertVisit = db.prepare<[number, string, number]>("INSERT INTO visits (user_id, day, joined_at) VALUES (?, ?, ?)");
  const endVisit = db.prepare<[number, number]>("UPDATE visits SET left_at = ? WHERE id = ?");
  const resumeVisit = db.prepare<[number]>("UPDATE visits SET left_at = NULL WHERE id = ?");
  const addSnack = db.prepare<[string, string]>(
    "INSERT INTO snack_counts (day, item, count) VALUES (?, ?, 1) ON CONFLICT (day, item) DO UPDATE SET count = count + 1",
  );
  const visitSummary = db.prepare<[number, string], { visitors: number; visits: number; avg_ms: number | null }>(
    `SELECT COUNT(DISTINCT user_id) AS visitors, COUNT(*) AS visits,
            AVG(CASE WHEN left_at IS NULL THEN ? - joined_at WHEN left_at > joined_at THEN left_at - joined_at END) AS avg_ms
       FROM visits WHERE day = ?`,
  );
  const snackSummary = db.prepare<[string], { item: string; count: number }>("SELECT item, count FROM snack_counts WHERE day = ? ORDER BY count DESC, item");

  const stats: StatsRepo = {
    async startVisit(userId, day, at) {
      return Number(insertVisit.run(userId, day, at).lastInsertRowid);
    },
    async endVisit(visitId, at) {
      endVisit.run(at, visitId);
    },
    async resumeVisit(visitId) {
      resumeVisit.run(visitId);
    },
    async addSnack(day, item) {
      addSnack.run(day, item);
    },
    async daySummary(day, now) {
      const v = visitSummary.get(now, day)!;
      return { day, visitors: v.visitors, visits: v.visits, avgStaySec: Math.round((v.avg_ms ?? 0) / 1000), snacks: snackSummary.all(day) };
    },
  };

  const findRecord = db.prepare<[number], { time_ms: number; at: number }>("SELECT time_ms, at FROM ice_race_records WHERE user_id = ?");
  const putRecord = db.prepare<[number, string, number, number]>(
    "INSERT INTO ice_race_records (user_id, name, time_ms, at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET name = excluded.name, time_ms = excluded.time_ms, at = excluded.at",
  );
  const renameRecord = db.prepare<[string, number]>("UPDATE ice_race_records SET name = ? WHERE user_id = ?");
  const rankOf = db.prepare<[number, number, number], { ahead: number }>(
    "SELECT COUNT(*) AS ahead FROM ice_race_records WHERE time_ms < ? OR (time_ms = ? AND at < ?)",
  );

  const topRecords = db.prepare<[number], { name: string; time_ms: number }>("SELECT name, time_ms FROM ice_race_records ORDER BY time_ms, at LIMIT ?");
  const findMine = db.prepare<[number], { name: string; time_ms: number; at: number }>("SELECT name, time_ms, at FROM ice_race_records WHERE user_id = ?");
  const countRecords = db.prepare<[], { n: number }>("SELECT COUNT(*) AS n FROM ice_race_records");

  const races: RaceRepo = {
    async submit(userId, name, timeMs, at) {
      return db.transaction(() => {
        const old = findRecord.get(userId), saved = !old || timeMs < old.time_ms;
        if (saved) putRecord.run(userId, name, timeMs, at); else renameRecord.run(name, userId);
        const best = saved ? { time_ms: timeMs, at } : old!;
        return { best: best.time_ms, rank: rankOf.get(best.time_ms, best.time_ms, best.at)!.ahead + 1, saved };
      })();
    },
    async top(limit) {
      return topRecords.all(limit).map((r, i) => ({ rank: i + 1, name: r.name, time: r.time_ms }));
    },
    async mine(userId) {
      const r = findMine.get(userId);
      return r ? { rank: rankOf.get(r.time_ms, r.time_ms, r.at)!.ahead + 1, name: r.name, time: r.time_ms } : null;
    },
    async count() {
      return countRecords.get()!.n;
    },
  };

  const listDex = db.prepare<[number], { animal: string; at: number }>("SELECT animal, at FROM animal_dex WHERE user_id = ? ORDER BY at, animal");
  const putDex = db.prepare<[number, string, number]>("INSERT OR IGNORE INTO animal_dex (user_id, animal, at) VALUES (?, ?, ?)");

  const listFav = db.prepare<[number], { animal: string }>("SELECT animal FROM animal_favorite_known WHERE user_id = ? ORDER BY at, animal");
  const putFav = db.prepare<[number, string, number]>("INSERT OR IGNORE INTO animal_favorite_known (user_id, animal, at) VALUES (?, ?, ?)");
  const dex: DexRepo = {
    async favorites(userId) {
      return listFav.all(userId).map((r) => r.animal);
    },
    async learnFavorite(userId, animal, at) {
      return putFav.run(userId, animal, at).changes > 0;
    },
    async list(userId) {
      return listDex.all(userId).map((r) => r.animal);
    },
    async entries(userId) {
      return listDex.all(userId).map((r) => ({ animal: r.animal, at: r.at }));
    },
    async add(userId, animal, at) {
      return putDex.run(userId, animal, at).changes > 0;
    },
  };

  const listAffection = db.prepare<[number], { animal: string; points: number; day: string; today: number; seenAt: number }>("SELECT animal, points, day, today, seen_at AS seenAt FROM animal_affection WHERE user_id = ?");
  const putAffection = db.prepare<[number, string, number, string, number, number, number]>(
    "INSERT INTO animal_affection (user_id, animal, points, day, today, updated_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, animal) DO UPDATE SET points = excluded.points, day = excluded.day, today = excluded.today, updated_at = excluded.updated_at, seen_at = excluded.seen_at",
  );

  const affection: AffectionRepo = {
    async list(userId) {
      return listAffection.all(userId);
    },
    async save(userId, row, at) {
      putAffection.run(userId, row.animal, row.points, row.day, row.today, at, row.seenAt);
    },
  };

  const listNames = db.prepare<[], { animal: string; name: string; owner_id: number; owner_nick: string; named_at: number; held_from: number }>("SELECT * FROM animal_names");
  const putName = db.prepare<[string, string, number, string, number, number]>(
    "INSERT INTO animal_names (animal, name, owner_id, owner_nick, named_at, held_from) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (animal) DO UPDATE SET name = excluded.name, owner_id = excluded.owner_id, owner_nick = excluded.owner_nick, named_at = excluded.named_at, held_from = excluded.held_from",
  );
  const deleteName = db.prepare<[string]>("DELETE FROM animal_names WHERE animal = ?");
  const names: AnimalNameRepo = {
    async list() {
      return listNames.all().map((r) => ({ animal: r.animal, name: r.name, ownerId: r.owner_id, ownerNick: r.owner_nick, namedAt: r.named_at, heldFrom: r.held_from }));
    },
    async save(r) {
      putName.run(r.animal, r.name, r.ownerId, r.ownerNick, r.namedAt, r.heldFrom);
    },
    async remove(animal) {
      deleteName.run(animal);
    },
  };

  type BondDbRow = { user_id: number; animal: string; granted_at: number; until: number; named: number; prev_name: string | null; done: number };
  const toBond = (r: BondDbRow): BondRow => ({ userId: r.user_id, animal: r.animal, grantedAt: r.granted_at, until: r.until, named: !!r.named, prevName: r.prev_name ? (JSON.parse(r.prev_name) as AnimalNameRow | null) : null, done: !!r.done });
  const getBond = db.prepare<[number], BondDbRow>("SELECT * FROM bond_tickets WHERE user_id = ?");
  const activeBonds = db.prepare<[], BondDbRow>("SELECT * FROM bond_tickets WHERE done = 0");
  const insertBond = db.prepare<[number, string, number, number]>("INSERT OR IGNORE INTO bond_tickets (user_id, animal, granted_at, until) VALUES (?, ?, ?, ?)");
  const putBond = db.prepare<[string, number, number, number, string | null, number, number]>("UPDATE bond_tickets SET animal = ?, granted_at = ?, until = ?, named = ?, prev_name = ?, done = ? WHERE user_id = ?");
  const bonds: BondRepo = {
    async get(userId) { const r = getBond.get(userId); return r ? toBond(r) : undefined; },
    async active() { return activeBonds.all().map(toBond); },
    async create(row) { return insertBond.run(row.userId, row.animal, row.grantedAt, row.until).changes > 0; },
    async remove(userId) { db.prepare("DELETE FROM bond_tickets WHERE user_id = ?").run(userId); },
    async save(row) { putBond.run(row.animal, row.grantedAt, row.until, row.named ? 1 : 0, row.named ? JSON.stringify(row.prevName) : null, row.done ? 1 : 0, row.userId); },
  };

  return {
    users,
    stats,
    races,
    dex,
    affection,
    names,
    bonds,
    async close() {
      db.close();
    },
  };
}

function migrate(db: BetterSqlite3.Database): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  if (current > MIGRATIONS.length) {
    throw new Error(`DB 버전(${current})이 코드(${MIGRATIONS.length})보다 높습니다. 더 새 버전의 서버가 만든 DB 입니다`);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    // 마이그레이션 하나 + 버전 기록을 한 트랜잭션으로: 중간에 죽어도 반쯤 적용된 상태가 남지 않는다
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
    log.info(`migrated to version ${v + 1}`);
  }
}
