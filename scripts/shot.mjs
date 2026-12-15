// Art-review screenshots through the Chrome DevTools Protocol.
// Usage: node scripts/shot.mjs --url <url> --out <file.png> [--eval "js"] [--wait ms] [--size WxH]
// The page is loaded with ?debug so window.RTS exposes the live game objects.
// --eval runs after boot and may return a promise; the tool waits for it.
import { spawn } from 'node:child_process';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const args=process.argv.slice(2);
const opt=(name,fallback)=>{const i=args.indexOf('--'+name);return i<0?fallback:args[i+1];};
const flag=name=>args.includes('--'+name);

const url=opt('url','http://localhost:3000/?art=1&debug=1');
const out=opt('out','test-results/art-review/shot.png');
const evalJs=opt('eval','');
const wait=Number(opt('wait','6000'));
const [width,height]=String(opt('size','1600x900')).split('x').map(Number);
// --dsf renders at a device pixel ratio, --clip crops to a region (x,y,w,h).
const dsf=Number(opt('dsf','1'));
const clip=opt('clip','');
const chrome=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port=Number(opt('port','9333'));

const sleep=ms=>new Promise(r=>setTimeout(r,ms));

const child=spawn(chrome,[
  '--headless=new','--disable-gpu','--use-gl=angle','--use-angle=swiftshader',
  '--hide-scrollbars','--mute-audio','--no-first-run','--no-default-browser-check',
  '--disable-extensions','--disable-background-networking','--disable-sync',
  `--remote-debugging-port=${port}`,`--window-size=${width},${height}`,url
],{stdio:['ignore','ignore','pipe']});
child.stderr.on('data',()=>{});

let target=null;
for(let i=0;i<80&&!target;i++){
  await sleep(250);
  try{
    const list=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target=list.find(t=>t.type==='page'&&t.url.includes('127.0.0.1')||t.type==='page'&&t.webSocketDebuggerUrl);
  }catch{}
}
if(!target){child.kill();throw Error('Chrome did not expose a page target');}

const ws=new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(Error('CDP socket failed'));});

let nextId=1;
const pending=new Map();
ws.onmessage=event=>{
  const msg=JSON.parse(event.data);
  if(msg.id&&pending.has(msg.id)){
    const {res,rej}=pending.get(msg.id);
    pending.delete(msg.id);
    if(msg.error)rej(Error(msg.method+' '+JSON.stringify(msg.error)));
    else res(msg.result);
  }
};
const send=(method,params={})=>new Promise((res,rej)=>{
  const id=nextId++;
  pending.set(id,{res,rej});
  ws.send(JSON.stringify({id,method,params}));
});

try{
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dsf,mobile:false});
  // Wait for the game to publish window.RTS.
  let ready=false;
  for(let i=0;i<80&&!ready;i++){
    await sleep(250);
    try{
      const r=await send('Runtime.evaluate',{expression:'!!(window.RTS&&window.RTS.renderer)',returnByValue:true});
      ready=!!r.result?.value;
    }catch{}
  }
  if(!ready)throw Error('window.RTS never appeared');
  if(evalJs){
    const r=await send('Runtime.evaluate',{expression:`(async()=>{${evalJs}})()`,awaitPromise:true,returnByValue:true});
    if(r.exceptionDetails)throw Error('eval failed: '+JSON.stringify(r.exceptionDetails.exception?.description||r.exceptionDetails.text));
    if(r.result?.value!==undefined)console.log('eval ->',JSON.stringify(r.result.value));
  }
  await sleep(wait);
  let clipSpec=null;
  if(clip){
    const [x,y,w,h]=clip.split(',').map(Number);
    clipSpec={x,y,width:w,height:h,scale:1};
  }
  const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,...(clipSpec?{clip:clipSpec}:{})});
  await mkdir(dirname(out),{recursive:true});
  await writeFile(out,Buffer.from(shot.data,'base64'));
  console.log('saved',out);
}finally{
  ws.close();
  child.kill();
}
