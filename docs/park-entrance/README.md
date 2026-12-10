# 낮은 석재 표지형 입구

선택한 B안에 따라 현재 캐릭터 생성 위치를 유지하면서 왼쪽에 크림색 표지석을 배치했다. 문구는 `EVERYONE's PARK`, 작은 보조 문구는 `공원 입구`다. 양옆의 낮은 식재와 동색 랜턴 두 개, 평평한 포장 경계가 입구를 표시한다. 가운데 다섯 칸은 보행 공간이다.

`assets/maps/park.json`의 `entrance-design` 오브젝트가 위치·크기·문구를 보관한다. 표지석과 식재의 충돌은 기존 obstacles 레이어를 사용하며, 게임과 지도 편집기는 `apps/client/park3d/world.js`의 같은 모델을 그린다.

`pnpm exec tsx scripts/polish-park-entrance.ts`는 현재 지도에 이 배치를 적용하는 재실행 가능한 스크립트다. 전체 지도를 재생성하지 않으며 기존 벤치·가게·테이블·물·외곽을 보존한다. 생성 위치를 옮긴 뒤에는 입구 레이어를 편집기로 조정한다.

검증: `pnpm check:map`, 클라이언트 빌드, Playwright로 실제 공원 렌더러의 모델 생성·글자 텍스처·낮/밤 조명·리소스 해제를 확인했다. [낮 미리보기](preview.png), [밤 미리보기](preview-night.png), [렌더링 결과](review.json).

브라우저 검토는 `NODE_PATH=<Playwright 설치 경로> node scripts/review-park-entrance.cjs`로 실행한다. 필요하면 `PARK_CHROMIUM_PATH`, `PARK_REVIEW_FONT`로 검토 환경의 브라우저와 한글 글꼴을 지정한다. 운영 서버 재시작이나 배포는 포함하지 않는다.
