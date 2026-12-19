// NODE_PATH=<Playwright modules> PARK_REVIEW_URL=http://localhost:3100 node scripts/review-maru-idle.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 740 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/src/sd/main.js*', async route => {
      let code = await (await route.fetch()).text();
      code = code.replaceAll('requestAnimationFrame(frame);', '/* deterministic review */').replace('window.__park =', 'window.__maruIdle = { buildPerson, posePerson, DOLL, DEFAULT_LOOK }; window.__park =');
      await route.fulfill({ body: code, contentType: 'text/javascript' });
    });
    await page.goto(process.env.PARK_REVIEW_URL || 'http://localhost:3100/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__maruIdle, null, { timeout: 90000 });
    const report = await page.evaluate(() => {
      const T = THREE, api = window.__maruIdle, idle = api.DOLL.curly.clips.idle, wave = api.DOLL.curly.clips.wave;
      if (idle.duration !== 0 || idle.tracks.length !== wave.tracks.length) throw Error('Idle must be a complete still pose');
      for (const track of idle.tracks) {
        const reference = wave.tracks.find(t => t.name === track.name).createInterpolant().evaluate(0);
        if (track.times.length !== 1 || track.values.some((v, i) => Math.abs(v - reference[i]) > 1e-6)) throw Error('Idle differs from the start of the wave: ' + track.name);
      }
      const model = api.buildPerson({ ...api.DEFAULT_LOOK, hair: 'curly' });
      const c = { model, pos: new T.Vector3(), facing: 'down', yaw: 0, hop: 0, hands: [], eating: null, act: null, moving: false, walkT: 0, seat: null, snow: { s: '', t: 0 } };
      const tick = (count) => { for (let i = 0; i < count; i++) { if (c.moving) c.walkT += 1 / 60; api.posePerson(c, 1 / 60, 0); } };
      const snapshot = () => { const bones = {}; model.root.traverse(o => { if (o.isBone) bones[o.name] = [...o.position.toArray(), ...o.quaternion.clone().normalize().toArray(), ...o.scale.toArray()]; }); return bones; };
      const same = (a, b, label) => { for (const name in a) if (a[name].some((v, i) => !Number.isFinite(b[name][i]) || Math.abs(v - b[name][i]) > 1e-5)) throw Error(label + ': ' + name + ' / ' + JSON.stringify({ expected: a[name], actual: b[name] })); };
      const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(300, 340);
      const scene = new T.Scene(); scene.background = new T.Color(0xe1d6c8); scene.add(new T.HemisphereLight(0xffffff, 0x888888, .8)); scene.add(model.root);
      const light = new T.DirectionalLight(0xffffff, .7); light.position.set(-3, 5, 4); scene.add(light);
      const camera = new T.PerspectiveCamera(32, 300 / 340, .01, 30);
      const panel = document.createElement('div'); panel.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;grid-template-columns:repeat(4,300px);align-content:start;background:#e1d6c8;color:#222;font:14px sans-serif'; document.body.append(panel);
      const render = (title, angle) => { camera.position.set(Math.sin(angle) * 3, 1.05, Math.cos(angle) * 3); camera.lookAt(0, .7, 0); renderer.render(scene, camera); const cell = document.createElement('div'), label = document.createElement('div'), img = new Image(); label.textContent = title; img.src = renderer.domElement.toDataURL(); cell.append(label, img); panel.append(cell); };
      tick(180); const initial = snapshot();
      for (const angle of [0, Math.PI / 2]) {
        c.moving = false; c.act = null; tick(600); same(initial, snapshot(), 'Standing for ten seconds drifts'); render('Idle / 10 seconds', angle);
        c.act = { kind: 'wave', t: 0 }; tick(1); render('Wave / start', angle);
        tick(60); c.act = null; tick(240); same(initial, snapshot(), 'Wave leaves a different standing pose'); render('Idle / after waving', angle);
        c.moving = true; tick(90); c.moving = false; tick(180); same(initial, snapshot(), 'Walking leaves a different standing pose'); render('Idle / after walking', angle);
      }
      return { tracks: idle.tracks.length, stationarySeconds: 10, checked: ['wave reference', 'idle stability', 'wave to idle', 'walk to idle'], views: ['front', 'side'] };
    });
    const out = path.resolve('output/maru-idle'); fs.mkdirSync(out, { recursive: true });
    await page.screenshot({ path: path.join(out, 'after.png') });
    fs.writeFileSync(path.join(out, 'review.json'), JSON.stringify({ ...report, errors }, null, 2) + '\n');
    assert.deepEqual(errors, []); console.log(JSON.stringify({ ...report, errors }));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
