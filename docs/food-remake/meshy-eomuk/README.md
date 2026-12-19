# Meshy 어묵꼬치

원본 어묵 이미지를 참고해 Meshy에서 단일 꼬치 참고 이미지와 3D 모델을 새로 생성했다. 부드럽고 불규칙하게 흐르는 세 겹의 접힘, 두툼한 가장자리, 촉촉한 황금색 표면과 작은 기공, 나무결이 있는 대나무 꼬치를 사용한다.

- `reference.png`, `prompt.txt`: Meshy에서 만든 참고 이미지와 프롬프트
- `original.glb`, `generation.json`: 원본 3D 모델, 생성 작업 ID와 실제 사용량(21크레딧)
- `preview.png`, `check.json`: 게임 적용 화면과 검증 결과

`scripts/prepare-meshy-eomuk.mjs`는 Meshy 어묵과 꼬치 메시를 분리하고 손에 들 크기(전체 37cm)에 맞춘다. 가려져 있던 꼬치 중앙은 생성된 손잡이 메시를 늘려 연결하며, 새 원기둥으로 대체하지 않는다. 텍스처는 1024px WebP, 게임 파일은 `assets/models/eomuk.glb`다.

이전 코드로 생성하던 어묵 모델은 제거했다. 게임은 Meshy 메시를 사용하며, 위에서부터 먹는 18단계에서 어묵만 줄이고 대나무 꼬치는 유지한다. 잘린 어묵의 단면은 불투명하게 닫는다.

개발 서버 실행 후 `node scripts/review-meshy-eomuk.cjs`로 18단계, 꼬치 유지, 단면 막힘, 메시·텍스처·캐시와 캐릭터 5종 × 양손 들기·먹기·정리를 검증한다. 외부 Playwright는 `NODE_PATH`, 서버 주소는 `PARK_REVIEW_URL`로 지정한다.
