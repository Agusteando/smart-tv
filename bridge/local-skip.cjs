'use strict'
const {detect}=require('./ad-icon.cjs')
const {extract}=require('./capture.cjs')
const {pixels}=require('./panel.cjs')
const {media}=require('./remote.cjs')
const yt='com.google.android.youtube.tv'
const pause=ms=>new Promise(r=>setTimeout(r,ms))
// Keep header and bottom rows on Android. No file or full raw frame crosses ADB.
const strip='screencap | (dd bs=1 count=16 2>/dev/null; tail -c 1244160)'
function region(b){
 const w=b.readUInt32LE(),h=b.readUInt32LE(4),format=b.readUInt32LE(8)
 if(![1,2,5].includes(format)||w<720||w>1920||Math.abs(w/h-16/9)>.01||b.length!==1244176)throw Error('strip')
 return (x,y)=>{
  const i=b.length-4*((h-Math.floor((y+.5)*h/810))*w-Math.floor((x+.5)*w/1440))
  return i<16?0:(b[i]+2*b[i+1]+b[i+2])/4
 }
}
function examine(px,via){
 // Only button and adjacent control regions. Never retain raw image.
 const hit=detect(px)
 let candidate=hit
 for(let y=720;!candidate&&y<=772;y+=6){
  let lit=0
  for(let x=948;x<1392;x+=3)lit+=px(x,y)>209
  if(lit>=9&&lit<47)candidate=true
 }
 return {hit,via,px,candidate}
}
function reader(adb){
 let fallbackUntil=0
 return async()=>{
  let fallback
  if(Date.now()>=fallbackUntil)try{
   return examine(region(await adb('exec-out',strip)),'strip')
  }catch(e){fallback=e.killed?'strip-timeout':'strip-unavailable';fallbackUntil=Date.now()+120000}
  const png=extract(await adb('exec-out','screencap','-p'))
  if(!png)throw Error('png')
  return {...examine(pixels(png,true),'png'),fallback}
 }
}
// 224 x 48, 2-bit gray, bottom-right only. In RAM, never written to disk.
function pack(px){
 const b=Buffer.alloc(2688)
 for(let i=0;i<10752;i++)b[i>>2]|=(px(944+2*(i%224),700+2*(i/224|0))>>6)<<((i%4)*2)
 return b.toString('base64')
}
function monitor(adb,allowed,epoch,screen,capture=reader(adb),now=Date.now){
 const s={last:'starting',attempts:0,visualEnabled:screen,history:[],readings:0,frames:0}
 let evidence=[],stopped=false,locked=false,blockUntil=0,vetoUntil=0,adUntil=0
 const busy=new Set(),timers=[]
 const focus=async()=>String(await adb('shell','dumpsys','window')).match(/mCurrentFocus=[^\n]*/)?.[0]
 function log(via,event,start,extra={}){
  const item={at:now(),event,via,ms:now()-start,...extra}
  s.last=event;s.history.push(item)
  if(s.history.length>96)s.history.shift()
  if(['press','playing-after-skip','still-visible','unconfirmed','press-error'].includes(event)){
   s.lastAction=item;console.log('Auto Skip',JSON.stringify(item))
  }
 }
 function prune(){evidence=evidence.filter(x=>now()-x.at<120000)}
 function keep(frame,event){
  if(!frame?.px||stopped)return
  prune()
  if(evidence.length&&now()-evidence.at(-1).at<1800)return
  evidence.push({at:now(),event,gray2:pack(frame.px)})
  if(evidence.length>4)evidence.shift()
 }
 function labels(xml){
  const valid=xml.includes('<node ')&&xml.includes('package="'+yt+'"')
  const hit=valid&&require('./skip.cjs').eligible(xml)
  const ad=hit||/(?:text|content-desc)="(?:Sponsored|Patrocinado|Anuncio [0-9]|Skip ad in|Omitir anuncio en)/i.test(xml)
  const selected=xml.match(/<node\s+[^>]*focused="true"[^>]*>/g)||[]
  const veto=!hit&&(selected.length>1||selected.some(t=>/password="true"|enabled="false"|countdown|en breve|skip ad in|omitir anuncio en/i.test(t)||!t.includes('package="'+yt+'"')||[...t.matchAll(/(?:text|content-desc)="([^"]+)"/g)].some(m=>!/^\d+$/.test(m[1])&&!/^(skip|saltar|omitir)\b/i.test(m[1]))))
  return {valid,hit,ad,veto}
 }
 const readLabels=async()=>labels(String(await adb('exec-out','uiautomator','dump','/dev/tty')))
 async function tick(via){
  const visual=via==='visual'
  if(stopped||locked||busy.has(via)||!allowed()||visual&&!screen)return
  busy.add(via)
  const start=now(),id=epoch()
  const current=()=>!stopped&&allowed()&&id===epoch()
  let owner=false,frame,stage='focus',info={}
  const note=event=>log(via,event,start,info)
  try{
   s.checked=start
   const before=await focus()
   if(!before?.includes(' '+yt+'/'))return note(before?'outside-youtube':'focus-unavailable')
   const stable=async()=>current()&&await focus()===before&&current()
   if(!current())return note('interrupted')
   stage=visual?'capture':'labels'
   frame=visual?await capture():await readLabels()
   if(!current()||locked||s.sentAt>=start)return note('interrupted')
   s.lastRead=now();s.readings++
   if(visual){
    s.frames++;s.lastVisual=frame.hit?'icon':'no-icon'
    info={source:frame.via,fallback:frame.fallback,candidate:!!frame.candidate}
    if(frame.fallback)log(via,frame.fallback,start)
   }else{
    if(frame.veto)vetoUntil=now()+1600
    s.lastLabels=frame.hit?'matched':frame.valid?'no-match':'labels-unavailable'
   }
   if(frame.hit||frame.ad){adUntil=now()+6000;s.lastAd=now()}
   if(!frame.hit){
    if(visual&&(frame.candidate||now()<adUntil)&&await stable())keep(frame,'no-icon')
    return note(visual?'no-icon':frame.ad?'waiting-for-skip':s.lastLabels)
   }
   s.matches=(s.matches||0)+1
   if(visual&&now()<vetoUntil){keep(frame,'focus-conflict');return note('focus-conflict')}
   if(now()<blockUntil)return note('cooldown')
   if(!await stable()||locked||now()<blockUntil)return note('interrupted')
   if(now()-start>(visual?5000:5500)){keep(frame,'stale-frame');return note('stale-frame')}
   locked=owner=true;stage='press';s.attempts++;s.sentAt=now();blockUntil=now()+12000
   s.verification='unconfirmed';note('press')
   await adb('shell','input','keyevent','KEYCODE_DPAD_CENTER')
   stage='verify'
   for(let i=0;i<3;i++){
    await pause(i?1100:850)
    if(!await stable())return note('unconfirmed')
    const check=screen?await capture():await readLabels()
    if(check.hit){keep(check,'still-visible');return note(s.verification='still-visible')}
    if(!screen&&(!check.valid||check.ad))continue
    if(screen&&check.candidate&&!check.hit){const extra=await readLabels();if(extra.ad||extra.hit)continue}
    const playing=media(String(await adb('shell','dumpsys','media_session'))).find(x=>x.app===yt&&x.state==='playing'&&x.title)
    if(!await stable())return note('unconfirmed')
    if(s.verification!=='button-gone')s.confirmedGone=(s.confirmedGone||0)+1
    s.verification='button-gone'
    if(playing){
     s.confirmedPlayback=(s.confirmedPlayback||0)+1;adUntil=0
     return note(s.verification='playing-after-skip')
    }
   }
   note(s.verification)
  }catch(e){
   const reason=stage+(e.killed?'-timeout':'-error')
   if(stage==='capture')s.lastVisual=reason
   if(owner)keep(frame,reason)
   note(reason)
  }finally{if(owner)locked=false;busy.delete(via)}
 }
 function schedule(via){
  const run=async()=>{
   await tick(via)
   if(stopped)return
   const ms=s.last==='outside-youtube'?2600:via==='visual'?200:screen?2800:450
   timers[via]=setTimeout(run,ms);timers[via].unref()
  }
  timers[via]=setTimeout(run,150);timers[via].unref()
 }
 function start(){if(screen)schedule('visual');schedule('labels');timers.clean=setInterval(prune,1000);timers.clean.unref();return api}
 const api={tick,start,state:(include=false)=>{prune();return {...s,ad:now()<adUntil,evidenceCount:evidence.length,evidence:include?evidence:[]}},
 stop(){stopped=true;evidence=[];Object.values(timers).forEach(clearTimeout)}}
 return api
}
module.exports={monitor,region,pack,reader}
