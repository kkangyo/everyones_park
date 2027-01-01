# 겨울 동물 쉼터 모델 6종

승인된 겨울 레퍼런스를 Meshy 7.1 Image to 3D로 생성하고, 공원 동물이 실제로 들어가 쉴 수 있도록 스케일·입구·빈 실내·수면 지점을 확인한 GLB 자산이다. 공원에 6채를 놓고 동물 AI와 연결했다 (아래 "공원 배치와 동물 AI").

- 게임용 모델: `assets/models/pet-house-winter-*.glb`
- 런타임 카탈로그: `assets/models/pet-house-winter-catalog.json`
- 원본, 생성 작업 ID, 검증 기록: `output/meshy-pet-houses-winter-models-v1/`
- 독립 검토 패키지: `output/meshy-pet-houses-winter-models-v1/game-ready/`
- 뷰어: 검토 패키지에서 `python3 -m http.server 8766 --bind 127.0.0.1`을 실행한 뒤 `http://127.0.0.1:8766/`을 연다. 파일을 더블클릭하면 브라우저의 로컬 파일 fetch 제한에 걸릴 수 있다.

## 생성과 최적화

6개 원본은 총 46,699,404 bytes, 일반 모델은 총 2,797,596 bytes로 약 94% 줄었다. LOD1 합계는 1,470,044 bytes, 충돌 모델 합계는 540,712 bytes다. 수치는 아래 재현 스크립트가 내보낸 최종 카탈로그 기준이다.

| 모델 | 일반 GLB | 삼각형 | LOD1 GLB | 충돌 GLB | 공간 |
| --- | ---: | ---: | ---: | ---: | --- |
| 숲속 오두막 | 763 KB | 31,190 | 578 KB | 95 KB | 고양이·강아지 |
| 버섯 하우스 | 396 KB | 24,000 | 166 KB | 72 KB | 고양이·소형견 |
| 조약돌 하우스 | 327 KB | 23,998 | 126 KB | 64 KB | 고양이·강아지 |
| 미니 캠핑카 | 411 KB | 24,000 | 216 KB | 110 KB | 고양이·강아지 |
| 통나무 아지트 | 509 KB | 27,562 | 240 KB | 137 KB | 아래: 고양이·소형견, 위: 고양이 |
| 나뭇잎 하우스 | 392 KB | 24,000 | 144 KB | 62 KB | 고양이·강아지 |

KB는 1,000 bytes다. 삼각형 목표치보다 입구와 지붕의 형상을 보존하는 오차 제한을 우선해 모델마다 최종 폴리곤 수가 다르다. 일반 모델은 1024 WebP, LOD1은 512 WebP 텍스처와 meshopt 압축을 사용한다. 충돌 모델은 텍스처·노멀·UV를 제거한 별도 메시다. 기존 공원 로더의 MeshoptDecoder와 WebP 지원을 그대로 쓸 수 있다.

Meshy 설정: `meshy-7.1`, 표준 형상, `meshy-n1` 이미지 기반 텍스처, 40,000 삼각형 리메시, 입력 이미지 보정 끔, GLB만 생성. 작업당 30크레딧, 총 180크레딧을 사용했다. 레퍼런스에 보이는 앞면을 유지했고, 한 장의 이미지에 보이지 않는 뒤쪽과 아래쪽은 Meshy가 추정한 형상이다.

## 공원 배치와 동물 AI

