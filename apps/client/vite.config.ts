import { readdirSync, rmSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";
import { COLYSEUS_PATH } from "../../packages/shared/src/paths.ts";
import { mapEditPlugin } from "./map-edit-plugin.ts";

// assets/(publicDir)는 통째로 복사되므로, 게임이 받지 않는 작업용 파일은 빌드가 끝난 뒤 dist 에서 지운다 (dev 서버는 그대로 준다)
const NOT_SHIPPED = [
  /(^|\/)[^/]*_[^/]*\.glb$/, // Meshy 에서 받은 원본 모델 (이름에 _). 게임은 줄인 모델(이름에 - 만)을 쓴다
  /^sprites\/snowmen\//, // 눈사람 시안 그림·생성 프롬프트
  /^christmas-tree\//, // 크리스마스 트리 부품 원본·레퍼런스 그림 (게임은 models/xmas-*.glb)
  /^maps\/\.backup\//,
  // 게임이 부르지 않는 예전 시안 모델 (2026-12-23 확인: 코드 어디서도 안 씀)
  /^models\/(dog-golden-puppy-meshy-v1|cat-mackerel-tabby-rigged-v1|cat-calico-model-v1)\.glb$/,
];
function dropUnshipped(): Plugin {
  let outDir = "";
  return {
    name: "drop-unshipped-assets",
    apply: "build",
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() {
      let dropped = 0;
      for (const file of readdirSync(outDir, { recursive: true, withFileTypes: true })) {
        if (!file.isFile()) continue;
        const path = join(file.parentPath, file.name), rel = relative(outDir, path).split(sep).join("/");
        if (NOT_SHIPPED.some((re) => re.test(rel))) { rmSync(path); dropped++; }
      }
      // 비게 된 폴더도 지운다 (깊은 곳부터)
      const dirs = readdirSync(outDir, { recursive: true, withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(d.parentPath, d.name));
      for (const dir of dirs.sort((a, b) => b.length - a.length)) if (!readdirSync(dir).length) rmSync(dir, { recursive: true });
      console.log(`작업용 파일 ${dropped}개를 dist 에서 뺐다`);
    },
  };
}

// 게임 서버 주소. 개발(vite dev)·미리보기(vite preview) 모두 API·헬스체크·게임 접속을 여기로 넘긴다.
// (운영에서는 Caddy가 같은 역할)
const serverUrl = process.env.SERVER_URL ?? "http://localhost:2567";

// 브라우저가 접속하는 포트. 실행 환경마다 다르게 쓴다 (README "개발 환경별 실행" 참고)
//   폰  : 5173  (PC에서 ssh -L 15173:localhost:5173 터널로 접속)
//   WSL : 15173 (Windows가 5173을 예약 포트로 막는 경우가 있어서 피함)
// 어느 쪽이든 PC 브라우저 주소는 http://localhost:15173 으로 같다.
const port = Number(process.env.CLIENT_PORT ?? 5173);

// IP·localhost 말고 이 이름으로 들어와도 받는다 (외부 개발: http://everyones-park.com:3100). 목록 밖 이름은 Vite 가 막는다
const allowedHosts = ["everyones-park.com"];

const proxy: Record<string, string | ProxyOptions> = {
  "/health": serverUrl,
  "/api": serverUrl,
  // Colyseus 매치메이킹(HTTP) + 게임 연결(WebSocket). 앞의 /colyseus 는 떼고 넘긴다
  [COLYSEUS_PATH]: {
    target: serverUrl,
    ws: true,
    rewrite: (path) => path.slice(COLYSEUS_PATH.length) || "/",
  },
  // Colyseus Monitor (개발 전용. 서버가 production 이면 404)
  "/monitor": serverUrl,
};

export default defineConfig({
  // 지도 편집 저장 통로 (pnpm dev 에서만. 운영 빌드에는 없음): /?edit
  plugins: [mapEditPlugin(), dropUnshipped()],
  // 리포 루트의 assets/ (맵·타일·스프라이트)를 그대로 제공. 서버도 같은 맵 파일을 읽는다.
  publicDir: "../../assets",
  server: {
    host: true, // 터널·WSL 포트 연결·같은 네트워크 PC 어디서든 접속할 수 있게
    port,
    // 포트가 이미 쓰이고 있으면 다른 포트로 몰래 바꾸지 말고 에러를 낸다 (터널 포트가 어긋나지 않게)
    strictPort: true,
    allowedHosts,
    proxy,
  },
  // pnpm preview: 빌드 결과물로 운영과 같은 조건에서 시험
  preview: {
    host: true,
    port,
    strictPort: true,
    allowedHosts,
    proxy,
  },
  build: {
    // 메인 = 3D SD 겨울 공원 (index.html). three.js 등은 park3d/ 의 전역 스크립트라 번들에 들어가지 않는다
    rollupOptions: { input: { main: "index.html" } },
  },
});
