import {
  API,
  type ApiError,
  type ChannelInfo,
  type ChannelListResponse,
  type PublicStatsResponse,
  type ApiErrorCode,
  type ChangeNicknameResponse,
  type IceRaceRankingResponse,
  type GuestLoginRequest,
  type GuestLoginResponse,
  type LoginResponse,
  type NicknameCheckResponse,
  type RandomNicknameResponse,
} from "@park/shared";

/** API 실패. code 로 i18n 문구를 찾는다 (NETWORK: 서버에 닿지 못함) */
export class ApiFailure extends Error {
  constructor(
    readonly code: ApiErrorCode | "NETWORK",
    readonly detail: Omit<ApiError, "error"> = {},
  ) {
    super(code);
  }
}

const TIMEOUT_MS = 8000;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ApiFailure("NETWORK");
  }
  const body = (await res.json().catch(() => null)) as (T & Partial<ApiError>) | null;
  if (!res.ok || !body) {
    // 프록시가 서버에 닿지 못하면(502 등) JSON 이 아니다
    if (!body?.error) throw new ApiFailure(res.status >= 500 ? "NETWORK" : "BAD_REQUEST");
    const { error, ...detail } = body as ApiError;
    throw new ApiFailure(error, detail);
  }
  return body;
}

export function guestEnter(req: GuestLoginRequest): Promise<GuestLoginResponse> {
  return request(API.guest, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) });
}

export async function fetchRandomNickname(): Promise<string> {
  return (await request<RandomNicknameResponse>(API.randomNickname)).nickname;
}

export async function fetchChannels(): Promise<ChannelInfo[]> {
  return (await request<ChannelListResponse>(API.channels)).channels;
}

export function fetchStatsToday(): Promise<PublicStatsResponse> {
  return request(API.statsToday);
}

export async function checkNickname(nickname: string, signal?: AbortSignal): Promise<NicknameCheckResponse> {
  return request(`${API.checkNickname}?name=${encodeURIComponent(nickname)}`, signal ? { signal } : undefined);
}

/** 설정창 이름 바꾸기. 새 닉네임이 든 토큰을 돌려준다 */
export function changeNickname(token: string, nickname: string): Promise<ChangeNicknameResponse> {
  return request(API.changeNickname, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ nickname }),
  });
}

/** 얼음썰매 레이스 랭킹 게시판 (8-20). 토큰을 주면 내 기록도 */
export function fetchIceRaceRanking(token?: string): Promise<IceRaceRankingResponse> {
  return request(API.iceRaceRanking, token ? { headers: { authorization: `Bearer ${token}` } } : undefined);
}
