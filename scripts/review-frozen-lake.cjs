// 얼어붙은 호수와 썰매 대여소 미리보기 (낮·밤). docs/park-sled/*.png
// NODE_PATH=<Playwright modules> node scripts/review-frozen-lake.cjs
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PARK_CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('http://lake-review.local/**', route => {
      const filename = path.resolve('assets', '.' + new URL(route.request().url()).pathname);
      if (fs.existsSync(filename) && fs.statSync(filename).isFile()) return route.fulfill({ body: fs.readFileSync(filename) });
      return route.fulfill({ contentType: 'text/html', body: '<html lang="ko"><body style="margin:0"></body></html>' });
    });
    await page.goto('http://lake-review.local/');
    for (const file of ['three.min', 'GLTFLoader', 'meshopt_decoder', 'trees', 'lamps', 'ground', 'winter-shops', 'sled-rental', 'world'])
      await page.addScriptTag({ path: path.resolve(`apps/client/park3d/${file}.js`) });
    const map = JSON.parse(fs.readFileSync('assets/maps/park.json', 'utf8'));
    const rentals = map.layers.find(l => l.name === 'landmarks').objects.filter(o => o.type === 'sled-rental');
    assert.equal(rentals.length, 2);
    await page.evaluate(async map => {
      const T = THREE;
      const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(1280, 860); renderer.outputEncoding = T.sRGBEncoding; document.body.append(renderer.domElement);
      const defs = new Map(map.layers.find(l => l.name === 'trucks').objects.map(o => [o.name, { name: { ko: o.name } }]));
      const world = ParkWorld.create(T, map, defs, renderer); await world.modelsReady;
      if (!world.root.getObjectByName('frozen-lake')) throw Error('Missing frozen lake');
      if (world.root.getObjectByName('sled-rental')?.type === undefined) throw Error('Missing sled rental');
      const scene = new T.Scene(); scene.background = new T.Color(0xe6ebf6); scene.fog = new T.Fog(0xe6ebf6, 60, 160); scene.add(world.root);
      const hemi = new T.HemisphereLight(0xe5ecff, 0xa99a85, .8), sun = new T.DirectionalLight(0xfff0dc, .8);
      sun.position.set(-30, 70, 50); scene.add(hemi, sun);
      const camera = new T.PerspectiveCamera(30, 1280 / 860, .1, 400);
      window.lakeReview = { world, scene, renderer, camera, hemi, sun };
    }, map);
    // [파일, 바라볼 곳(칸), 카메라 위치(바라볼 곳에서 떨어진 만큼)]
    const north = rentals.find(o => o.name === 'sled-north'), south = rentals.find(o => o.name === 'sled-south');
    const shots = [
      ['lake-overview', [102, 100], [0, 70, 40]],
      ['north-rental', [north.x / 32, north.y / 32 + 1.5], [3, 7, 11]],
      ['south-rental', [south.x / 32, south.y / 32 - 1.5], [-3, 7, -11]],
      ['ice-close', [101, 80], [2, 6, 9]],
    ];
    const out = path.resolve('docs/park-sled'); fs.mkdirSync(out, { recursive: true });
    for (const night of [0, 1]) for (const [name, [x, z], [dx, dy, dz]] of shots) {
      if (night && name === 'lake-overview') continue;
      await page.evaluate(({ x, z, dx, dy, dz, night }) => {
        const r = lakeReview, y = r.world.heightAt(x, z);
        r.scene.background.set(night ? 0x252e46 : 0xe6ebf6); r.scene.fog.color.copy(r.scene.background);
        r.hemi.intensity = night ? .25 : .8; r.sun.intensity = night ? .12 : .8;
        r.camera.position.set(x + dx, y + dy, z + dz); r.camera.lookAt(x, y, z);
        r.world.update(3, night, new THREE.Vector3(x, y, z)); r.renderer.render(r.scene, r.camera);
      }, { x, z, dx, dy, dz, night });
      await page.screenshot({ path: path.join(out, `${name}${night ? '-night' : ''}.png`) });
    }
    await page.evaluate(() => lakeReview.world.dispose());
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ rentals: rentals.map(o => o.name), errors, out: 'docs/park-sled/' }));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
