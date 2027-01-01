import type { Vec2 } from "./movement";
import { PET_HOUSE_MODELS } from "./petHouseModels";

/**
 * 겨울 동물 쉼터 (assets/models/pet-house-winter-*.glb, 배치 scripts/add-pet-houses.ts).
 * 근처에서 놀던 고양이·강아지가 잘 때가 되면 빈 방을 예약하고 문 앞까지 걸어가 안으로 들어가 잔다 (서버 systems/petHouses.ts).
 * 집 로컬 좌표: 미터, Y 위, +Z 가 문 쪽, 원점은 받침 바닥 가운데. 지도에서는 1m = 1칸(32px), 로컬 +X 는 front 에 따라 돈다.
 */

/** 동물 크기 (카탈로그 profile id): 고양이 · 작은 강아지(시바 기준) · 큰 강아지(리트리버 기준) */
export type PetHouseSize = "cat" | "small-dog" | "dog";
export type PetHouseFront = "down" | "up" | "left" | "right";
type V3 = readonly [number, number, number];

export interface PetHouseRoomModel {
  id: string;
  /** 이 방에 들어가 잘 수 있는 크기 */
  sizes: readonly PetHouseSize[];
  /** 실내 바닥 높이 (m) */
  floorY: number;
  /** 들어가는 길 (집 로컬): 문 앞 바닥 → 데크(뛰어오름) → 문턱 → 안쪽 준비 자리 */
  path: readonly V3[];
  /** 크기별 수면 자리: 동물 모델 원점(at)과 집 기준 방향(yaw) */
  sleep: Partial<Record<PetHouseSize, { at: V3; yaw: number }>>;
}
export interface PetHouseModel {
  label: string;
  asset: string;
  /** 모델에 곱하는 배율 (원래 크기는 너무 커서 들어가는 동물에 맞게 줄였다). 아래 길이는 이미 곱한 값 */
  scale: number;
  min: V3;
  max: V3;
  rooms: readonly PetHouseRoomModel[];
}

/** 지도 "pet-houses" 레이어의 집 한 채 */
export interface PetHouse {
  id: string;
  model: string;
  /** 가운데 (px) */
  x: number;
  y: number;
  /** 문이 보는 쪽 */
  front: PetHouseFront;
}

/** 서버·클라이언트가 함께 쓰는 방 하나: 예약 키 "집id:방id" */
export interface PetHouseRoom {
  key: string;
  house: PetHouse;
  room: PetHouseRoomModel;
  /** 문 앞 바닥 (px) */
  approach: Vec2;
  /** 문 앞에서 입구 축을 따라 PET_HOUSE_FRONT_M 더 나간 바닥 (px). 서버는 여기까지 걸어오고, 여기서부터 입구를 정면으로 보고 곧게 들어간다 (나올 때도 여기까지) */
  front: Vec2;
}

export { PET_HOUSE_MODELS };
export const PET_HOUSE_LAYER = "pet-houses";
/** 문 앞(approach)에서 입구 축을 따라 더 나간 거리 (m) */
export const PET_HOUSE_FRONT_M = 0.9;
/** 크기 분류: 작은 강아지 (나머지 강아지는 dog) */
const SMALL_DOGS: ReadonlySet<string> = new Set(["shiba", "corgi", "golden-puppy", "bichon", "dachshund"]);
export function petHouseSize(kind: string, coat: string): PetHouseSize {
  return kind === "cat" ? "cat" : SMALL_DOGS.has(coat) ? "small-dog" : "dog";
}

const YAW: Record<PetHouseFront, number> = { down: 0, up: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
/** 집이 도는 각 (three.js rotation.y, 0 이면 문이 지도 아래쪽 +y) */
export function petHouseYaw(house: PetHouse): number {
  return YAW[house.front] ?? 0;
}
/** 집 로컬 (x, z) m → 지도 px */
export function petHouseToMap(house: PetHouse, lx: number, lz: number, tileSize = 32): Vec2 {
  const a = petHouseYaw(house);
  return { x: house.x + (lx * Math.cos(a) + lz * Math.sin(a)) * tileSize, y: house.y + (-lx * Math.sin(a) + lz * Math.cos(a)) * tileSize };
}

interface TiledLike {
  layers: { name: string; objects?: { name: string; type?: string; x: number; y: number; properties?: { name: string; value: unknown }[] }[] }[];
}
export function petHousesFromTiled(map: TiledLike): PetHouse[] {
  const objects = map.layers.find((l) => l.name === PET_HOUSE_LAYER)?.objects ?? [];
  return objects.filter((o) => o.type === "pet-house").flatMap((o) => {
    const prop = (k: string) => o.properties?.find((p) => p.name === k)?.value;
    const model = String(prop("model") ?? ""), front = String(prop("front") ?? "down") as PetHouseFront;
    if (!PET_HOUSE_MODELS[model] || !(front in YAW)) return [];
    return [{ id: o.name, model, x: o.x, y: o.y, front }];
  });
}
export function petHouseRooms(houses: readonly PetHouse[], tileSize = 32): PetHouseRoom[] {
  return houses.flatMap((house) => PET_HOUSE_MODELS[house.model]!.rooms.map((room) => {
    const [x, , z] = room.path[0]!;
    return { key: `${house.id}:${room.id}`, house, room, approach: petHouseToMap(house, x, z, tileSize), front: petHouseToMap(house, x, z + PET_HOUSE_FRONT_M, tileSize) };
  }));
}
