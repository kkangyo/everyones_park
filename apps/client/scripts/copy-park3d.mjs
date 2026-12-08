// park3d/ (Vite 를 거치지 않는 전역 스크립트: three.min.js r128 · GLTFLoader · 공원 풍경 world.js 등 · 이모티콘 sprites-data.js)를 빌드 결과물 dist/park3d/ 에 그대로 복사한다.
// 메인 화면(/)이 여기서 읽는다. park3d/index.html · sd/index.html 은 예전 미리보기 주소를 메인(/, 지도 편집은 /?edit)으로 넘긴다.
import { cpSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const client = join(dirname(fileURLToPath(import.meta.url)), "..");
cpSync(join(client, "park3d"), join(client, "dist/park3d"), { recursive: true });
console.log("park3d → dist/park3d/");
