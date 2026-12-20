import { Callbacks, Client, type Room } from "@colyseus/sdk";
import { COLYSEUS_PATH, RECONNECT_GRACE_SEC, ROOM_NAME, type AnimalView, type ParkStateView, type PlayerView } from "@park/shared";

export type ParkRoom = Room<any, ParkStateView>;

/** 같은 주소(개발: Vite, 운영: Caddy)의 /colyseus 로 접속한다 */
const client = new Client(COLYSEUS_PATH);

function configureReconnection(room: ParkRoom): ParkRoom {
  Object.assign(room.reconnection, {
    enabled: true,
    minUptime: 0,
    minDelay: 1000,
    maxDelay: 1000,
    maxRetries: RECONNECT_GRACE_SEC + 5,
    maxEnqueuedMessages: 0,
  });
  return room;
}

/** 손님 입장(POST /api/guest)으로 받은 토큰으로 채널에 들어간다. 서버 onAuth 가 토큰을 검증한다 */
export async function joinPark(token: string, look?: string): Promise<ParkRoom> {
  client.auth.token = token;
  return configureReconnection((await client.joinOrCreate(ROOM_NAME, look ? { look } : {})) as ParkRoom);
}

/**
 * 끊겼던 자리로 되돌아간다: 서버가 3분(RECONNECT_GRACE_SEC) 동안 맡아 두는 내 캐릭터에 room.reconnectionToken 으로 다시 붙는다.
 * 자동 재접속이 포기했을 때와, 휴대폰이 뒤에서 페이지를 지웠다가 다시 불러왔을 때 쓴다. 맡아 둔 자리가 없으면 오류
 */
export async function resumePark(reconnectionToken: string): Promise<ParkRoom> {
  return configureReconnection((await client.reconnect(reconnectionToken)) as ParkRoom);
}

/** 채널 목록에서 고른 채널로 들어간다 (6-4). 꽉 찼거나 없어졌으면 오류 */
export async function joinChannel(token: string, roomId: string, look?: string): Promise<ParkRoom> {
  client.auth.token = token;
  return configureReconnection((await client.joinById(roomId, look ? { look } : {})) as ParkRoom);
}

/**
 * 상태 변경 콜백 중 실제로 쓰는 것만 타입을 붙인다.
 * (SDK 타입 추론은 서버 Schema 클래스가 있어야 동작하는데, 클라이언트는 서버 코드를 import 하지 않는다)
 */
export interface ParkStateCallbacks {
  listen(property: "tick", handler: (value: number, previous: number) => void): () => void;
  onAdd(collection: "players", handler: (player: PlayerView, sessionId: string) => void): () => void;
  onAdd(collection: "animals", handler: (animal: AnimalView, id: string) => void): () => void;
  onRemove(collection: "players", handler: (player: PlayerView, sessionId: string) => void): () => void;
  onRemove(collection: "animals", handler: (animal: AnimalView, id: string) => void): () => void;
  onChange(instance: PlayerView | AnimalView, handler: () => void): () => void;
}

export function stateCallbacks(room: ParkRoom): ParkStateCallbacks {
  return Callbacks.get(room as any) as unknown as ParkStateCallbacks;
}
