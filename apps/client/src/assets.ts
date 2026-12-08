// 에셋 경로는 리포 루트의 assets/ 기준 (Vite publicDir).
// 3D 화면의 모델·그림 경로는 그것을 그리는 코드(src/sd/*, park3d/*)에 있고, 여기에는 소리만 남았다 (예전 2D 화면의 시트 규격은 정리함)

/** 소리 (6-2). 임시 소리 생성: pnpm gen:sound */
export const SOUNDS = {
  bgm: { key: "bgm-winter", url: "sounds/bgm-winter.wav" },
  sizzle: { key: "sfx-sizzle", url: "sounds/sizzle.wav" },
  ready: { key: "sfx-ready", url: "sounds/ready.wav" },
  pop: { key: "sfx-pop", url: "sounds/pop.wav" },
} as const;
