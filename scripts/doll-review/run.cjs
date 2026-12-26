// 인형(캐릭터) 동작 검토: 상황마다 인형을 6시점으로 렌더하고(행 = 인형·시각, 열 = 시점) 발 높이·팔 IK 오차·좌판 파묻힘·꼬리 높이를 잰다.
// 3100 개발 서버의 main.js 를 받아 buildPerson·posePerson 을 꺼내 쓴다. OVR(JSON)로 DOLL_KINDS 값을, PATCH(JSON [[찾을 글, 바꿀 글]])로 main.js 를 바꿔 시험할 수 있다.
// LD_LIBRARY_PATH=/tmp/onepark-browser/sysroot/usr/lib/aarch64-linux-gnu NODE_PATH=node_modules/.pnpm/playwright@1.66.1/node_modules \
//   node scripts/doll-review/run.cjs <출력폴더> curly,owl,mouse <상황,...|all>   (상황 이름은 scenarios.cjs, 렌더 일부 자르기는 crop.py)
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
const S = require("./scenarios.cjs");
const [OUT, KINDS = "curly,owl,mouse", WHICH = "all"] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.HOME + "/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux-arm64/chrome-headless-shell", args: ["--no-sandbox", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(m.text().slice(0, 300)); });
  await page.route("**/src/sd/main.js*", async (route) => {
    let code = await (await route.fetch()).text();
    code = code.replaceAll("requestAnimationFrame(frame);", "/* review */")
      .replace("window.__park =", "window.__dollrev = { buildPerson, posePerson, MENU, DEFAULT_LOOK, SEATS, DOLL_KINDS, get DOGS() { return DOGS; }, get buildCat() { return buildCat; }, get poseCat() { return poseCat; }, get CP_SIT() { return CP_SIT; }, get PET() { return PET; }, get headOf() { return headOf; } }; window.__park =");
    for (const [a, b] of JSON.parse(process.env.PATCH || "[]")) { if (!code.includes(a)) throw new Error("patch miss " + a); code = code.replace(a, b); }
    await route.fulfill({ body: code, contentType: "text/javascript" });
  });
  await page.goto(process.env.PARK_REVIEW_URL || "http://localhost:3100/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__dollrev, null, { timeout: 180000 });
  await page.addScriptTag({ path: path.join(__dirname, "harness.js") });
  await page.addScriptTag({ path: path.join(__dirname, "overlap.js") });
  if (process.env.PROPIN) await page.evaluate(() => { window.PROPIN = 1; });
  if (process.env.NOOV) await page.evaluate(() => { window.overlapCheck = null; });
  if (process.env.OVR) await page.evaluate((o) => { for (const [k, v] of Object.entries(o)) Object.assign(window.__dollrev.DOLL_KINDS[k], v); }, JSON.parse(process.env.OVR));
  const names = WHICH === "all" ? Object.keys(S) : WHICH.split(",");
  const all = {};
  for (const n of names) {
    try {
      const r = await page.evaluate(([src, kinds]) => window.runScenario(src, kinds), [S[n], KINDS.split(",")]);
      fs.writeFileSync(path.join(OUT, n + ".png"), Buffer.from(r.png.split(",")[1], "base64"));
      all[n] = r.metrics;
      console.log(n, JSON.stringify(r.metrics.map((m) => [m.kind, m.time, m.low, m.ik, m.inSeat, m.deep, m.inBack, m.tailLow, m.tailBack, m.extra, m.ov && JSON.stringify(m.ov)].filter((v) => v !== undefined))));
    } catch (e) { console.log("ERR", n, e.message.slice(0, 400)); }
  }
  fs.writeFileSync(path.join(OUT, "metrics.json"), JSON.stringify(all, null, 1));
  if (errors.length) console.log("page errors:", [...new Set(errors)].slice(0, 15));
  await browser.close();
})();
