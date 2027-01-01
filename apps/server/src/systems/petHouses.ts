import { petHouseRooms, petHouseSize, type PetHouse, type PetHouseRoom, type PetHouseSize, type Vec2 } from "@park/shared";

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
/** 지금 자리에서 이 안의 집만 고른다 (px) */
const HOUSE_NOTICE_PX = 12 * 32;

/**
 * 동물 쉼터 방 예약 (고양이·강아지 함께). 한 방에는 한 마리만: 잘 때가 되면 근처 빈 방을 예약하고 문 앞까지 걸어가 들어가며,
 * 가는 길에 다른 일이 생기거나 깨어 나오면 바로 놓는다.
 */
export class PetHouseRooms {
  private readonly rooms: PetHouseRoom[];
  private readonly byAnimal = new Map<string, PetHouseRoom>();
  private readonly byRoom = new Map<string, string>();

  constructor(houses: readonly PetHouse[], tileSize: number) {
    this.rooms = petHouseRooms(houses, tileSize);
  }

  /**
   * 잘 곳으로 갈 빈 방: 이 크기가 들어가고, 문 앞이 사는 곳에서 돌아다니는 범위 안이며, 지금 자리에서 가까운 방.
   * 찾으면 예약까지 한다
   */
  reserve(animalId: string, kind: string, coat: string, at: Vec2, home: Vec2, roamPx: number): PetHouseRoom | undefined {
    this.release(animalId);
    const size: PetHouseSize = petHouseSize(kind, coat);
    const free = this.rooms
      .filter((r) => !this.byRoom.has(r.key) && r.room.sizes.includes(size) && r.room.sleep[size]
        && dist(r.front, home) <= roamPx * 0.9 && dist(r.front, at) <= HOUSE_NOTICE_PX)
      .sort((a, b) => dist(a.front, at) - dist(b.front, at));
    const room = free[0];
    if (!room) return undefined;
    this.byAnimal.set(animalId, room);
    this.byRoom.set(room.key, animalId);
    return room;
  }

  release(animalId: string): void {
    const room = this.byAnimal.get(animalId);
    if (!room) return;
    this.byAnimal.delete(animalId);
    if (this.byRoom.get(room.key) === animalId) this.byRoom.delete(room.key);
  }

  /** 테스트용: 이 동물이 예약한 방 */
  roomOf(animalId: string): PetHouseRoom | undefined {
    return this.byAnimal.get(animalId);
  }
}
