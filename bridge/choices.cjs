'use strict'
const norm=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim()
const stop=/\b(pin|password|contrase[ñn]a|passcode|login|log in|sign in|inici[a-z]* sesi[oó]n|inicia sesi[oó]n|ingresa|activate|activar|register|reg[ií]stra\w*|suscr[ií]\w*|subscri\w*|buy|rent|purchase|compr\w*|rentar|alquil\w*|trial|gratis|free trial|payment|pago|billing|tarjeta|qr|c[oó]digo|email|correo|mxn|usd|editar perfil activo|delete profile|eliminar perfil)\b|@|\$|(?:\d[ -]?){10}/iu
const screenData=(lines,w,h)=>{
 if(!Array.isArray(lines)||!lines.length||lines.length>100)return {state:'unreadable'}
 const labels=[]
 for(const line of lines){
  if(!Array.isArray(line)||line.length!==5)return {state:'invalid-ocr'}
  const [label,x,y,dx,dy]=line
  if(typeof label!=='string'||stop.test(label))return {state:'private-screen'}
  if(![x,y,dx,dy].every(Number.isFinite)||x<0||y<0||dx<=0||dy<=0||x+dx>w||y+dy>h)return {state:'invalid-ocr'}
  labels.push({label,point:[Math.floor(x+dx/2),Math.floor(y+dy/2)]})
 }
 return {state:'visible',labels,ocr:true}
}
const picker=/^(?:¿?qui[eé]n (?:est[aá] (?:viendo|mirando)|est[aá]s viendo|va a ver|ve|quiere ver)|who.s watching|who is watching|elige (?:un |tu )?perfil|selecciona (?:un |tu )?perfil|select (?:a |your )?profile)/i
function decide(data,goal){
 const {kind,value}=goal
 const rows=data.labels||[],labels=rows.map(x=>norm(x.label))
 if(!labels.length)return {state:data.state||'unreadable'}
 if(labels.some(x=>stop.test(x)))return {state:'private-screen'}
 const name=norm(value),exact=labels.filter(x=>x===name).length===1
 let state='unknown',test
 if(kind==='profile'){
  if(!name||name.length>48||stop.test(name)||/^(?:editar|agregar|añadir|gestionar|administrar|add|manage|edit|new|nuevo)\b/.test(name))return {state:'invalid-profile'}
  if(labels.some(x=>picker.test(x))){
   if(!exact)return {state:'profile-not-unique'}
   state='profile';test=x=>x===name
  }else if(labels.some(x=>['continuar viendo para ','seguir viendo para ','continue watching for '].some(prefix=>x===prefix+name)))return {state:'active'}
  else{
   state='switch';test=x=>/^(cambiar (?:de )?perfil|switch profiles?|cambiar de usuario)$/.test(x)
  }
 }else{
  if(!name||!exact||labels.some(x=>/tr[aá]iler|preview|avance oficial/.test(x)))return {state:'title-unconfirmed'}
  state='play';test=x=>/^(reproducir|ver ahora|continuar viendo|reanudar|play|watch now|resume|play movie|ver pel[ií]cula|continuar reproduciendo|reanudar reproducci[oó]n)$/.test(x)
 }
 const matches=rows.filter(x=>test(norm(x.label)))
 if(matches.length!==1)return {state:'no-unique-control'}
 const target=matches[0]
 if(data.ocr&&target.point)return {state,point:target.point}
 const f=norm(data.focused?.label)
 if(!f||labels.filter(x=>x===f).length!==1)return {state:'no-focus'}
 if(f===norm(target.label))return {state,key:'CENTER'}
 const center=n=>{const b=n?.bounds?.match(/\d+/g)?.map(Number);return b?.length===4?[(b[0]+b[2])/2,(b[1]+b[3])/2]:null}
 const from=center(data.focused)||center(rows.find(x=>norm(x.label)===f)),to=center(target)
 if(!from||!to)return {state:'no-bounds'}
 const dx=to[0]-from[0],dy=to[1]-from[1]
 if(!dx&&!dy)return {state:'no-direction'}
 return {state,key:Math.abs(dx)>Math.abs(dy)?dx>0?'RIGHT':'LEFT':dy>0?'DOWN':'UP'}
}
async function drive(goal,read,send,wait=ms=>new Promise(r=>setTimeout(r,ms))){
 let switched=false,chosen=false,reason='unconfirmed',last='',scans=0
 const result=(state,fields={})=>({state,scans,...fields})
 for(let i=0;i<7;i++){
  const d=await read();scans++
  const decision=decide(d,goal)
  reason=decision.state
  if(reason==='active')return result('active',{selected:true})
  if(['private-screen','playing','other-app','window-changed','invalid-profile','unavailable','blocked','deadline'].includes(reason))return result(reason)
  if(chosen){
   if(d.labels?.some(x=>/^(inicio|home|buscar|search|series|pel[ií]culas|movies)$/i.test(x.label))&&!d.labels.some(x=>picker.test(norm(x.label)))&&!d.labels.some(x=>/^(?:continuar viendo para|seguir viendo para|continue watching for) /i.test(x.label)))return result('profile-home',{selected:true})
   if(i>=4)return result('profile-transition-unverified')
   await wait(650);continue
  }
  if(!decision.key&&!decision.point){
   if(i>=2)return result(reason)
   await wait(700);continue
  }
  if(decision.key&&decision.key!=='CENTER'){
   const identity=norm(d.focused?.label)
   if(last===identity)return result('stalled')
   last=identity
   await send(decision);await wait(350);continue
  }
  if(switched&&reason==='switch')return result('switch-not-confirmed')
  const second=await read();scans++
  const confirm=decide(second,goal)
  if(confirm.state!==reason||confirm.key!==decision.key||JSON.stringify(confirm.point)!==JSON.stringify(decision.point)||d.window!==second.window)return result(confirm.state==='private-screen'?'private-screen':'changed-before-selection')
  await send(decision)
  if(reason==='play')return result('play-requested',{activated:true})
  if(reason==='switch')switched=true
  if(reason==='profile')chosen=true
  await wait(850)
 }
 return result(reason)
}
module.exports={drive,decide,screenData}
