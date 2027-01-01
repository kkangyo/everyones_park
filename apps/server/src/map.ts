import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { animalsFromTiled, petHousesFromTiled, type PetHouse, collisionGridFromTiled, iceRaceFieldFromTiled, type IceRaceField, seatsFromTiled, sledGridFromTiled, sledRentalsFromTiled, snowPlayZoneFromTiled, snowTerrainFromTiled, truckPlacementsFromTiled, type AnimalPlacement, type CollisionGrid, type Seat, type SledRental, type SnowPlayZone, type SnowTerrain, type TruckPlacement, type Vec2 } from "@park/shared";
import { config } from "./config";

// 클라이언트(apps/client/src/sd/main.js · park3d/world.js)와 같은 파일·레이어 이름
const MAP_FILE = "maps/park.json";
const OBSTACLE_LAYER = "obstacles";
const SPAWN_LAYER = "spawns";
const ENTRANCE_SPAWN = "entrance";
const TRUCK_LAYER = "trucks";
const SEAT_LAYER = "seats";
const ANIMAL_LAYER = "animals";

export interface ParkMap {
  grid: CollisionGrid;
  widthPx: number;
  heightPx: number;
  entrance: Vec2;
  trucks: TruckPlacement[];
  seats: Seat[];
  animals: AnimalPlacement[];
  /** 설원 놀이마당 (landmarks 레이어). 없으면 null */
  snowPlay: SnowPlayZone | null;
  /** 눈덩이가 보는 땅 높이(언덕)·막힌 칸 (8-10) */
  snowTerrain: SnowTerrain;
  /** 얼음 썰매 대여소와 대여소마다 썰매가 다닐 수 있는 연못 격자 (8-13) */
  sledRentals: SledRental[];
  sledGrids: Map<string, CollisionGrid>;
  /** 얼음썰매 레이스 코스 (8-16~) */
  iceRace: IceRaceField;
  /** 동물 쉼터 (pet-houses 레이어, scripts/add-pet-houses.ts) */
  petHouses: PetHouse[];
}

interface TiledMap {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: {
    name: string;
    type: string;
    data?: number[];
    objects?: { name: string; type?: string; x: number; y: number; width?: number; height?: number; properties?: { name: string; value: unknown }[] }[];
  }[];
  editor3d?: { heights?: Record<string, number> };
}

/** 서버 시작 시 한 번 읽는다. 클라이언트와 같은 JSON, 같은 함수로 충돌 격자를 만든다 */
export function loadParkMap(): ParkMap {
  const path = resolve(config.assetsDir, MAP_FILE);
  const raw = JSON.parse(readFileSync(path, "utf8")) as TiledMap;
  const sledRentals = sledRentalsFromTiled(raw);
  const spawn = raw.layers.find((l) => l.name === SPAWN_LAYER)?.objects?.find((o) => o.name === ENTRANCE_SPAWN);
  if (!spawn) throw new Error(`${path} 에 시작 위치 "${ENTRANCE_SPAWN}" 이(가) 없습니다`);
  return {
    grid: collisionGridFromTiled(raw, OBSTACLE_LAYER),
    widthPx: raw.width * raw.tilewidth,
    heightPx: raw.height * raw.tileheight,
    entrance: { x: spawn.x, y: spawn.y },
    trucks: truckPlacementsFromTiled(raw, TRUCK_LAYER),
    seats: seatsFromTiled(raw, SEAT_LAYER),
    animals: animalsFromTiled(raw, ANIMAL_LAYER, raw.tilewidth),
    snowPlay: snowPlayZoneFromTiled(raw),
    snowTerrain: snowTerrainFromTiled(raw, OBSTACLE_LAYER),
    sledRentals,
    sledGrids: new Map(sledRentals.map((r) => [r.id, sledGridFromTiled(raw, r)])),
    iceRace: iceRaceFieldFromTiled(raw),
    petHouses: petHousesFromTiled(raw),
  };
}
