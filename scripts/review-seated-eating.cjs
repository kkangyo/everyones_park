// NODE_PATH=<Playwright modules> PARK_REVIEW_URL=http://localhost:3100 node scripts/review-seated-eating.cjs
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1250, height: 1040 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && m.text().includes('Shader Error')) errors.push(m.text()); });
    await page.route('**/src/sd/main.js*', async route => {
      let code = await (await route.fetch()).text();
      code = code.replaceAll('requestAnimationFrame(frame);', '/* deterministic review */').replace('window.__park =', 'window.__seatedEating = { buildPerson, posePerson, MENU, DEFAULT_LOOK }; window.__park =');
      await route.fulfill({ body: code, contentType: 'text/javascript' });
    });
    await page.goto(process.env.PARK_REVIEW_URL || 'http://localhost:3100/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__seatedEating, null, { timeout: 90000 });
    const report = await page.evaluate(() => {
      const T = THREE, api = window.__seatedEating;
      const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(250, 240);
      const scene = new T.Scene(); scene.background = new T.Color(0xe1d6c8); scene.add(new T.HemisphereLight(0xffffff, 0x888888, .8));
      const light = new T.DirectionalLight(0xffffff, .7); light.position.set(-3, 5, 4); scene.add(light);
      const camera = new T.PerspectiveCamera(32, 250 / 240, .01, 30), failures = [], results = [];
      const panel = document.createElement('div'); panel.style.cssText = 'position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#e1d6c8;display:grid;grid-template-columns:repeat(5,250px);align-content:start;color:#222;font:12px sans-serif'; document.body.append(panel);
      const chars = ['roller', 'curly', 'penguin', 'alpaca', 'sheep'].map(kind => {
        const model = api.buildPerson({ ...api.DEFAULT_LOOK, hair: kind });
        const seat = { yaw: 0, group: new T.Group(), slots: [{ x: 0, z: 0 }] };
        const c = { model, pos: new T.Vector3(), facing: 'down', yaw: 0, hop: 0, hands: [], eating: null, act: null, moving: false, walkT: 0, seat, snow: { s: '', t: 0 } };
        return { kind, c, seat };
      });
      const local = (m, bone) => m.root.worldToLocal(bone.getWorldPosition(new T.Vector3()));
      for (const { kind, c, seat } of chars) {
        const m = c.model;
        for (const seated of [true, false]) for (const side of ['left', 'right']) for (const item of api.MENU.values()) for (const stage of [0, 2]) {
          c.seat = seated ? seat : null;
          const h = { item, side, stage }; c.hands = [h]; c.eating = null;
          for (let i = 0; i < 90; i++) api.posePerson(c, 1 / 60, 0);
          c.eating = { h, t: 0 };
          let previous = ['left', 'right'].map(s => local(m, m.food[s].anchor));
          let maxStep = 0, maxMiss = 0, mouthMiss = null;
          const period = ['hot-choco', 'yuja-tea'].includes(item.id) ? item.eatSec / 17 : item.kind === 'drink' ? 3 : item.id === 'ttangkongppang' ? item.eatSec / 9 : 2.4;
          for (let frame = 0; frame <= Math.ceil(period * 60); frame++) {
            c.eating.t = frame / 60; api.posePerson(c, 1 / 60, 0);
            for (const [index, armSide] of ['left', 'right'].entries()) {
              const arm = m.doll.arm[armSide], hand = local(m, m.food[armSide].anchor);
              if (!hand.toArray().every(Number.isFinite)) failures.push(`${kind}/${item.id}/${side}: nonfinite hand`);
              maxStep = Math.max(maxStep, hand.distanceTo(previous[index])); previous[index].copy(hand);
              if (arm.weight > .99) maxMiss = Math.max(maxMiss, hand.distanceTo(arm.target));
            }
            if (m.biteFood?.visible && ['sundae', 'tteokbokki'].includes(item.id)) {
              const pickingSide = side === 'left' ? 'right' : 'left';
              if (m.doll.arm[pickingSide].reach > .99) {
                const bite = m.root.worldToLocal(m.biteFood.localToWorld(new T.Vector3(0, .18, 0)));
                const mouth = local(m, m.doll.bones.head); mouth.y += m.doll.mouth.y; mouth.z += m.doll.mouth.z;
                mouthMiss = Math.max(mouthMiss ?? 0, bite.distanceTo(mouth));
              }
            }
          }
          if (maxStep > .05) failures.push(`${kind}/${item.id}/${side}/${seated}/${stage}: hand jump ${maxStep}`);
          if (mouthMiss !== null && mouthMiss > .06) failures.push(`${kind}/${item.id}/${side}/${seated}/${stage}: bite misses mouth ${mouthMiss}`);
          results.push({ kind, item: item.id, side, seated, stage, maxStep, maxMiss, mouthMiss });
        }
      }
      // Switch the same dish between hands without replacing the character.
      for (const { kind, c, seat } of chars) for (const side of ['right', 'left', 'right']) {
        c.seat = seat; const h = { item: api.MENU.get('sundae'), side, stage: 0 }; c.hands = [h]; c.eating = { h, t: .85 };
        for (let i = 0; i < 120; i++) api.posePerson(c, 1 / 60, 0);
        const contact = c.model.root.worldToLocal(c.model.biteFood.localToWorld(new T.Vector3(0, .18, 0)));
        const mouth = local(c.model, c.model.doll.bones.head); mouth.y += c.model.doll.mouth.y; mouth.z += c.model.doll.mouth.z;
        if (contact.distanceTo(mouth) > .06) failures.push(`${kind}/${side}: switching hands moved the bite away from the mouth`);
      }
      // Camera rotation must preserve attachments and normal depth occlusion.
      let orbitViews = 0;
      for (const [angle, time] of [[0, .1], [0, .85], [Math.PI / 2, .85], [Math.PI * .65, .85]]) for (const { kind, c, seat } of chars) {
        c.seat = seat; const h = { item: api.MENU.get('sundae'), side: 'right', stage: 0 }; c.hands = [h]; c.eating = { h, t: time };
        for (let i = 0; i < 120; i++) api.posePerson(c, 1 / 60, 0);
        scene.add(c.model.root); scene.updateMatrixWorld(true);
        const head = c.model.doll.bones.head.getWorldPosition(new T.Vector3());
        camera.position.set(Math.sin(angle) * 3, head.y + .15, Math.cos(angle) * 3); camera.lookAt(0, head.y - .27, .15);
        const before = ['left', 'right'].map(s => c.model.food[s].anchor.getWorldPosition(new T.Vector3()));
        renderer.render(scene, camera); orbitViews++;
        for (const [i, side] of ['left', 'right'].entries()) if (before[i].distanceTo(c.model.food[side].anchor.getWorldPosition(new T.Vector3())) > 1e-8) failures.push(`${kind}: orbit moved ${side} hand`);
        c.model.root.traverse(o => { if (o.isMesh && !o.material.depthTest) failures.push(`${kind}: depth test left disabled`); });
        const cell = document.createElement('div'), label = document.createElement('div'), img = new Image();
        label.textContent = `${kind} ${Math.round(angle * 180 / Math.PI)}° t=${time}`; img.src = renderer.domElement.toDataURL(); cell.append(label, img); panel.append(cell);
        scene.remove(c.model.root);
      }
      return { cases: results.length, orbitViews, failures, results };
    });
    const out = path.resolve(process.env.PARK_SEATED_REVIEW_OUT || 'output/seated-food'); fs.mkdirSync(out, { recursive: true });
    await page.screenshot({ path: path.join(out, 'after.png') });
    fs.writeFileSync(path.join(out, 'review.json'), JSON.stringify({ ...report, errors }, null, 2) + '\n');
    console.log(JSON.stringify({ cases: report.cases, orbitViews: report.orbitViews, failures: report.failures, errors }));
    assert.deepEqual(errors, []); assert.deepEqual(report.failures, []);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
