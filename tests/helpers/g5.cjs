"use strict";
// GOLD-22: Gold switches are ON by default now. These tests were written against the old Gold-off default,
// so any default-on switch the test does not name is set explicitly to 0 (Gold off, as before).
const GB22_DEFAULT_ON = ["oneMoreRun", "goldDebrief", "goldGuidance", "goldReceipt", "goldShopMatch", "goldDiscovery", "goldProgress", "goldFlavour", "goldLayoutFixes", "goldAmbient", "night"];
function gb22GoldOff(q) {
  q = q || "";
  const have = new URLSearchParams(q.startsWith("?") ? q.slice(1) : q);
  const add = GB22_DEFAULT_ON.filter(n => !have.has(n)).map(n => n + "=0");
  if (!add.length) return q;
  return q + (q === "" ? "?" : (q === "?" ? "" : "&")) + add.join("&");
}
// G5 test helpers. Disposable profiles; no seeds or run IDs.

const { chromium } = require("playwright");
const fs=require("fs"),http=require("http"),path=require("path");
const RUN="gutterbones1977:run:v1", META="gutterbones1977:meta:v1", SETTINGS="gutterbones1977:settings:v1";
const FX=path.join(__dirname,"..","fixtures","gb1");
const fixture=id=>JSON.parse(fs.readFileSync(FX+"/"+id+".json","utf8")).storage;
async function env(){
 const servers=[];
 async function serve(root){
  const s=http.createServer((req,res)=>{
   const u=decodeURIComponent((req.url||"/").split("?")[0]);
   const f=path.join(root,u==="/"?"/index.html":u);
   if(!f.startsWith(root)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){res.statusCode=404;return res.end();}
   res.setHeader("Content-Type",({".html":"text/html",".js":"text/javascript",".webp":"image/webp",".png":"image/png",".jpg":"image/jpeg",".css":"text/css",".svg":"image/svg+xml"})[path.extname(f)]||"application/octet-stream");
   fs.createReadStream(f).pipe(res);
  });
  await new Promise(r=>s.listen(0,"127.0.0.1",r));servers.push(s);
  return "http://127.0.0.1:"+s.address().port;
 }
 const browser=await chromium.launch();
 async function open(base,o={}){
  const vp=o.viewport||{width:1366,height:768};
  const mobile=vp.width<600||vp.height<450;
  const ctx=await browser.newContext({viewport:vp,hasTouch:mobile,isMobile:mobile,reducedMotion:"reduce"});
  const p=await ctx.newPage();
  p.errors=[];p.on("pageerror",e=>p.errors.push(e.message));
  const st=fixture(o.id||"gb1-saved-mid-run");
  if(st[SETTINGS])st[SETTINGS].reducedMotionPref=true;
  if(o.edit)o.edit(st[RUN],st);
  await p.addInitScript(({st})=>{
   window.__GB_G4_TEST_PROFILE__=true;
   if(!sessionStorage.getItem("g5seed")){
    sessionStorage.setItem("g5seed","1");
    for(const [k,v] of Object.entries(st))localStorage.setItem(k,JSON.stringify(v));
   }
  },{st});
  await p.goto(base+"/index.html"+(o.rawQuery!==undefined?gb22GoldOff(o.rawQuery):gb22GoldOff("?layoutAudit=1"+(o.query?"&"+o.query:""))),{waitUntil:"domcontentloaded",timeout:90000});
  await p.waitForFunction(()=>window.__GB_LAYOUT_AUDIT__,null,{timeout:90000});
  if(o.start){await p.evaluate(()=>window.__GB_E2E__.startNewRun());}
  else if(o.resume!==false){await p.evaluate(()=>window.__GB_LAYOUT_AUDIT__.resumeSavedRun());}
  await p.waitForTimeout(o.wait||1500);
  return {ctx,p};
 }
 return {browser,serve,open,close:async()=>{await browser.close();for(const s of servers)s.close();}};
}




const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const state=p=>p.evaluate(()=>{const e=window.__GB_E2E__;const s=e.getState();return {phase:s.phase,round:s.round,target:s.target,score:s.score,hands:s.hands,boss:s.activeBossId,clear:s.roundClearVisible,can:s.roundClearCanContinue,intro:!!document.querySelector('[data-layout-key="boss-intro-overlay"]'),story:!!document.querySelector('[aria-label="Story panel"]'),flavour:[...document.querySelectorAll('[data-gb-g5-flavour]')].map(x=>x.getAttribute('data-gb-g5-flavour')+': '+x.textContent),debug:e.debugStuck()};});

