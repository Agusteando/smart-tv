'use strict'
const {setTimeout:wait}=require('node:timers/promises')
const {volume}=require('./volume.cjs')
const {parse}=require('./menu.cjs')
const apps={'Disney+':'com.disney.disneyplus','Prime Video':'com.amazon.amazonvideo.livingroom',Netflix:'com.netflix.ninja',YouTube:'com.google.android.youtube.tv','YouTube Music':'com.google.android.youtube.tvmusic',Odin:'com.hisense.odinbrowser',Browser:'com.tcl.browser',USB:'com.jamdeo.tv.mediacenter',Games:'com.google.android.play.games',ePSXe:'com.epsxe.ePSXe',Settings:'com.android.tv.settings',TV:'com.mediatek.wwtv.tvcenter'}
function web(raw){
 if(typeof raw!=='string'||raw.length>1100||/[\s'";`$<>|\\()]/.test(raw))throw Error('Invalid web link')
 const u=new URL(raw)
 if(u.protocol!=='https:'||u.port||u.username||u.password||!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(u.hostname)||/\.(local|internal|localhost|lan|home)$/.test(u.hostname))throw Error('Expected public HTTPS hostname')
 return u.href
}
function link(app,raw){
 const url=web(raw),u=new URL(url)
 if(['Odin','Browser'].includes(app)||
  app==='Disney+'&&/^(www\.)?disneyplus\.com$/.test(u.hostname)&&/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:play|browse|movies|series|video)\/.+/i.test(u.pathname)||
  app==='Prime Video'&&/^(www\.)?primevideo\.com$/.test(u.hostname)&&/^\/(?:region\/[a-z]+\/)?(?:detail|watch)\/.+/i.test(u.pathname))
  return {pkg:apps[app],url}
 throw Error('Use a matching Disney+ or Prime Video title link or select a browser')
}
async function fast(level,adb,read=()=>volume(adb)){
 const first=await read()
 return batches(level,adb,first,read)
}
async function batches(level,adb,first,read=()=>volume(adb)){
 const initial=first.volume
 const safe=v=>v?.output==='speaker'&&v.muted===false&&Number.isInteger(v.level)&&v.min===initial.min&&v.max===initial.max&&v.level>=v.min&&v.level<=v.max
 if(!safe(initial)||!Number.isInteger(level)||level<initial.min||level>initial.max)return {...first,verified:false,error:'Speaker range or mute status unavailable'}
 let v=initial,keysSent=0,batches=0
 while(v.level!==level&&batches<2){
  const delta=level-v.level,count=Math.min(3,Math.abs(delta)),previous=v.level
  await adb('shell','input','keyevent',...Array(count).fill(delta>0?'KEYCODE_VOLUME_UP':'KEYCODE_VOLUME_DOWN'))
  keysSent+=count;batches++
  await wait(160)
  v=(await read()).volume
  if(!safe(v)||v.level!==previous+Math.sign(delta)*count)return {volume:v,verified:false,error:'Unexpected volume change. Check speaker level.',keysSent,batches}
 }
 return {before:initial.level,requested:level,volume:v,verified:v.level===level,more:v.level!==level,method:'local_keys',keysSent,batches}
}
async function select(label,read,press){
 const norm=x=>String(x).trim().toLowerCase().replace(/\s+/g,' ')
 const center=node=>{const b=node?.bounds?.match(/\d+/g)?.map(Number);return b?.length===4?[(b[0]+b[2])/2,(b[1]+b[3])/2]:null}
 const seen=new Set()
 for(let i=0;i<6;i++){
  const menu=await read(),match=x=>norm(x.label)===norm(label)
  const targets=menu.labels?.filter(match)||[],focused=menu.focused
  if(!focused||targets.length!==1||seen.has(focused.label))return {selected:false,reason:menu.state||'Ambiguous choice'}
  if(match(focused)){await press('CENTER');return {selected:true,label}}
  seen.add(focused.label)
  const from=center(focused)||center(menu.labels.find(x=>x.label===focused.label)),to=center(targets[0])
  if(!from||!to)break
  const dx=to[0]-from[0],dy=to[1]-from[1]
  if(!dx&&!dy)break
  await press(Math.abs(dx)>Math.abs(dy)?dx>0?'RIGHT':'LEFT':dy>0?'DOWN':'UP')
 }
 return {selected:false,reason:'No confirmed selection'}
}
async function choose(label,adb,options,kind,pkg){
 if(!options.allowScreen||typeof label!=='string'||!label.trim()||label.length>48)throw Error('Menu permission and exact label required')
 const focus=async()=>String(await adb('shell','dumpsys','window')).match(/mCurrentFocus=.*/)?.[0]||''
 const read=async()=>{
  const before=await focus()
  const current=before.match(/ u\d+ ([\w.]+)\//)?.[1]
  if(!current||pkg&&pkg!==current||!pkg&&!/^(com\.(hisense|mediatek|android\.tv|google\.android\.tv|jamdeo)\.)/.test(current))return {state:'unexpected-app'}
  const data=parse(await adb('exec-out','uiautomator','dump','/dev/tty'),current)
  if(await focus()!==before||!data.labels||data.count>40)return {state:'unknown-menu'}
  const labels=data.labels.map(x=>x.label).join(' ')
  if(kind==='profile'&&!/who.s watching|who is watching|qui[eé]n (?:est[aá] |va a )?(?:vi[ée]ndo|ver|ve)|elige (?:un |tu )?perfil|select (?:a |your )?profile/i.test(labels))return {state:'profile-picker-not-visible'}
  if(kind==='input'&&!/hdmi|inputs|entradas/i.test(labels))return {state:'inputs-not-visible'}
  if(kind==='picture'&&!/picture|imagen|brillo|brightness/i.test(labels))return {state:'picture-not-visible'}
  return data
 }
 return select(label,read,async k=>{await adb('shell','input','keyevent','KEYCODE_DPAD_'+k);await wait(380)})
}
module.exports={apps,web,link,batches,fast,select,choose}
