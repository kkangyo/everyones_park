// NODE_PATH=<Playwright modules> PARK_CHROMIUM_PATH=<Chromium> node scripts/review-park-cats.cjs
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PARK_CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 700 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (message) => { if (message.type() === 'error' && message.text().includes('THREE.WebGLProgram')) errors.push(message.text()); });
    await page.route('http://cat-review.local/**', (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (/^\/models\/(longhair-cat-(silver|cream)|cat-orange-tabby)\.glb$/.test(pathname)) return route.fulfill({ contentType: 'model/gltf-binary', body: fs.readFileSync(path.resolve('assets' + pathname)) });
      return route.fulfill({ contentType: 'text/html', body: '<style>body{margin:0;background:#e5e9ef}canvas{display:block}</style>' });
    });
    await page.goto('http://cat-review.local/');
    for (const name of ['three.min.js', 'GLTFLoader.js', 'SkeletonUtils.js', 'meshopt_decoder.js']) await page.addScriptTag({ path: path.resolve('apps/client/park3d/' + name) });
    const source = fs.readFileSync('apps/client/src/sd/main.js', 'utf8');
    const coats = fs.readFileSync('packages/shared/src/animals.ts', 'utf8').match(/export const CAT_COATS = ([\s\S]*?) as const;/)[1];
    const ramp = source.slice(source.indexOf('const ramp ='), source.indexOf('// Meshy 인형용'));
    const materials = source.slice(source.indexOf('const mats ='), source.indexOf('const geos ='));
    const outline = source.slice(source.indexOf('const OUTLINE ='), source.indexOf('const SHADOW_TEX ='));
    const parts = source.slice(source.indexOf('const INK ='), source.indexOf('// ───────── Meshy 인형:'));
    const cat = source.slice(source.indexOf('function buildCat('), source.indexOf('/** 다른 사람의 꾸미기 조합:'));
    const pose = source.slice(source.indexOf('function poseCat('), source.indexOf('// ───────── 이모티콘'));
    const fur = ['outline.js', 'longhair-cat.js'].map((f) => fs.readFileSync('apps/client/src/sd/' + f, 'utf8').replace(/^import .*;\n/gm, '').replace(/export /g, '')).join('\n');
    await page.addScriptTag({ content: `(async () => {
      const THREE = window.THREE, CAT_COATS = ${coats};
      ${fur}
      const LONGHAIR_CATS = await loadLonghairCats(THREE);
      const scene = new THREE.Scene();
      ${ramp}\n${materials}\n${outline}\n${parts}
      const SPH = new THREE.SphereGeometry(1, 16, 12);
      ${cat}\n${pose}
      const FACE_VEC = {down:[0,1],up:[0,-1],left:[-1,0],right:[1,0]};
      const yawOf = (f) => Math.atan2(FACE_VEC[f][0], FACE_VEC[f][1]);
      const turn = (a,b,k) => a + (((b-a) % (Math.PI*2) + Math.PI*3) % (Math.PI*2) - Math.PI) * Math.min(1,k);
      const ease = (a,b,k) => a + (b-a) * Math.min(1,k);
      window.__catReview = {scene, CAT_COATS, buildCat, poseCat, CP_SIT, CAT_POSE};
    })().catch((error) => { throw error; });` });
    await page.waitForFunction(() => window.__catReview);
    const result = await page.evaluate(() => {
      const T = THREE, api = window.__catReview, scene = api.scene;
      scene.background = new T.Color(0xe5e9ef);
      scene.add(new T.HemisphereLight(0xdfe4ff, 0x8a7fb0, .55));
      const sun = new T.DirectionalLight(0xfff0dc, .7); sun.position.set(-3, 7, 5); scene.add(sun);
      const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(1200, 700);
      const camera = new T.OrthographicCamera(-.47,.47,.47,-.47,.1,20);
      const cats = Object.entries(api.CAT_COATS).map(([coat, style]) => {
        const model = api.buildCat(coat); scene.add(model.root);
        const c = {model, pos:new T.Vector3(), yaw:0, facing:'down', action:'sit', pp:{...api.CP_SIT}, moving:false, animT:0};
        for (const action of Object.keys(api.CAT_POSE)) {
          c.action=action;
          for(let i=0;i<30;i++) api.poseCat(c,1/30,i/30);
          const hissing = ['hiss','hissWalk','hissBackstep'].includes(action);
          if (!model.gltf && model.fangs.visible !== hissing) throw Error(coat+': fangs should match hissing state');
          if (!model.gltf && action==='backstep' && (model.mouth.scale.y>.002 || Math.abs(model.ears[0].group.rotation.z)>.01)) throw Error(coat+': mouth and ears should relax while backing away');
          if (model.gltf) {
            if (!model.clips.includes(action)) throw Error(coat+': missing GLB animation '+action);
            // 입을 따로 키우는 장모 고양이만 (치즈 태비는 턱 뼈가 클립 안에서 벌어진다)
            const mouth = model.root.userData.longhair ? model.asset.getObjectByName('CatMouth') : null;
            if (mouth && hissing && mouth.scale.y < .7) throw Error(coat+': GLB hissing mouth should open');
            if (mouth && action==='backstep' && mouth.scale.y > .03) throw Error(coat+': GLB mouth should close while backing away');
          }
          scene.updateMatrixWorld(true);
          model.root.traverse(o=>{
            if(!o.matrixWorld.elements.every(Number.isFinite))throw Error(coat+': invalid '+action+' transform');
            if(o.geometry)for(const attribute of Object.values(o.geometry.attributes))for(const value of attribute.array)if(!Number.isFinite(value))throw Error(coat+': invalid geometry');
            if(o.isSkinnedMesh){
              o.skeleton.update();const positions=o.geometry.attributes.position, weights=o.geometry.attributes.skinWeight;
              for(let vertex=0;vertex<positions.count;vertex++){
                if(Math.abs(weights.getX(vertex)+weights.getY(vertex)+weights.getZ(vertex)+weights.getW(vertex)-1)>1e-5)throw Error('Tail skin weights must sum to one');
                const p=new T.Vector3().fromBufferAttribute(positions,vertex);o.boneTransform(vertex,p);p.applyMatrix4(o.matrixWorld); // 모델마다 메시 로컬 단위가 달라 세계 좌표(고양이 = 원점)로 잰다
                if(!p.toArray().every(Number.isFinite)||p.length()>1.5)throw Error(coat+': invalid skinned tail in '+action);
              }
            }
          });
        }
        c.action='sit'; for(let i=0;i<60;i++)api.poseCat(c,1/30,i/30);
        model.root.visible=false; return {coat, style, model};
      });
      const firstClone=api.buildCat('silver-longhair'),secondClone=api.buildCat('silver-longhair');
      const firstBones=[],secondBones=[];
      firstClone.root.traverse(o=>{if(o.isBone)firstBones.push(o)});secondClone.root.traverse(o=>{if(o.isBone)secondBones.push(o)});
      if(firstBones.length!==4||secondBones.length!==4||firstBones.some((bone,i)=>bone===secondBones[i]))throw Error('GLB cats must have independent skeletons');
      firstClone.update('hiss',1);secondClone.update('backstep',1);
      if(firstClone.asset.getObjectByName('CatMouth').scale.y<.7||secondClone.asset.getObjectByName('CatMouth').scale.y>.03)throw Error('GLB cat animations must be independent');
      firstClone.dispose();secondClone.dispose();
      const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=700;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#e5e9ef';ctx.fillRect(0,0,1200,700);
      cats.forEach(({coat,style,model},i)=>{
        model.root.visible=true;camera.position.set(.65,.65,1.6);camera.lookAt(0,.29,0);
        renderer.setSize(300,300);renderer.render(scene,camera);
        const x=i%4*300,y=Math.floor(i/4)*350;
        ctx.drawImage(renderer.domElement,x,y);ctx.fillStyle='#363749';ctx.font='16px sans-serif';ctx.textAlign='center';ctx.fillText(coat,x+150,y+325);
        model.root.visible=false;
      });
      document.body.append(canvas);
      const detail = document.createElement('canvas'); detail.width = 1200; detail.height = 800;
      const detailCtx = detail.getContext('2d'); detailCtx.fillStyle='#e5e9ef';detailCtx.fillRect(0,0,1200,800);
      const views = [[0,.5,1.6],[.95,.55,1.3],[.85,.55,-1.3]];
      cats.filter(c=>c.style.longhair).forEach(({coat, model},row)=>{
        model.root.visible=true;
        views.forEach((view,col)=>{
          camera.position.set(...view);camera.lookAt(0,.3,0);renderer.setSize(380,380);renderer.render(scene,camera);
          detailCtx.drawImage(renderer.domElement,col*400+10,row*400);
          detailCtx.fillStyle='#363749';detailCtx.font='15px sans-serif';detailCtx.textAlign='center';detailCtx.fillText(coat+' / '+['front','three-quarter','rear'][col],col*400+200,row*400+390);
        });
        model.root.visible=false;
      });
      return { image:canvas.toDataURL(), detail:detail.toDataURL(), coats:cats.length, longhair:cats.filter(c=>c.style.longhair).length, actions:Object.keys(api.CAT_POSE).length };
    });
    assert.equal(result.coats, 8); assert.equal(result.longhair, 2); assert.deepEqual(errors, []);
    const out = path.resolve('docs/park-cats'); fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'cat-variants.png'), Buffer.from(result.image.split(',')[1], 'base64'));
    fs.writeFileSync(path.join(out, 'longhair-glb-preview.png'), Buffer.from(result.detail.split(',')[1], 'base64'));
    delete result.image; delete result.detail; console.log(JSON.stringify({ ...result, errors }));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
