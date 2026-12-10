// NODE_PATH=<playwright modules> LD_LIBRARY_PATH=<Chromium libraries> node scripts/check-animal-audio-browser.cjs
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const esbuild=require(require.resolve('esbuild',{paths:[require.resolve('tsx')]}));
const bundle=(entry,globalName)=>esbuild.buildSync({entryPoints:[entry],bundle:true,format:'iife',globalName,write:false}).outputFiles[0].text;
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try {
  const page=await browser.newPage(),errors=[],failures=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)failures.push(r.url());});
  await page.route('http://animal-audio.local/**',route=>{
   const pathname=new URL(route.request().url()).pathname;
   if(pathname.startsWith('/sounds/'))return route.fulfill({contentType:pathname.endsWith('.mp3')?'audio/mpeg':'audio/wav',body:fs.readFileSync(path.resolve('assets'+pathname))});
   return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><button id="unlock">Enable audio</button>'});
  });
  await page.goto('http://animal-audio.local/');
  await page.addScriptTag({content:bundle('apps/client/src/audio/ParkSound.ts','ParkAudioTest')});
  await page.addScriptTag({content:bundle('apps/client/src/audio/AnimalFeedback.ts','FeedbackTest')});
  await page.evaluate(()=>{
   window.sound=new ParkAudioTest.ParkSound();
   // Isolate one-shot effects from unrelated background music in this harness.
   sound.setupMusic=()=>{};
  });
  await page.click('#unlock');
  await page.waitForFunction(()=>['catMeow','catHungry','dogBark','dogHowl'].every(id=>sound.buffers.has(id)),null,{timeout:20000});
  const result=await page.evaluate(()=>{
   const clips=['catMeow','catHungry','dogBark','dogHowl'].map(id=>{
    const b=sound.buffers.get(id),data=b.getChannelData(0);let peak=0;for(const sample of data)peak=Math.max(peak,Math.abs(sample));
    return {id,duration:b.duration,channels:b.numberOfChannels,sampleRate:b.sampleRate,peak,balancedPeak:peak*FeedbackTest.ANIMAL_SOUND_VOLUME[id]};
   });
   let listener={x:0,y:0},animal={x:20,y:0};const text=[];
   const feedback=new FeedbackTest.AnimalFeedback(sound,()=>listener,()=>animal,(_id,value)=>{
    const el=document.createElement('span');el.dataset.animalFx='';el.textContent=value;document.body.append(el);text.push(value);return el;
   });
   feedback.emit('dog','bark',0);feedback.emit('cat','meow',0);feedback.emit('cat','purr',0);feedback.update(0);
   const voiceCount=feedback.voices.size,voices=[...feedback.voices.values()].map(v=>v.voice),shown=[...text];
   listener={x:1000,y:0};feedback.update(200);const stopped=voices.every(v=>!v.playing),remaining=document.querySelectorAll('[data-animal-fx]').length;
   listener={x:0,y:0};feedback.update(1000);const noReplay=feedback.voices.size===0 && text.length===shown.length;
   sound.setVolume(.4,true);const muted=sound.master.gain.value===0;sound.setVolume(.4,false);const volume=Math.abs(sound.master.gain.value-.4)<.00001;
   return {clips,running:sound.ctx.state==='running',voiceCount,shown,stopped,remaining,noReplay,muted,volume};
  });
  assert.equal(result.running,true);assert.equal(result.voiceCount,1);assert.deepEqual(result.shown,['♥']);
  for(const clip of result.clips){assert.ok(clip.duration>0 && clip.peak>.001);assert.ok(clip.balancedPeak>.2 && clip.balancedPeak<.4,"Recording levels should be balanced before distance attenuation");}
  for(const key of ['stopped','noReplay','muted','volume'])assert.equal(result[key],true,key);assert.equal(result.remaining,0);
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
  fs.mkdirSync('docs/park-dogs',{recursive:true});fs.writeFileSync('docs/park-dogs/animal-audio-check.json',JSON.stringify(result,null,2)+'\n');
  console.log('✓ Real Chromium Web Audio: all four MP3s decoded, playback started, range exit stopped voices/text, no replay, mute/volume honored');
  console.log(result.clips.map(c=>`${c.id}: ${c.duration.toFixed(2)}s`).join('\n'));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
