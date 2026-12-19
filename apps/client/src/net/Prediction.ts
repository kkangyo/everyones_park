import { TICK_SEC, WALK_SPEED, isMoving, sledStep, step, type CollisionGrid, type InputMessage, type MoveInput, type SledBody, type SledInput, type Vec2 } from "@park/shared";

/**
 * 내 캐릭터 예측·보정 (2-5).
 * 보낸 입력을 서버가 처리할 때까지 보관하고, 서버 위치가 오면
 * "서버 위치 + 아직 처리 안 된 입력"을 다시 적용해 현재 위치를 다시 계산한다.
 * 화면과 무관한 순수 로직 (Node 에서 테스트 가능).
 */
export class Prediction {
  private seq = 0;
  private pending: InputMessage[] = [];
  private lastSentMoving = false;

  /** 재접속 후 서버가 보존한 입력 번호에서 다시 시작한다. */
  reset(ackSeq: number): void {
    this.seq = ackSeq;
    this.pending = [];
    this.lastSentMoving = false;
  }

  /** 서버 응답을 기다리는 입력 수 (디버그용) */
  get pendingCount(): number {
    return this.pending.length;
  }

  /**
   * 이번 틱 입력을 보낼 메시지로 만든다. 멈춰 있는 동안은 보내지 않는다 (멈춘 순간 한 번만 보냄).
   * 썰매(sled)를 탔으면 꼬챙이 버튼을 싣고, 썰매가 미끄러지는 동안(active)은 매 틱 보낸다 (서버는 입력마다 썰매를 한 틱 움직인다).
   * null 이면 보낼 것 없음.
   */
  nextInput(input: MoveInput, sled?: SledInput & { active: boolean }): InputMessage | null {
    const moving = sled ? sled.active || sled.l || sled.r || sled.b : isMoving(input);
    if (!moving && !this.lastSentMoving) return null;
    this.lastSentMoving = moving;
    const msg: InputMessage = sled ? { seq: ++this.seq, x: 0, y: 0, l: sled.l ? 1 : 0, r: sled.r ? 1 : 0, b: sled.b ? 1 : 0 } : { seq: ++this.seq, x: input.x, y: input.y };
    this.pending.push(msg);
    return msg;
  }

  /**
   * 서버 위치(ackSeq 까지 처리된 결과)에 남은 입력을 다시 적용한 위치.
   * others: 다른 캐릭터의 최신 서버 위치. 서버가 판정할 때의 위치와 조금 다를 수 있어서
   * 다른 사람과 부딪히는 순간에는 작은 보정이 생길 수 있다.
   * speed: 지금 걷는 빠르기 (큰 눈덩이를 안으면 느리다)
   */
  reconcile(serverPos: Vec2, ackSeq: number, grid: CollisionGrid, others: readonly Vec2[] = [], speed = WALK_SPEED): Vec2 {
    this.pending = this.pending.filter((i) => i.seq > ackSeq);
    let pos = serverPos;
    for (const input of this.pending) pos = step(pos, input, TICK_SEC, grid, others, speed);
    return pos;
  }

  /** 썰매 (8-14): 서버 썰매 상태(ackSeq 까지)에 남은 입력의 꼬챙이 버튼을 다시 적용한 상태 */
  reconcileSled(server: SledBody, ackSeq: number, grid: CollisionGrid, others: readonly Vec2[] = []): SledBody {
    this.pending = this.pending.filter((i) => i.seq > ackSeq);
    let body = server;
    for (const input of this.pending) body = sledStep(body, { l: input.l === 1, r: input.r === 1, b: input.b === 1 }, TICK_SEC, grid, others);
    return body;
  }
}
