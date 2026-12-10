// NODE_PATH=<Playwright modules> node scripts/review-park-entrance.cjs
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PARK_CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('http://entrance-review.local/**', route => {
      const filename = path.resolve('assets', '.' + new URL(route.request().url()).pathname);
      if (fs.existsSync(filename) && fs.statSync(filename).isFile()) return route.fulfill({ body: fs.readFileSync(filename) });
      return route.fulfill({ contentType: 'text/html', body: '<html lang="ko"><body style="margin:0"></body></html>' });
    });
    await page.goto('http://entrance-review.local/');
    if (process.env.PARK_REVIEW_FONT) {
      await page.addStyleTag({ content: `@font-face{font-family:'Noto Sans KR';src:url(data:font/ttf;base64,${fs.readFileSync(process.env.PARK_REVIEW_FONT).toString('base64')})}` });
      await page.evaluate(() => document.fonts.load('70px "Noto Sans KR"'));
    }
    for (const file of ['three.min', 'GLTFLoader', 'meshopt_decoder', 'trees', 'lamps', 'ground', 'winter-shops', 'world'])
      await page.addScriptTag({ path: path.resolve(`apps/client/park3d/${file}.js`) });
    const map = JSON.parse(fs.readFileSync('assets/maps/park.json', 'utf8'));
    const result = await page.evaluate(async map => {
      const T = THREE, spawn = map.layers.find(l => l.name === 'spawns').objects[0];
      const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(1280, 900); renderer.outputEncoding = T.sRGBEncoding; document.body.append(renderer.domElement);
      const defs = new Map(map.layers.find(l => l.name === 'trucks').objects.map(o => [o.name, { name: { ko: o.name } }]));
      const world = ParkWorld.create(T, map, defs, renderer); await world.modelsReady;
      const stone = world.root.getObjectByName('entrance-stone');
      if (!stone?.getObjectByName('entrance-stone-lettering')) throw Error('Missing entrance stone or lettering');
      const scene = new T.Scene(); scene.background = new T.Color(0xe6ebf6); scene.add(world.root);
      scene.add(new T.HemisphereLight(0xe5ecff, 0xa99a85, .8));
      const sun = new T.DirectionalLight(0xfff0dc, .8); sun.position.set(spawn.x / 32 - 10, 30, spawn.y / 32 + 10); scene.add(sun);
      const x = spawn.x / 32, z = spawn.y / 32, y = world.heightAt(x, z);
      const camera = new T.PerspectiveCamera(40, 1280 / 900, .1, 180);
      camera.position.set(x + 2, y + 11, z + 15); camera.lookAt(x, y, z - 3);
      world.update(0, 0, new T.Vector3(x, y, z)); renderer.render(scene, camera);
      window.entranceReview = { world, scene, renderer, camera, x, y, z };
      return { spawn: [x, z], stone: stone.position.toArray(), label: map.layers.find(l => l.name === 'entrance-design').objects[0].properties[0].value };
    }, map);
    fs.mkdirSync('docs/park-entrance', { recursive: true });
    await page.screenshot({ path: 'docs/park-entrance/preview.png' });
    await page.evaluate(() => { const r = entranceReview; r.scene.background.set(0x252e46); r.scene.children.forEach(o => { if (o.isHemisphereLight) o.intensity = .25; if (o.isDirectionalLight) o.intensity = .12; }); r.world.update(1, 1, new THREE.Vector3(r.x, r.y, r.z)); r.renderer.render(r.scene, r.camera); });
    await page.screenshot({ path: 'docs/park-entrance/preview-night.png' });
    await page.evaluate(() => entranceReview.world.dispose());
    assert.deepEqual(errors, []);
    fs.writeFileSync('docs/park-entrance/review.json', JSON.stringify({ ...result, errors }, null, 2) + '\n');
    console.log(JSON.stringify({ ...result, errors, screenshot: 'docs/park-entrance/preview.png' }));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
