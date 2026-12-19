# Meshy 땅콩빵

원본 `docs/food-remake/sources/ttangkongppang.png`를 참고해 Meshy AI에서 참고 이미지와 3D 모델을 생성했다. 생성 작업 ID와 실제 사용량(총 42크레딧)은 `generation.json`, 프롬프트는 `bag-prompt.txt`와 `piece-prompt.txt`에 있다.

- 참고 이미지: `bag-reference.png`, `piece-reference.png`
- Meshy 원본: `bag-original.glb`, `piece-original.glb`
- 게임용: `assets/models/peanut-bread-bag.glb`, `peanut-bread.glb`, `peanut-bread-half.glb`
- 적용 화면: `preview.png`

형태와 격자·구운 표면·종이 주름 텍스처는 Meshy가 생성했다. 후처리는 봉투의 연결된 메시 분리, 1024px WebP 텍스처 압축, 생성된 낱개 빵의 허리에서 반쪽 상태를 자르고 단면을 닫는 작업이다. 런타임 코드는 모델을 불러와 손에 맞게 배치하고 남은 빵 개수를 선택한다. 봉투 높이는 26cm, 낱개 빵 높이는 11.7cm로 최초 적용보다 30% 키웠다. 처음에는 9개를 빈틈이 덜 보이도록 겹쳐 담는다. 각 빵은 중심을 기준으로 앞뒤·좌우 기울기와 회전 방향을 다르게 두고, 실제 높이가 높은 빵부터 꺼내 먹으며, 손도 해당 빵 위치로 움직인다. 봉투와 빵의 텍스처를 약하게 자체 발광시켜 어두운 조명에서도 구운 색과 격자가 보이도록 했다.

`scripts/prepare-meshy-peanut.mjs`로 원본에서 게임용 파일을 다시 만들 수 있다. 필요한 외부 패키지는 파일 상단에 적혀 있다.

개발 서버를 실행한 상태에서 `node scripts/review-meshy-peanut.cjs`로 검증한다. 외부 Playwright 설치는 `NODE_PATH`, 서버 주소는 `PARK_REVIEW_URL`로 지정할 수 있다. 캐릭터 5종 × 양손, 한 봉지 9개/18입, 30% 확대, 위에서부터 꺼내는 순서, 18단계 메시·텍스처·캐시와 동작 종료 후 정리를 확인하고 `check.json` 및 `preview.png`를 저장한다.
