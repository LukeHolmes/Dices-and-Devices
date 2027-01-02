// © 2027 The Holmes Syndicate Ltd. All rights reserved. See LICENSE.
// Controlled frame-timestamp test for ISS-SCORE-NEG-01.
// Stale rAF callbacks (timestamp earlier than the recorded animation start) must not render a
// negative score. Run against any build; prints observed display samples.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const ROOT=__dirname;
const server=http.createServer((req,res)=>{const u=decodeURIComponent((req.url||'/').split('?')[0]);const p=path.join(ROOT,u==='/'?'index.html':u.replace(/^\//,''));if(!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.statusCode=404;res.end('nf');return;}const ext=path.extname(p);res.setHeader('Content-Type',ext==='.html'?'text/html':{' .js':''}[ext]||'application/octet-stream');fs.createReadStream(p).pipe(res);});
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;
  const b=await chromium.launch({headless:true});
  const page=await b.newPage({viewport:{width:844,height:390}});
  await page.goto(`${base}/index.html?e2e=1`,{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>window.__GB_E2E__,{timeout:60000});
  await page.evaluate(()=>window.__GB_E2E__.startNewRun());
  await page.waitForFunction(()=>window.__GB_E2E__.getState().phase==='PLAY',{timeout:20000});
  await page.waitForTimeout(500);

  // Install a stale-timestamp rAF shim: callbacks receive ts-3000 for the next 120 frames.
  await page.evaluate(()=>{
    const real=window.requestAnimationFrame.bind(window);
    window.__staleFrames=3;
    window.requestAnimationFrame=(cb)=>real((ts)=>{ const stale=window.__staleFrames>0; if(stale)window.__staleFrames--; cb(stale?ts-3000:ts); });
  });

  const samples=[];
  const read=async()=>page.evaluate(()=>{const el=document.querySelector('.play-status-quota-nums');return el?(el.innerText||'').trim():null;});
  samples.push(await read());
  await page.evaluate(()=>window.__GB_E2E__.setScore(40));
  for(let i=0;i<10;i++){ samples.push(await read()); await page.waitForTimeout(80); }
  // interrupted + falling transition
  await page.evaluate(()=>window.__GB_E2E__.setScore(0));
  for(let i=0;i<6;i++){ samples.push(await read()); await page.waitForTimeout(80); }
  const neg=samples.filter(s=>s&&/^-\d+/.test(s));
  console.log(JSON.stringify({samples,negativeSamples:neg},null,1));
  fs.writeFileSync('../gb-v043-work/v043-logs/score_neg_probe.json',JSON.stringify({samples,negativeSamples:neg},null,2));
  await b.close();server.close();
})();
