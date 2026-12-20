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

export interface Database {
  users: UserRepo;
  stats: StatsRepo;
  races: RaceRepo;
  close(): Promise<void>;
}
