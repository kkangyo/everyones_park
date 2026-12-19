// 에셋 경로는 리포 루트의 assets/ 기준 (Vite publicDir).
// 3D 화면의 모델·그림 경로는 그것을 그리는 코드(src/sd/*, park3d/*)에 있고, 여기에는 소리만 남았다 (예전 2D 화면의 시트 규격은 정리함)

/**
 * 배경 음악. 효과음과 달리 미리 다 받지 않고 지금 트는 곡만 <audio> 로 흘려받는다.
 * field: 공원에서 무작위로 하나씩 이어 튼다. snow: 눈 놀이 구역에 들어가 있는 동안 반복
 */
export const MUSIC = {
  field: ["sounds/Rest_in_peace.mp3", "sounds/first_snow_loop.mp3", "sounds/snowy_stroll_loop.mp3", "sounds/windchill.mp3"],
  snow: "sounds/frozenworld.mp3",
} as const;

/**
 * 저작자 표기가 필요한 음악 (크레딧 창). 출처는 OpenGameArt. 라이선스가 요구하는 대로 곡·작가·라이선스·원본 주소·바꾼 점을 적는다.
 * 곡을 더하거나 뺄 때 MUSIC 과 같이 고친다
 */
export const CREDITS = [
  { file: "sounds/windchill.mp3", title: "Windchill", author: "genderfreak", license: "CC-BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0/", url: "https://opengameart.org/content/windchill" },
  { file: "sounds/Rest_in_peace.mp3", title: "Rest in peace", author: "Johan Brodd", license: "GPL 3.0", licenseUrl: "https://www.gnu.org/licenses/gpl-3.0.html", url: "https://opengameart.org/content/rest-in-peace" },
  { file: "sounds/frozenworld.mp3", title: "Frozen World", author: "Vaesea", license: "CC-BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", url: "https://opengameart.org/content/frozen-world" },
] as const;
/** 크레딧에 함께 적는 바꾼 점 (세 곡 모두 같다) */
export const CREDITS_CHANGES = "96kbps MP3 로 다시 압축해 배경 음악으로 반복 재생";

/** 효과음 (6-2). 첫 입력 때 모두 받아 둔다. 임시 소리 생성: pnpm gen:sound */
export const SOUNDS = {
  sizzle: { key: "sfx-sizzle", url: "sounds/sizzle.wav" },
  ready: { key: "sfx-ready", url: "sounds/ready.wav" },
  pop: { key: "sfx-pop", url: "sounds/pop.wav" },
  bump: { key: "sfx-bump", url: "sounds/bump.wav" },
  catMeow: { key: "sfx-cat-meow", url: "sounds/cat_myow.mp3" },
  catHungry: { key: "sfx-cat-hungry", url: "sounds/cat_hungry.mp3" },
  dogBark: { key: "sfx-dog-bark", url: "sounds/dog_bark.mp3" },
  dogHowl: { key: "sfx-dog-howl", url: "sounds/dog-howling.mp3" },
} as const;
