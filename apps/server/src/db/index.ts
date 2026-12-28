// 저장소 진입점. 다른 모듈은 여기서만 import 한다 (PostgreSQL 로 바꿀 때 이 파일과 구현만 교체).
import { openSqlite } from "./sqlite";
import type { Database } from "./types";

export type { AffectionRepo, AffectionRow, AnimalNameRepo, AnimalNameRow, BondRepo, BondRow, Database, DexRepo, NewUser, RaceRepo, StatsRepo, User, UserRepo } from "./types";

export function openDatabase(options: { path: string }): Database {
  return openSqlite(options.path);
}
