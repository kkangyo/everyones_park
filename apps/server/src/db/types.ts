// 저장소 인터페이스. 게임 코드는 이 타입만 보고, 실제 DB(SQLite → 나중에 PostgreSQL)는 모른다.
// 메서드는 모두 Promise 를 돌려준다: SQLite 는 동기지만 PostgreSQL 로 바꿀 때 호출하는 쪽을 고치지 않게.

import type { DayStats, Gender, IceRaceRankEntry } from "@park/shared";

export interface User {
  id: number;
  /** 화면에 보이는 닉네임 (처음 만들 때 입력한 그대로, 정리만 함) */
  nickname: string;
  /** 중복 판정용 키 (shared nicknameKey). 계정마다 유일하지는 않다 */
  nicknameKey: string;
  pinHash: string;
  gender: Gender;
  /** 얼굴 (= 몸 그림 id) */
  face: string;
  outfit: string;
  /** 생성 시각 (unix ms) */
  createdAt: number;
}

export type NewUser = Omit<User, "id" | "createdAt">;

export interface UserRepo {
  findByNicknameKey(key: string): Promise<User | undefined>;
  findById(id: number): Promise<User | undefined>;
  create(user: NewUser): Promise<User>;
  /** 닉네임 바꾸기. 닉네임은 계정마다 유일하지 않다 (중복은 접속한 사람끼리만 막는다) */
  updateNickname(id: number, nickname: string, nicknameKey: string): Promise<void>;
  /** 손님 비밀값(예전엔 PIN) 해시 바꾸기 */
  updatePinHash(id: number, pinHash: string): Promise<void>;
}

/** 통계 (7-3). day 는 'YYYY-MM-DD' (STATS_TZ 기준), 시각은 unix ms */
export interface StatsRepo {
  /** 방문 시작. 방문 id */
  startVisit(userId: number, day: string, at: number): Promise<number>;
  endVisit(visitId: number, at: number): Promise<void>;
  /** 잠깐 나갔다 바로 돌아옴 (새로고침·채널 이동): 끝난 방문을 다시 이어 간다 */
  resumeVisit(visitId: number): Promise<void>;
  /** 간식 하나 완성 (손님이 받음) */
  addSnack(day: string, item: string): Promise<void>;
  /** 그날 통계. 아직 끝나지 않은 방문은 now 까지로 계산 */
  daySummary(day: string, now: number): Promise<DayStats>;
}

/** 얼음썰매 레이스 랭킹 (8-19). 계정마다 최고 기록 하나 (전체 기간) */
export interface RaceRepo {
  /**
   * 완주 기록 등록. 이전 최고 기록보다 빠를 때만 시간을 바꾸고, 이름은 늘 이번에 쓴 이름으로.
   * best = 등록 뒤 내 최고 기록(ms), rank = 그 기록의 순위 (같은 시간이면 먼저 세운 사람이 앞), saved = 이번 기록이 최고 기록이 됨
   */
  submit(userId: number, name: string, timeMs: number, at: number): Promise<{ best: number; rank: number; saved: boolean }>;
  /** 빠른 순 limit 명 (순위는 submit 과 같은 기준) */
  top(limit: number): Promise<IceRaceRankEntry[]>;
  /** 내 최고 기록과 순위. 없으면 null */
  mine(userId: number): Promise<IceRaceRankEntry | null>;
  /** 기록을 남긴 사람 수 */
  count(): Promise<number>;
}

/** 동물 도감. 계정마다 쓰다듬어 준 동물 (맵의 동물 id) */
export interface DexRepo {
  /** 만난 동물 id (처음 만난 순) */
  list(userId: number): Promise<string[]>;
  /** 만난 동물과 처음 만난 시각 (ms, 처음 만난 순) */
  entries(userId: number): Promise<{ animal: string; at: number }[]>;
  /** 쓰다듬어 준 동물을 도감에 넣는다. 처음 만났으면 true */
  add(userId: number, animal: string, at: number): Promise<boolean>;
  /** 좋아하는 간식을 알아낸 동물 id (A-5b) */
  favorites(userId: number): Promise<string[]>;
  /** 좋아하는 간식을 먹여 봐서 알아냄. 처음이면 true */
  learnFavorite(userId: number, animal: string, at: number): Promise<boolean>;
}

/** 애정도 한 줄: 점수와, 오늘(day) 오른 양 (하루 상한 계산용) */
export interface AffectionRow {
  animal: string;
  points: number;
  day: string;
  today: number;
  /** 마지막으로 만난 시각 (ms, A-5c). points 는 이때의 점수이고, 그 뒤로 줄어든 건 읽을 때 계산한다 */
  seenAt: number;
}

/** 애정도. 계정마다 동물마다 하나 (shared AFFECTION) */
export interface AffectionRepo {
  list(userId: number): Promise<AffectionRow[]>;
  save(userId: number, row: AffectionRow, at: number): Promise<void>;
}

/** 동물 이름 (A-4): 모든 채널이 같이 쓴다. heldFrom 부터 ANIMAL_NAME.holdDays 동안 ownerId 가 주인 */
export interface AnimalNameRow {
  animal: string;
  name: string;
  ownerId: number;
  ownerNick: string;
  namedAt: number;
  heldFrom: number;
}
export interface AnimalNameRepo {
  list(): Promise<AnimalNameRow[]>;
  save(row: AnimalNameRow): Promise<void>;
  /** 이름 지우기 (개발 서버 시험 도구) */
  remove(animal: string): Promise<void>;
}

/** 1일 단짝권 (첫걸음 퀘스트 보상). 계정마다 한 번. prevName = 단짝권으로 처음 이름을 짓기 직전의 이름 (named 일 때만, 없었으면 null) */
export interface BondRow {
  userId: number;
  animal: string;
  grantedAt: number;
  until: number;
  named: boolean;
  prevName: AnimalNameRow | null;
  /** 끝난 뒤 정리(이름 되돌리기)까지 마침 */
  done: boolean;
}
export interface BondRepo {
  get(userId: number): Promise<BondRow | undefined>;
  /** 아직 정리 안 된 것 전부 */
  active(): Promise<BondRow[]>;
  /** 새로 쓰기. 이미 쓴 계정이면 false */
  create(row: BondRow): Promise<boolean>;
  save(row: BondRow): Promise<void>;
  /** 지우기 (개발 서버 시험 도구: 다시 쓸 수 있게) */
  remove(userId: number): Promise<void>;
}

export interface Database {
  users: UserRepo;
  stats: StatsRepo;
  races: RaceRepo;
  dex: DexRepo;
  affection: AffectionRepo;
  names: AnimalNameRepo;
  bonds: BondRepo;
  close(): Promise<void>;
}
