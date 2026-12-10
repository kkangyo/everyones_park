import { NICKNAME_MAX_LENGTH, nicknameKey } from "@park/shared";

// 랜덤 닉네임 추천 (3-3). '형용사 + 겨울 간식·물건·동물' (예: '따끈한 호떡'). 60 × 60 = 3,600가지 (10자가 넘는 조합은 빼고 다시 뽑는다)
const ADJECTIVES: readonly string[] = [
  "따끈한", "포근한", "말랑한", "바삭한", "달콤한", "졸린", "느긋한", "수줍은", "반짝이는", "소복한",
  "동그란", "몽글몽글", "하얀", "보송한", "꼬마", "든든한", "새콤한", "고소한", "향긋한", "느릿한",
  "통통한", "말간", "쫀득한", "폭신한", "보들보들", "새하얀", "아늑한", "다정한", "씩씩한", "명랑한",
  "용감한", "엉뚱한", "부지런한", "꾸벅꾸벅", "살금살금", "총총", "깡총깡총", "도톰한", "뽀얀", "노릇한",
  "알록달록", "꼬물꼬물", "데굴데굴", "뒹굴뒹굴", "싱긋", "방긋", "생글생글", "신난", "궁금한", "배고픈",
  "졸졸", "차분한", "상냥한", "귀여운", "멋쟁이", "꼼꼼한", "반가운", "산뜻한", "따스한", "포동포동",
];
const NOUNS: readonly string[] = [
  "호떡", "붕어빵", "군밤", "군고구마", "어묵", "떡볶이", "계란빵", "유자차", "핫초코", "식혜",
  "닭꼬치", "순대", "튀김", "땅콩빵", "눈사람", "장갑", "목도리", "털모자", "눈송이", "벙어리장갑",
  "귤", "찐빵", "만두", "호빵", "군만두", "가래떡", "꿀떡", "감귤", "단팥죽", "생강차",
  "코코아", "마시멜로", "쿠키", "솜사탕", "눈오리", "썰매", "스키", "귀마개", "털양말", "벙어리",
  "펭귄", "알파카", "고양이", "강아지", "다람쥐", "토끼", "부엉이", "곰돌이", "여우", "물개",
  "눈꽃", "고드름", "이글루", "난로", "담요", "털실", "트리", "종소리", "별사탕", "눈덩이",
];
function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)]!;
}

function candidate(): string {
  for (;;) {
    const name = `${pick(ADJECTIVES)} ${pick(NOUNS)}`;
    if ([...name].length <= NICKNAME_MAX_LENGTH) return name;
  }
}

/**
 * 아직 아무도 쓰지 않는 랜덤 닉네임. 몇 번 뽑아도 다 쓰고 있으면 숫자를 붙인다 ('따끈한 호떡7')
 * isTaken: 닉네임 키로 이미 있는지 확인
 */
export async function randomNickname(isTaken: (key: string) => Promise<boolean>): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const name = candidate();
    if (!(await isTaken(nicknameKey(name)))) return name;
  }
  for (;;) {
    const base = candidate().replace(/ /g, "");
    const name = `${base}${Math.floor(Math.random() * 100)}`;
    if ([...name].length <= NICKNAME_MAX_LENGTH && !(await isTaken(nicknameKey(name)))) return name;
  }
}
