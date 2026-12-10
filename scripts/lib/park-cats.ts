/** 고양이 배치 원본. 현재 지도는 이 명단의 동물 레이어만 갱신하고 나머지 편집은 보존한다. */
export const PARK_CATS = [
  { name: "cat-godeungeo", kind: "cat", label: "고등어", coat: "tabby", col: 62, row: 157, roam: 9, boldness: 0.45 },
  { name: "cat-cheese", kind: "cat", label: "치즈", coat: "ginger", col: 73, row: 155, roam: 8, boldness: 0.7 },
  { name: "cat-tuxedo", kind: "cat", label: "양말", coat: "tuxedo", col: 55, row: 116, roam: 7, boldness: 0.65 },
  { name: "cat-calico", kind: "cat", label: "삼색이", coat: "calico", col: 48, row: 134, roam: 8, boldness: 0.5 },
  { name: "cat-snow", kind: "cat", label: "눈송이", coat: "white", col: 61, row: 79, roam: 7, boldness: 0.4 },
  { name: "cat-night", kind: "cat", label: "까망이", coat: "black", col: 34, row: 72, roam: 8, boldness: 0.35 },
  { name: "cat-silver", kind: "cat", label: "구름", coat: "silver-longhair", col: 125, row: 86, roam: 7, boldness: 0.55 },
  { name: "cat-cream", kind: "cat", label: "솜이", coat: "cream-longhair", col: 102, row: 41, roam: 8, boldness: 0.6 },
] as const;
