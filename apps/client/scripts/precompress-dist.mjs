// dist/ 의 잘 줄어드는 파일(모델 GLB·JS·JSON·CSS·HTML·WAV 등)마다 .br(brotli 최고 압축)·.gz 를 미리 만든다.
// Caddy 가 file_server { precompressed br gzip } 로 브라우저가 받을 수 있는 것을 그대로 준다 (요청마다 압축하지 않아 폰 CPU 가 편함).
// brotli 최고 압축은 느려서(1.6MB 모델 약 3초) 내용 해시로 node_modules/.cache/precompress 에 남겨 두고, 바뀐 파일만 다시 압축한다.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const client = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(client, "dist"), cache = join(client, "node_modules/.cache/precompress");
const SQUEEZE = /\.(glb|gltf|js|mjs|css|html|json|svg|wav|txt|xml|wasm|ttf|otf)$/i;
const MIN_BYTES = 1024, KEEP_IF = 0.9; // 1KB 보다 작거나 10% 도 안 줄면 만들지 않는다
mkdirSync(cache, { recursive: true });

let files = 0, fresh = 0, before = 0, afterBr = 0;
const t0 = Date.now();
for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !SQUEEZE.test(entry.name)) continue;
  const path = join(entry.parentPath, entry.name), size = statSync(path).size;
  if (size < MIN_BYTES) continue;
  const data = readFileSync(path), hash = createHash("sha256").update(data).digest("hex");
  const brCache = join(cache, `${hash}.br`), gzCache = join(cache, `${hash}.gz`);
  if (!existsSync(brCache) || !existsSync(gzCache)) {
    writeFileSync(brCache, brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: size } }));
    writeFileSync(gzCache, gzipSync(data, { level: 9 }));
    fresh++;
  }
  const br = readFileSync(brCache), gz = readFileSync(gzCache);
  if (br.length <= size * KEEP_IF) writeFileSync(`${path}.br`, br);
  if (gz.length <= size * KEEP_IF) writeFileSync(`${path}.gz`, gz);
  files++; before += size; afterBr += Math.min(size, br.length);
}
const mb = (n) => (n / 1048576).toFixed(1);
console.log(`미리 압축: ${files}개 ${mb(before)}MB → brotli ${mb(afterBr)}MB (새로 압축 ${fresh}개, ${((Date.now() - t0) / 1000).toFixed(0)}초)`);