async function openRun(e,base,o={}){
 const q="?e2e=1&layoutAudit=1&"+(o.query??"goldProgress=1&goldFlavour=1&goldDebrief=1&oneMoreRun=1");
 const r=await e.open(base,{id:"gb1-returning-player",resume:false,viewport:o.viewport,rawQuery:q,wait:400,edit:o.edit});
 
 await r.p.evaluate(()=>{
   window.__g5Seen=[];
   new MutationObserver(()=>{for(const el of document.querySelectorAll('[data-gb-g5-flavour]')){
     const t=el.getAttribute('data-gb-g5-flavour')+': '+el.textContent;
     if(!el.__seen){el.__seen=true;window.__g5Seen.push({round:window.__GB_E2E__?.getState().round,t});}
   }}).observe(document,{subtree:true,childList:true,characterData:true,attributes:true});
 });
 await r.p.evaluate(()=>window.__GB_E2E__.startNewRun());
 await r.p.waitForFunction(()=>window.__GB_E2E__.getState().phase==="PLAY");
 await r.p.waitForTimeout(800);
 return r;
}
async function playHand(p,mode="win"){
 await p.evaluate(()=>{const e=window.__GB_E2E__;
   if(document.querySelector('[aria-label="Story panel"]'))e.skipIntroOverlays();
   e.dismissOverlays();
 });
 await p.waitForTimeout(100);
 await p.evaluate((mode)=>{const e=window.__GB_E2E__;
   const s=e.getState();
   if(mode==="win"){e.setQuotaTarget(1);e.prepareScore("C",[2,3,4,5,6]);}
   else if(mode==="lose"){e.setQuotaTarget(5000);e.setPlaysRemaining(1);e.prepareScore("C",[2,3,4,5,6]);}
 },mode);
}
// Drive until predicate. Stops before dismissing the requested pause.
async function until(p,pred,o={}){
 const start=Date.now();let lastAction=0;let s;let actedRound="";
 while(Date.now()-start<(o.timeout||90000)){
  s=await state(p);
  if(pred(s))return s;
  if(o.keepMenu)await p.evaluate(()=>window.__GB_LAYOUT_AUDIT__.openSystemMenu());
  const now=Date.now();
  if(s.story){await p.evaluate(()=>window.__GB_E2E__.skipIntroOverlays());await p.waitForTimeout(250);continue;}
  if(s.intro){
   const b=p.locator('[data-layout-key="boss-intro-continue"]');
   if(await b.isVisible().catch(()=>false)){await b.click().catch(()=>{});}
   await p.waitForTimeout(300);continue;
  }
  if(s.clear){
   if(s.can){await p.locator('[data-layout-key="round-clear-continue"]').click().catch(()=>{});}
   await p.waitForTimeout(300);continue;
  }
  if(s.phase==="GAMBLE"){await p.evaluate(()=>window.__GB_E2E__.takeSafeCut());await p.waitForTimeout(400);continue;}
  if(s.phase==="CARVING"){await p.evaluate(()=>window.__GB_E2E__.returnFromCarvingToShop());await p.waitForTimeout(400);continue;}
  if(s.phase==="SHOP"){
   await p.waitForTimeout(300);
   await p.evaluate(()=>window.__GB_E2E__.hitStreets());
   await p.waitForTimeout(900);continue;
  }
  if(s.phase==="PLAY"){
   if(s.debug.overlayActive||s.debug.breakdown||s.debug.resolution){await p.evaluate(()=>window.__GB_E2E__.dismissOverlays());}
   if(!s.debug.pendingFinalize&&!s.debug.bustActive&&now-lastAction>2200){
    const key=String(s.round);
    // Avoid scoring a second hand while a clear is being processed.
    if(!(actedRound===key && o.single!==false && now-lastAction<6000)){
      const lose=o.loseAt && o.loseAt(s);
      await playHand(p,lose?"lose":"win");
      lastAction=Date.now();actedRound=key;
    }
   }
  }
  if(s.phase==="RAP_SHEET"||s.phase==="VICTORY")return s;
  await p.waitForTimeout(300);
 }
 throw new Error("drive timeout "+JSON.stringify(s));
}

async function endDetails(p){
 for(let i=0;i<40;i++){
  const story=await p.locator('[aria-label="Story panel"]').first().isVisible().catch(()=>false);
  if(story)await p.evaluate(()=>window.__GB_E2E__?.skipIntroOverlays());
  if(await p.locator('[data-layout-key="gold-newspaper-details"]').count())break;
  await p.waitForTimeout(400);
 }
 await p.waitForTimeout(1000);
 const d=p.locator('[data-layout-key="gold-newspaper-details"]');
 await d.waitFor({state:"attached",timeout:10000});
 await d.evaluate(el=>{el.open=true;});
 await p.waitForTimeout(200);
 if(!(await d.evaluate(el=>el.open)))throw new Error("Run details did not open");
 return d;
}
async function dismissBoss(p){
 const b=p.locator('[data-layout-key="boss-intro-continue"]');
 await b.waitFor({state:"visible",timeout:10000});
 await b.click();
 await b.waitFor({state:"detached",timeout:10000});
 await p.waitForTimeout(400);
}
module.exports={env,fixture,RUN,META,SETTINGS,openRun,state,until,playHand,endDetails,dismissBoss};
