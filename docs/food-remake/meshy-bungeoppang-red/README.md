# 팥붕어빵 단면

기존 Meshy 팥붕어빵(`assets/models/bungeoppang-red.glb`)의 먹은 단면을 불투명하게 막았다. 가장자리에는 얇은 빵 테두리, 안쪽에는 짙은 적갈색 팥소를 둔다. 팥소에는 색·크기·방향이 다른 알갱이와 2~4mm 높이의 요철을 섞어 평평한 색칠처럼 보이지 않게 했다. 알갱이는 단면 안에 배치하고, 단계별 배치는 고정해 화면마다 흔들리지 않는다.

`preview.png`는 처음·중간·마지막 단면의 위쪽 시점과 캐릭터 적용 화면이다. `check.json`에는 18단계, 단면 막힘과 위쪽 광선 검사, 알갱이 요철, 캐릭터 5종 × 양손 들기·먹기 검증을 기록한다.

```sh
PARK_REVIEW_FOOD=bungeoppang-red node scripts/review-meshy-bungeoppang-cream.cjs
```

개발 서버를 실행한 상태에서 사용한다. 외부 Playwright는 `NODE_PATH`, 서버 주소는 `PARK_REVIEW_URL`로 지정한다. 같은 스크립트는 기본값으로 슈크림 붕어빵을 검증한다.
