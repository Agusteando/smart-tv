const youtube='com.google.android.youtube.tv'
const label=/^(?:(?:omitir|saltar|saltar ahora)(?: (?:el |la |los )?(?:anuncios?|publicidad))?|skip(?: (?:this )?ads?)?)$/iu
function nested(xml){
 const yt='com.google.android.youtube.tv'
 let depth=0,inside=0,found=0,caption='',focused=0
 for(const [tag] of String(xml).matchAll(/<\/?node\b[^>]*>/g)){
  if(tag.startsWith('</')){
   if(depth===inside)inside=0
   if(--depth<0)return false
   continue
  }
  const a=Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]))
  if(a.focused==='true'){
   focused++
   if(a.package!==yt||a.enabled!=='true'||a.clickable!=='true'||a.password==='true'||a.text||a['content-desc']||!/(?:ad.*skip|skip.*ad)/i.test(a['resource-id']||'')||tag.endsWith('/>'))return false
   inside=depth+1
  }else if(inside){
   if(a.package!==yt||a.password==='true'||a.clickable==='true')return false
   for(const v of [a.text,a['content-desc']])if(v){caption=v.trim();found++}
  }
  if(!tag.endsWith('/>'))depth++
 }
 return depth===0&&focused===1&&found===1&&label.test(caption)
}
function eligible(xml){
 const selected=[]
 for(const hit of String(xml).matchAll(/<node\s+([^>]+)>/g)){
  const a=Object.fromEntries([...hit[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]))
  if(a.focused==='true')selected.push(a)
 }
 if(selected.length!==1)return false
 const b=selected[0]
 if(b.package!==youtube||b.enabled!=='true'||b.clickable!=='true'||b['password']==='true')return false
 const id=b['resource-id']||''
 const text=(b.text||b['content-desc']||'').trim().replace(/\s+/g,' ')
 if(/\d|countdown|en breve/i.test([b.text,b['content-desc']].join(' ')))return false
 if(!text)return nested(xml)
 if(!label.test(text))return false
 if(id)return /(?:skip.*ad|ad.*skip|skip_button)/i.test(id.split('/').pop())
 return /\b(ad|ads|anuncio|anuncios|publicidad)\b/i.test(text)
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function record(s,event,via){
 const h=s.history??=[]
 h.push({at:Date.now(),event,via})
 if(h.length>48)h.shift()
 if(!['no-match','outside-youtube','interrupted'].includes(event))
  console.log('Auto Skip',via,event)
 return s.last=event
}
async function scan(adb,ready,state,wait=delay,visual=null){
 let via='labels'
 const finish=x=>record(state,x,via)
 const foreground=async()=>String(await adb('shell','dumpsys','window')).match(/mCurrentFocus=[^\n]*/)?.[0]
 state.checked=Date.now()
 if(!ready())return finish('suspended')
 const before=await foreground()
 if(!before)return finish('focus-unavailable')
 if(!before.includes(' '+youtube+'/')){state.ad=false;return finish('outside-youtube')}
 const stable=async()=>ready()&&await foreground()===before&&ready()
 async function read(){
  // Overlap acquisition. Only use the visual result if labels cannot decide.
  const frame=visual?Promise.resolve().then(()=>visual(adb)).catch(()=>null):null
  let xml='',reason='no-match'
  try{xml=String(await adb('exec-out','uiautomator','dump','/dev/tty'))}
  catch(e){reason=e.killed?'read-timeout':'labels-unavailable'}
  const valid=xml.includes('<node ')&&xml.includes('package="'+youtube+'"')
  if(valid){state.lastRead=Date.now();state.readings=(state.readings||0)+1}
  else if(reason==='no-match')reason='labels-unavailable'
  const labelOK=valid&&eligible(xml)
  const evidence=valid&&/(?:text|content-desc)="(?:Sponsored|Patrocinado|Anuncio [0-9]|Skip ad in|Omitir anuncio en)/i.test(xml)
  const icon=await frame
  const selected=xml.match(/<node\s+[^>]*focused="true"[^>]*>/g)||[]
  const veto=selected.length>1||selected.some(t=>/password="true"|enabled="false"|countdown|en breve|skip ad in|omitir anuncio en/i.test(t)||
    !t.includes('package="'+youtube+'"')||[...t.matchAll(/(?:text|content-desc)="([^"]+)"/g)].some(m=>!/^\d+$/.test(m[1])&&!label.test(m[1])))
  const hit=labelOK||(!veto&&icon===true)
  if(hit)state.matches=(state.matches||0)+1
  state.ad=!!(hit||evidence||icon)
  if(state.ad)state.lastAd=Date.now()
  if(visual)state.lastVisual=icon===null?'unavailable':icon?veto?'focus-conflict':'icon':'no-icon'
  state.lastLabels=labelOK?'matched':reason
  return {hit,via:labelOK?'labels':'visual',reason:icon&&veto?'focus-conflict':state.ad?'waiting-for-skip':reason,
    clear:!state.ad&&(visual?icon===false:valid)}
 }
 if(!ready())return finish('interrupted')
 const result=await read()
 if(!result.hit)return finish(result.reason)
 via=result.via
 if(!await stable())return finish('interrupted')
 if(via==='visual'&&Date.now()-state.checked>5500)return finish('stale-frame')
 state.attempts++;state.sentAt=Date.now();state.verification='unconfirmed'
 record(state,'press',via)
 await adb('shell','input','keyevent','KEYCODE_DPAD_CENTER')
 for(let i=0;i<3;i++){
  await wait(i?1200:850)
  if(!await stable())return finish('unconfirmed')
  const after=await read()
  if(after.hit)return finish(state.verification='still-visible')
  if(!after.clear){if(after.reason==='waiting-for-skip')return finish('waiting-for-skip');continue}
  state.verification='button-gone'
  const sessions=require('./remote.cjs').media(String(await adb('shell','dumpsys','media_session')))
  const playing=sessions.find(x=>x.app===youtube&&x.state==='playing'&&x.title)
  if(playing&&await stable()){
   state.confirmedPlayback=(state.confirmedPlayback||0)+1
   state.ad=false
   state.confirmedGone=(state.confirmedGone||0)+1
   return finish(state.verification='playing-after-skip')
  }
  if(!visual)break
 }
 if(state.verification==='button-gone')state.confirmedGone=(state.confirmedGone||0)+1
 return finish(state.verification)
}
function watch(adb,allowed,epoch=()=>0,screen=false){return require("./local-skip.cjs").monitor(adb,allowed,epoch,screen).start()}
module.exports={eligible,probe:(adb,ready)=>scan(adb,ready,{attempts:0}),scan,watch}
