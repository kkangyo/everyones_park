#!/usr/bin/env bash
# 폰 서버 배포: 의존성 설치 → 빌드 → pm2 로 게임 서버 + Caddy 시작(또는 무중단 재시작)
set -euo pipefail
cd "$(dirname "$0")/.."

CADDY="${CADDY_BIN:-caddy}"
if ! command -v "$CADDY" >/dev/null 2>&1; then
  echo "caddy 를 찾을 수 없습니다. README '폰 서버 배포' 의 설치 방법을 보거나 CADDY_BIN=/경로/caddy 로 지정하세요." >&2
  exit 1
fi

# 입장 토큰 서명 키: 운영 서버는 AUTH_SECRET 이 없으면 시작하지 않는다.
# 처음 배포할 때 한 번 만들어서 apps/server/.env 에 저장한다 (git 에 올라가지 않음. 서버가 시작할 때 읽음)
ENV_FILE=apps/server/.env
if [[ -z "${AUTH_SECRET:-}" ]] && ! grep -q '^AUTH_SECRET=.' "$ENV_FILE" 2>/dev/null; then
  echo "AUTH_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" >> "$ENV_FILE"
  echo "AUTH_SECRET 을 새로 만들어 $ENV_FILE 에 저장했습니다"
fi
# 관리자 키 (공지·내보내기·통계 API). 없으면 관리자 API 가 꺼지므로 처음 한 번 만든다
if [[ -z "${ADMIN_KEY:-}" ]] && ! grep -q '^ADMIN_KEY=.' "$ENV_FILE" 2>/dev/null; then
  echo "ADMIN_KEY=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")" >> "$ENV_FILE"
  echo "ADMIN_KEY 를 새로 만들어 $ENV_FILE 에 저장했습니다 (관리자 API 호출할 때 x-admin-key 헤더로)"
fi

pnpm install --frozen-lockfile
pnpm build
"$CADDY" validate --config deploy/Caddyfile --adapter caddyfile >/dev/null

pnpm exec pm2 startOrReload deploy/ecosystem.config.cjs --update-env
pnpm exec pm2 save

# 배포 확인: 게임 서버가 뜨고, Caddy 를 거쳐 /health 가 응답하는지 (폰 안에서 확인. 자기 공인 주소로 되돌아오는 접속은 공유기가 막기도 한다)
SITE="${SITE_ADDRESS:-everyones-park.com}"
up=""
for _ in $(seq 1 20); do
  if curl -fsS "http://localhost:2568/health" >/dev/null 2>&1; then up=1; break; fi
  sleep 0.5
done
if [[ -z "$up" ]]; then echo "게임 서버 헬스체크 실패. pnpm exec pm2 logs park-server 로 확인하세요." >&2; exit 1; fi
pnpm exec pm2 ls
if [[ "$SITE" == :* ]]; then
  curl -fsS "http://localhost${SITE}/health" >/dev/null && echo "배포 완료: http://<공인 IP>${SITE}" || { echo "Caddy 헬스체크 실패 (http://localhost${SITE}/health). pnpm exec pm2 logs park-caddy 로 확인하세요." >&2; exit 1; }
  exit 0
fi
# 도메인: 인증서는 DNS(A 레코드)와 공유기 포워딩(80→3080, 443→3443)이 준비돼야 나온다. 처음엔 몇십 초 걸린다
HTTPS="${HTTPS_PORT:-3443}"
for _ in $(seq 1 30); do
  if curl -fsS --resolve "${SITE}:${HTTPS}:127.0.0.1" "https://${SITE}:${HTTPS}/health" >/dev/null 2>&1; then echo "배포 완료: https://${SITE}"; exit 0; fi
  sleep 2
done
echo "게임 서버는 떴지만 https://${SITE} 인증서가 아직 없습니다." >&2
echo "  DNS: ${SITE} 의 A 레코드가 이 집 공인 IP 를 가리키는지, 공유기: 바깥 80→폰 ${HTTP_PORT:-3080}, 443→폰 ${HTTPS} 포워딩이 있는지 확인하세요." >&2
echo "  Caddy 가 계속 다시 시도합니다. 진행 상황: pnpm exec pm2 logs park-caddy" >&2
