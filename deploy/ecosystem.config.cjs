// 폰 서버 운영: pm2 가 게임 서버와 Caddy 를 띄우고, 죽으면 다시 띄운다.
//   pnpm deploy:phone        빌드 + 시작/재시작
//   pnpm exec pm2 ls / logs  상태·로그
// 폰은 Docker 를 쓸 수 없어서 (개발순서.md "폰 서버 운영 방식") 이 방식으로 운영한다.
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const SITE = process.env.SITE_ADDRESS || "everyones-park.com";

module.exports = {
  apps: [
    {
      name: "park-server",
      cwd: path.join(root, "apps/server"),
      script: "dist/index.js",
      // pm2 를 실행한 Node (nvm 의 Node 20) 로 서버를 띄운다
      interpreter: process.execPath,
      env: {
        NODE_ENV: "production",
        // 개발 서버(pnpm dev)가 2567 을 쓰므로 배포 서버는 2568. 둘을 함께 띄울 수 있다
        PORT: "2568",
        LOG_LEVEL: "info",
      },
      max_memory_restart: "300M",
      time: true,
    },
    {
      name: "park-caddy",
      script: process.env.CADDY_BIN || "caddy",
      args: ["run", "--config", path.join(root, "deploy/Caddyfile"), "--adapter", "caddyfile"],
      interpreter: "none",
      env: {
        // 기본은 도메인 everyones-park.com: HTTPS 인증서를 자동으로 받는다. 폰 안에서는 3080·3443 으로 듣고,
        // 공유기에서 바깥 80 → 3080, 바깥 443 → 3443 포워딩 필요 (Caddyfile 맨 위 설명).
        // 도메인 없이 HTTP 포트 하나로 열려면 SITE_ADDRESS=:3200 pnpm deploy:phone (3100 은 외부 개발용 Vite 가 쓴다)
        SITE_ADDRESS: SITE,
        REDIRECT_HOST: SITE.startsWith(":") ? "localhost" : SITE,
        HTTP_PORT: process.env.HTTP_PORT || "3080",
        HTTPS_PORT: process.env.HTTPS_PORT || "3443",
        CLIENT_DIST: path.join(root, "apps/client/dist"),
        GAME_SERVER: "localhost:2568",
      },
    },
  ],
};
