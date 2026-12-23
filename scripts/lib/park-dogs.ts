/** 고양이 배치를 보존하며 별도로 추가하는 강아지 명단. */
export const PARK_DOGS = [
  { name: "dog-shiba", kind: "dog", label: "보리", coat: "shiba", col: 104, row: 24, roam: 12, boldness: .8 },
  { name: "dog-retriever", kind: "dog", label: "해리", coat: "retriever", col: 35, row: 140, roam: 13, boldness: .9 },
  { name: "dog-corgi", kind: "dog", label: "콩이", coat: "corgi", col: 123, row: 96, roam: 11, boldness: .7 },
  { name: "dog-dalmatian", kind: "dog", label: "점박이", coat: "dalmatian", col: 41, row: 49, roam: 12, boldness: .75 },
  { name: "dog-golden-puppy", kind: "dog", label: "두부", coat: "golden-puppy", col: 54, row: 106, roam: 8, boldness: .95 },
] as const;
