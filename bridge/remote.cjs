const {act}=require('./reader.cjs')
const stream=require('./stream.cjs')
const {visualChoice}=require('./panel.cjs')
const {apps:aliases,link,batches,choose}=require('./smart.cjs')
const {volume}=require('./volume.cjs')
const {readMenu}=require('./menu.cjs')
const {capture}=require('./capture.cjs')
const keys='UP DOWN LEFT RIGHT CENTER HOME BACK ENTER DEL MENU SETTINGS GUIDE TV TV_INPUT CHANNEL_UP CHANNEL_DOWN MEDIA_NEXT MEDIA_PREVIOUS MEDIA_PLAY MEDIA_PAUSE MEDIA_STOP MEDIA_REWIND MEDIA_FAST_FORWARD MEDIA_PLAY_PAUSE VOLUME_UP VOLUME_DOWN VOLUME_MUTE WAKEUP SLEEP SEARCH CAPTIONS INFO 0 1 2 3 4 5 6 7 8 9'.split(' ')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
function parseApps(out){
 return [...new Set(out.split(/\s+/).filter(x=>/^[a-zA-Z0-9_.]+\/[a-zA-Z0-9_.$]+$/.test(x)))]
}
function media(raw){
 return raw.split(/^\s*package=/m).slice(1).flatMap(b=>{
 const app=b.match(/^[\w.]+/)?.[0],s=b.match(/PlaybackState\s*\{state=(\d+)\b/)?.[1]
 const position=b.match(/PlaybackState[^\n]*?\bposition=(\d+)/)?.[1]
 const description=b.match(/metadata[^\n]*?description=([^\n]+)/i)?.[1]?.split(', ')[0].trim()
 const info={}
 if(position)info.positionMs=Number(position)
 if(['com.netflix.ninja','com.amazon.amazonvideo.livingroom','com.disney.disneyplus','com.google.android.youtube.tv'].includes(app)&&description&&!/^(null|none)$/i.test(description))info.title=description.slice(0,120)
 return app&&s?[{app,...info,state:({1:'stopped',2:'paused',3:'playing',6:'buffering'})[s]||'unknown'}]:[]
 })
}
async function execute(name,args,adb,options={}){
 if(name==='get_volume')return volume(adb)
 if(name==='set_volume'){
  if(!Number.isInteger(args?.level))throw Error('Integer level required')
  const r=await volume(adb,args.level)
  if(options.localKeys&&r.error?.startsWith('Read only.')&&r.volume?.output==='speaker'&&r.volume.muted===false)return batches(args.level,adb,r)
  return r
 }
 const shell=(...a)=>adb('shell',...a)
 const status=async()=>{
 const [window,session]=await Promise.all([shell('dumpsys','window'),shell('dumpsys','media_session')])
 const focus=window.match(/mCurrentFocus=.*/)?.[0]||'unknown'
 const isNetflix=focus.includes(' com.netflix.ninja/')
 const visual=options.visual&&options.allowScreen
 const shot=visual&&!isNetflix?capture(adb).catch(e=>({captureError:e.message})):null
 const image=await shot
 const sessions=media(session)
 const result={...image,focus,sessions}
 if(options.visual&&!options.allowScreen)result.captureError='Screen sharing is off'
 if(visual&&isNetflix){
  const active=sessions.some(s=>s.app==='com.netflix.ninja'&&s.state!=='stopped')
  result.menu=active?{state:'media-active'}:await readMenu(adb,focus,options)
  result.captureError='Netflix menu only: '+result.menu.state
 }
 return result
 }
 const start=async(...a)=>{
 const out=await shell('am','start',...a)
 if(/Error|Exception|unable to resolve/i.test(out))throw Error(out.slice(0,340))
 }
 const title=()=>{const t=String(args.title||'').normalize('NFD').replace(/\p{M}/gu,'').trim()
 if(!/^[a-zA-Z0-9 ._-]{1,100}$/.test(t))throw Error('Use letters, digits, spaces, dot, hyphen or underscore')
 return t}
 if(name==='status')return status()
 if(name==='stream_title'||['open_link','play_video'].includes(name)&&['Disney+','Prime Video'].includes(args.app)){
  return stream.launch(args,adb,()=>execute('open_app',{app:args.app},adb,{...options,visual:false}),start,status,options)
 }
 if(name==='open_link'){
  const {url,pkg}=link(args.app,args.url||args.id)
  await start('-a','android.intent.action.VIEW','-d',"'"+url+"'",'-p',pkg)
  await wait(1000)
  const r=await status()
  return {...r,sent:true,focused:r.focus.includes(' '+pkg+'/'),requestedApp:args.app}
 }
 if(name==='brightness'){
  if(!Number.isInteger(args.steps)||Math.abs(args.steps)>5)throw Error('Brightness steps must be an integer from -5 to 5')
  return execute('shortcut',{kind:'picture',label:'Brillo',app:''},adb,{...options,delta:args.steps})
 }
 if(name==='shortcut'){
  const {kind,label}=args
  if(kind==='channel'){
   if(typeof label!=='string'||!/^\d{1,4}$/.test(label))throw Error('Invalid channel')
   await shell('input','keyevent','KEYCODE_TV');await wait(850)
   if(!(await status()).focus.includes('com.mediatek.wwtv.tvcenter/'))return {error:'Live TV not in focus'}
   await shell('input','keyevent',...label.split('').map(k=>'KEYCODE_'+k))
   return {sent:true,...await status()}
  }
  if(!['input','picture','profile'].includes(kind))throw Error('Invalid shortcut')
  const pkg=kind==='profile'?aliases[args.app]:undefined
  if(kind==='profile'&&(typeof label!=='string'||!label.trim()||label.length>48||!['Netflix','Disney+','Prime Video'].includes(args.app)||!pkg))throw Error('Select a streaming service')
  if(kind==='input'&&!/^HDMI ?[1-4]$/i.test(label))throw Error('Expected HDMI number')
  if(kind==='picture'&&!/^(picture|imagen|brightness|brillo|backlight|luz de fondo)$/i.test(label))throw Error('Expected a picture setting')
  if(kind==='input'||kind==='picture'){
   if(!options.allowScreen)throw Error('Menu access required')
   const before=await status()
   if(kind==='input'){
    if(!before.focus.includes(' com.google.android.tvlauncher/'))return {selected:false,reason:'Open inputs from Home'}
    await shell('input','keyevent','KEYCODE_TV_INPUT');await wait(780)
   }else if(!before.focus.includes(' com.android.tv.settings/')){
    await shell('input','keyevent','KEYCODE_SETTINGS');await wait(1000)
   }
   const visual=await visualChoice(kind,label,adb,options)
   if(options.delta||visual.selected||kind==='input'||visual.reason!=='Menu or highlight unconfirmed')return {...visual,...await status()}
   const legacy=await choose(label,adb,options,kind,'com.android.tv.settings')
   return {...legacy,source:'accessibility',...await status()}
  }
  const state=await status()
  if(!state.focus.includes(' '+pkg+'/')){
   if(!options.allowScreen)throw Error('Menu permission required')
   await execute('open_app',{app:args.app},adb,{...options,visual:false});await wait(850)
  }
  const choice=await act({kind:'profile',value:label},pkg,adb,options,()=>execute('status',{},adb,{...options,visual:false}))
  return {...choice,selected:!!choice.selected,reason:choice.selected?undefined:choice.state,...await status()}
 }
 if(name==='movie'){
  const {app,profile,id,level}=args
  if(!['Netflix','Disney+','Prime Video'].includes(app))throw Error('Invalid service')
  if(app==='Netflix'){if(typeof id!=='string'||!/^\d{1,12}$/.test(id))throw Error('Invalid movie ID')}else stream.candidates(app,id)
  const audio=await execute('set_volume',{level},adb,options)
  if(!audio.verified)return {...audio,error:audio.error||'Volume not reached. Movie stopped before launch.'}
  if(profile){
   if(!options.allowScreen)throw Error('Enable menu access before profile selection')
   const choice=await execute('shortcut',{kind:'profile',app,label:profile},adb,{...options,visual:false})
   if(!choice.selected)return {audio,source:choice.source,reason:choice.reason,scans:choice.scans,error:'Profile selection unconfirmed. Movie not launched.'}
   return {audio,profileEvidence:choice.state,...await execute('play_video',{app,id},adb,{...options,visual:false})}
  }
  return {audio,...await execute('play_video',{app,id},adb,{...options,visual:false})}
 }
 if(name==='screen')return capture(adb)
 if(name==='guided'){
  const pkg=aliases[args.app]
  if(!pkg||!['YouTube','YouTube Music','USB','Games','TV','Settings'].includes(args.app)||!Array.isArray(args.keys)||!args.keys.length||args.keys.length>9||!args.keys.every(k=>['UP','DOWN','LEFT','RIGHT'].includes(k)))throw Error('Expected menu app and arrows')
  const view=async()=>{const r=await execute('status',{},adb,{...options,visual:false})
   if(!r.focus.includes(' '+pkg+'/')||r.sessions.some(s=>s.app===pkg&&s.state==='playing'))return {state:'unexpected-window'}
   if(!options.allowScreen)return {state:'screen-off'}
   const menu=require('./menu.cjs').parse(await adb('exec-out','uiautomator','dump','/dev/tty'),pkg)
   if(['private-screen','other-window'].includes(menu.state))return {state:menu.state}
   return {state:'safe',label:menu.focused?.label}
  }
  let i=0
  const fallback=async v=>v.state==='safe'?{...await status(),matched:false,moved:i,bundle:true}:{matched:false,moved:i,reason:v.state,bundle:true,captureError:'Stopped at '+v.state}
  let v=await view()
  if(!args.from||v.label!==args.from)return fallback(v)
  while(i<args.keys.length){
   let j=i+1
   while(j<args.keys.length&&j-i<3&&args.keys[j]===args.keys[i])j++
   await shell('input','keyevent',...args.keys.slice(i,j).map(k=>'KEYCODE_DPAD_'+k))
   i=j;await wait(280)
   const previous=v.label;v=await view()
   if(v.label&&v.label===args.to)return {matched:true,moved:i,label:v.label,bundle:true}
   if(!v.label||v.label===previous)return fallback(v)
  }
  return fallback(v)
 }
 if(name==='press'){
 if(!Array.isArray(args.keys)||!args.keys.length||args.keys.length>15||!args.keys.every(k=>keys.includes(k)))throw Error('Unsupported key sequence')
 if(args.keys.length>1&&args.keys.every(k=>k===args.keys[0])&&['LEFT','RIGHT','UP','DOWN','VOLUME_UP','VOLUME_DOWN'].includes(args.keys[0])){
   for(let i=0;i<args.keys.length;i+=3)await shell('input','keyevent',...args.keys.slice(i,i+3).map(k=>'KEYCODE_'+(keys.indexOf(k)<5?'DPAD_':'')+k))
  }else for(const [i,k] of args.keys.entries()){
   if(i>0)await wait(75)
   await shell('input','keyevent','KEYCODE_'+(keys.indexOf(k)<5?'DPAD_':'')+k)
  }
 }else if(name==='type_title')await shell('input','text',title().replace(/ +/g,'%s'))
 else if(['apps','open_app','search','play_video'].includes(name)){
 let apps=options.catalog?.until>Date.now()&&name!=='apps'?options.catalog.apps:null
 if(!apps){
 apps=parseApps((await Promise.all(['LEANBACK_LAUNCHER','LAUNCHER'].map(c=>shell('cmd','package','query-activities','--brief','--components','-a','android.intent.action.MAIN','-c','android.intent.category.'+c)))).join('\n'))
 if(apps.length&&options.catalog)Object.assign(options.catalog,{apps,until:Date.now()+60000})
 }
 const packages=[...new Set(apps.map(a=>a.split('/')[0]))]
 if(name==='apps')return packages
 const alias=Object.keys(aliases).find(a=>a.toLowerCase()===String(args.app).toLowerCase())
 const q=String(args.app||'').toLowerCase()
 const matches=packages.includes(q)?[q]:packages.filter(p=>q&&p.toLowerCase().includes(q))
 const pkg=({youtube:'com.google.android.youtube.tv',netflix:'com.netflix.ninja'})[q]
 const p=alias&&packages.includes(aliases[alias])?aliases[alias]:matches.includes(pkg)?pkg:matches.length===1?matches[0]:null
 if(!p)throw Error('Use apps to select one launchable package. Matches '+matches.join(', '))
 if(name==='open_app')await start('-n',apps.find(a=>a.startsWith(p+'/')).replace(/\$/g,'\\$'))
 if(name==='search'){
  const query=title()
  try{await start('-a','android.intent.action.SEARCH','--es','query',"'"+query+"'",'-p',p)}
  catch(e){
   if(!/unable to resolve/i.test(e.message)||![aliases['Prime Video'],aliases['Disney+']].includes(p)||!await stream.searchMenu(p,query,adb,options))throw e
  }
 }
 if(name==='play_video'){
 const yt=q==='youtube'&&/^[\w-]{11}$/.test(args.id),nf=q==='netflix'&&/^\d{1,12}$/.test(args.id)
 if(!yt&&!nf)throw Error('Invalid ID or service')
 if(yt&&args.offset!==undefined&&(!Number.isInteger(args.offset)||args.offset<0||args.offset>86400))throw Error('Invalid offset')
 if(yt)await start('-a','android.intent.action.VIEW','-d','https://www.youtube.com/watch?v='+args.id+(args.offset?'\\&t='+args.offset+'s':''),'-p',p)
 else {
 const url='https://www.netflix.com/title/'+args.id+'?source=30'
 await start('-a','android.intent.action.VIEW','-d',url,'--es','source','30','-p',p)
 const deadline=Date.now()+5200
 let state
 do{
 await wait(850)
 state=await status()
 if(state.sessions.some(s=>s.app===p&&s.state==='playing'))break
 }while(Date.now()<deadline)
 return {sent:true,requestedId:args.id,...state}
 }
 }
 }else throw Error('Unknown action')
 await wait(name==='press'?280:name==='type_title'?300:900)
 return {sent:true,...await status()}
}
module.exports={parseApps,execute,keys,media}
