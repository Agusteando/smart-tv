'use strict'
const {act}=require('./reader.cjs')
const {web,apps}=require('./smart.cjs')
const {parse}=require('./menu.cjs')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
function candidates(app,raw){
 const u=new URL(web(raw)),path=u.pathname
 if(app==='Prime Video'&&/^(www\.|app\.)?primevideo\.com$/.test(u.hostname)){
  const id=path.match(/^\/(?:-\/[a-z-]+\/|region\/[a-z]+\/)?(?:detail|watch)\/(?:[\w-]+\/)?([a-z0-9]{8,40})\/?$/i)?.[1]
  if(id)return [...new Set([u.origin+path,'https://www.primevideo.com/detail/'+id,'https://app.primevideo.com/detail/'+id,'https://www.amazon.com/gp/video/detail/'+id])]
 }
 if(app==='Disney+'&&/^(www\.)?disneyplus\.com$/.test(u.hostname)){
  const match=path.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?((?:play|browse|movies|series|video)\/[a-z0-9_/-]+)$/i)
  if(match)return [...new Set([u.origin+path,'https://www.disneyplus.com/'+match[1]])]
 }
 throw Error('Use an official title link for this service')
}
const norm=s=>String(s).normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')
function context(menu,profile){
 const labels=menu.labels?.map(x=>norm(x.label))||[]
 if(labels.some(x=>/who.s watching|who is watching|qui[eé]n (?:est[aá] |va a )?(?:vi[ée]ndo|ver|ve)|elige (?:un |tu )?perfil|select (?:a |your )?profile/i.test(x)))return 'picker'
 if(profile&&labels.some(x=>['continuar viendo para ','seguir viendo para ','continue watching for '].some(prefix=>x===prefix+norm(profile))))return 'active'
 return 'unknown'
}
async function menu(adb,pkg){
 const focus=async()=>String(await adb('shell','dumpsys','window')).match(/mCurrentFocus=.*/)?.[0]
 const before=await focus()
 if(!before?.includes(' '+pkg+'/'))return {state:'other-app'}
 const r=parse(await adb('exec-out','uiautomator','dump','/dev/tty'),pkg)
 return before===await focus()?r:{state:'window-changed'}
}
function field(xml,pkg){
 if(!xml.includes('</hierarchy>')||/password="true"|\b(?:login|pin|contraseña|payment|sign in|pago|comprar|password field)\b/i.test(xml))return false
 const fields=[...xml.matchAll(/<node\s+([^>]+)>/g)].map(m=>Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(x=>[x[1],x[2]])))
 const focused=fields.filter(x=>x.focused==='true')
 if(focused.length!==1||fields.some(x=>x.package!==pkg))return false
 const b=focused[0]
 return b.enabled==='true'&&b.password==='false'&&b.text===''&&/EditText|SearchView/.test(b.class)&&/search|buscar|búsqueda/i.test([b['resource-id'],b['content-desc'],b.hint].join(' '))
}
async function searchMenu(pkg,query,adb,options){
 if(!options.allowScreen||!/^[a-z0-9 ._-]{1,110}$/i.test(query))return false
 const read=()=>menu(adb,pkg)
 const data=await read()
 const labels=data.labels?.filter(x=>/^(buscar|search|búsqueda)$/i.test(x.label))||[]
 if(labels.length===1){
  const choice=await require('./smart.cjs').select(labels[0].label,read,async key=>{
   await adb('shell','input','keyevent','KEYCODE_DPAD_'+key);await wait(430)
  })
  if(!choice.selected)return false
 }
 const focus=async()=>String(await adb('shell','dumpsys','window')).match(/mCurrentFocus=.*/)?.[0]
 const before=await focus()
 if(!before?.includes(' '+pkg+'/'))return false
 const xml=String(await adb('exec-out','uiautomator','dump','/dev/tty'))
 if(!field(xml,pkg)||before!==await focus())return false
 await adb('shell','input','text',query.replace(/ +/g,'%s'))
 return true
}
function playable(data,title){
 const labels=data.labels?.map(x=>norm(x.label))||[]
 return !!title&&labels.filter(x=>x===norm(title)).length===1&&labels.length<=35&&
  !labels.some(x=>/rent|buy|purchase|subscribe|trial|comprar|alquilar|rentar|prueba|suscri|\$|trailer|tráiler/i.test(x))&&
  /^(reproducir|ver ahora|continuar viendo|reanudar|play|watch now|resume)$/i.test(data.focused?.label||'')
}
async function launch(args,adb,open,start,status,options){
 const {app,title}=args,pkg=apps[app],urls=candidates(app,args.url||args.id)
 const action='android.intent.action.VIEW'
 const tried=[]
 if(title!==undefined&&(typeof title!=='string'||!title.trim()||title.length>110||/[\x00-\x1f]/.test(title)))throw Error('Expected title')
 for(const url of urls){
  const intent=['-a',action,'-d',"'"+url+"'",'-p',pkg]
  const resolved=await adb('shell','cmd','package','resolve-activity','--brief',...intent).catch(()=>'')
  if(/No activity found|unable to resolve/i.test(resolved)){tried.push('unsupported');continue}
  try{await start(...intent)}catch(e){
   if(!/unable to resolve|no activity found/i.test(e.message))throw e
   tried.push('unsupported');continue
  }
  await wait(1150)
  let r=await status(),detail='link-sent',selection
  if(title&&options.allowScreen){
   for(let i=0;i<5&&!r.focus?.includes(' '+pkg+'/');i++){await wait(620);r=await status()}
   if(r.focus?.includes(' '+pkg+'/')&&!r.sessions?.some(s=>s.app===pkg&&s.state==='playing')){
    await wait(900)
    selection=await act({kind:'play',value:title},pkg,adb,options,status)
    detail=selection.state
    if(selection.activated)await wait(850)
    r=await status()
   }
  }
  return {sent:true,requestedApp:app,detail,selection,attempts:tried.length+1,...r}
 }
 const opened=await open()
 const base={...opened,fallback:'app-only',attempts:tried.length,requestedApp:app}
 if(!title||!opened.focus?.includes(' '+pkg+'/'))return base
 const query=title.normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9 ._-]/ig,' ').trim()
 if(!query)return base
 try{await start('-a','android.intent.action.SEARCH','--es','query',"'"+query+"'",'-p',pkg)}
 catch(e){
  if(!/unable to resolve/i.test(e.message))throw e
  if(!await searchMenu(pkg,query,adb,options))return {...base,reason:'search-field-unverified'}
 }
 await wait(1250)
 if(options.allowScreen){
  const selection=await act({kind:'play',value:title},pkg,adb,options,status)
  if(selection.activated||selection.state==='playing')return {sent:true,selection,...await status()}
  return {...base,...await status(),selection,fallback:'search'}
 }
 return {...base,...await status(),fallback:'search'}
}
module.exports={field,searchMenu,playable,context,candidates,menu,launch,norm}