- 배치: `pnpm exec tsx scripts/add-pet-houses.ts` — 동물이 사는 곳 곁의 빈 눈밭을 찾아 지도 `pet-houses` 레이어에 쓰고 집 칸을 막는다. 문은 가장 가까운 길(9칸 안) 쪽, 길이 없으면 공원 가운데 쪽을 본다. 카탈로그에서 게임이 쓰는 수치(줄인 배율 포함)는 `packages/shared/src/petHouseModels.ts` 로 뽑는다.
  - 자리: 메인 길(아스팔트) 3칸 안, 공원 끝(바깥 6칸 안), 호수(얼음) 5칸 안 중 하나여야 하고, 눈놀이마당(플레이그라운드 타원 + 4칸)에는 두지 않는다. 푸드트럭·썰매 대여소·탁자·가로등과 거리를 두고 문 앞 8칸에 트럭·대여소가 없게 한다.
  - 크기: 원래 크기(너비 2.6–3.4m)는 커서, 그 집을 쓰는 동물이 걸어 들어가 누울 수 있는 만큼까지 줄인다. 배율은 `ASSET_TOOL_ROOT=/tmp/onepark-model-tools node scripts/fit-pet-house-scale.mjs` 가 줄인 집 삼각형에 걷기(데크→문턱→준비 자리)·수면 자세 상자를 부딪혀 찾은 값(`assets/models/pet-house-winter-fit.json`)이다. 줄인 배율로 못 들어가는 크기의 동물은 그 집을 쓰지 않는다.
  - 지금(2027-01-01): 통나무 아지트 ×0.80 고등어·메인 길가, 버섯 ×0.96 솜이·메인 길가, 조약돌 ×0.92 구름·메인 길가(숲속), 나뭇잎 ×0.90 양말·메인 길가, 캠핑카 ×0.74 콩이(코기)·호수 근처, 숲속 오두막 ×0.80 점박이·메인 길가.
- 서버(`apps/server/src/systems/petHouses.ts`, cats.ts·dogs.ts): 잘 때(고양이 60%·강아지 50%) 돌아다니는 범위 안의 빈 방을 예약 → 입구 정면(문 앞에서 0.9m)까지 걷기 → `AnimalState.house` 에 방을 적고 수면 자리에서 잔다 → 다 자거나, 주인이 오거나, ♥3 이상인 사람이 근처에 오면 입구 정면으로 나온다 (친한 사람 때문이면 기지개 없이 달려간다). 한 방에 한 마리. 안에서는 쓰다듬기·간식을 받지 않는다.
- 화면(`apps/client/src/sd/pet-houses.js`): 입구 축으로 몸을 돌려 곧게 문 앞 → 데크 폴짝 → 문턱 → 준비 자리 → 몸을 돌려 profile 수면 자리에 눕고, 나올 때는 거꾸로.
- 통나무 위층은 오르는 점프 길이 검증되지 않아 아직 쓰지 않는다. 일반 GLB 만 쓰고 LOD1·충돌 GLB 는 쓰지 않는다 (막힘은 지도 칸).
- 검사: `pnpm exec tsx scripts/check-pet-houses.ts`

## 진입과 수면을 연결할 때

단위는 미터, Y가 위, +Z가 출입구 방향이다. 받침대 바닥의 중앙을 원점으로 정렬했다. 기본 배율은 집 너비 2.6–3.4m이며 실제 공원 동물 크기를 기준으로 잡았다. 공원에서는 위 배치 스크립트가 집마다 줄여 쓴다. 더 줄일 때는 `fit-pet-house-scale.mjs` 로 통과 공간을 다시 잰다.

일반/LOD1/충돌 GLB에는 `PetHouseInteraction` 노드와 `main_approach`, `main_entry`, `main_staging`, `main_sleep` 등의 빈 노드가 들어 있다. 통나무집은 `upper_*`도 있다. 상세 데이터는 노드 extras와 카탈로그의 `rooms`에 들어 있다.

각 방의 `profiles`는 기존 공원 동물 모델의 실제 애니메이션 변형을 측정한 결과다. `cat`은 고등어 태비 1.1배, `small-dog`는 시바 1.25배, `dog`는 리트리버 1.25배다. 다른 품종이나 다른 배율은 별도 검증해야 한다.

수면 배치에는 방의 일반 마커보다 **해당 profile의 `sleepAnchor`, `sleepYaw`, `sleepRootOffset`**을 사용한다. `sleepRootOffset`은 이미 yaw가 반영된 집 로컬 좌표 오프셋이다. 동물의 부모 그룹 위치를 anchor + offset으로 잡고, 부모의 Y 회전에 sleepYaw를 적용하고, 자식 GLTF 씬에 profile.scale을 적용한다. 뷰어가 실제 적용 예다. 추가 상위 그룹이 집의 월드 위치·회전·배율을 담당하면 된다.

