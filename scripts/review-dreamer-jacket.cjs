// NODE_PATH=<Playwright modules> PARK_REVIEW_URL=http://localhost:3100 node scripts/review-dreamer-jacket.cjs
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 760 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && m.text().includes('Shader Error')) errors.push(m.text()); });
    await page.route('**/src/sd/main.js*', async route => {
      let code = await (await route.fetch()).text();
      code = code.replaceAll('requestAnimationFrame(frame);', '/* deterministic review */').replace('window.__park =', 'window.__jacket = { buildPerson, posePerson, MENU, DEFAULT_LOOK }; window.__park =');
      await route.fulfill({ body: code, contentType: 'text/javascript' });
    });
    await page.goto(process.env.PARK_REVIEW_URL || 'http://localhost:3100/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__jacket, null, { timeout: 90000 });
    const report = await page.evaluate(() => {
      const T = THREE, api = window.__jacket, model = api.buildPerson({ ...api.DEFAULT_LOOK, hair: 'roller' });
      const meshes = []; model.root.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
      if (meshes.length !== 2) throw Error('Expected the original doll and its skinned jacket lining');
      meshes.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count);
      const [body, lining] = meshes;
      const read = (attribute, i, k) => {
        const value = attribute[['getX', 'getY', 'getZ', 'getW'][k]](i), array = attribute.isInterleavedBufferAttribute ? attribute.data.array : attribute.array;
        if (!attribute.normalized) return value;
        return array instanceof Uint8Array ? value / 255 : array instanceof Uint16Array ? value / 65535 : array instanceof Int16Array ? Math.max(-1, value / 32767) : value;
      };
      const key = (mesh, i) => {
        const a = mesh.geometry.attributes, position = [0, 1, 2].map(k => read(a.position, i, k).toFixed(5)).join(',');
        const weights = [0, 1, 2, 3].map(k => [mesh.skeleton.bones[read(a.skinIndex, i, k)].name, read(a.skinWeight, i, k)]).filter(([, w]) => w > .001).sort((a, b) => a[0].localeCompare(b[0])).map(([j, w]) => j + ':' + w.toFixed(4)).join(',');
        return position + '|' + weights;
      };
      const original = new Set(Array.from({ length: body.geometry.attributes.position.count }, (_, i) => key(body, i)));
      const index = lining.geometry.index, count = index ? index.count : lining.geometry.attributes.position.count;
      // Each wall quad is two triangles: one on the garment's rim edge, one reaching the sunk bone-axis edge.
      let rimEdges = 0;
      for (let t = 0; t < count; t += 3) {
        let joined = 0;
        for (let k = 0; k < 3; k++) if (original.has(key(lining, index ? index.getX(t + k) : t + k))) joined++;
        if (joined < 1) throw Error('A lining wall does not touch the garment position and joint weights');
        if (joined >= 2) rimEdges++;
      }
      if (rimEdges * 2 < count / 3) throw Error('A lining edge does not share the garment position and joint weights');
      const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(300, 350);
      const scene = new T.Scene(); scene.background = new T.Color(0xff00ff); scene.add(model.root); scene.add(new T.HemisphereLight(0xffffff, 0x888888, .8));
      const light = new T.DirectionalLight(0xffffff, .7); light.position.set(-3, 5, 4); scene.add(light);
      const camera = new T.PerspectiveCamera(30, 300 / 350, .01, 30), gl = renderer.getContext();
      const before = new Uint8Array(300 * 350 * 4), after = new Uint8Array(before.length), results = [];
      const c = { model, pos: new T.Vector3(), facing: 'down', yaw: 0, hop: 0, hands: [], eating: null, act: null, moving: false, walkT: 0, seat: null, snow: { s: '', t: 0 } };
      const seat = { yaw: 0, group: new T.Group(), slots: [{ x: 0, z: 0 }] };
      const tick = () => { for (let i = 0; i < 100; i++) api.posePerson(c, 1 / 60, 0); };
      const pixels = array => gl.readPixels(0, 0, 300, 350, gl.RGBA, gl.UNSIGNED_BYTE, array);
      const background = (array, i) => array[i] > 250 && array[i + 1] < 5 && array[i + 2] > 250;
      for (const seated of [true, false]) for (const item of ['eomuk', 'sundae']) for (const side of ['left', 'right']) for (const time of [0, .5, .85, 1.5, 2.3]) {
        const h = { item: api.MENU.get(item), side, stage: 0 }; c.hands = [h]; c.eating = { h, t: time }; c.seat = seated ? seat : null; tick();
        for (const angle of [0, 45, 90, 135, 180, 225, 270, 315]) {
          const radians = angle * Math.PI / 180; camera.position.set(Math.sin(radians) * 2.8, seated ? .95 : 1.25, Math.cos(radians) * 2.8); camera.lookAt(0, seated ? .68 : .95, 0);
          lining.visible = false; renderer.render(scene, camera); pixels(before);
          lining.visible = true; renderer.render(scene, camera); pixels(after);
          let filled = 0;
          for (let i = 0; i < before.length; i += 4) if (background(before, i) && !background(after, i)) filled++;
          results.push({ seated, item, side, time, angle, filled });
        }
      }
      const reproduced = results.filter(r => r.seated && r.item === 'eomuk' && r.side === 'right' && r.time === .85 && [225, 270, 315].includes(r.angle));
      if (reproduced.reduce((n, r) => n + r.filled, 0) < 20) throw Error('The screenshot regression does not close the visible shoulder opening');
      // A direct comparison at the angle in the user's screenshot.
      const panel = document.createElement('div'); panel.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;grid-template-columns:repeat(4,300px);align-content:start;background:#665c53;color:white;font:14px sans-serif'; document.body.append(panel);
      scene.background.setHex(0x665c53); c.seat = seat;
      const h = { item: api.MENU.get('eomuk'), side: 'right', stage: 0 }; c.hands = [h]; c.eating = { h, t: .85 }; tick();
      for (const angle of [90, 270]) for (const closed of [false, true]) {
        const radians = angle * Math.PI / 180; camera.position.set(Math.sin(radians) * 2.8, .95, Math.cos(radians) * 2.8); camera.lookAt(0, .68, 0); lining.visible = closed; renderer.render(scene, camera);
        const cell = document.createElement('div'), label = document.createElement('div'), img = new Image(); label.textContent = `${angle}° / ${closed ? 'sealed' : 'original opening'}`; img.src = renderer.domElement.toDataURL(); cell.append(label, img); panel.append(cell);
      }
      lining.visible = true;
      return { cases: results.length, triangles: count / 3, reproduced, results };
    });
    const out = path.resolve('output/woman-tears'); fs.mkdirSync(out, { recursive: true });
    await page.screenshot({ path: path.join(out, 'comparison.png') });
    fs.writeFileSync(path.join(out, 'review.json'), JSON.stringify({ ...report, errors }, null, 2) + '\n');
    assert.deepEqual(errors, []); console.log(JSON.stringify({ cases: report.cases, triangles: report.triangles, reproduced: report.reproduced, errors }));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
