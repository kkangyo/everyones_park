# Meshy 슈크림 붕어빵

기존 슈크림 붕어빵 2D 원본을 바탕으로 Meshy AI에서 참고 이미지와 3D 모델을 새로 생성했다. 둥근 붕어 모양, 눈·비늘·지느러미·꼬리의 양각과 밝은 황금빛 구운 표면을 사용한다.

- `reference.png`: Meshy가 정리한 단일 붕어빵 참고 이미지
- `original.glb`: Meshy 원본 모델
- `generation.json`, `prompt.txt`: 생성 작업 ID, 프롬프트, 실제 사용량(21크레딧)
- `preview.png`, `check.json`: 게임 적용 화면과 검증 결과

게임용 파일은 `assets/models/bungeoppang-cream.glb`다. 기존 붕어빵 후처리 스크립트로 메시를 유지하고 텍스처만 1024px WebP로 압축했다.

```sh
node scripts/optimize-bungeoppang.mjs docs/food-remake/meshy-bungeoppang-cream/original.glb assets/models/bungeoppang-cream.glb 1024
```

게임에서는 팥붕어빵과 같은 길이(32cm)와 손의 쥔 위치를 사용한다. 머리부터 먹는 18단계를 유지하며, 잘린 내부에는 연한 노란 슈크림 색과 부드러운 표면을 적용한다. 팥보다 단면 색의 얼룩을 줄여 두 종류를 구분한다.

먹은 상태에서는 실제 절단 테두리를 이어 불투명한 슈크림 면으로 닫고, 가장자리에 빵 테두리를 둔다. 위에서 봐도 내부를 통해 손이 보이지 않는다. 모든 절단 단계에 대해 열린 윤곽 여부, 단면 면적과 위에서 쏜 광선의 교차를 검사하며 미리보기에 위쪽 시점 세 장을 포함한다.

개발 서버 실행 후 `node scripts/review-meshy-bungeoppang-cream.cjs`로 18단계, 텍스처·캐시, 두께, 캐릭터 5종의 양손 들기·먹기·정리를 확인한다. 외부 Playwright는 `NODE_PATH`, 서버 주소는 `PARK_REVIEW_URL`로 지정한다.