바닥이 올라가 있으므로 approach에서 sleep으로 곧장 보간하지 않는다. 서버에서 방을 예약한 뒤 approach → 데크/문턱 점프 → staging까지 걷기 → 방향 전환/몸 말기 → sleep 순서로 연결한다. 한 방은 한 마리만 사용하며, 통나무집 두 방은 따로 예약한다. 퇴장 후 예약을 해제한다.

**검증한 범위:** 최적화본·LOD1·충돌 메시 모두에서 17개의 방/동물 조합이 수면 자세의 보수적 바운딩박스 검사를 통과했다. 6개 주 출입구는 실내 바닥 높이로 데크와 문턱을 넘은 상태를 가정하고, staging까지 걷기 자세 바운딩박스를 33개 위치에서 검사했다. 발바닥 접촉 부근 5.5cm는 허용했다. 이 검사는 입구/내부 공간 확보 확인이며 실제 보행 물리 전체를 대신하지 않는다.

**추후 게임에서 확인할 범위:** 점프 곡선, 몸을 돌리고 눕는 혼합 자세, 기상/퇴장, 서버 방 예약과 경로 탐색. 특히 조약돌집은 둥근 후벽에 닿지 않도록 staging에서 먼저 몸을 돌려 눕혀야 한다. 통나무 위층은 수면 위치를 확인했지만 올라가는 점프 경로를 아직 검증하지 않았고, 낮은 천장 때문에 웅크린 자세로 진입해야 한다. `routePlan`은 이 작업을 위한 순서이며 `route`를 실행 가능한 직선 경로로 내보내지 않았다.

충돌 모델은 **정적인 오목 삼각형 메시**로 사용한다. 집 전체를 감싸는 박스나 하나의 convex hull로 바꾸면 출입구와 내부가 막힌다. 충돌 메시를 렌더링하지 말고, 동물용 실제 바닥은 수면 마커의 높이를 기준으로 맞춘다.

## 재현

프로젝트 `.mcp.json`에 설정된 Meshy MCP를 사용한다. 자격 증명을 코드에 복사하지 않는다. 이미 task.json에 기록된 작업을 다시 생성하지 않으며, 모호한 생성 타임아웃은 새 작업을 만들기 전에 확인하도록 중단한다.

```sh
python3 scripts/meshy-winter-pet-houses.py submit
python3 scripts/meshy-winter-pet-houses.py status
python3 scripts/meshy-winter-pet-houses.py download
```

로컬 최적화는 기존 glTF 도구 설치 경로를 `ASSET_TOOL_ROOT`로 지정한다. 필요한 패키지는 `@gltf-transform/core`, `@gltf-transform/extensions`, `@gltf-transform/functions` 4.x, `meshoptimizer`, `sharp`다. 일반 프로젝트 의존성으로 설치되어 있으면 이 환경 변수는 생략한다.

```sh
ASSET_TOOL_ROOT=/path/to/gltf-tools node scripts/build-winter-pet-house-assets.mjs
node scripts/measure-pet-house-animals.cjs
ASSET_TOOL_ROOT=/path/to/gltf-tools node scripts/check-winter-pet-house-access.mjs
ASSET_TOOL_ROOT=/path/to/gltf-tools node scripts/package-winter-pet-house-assets.mjs
node scripts/check-winter-pet-house-viewer.cjs
```

Playwright가 사용할 브라우저는 필요 시 `CHROMIUM_EXECUTABLE`로 지정한다. 패키징 스크립트가 뷰어 HTML, 공원 동물 텍스처, 오프라인 한글 폰트와 라이선스도 복사한다. 검증 기록 `access-check.json`, `animal-envelopes.json`, `viewer-check.json`과 렌더링 이미지는 원본 작업 폴더에 보관한다.
