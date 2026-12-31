'use strict'
const netflix='com.netflix.ninja'
const entities={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'}
function decode(s){
 return s.replace(/&(amp|quot|apos|lt|gt|#\d+|#x[\da-fA-F]+);/g,(_,key)=>{
  if(key in entities)return entities[key]
  const code=Number(key.slice(1).replace(/^x/,'0x'))
  return code<=0x10ffff?String.fromCodePoint(code):''
 }).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim()
}
const sensitive=/\b(pin|contraseña|password|passcode|sign in|log ?in|iniciar sesi[oó]n|inicia sesi[oó]n|cuenta|account settings|billing|facturaci[oó]n|tarjeta|pago|payment|credit card|email|correo electr[oó]nico|c[oó]digo de acceso|subscribe|suscribirse)\b|@|(?:\d[ -]?){10}/iu
function parse(raw,expected=netflix){
 const xml=String(raw)
 if(xml.length>2500000||!xml.includes('<hierarchy')||!xml.includes('</hierarchy>'))return {state:'no-hierarchy'}
 const stack=[],nodes=[]
 for(const [token] of xml.matchAll(/<\/?node\b[^>]*>/g)){
  if(token.startsWith('</')){if(!stack.pop())return {state:'invalid-tree'};continue}
  const a=Object.fromEntries([...token.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],decode(m[2])]))
  if(a.package!==expected)return {state:'other-window'}
  if(a.password==='true'||/EditText|TextField/.test(a.class)||sensitive.test([a.text,a['content-desc'],a.hint].join(' ')))return {state:'private-screen'}
  const label=(a['content-desc']||a.text||'').slice(0,120)
  const bounds=/^\[\d+,\d+\]\[\d+,\d+\]$/.test(a.bounds)?a.bounds:undefined
  const node={label,bounds,focused:a.focused==='true',selected:a.selected==='true',children:[]}
  if(stack.length)stack.at(-1).children.push(node)
  if(!token.endsWith('/>'))stack.push(node)
  nodes.push(node)
  if(stack.length>100||nodes.length>5000)return {state:'oversize'}
 }
 if(stack.length)return {state:'invalid-tree'}
 const labels=nodes.filter(n=>n.label).map(({label,bounds,selected})=>({label,bounds,selected:selected||undefined}))
 const candidates=nodes.filter(n=>n.focused)
 let focused
 if(candidates.length===1){
  const n=candidates[0]
  const collect=x=>x.label?[x.label]:x.children.flatMap(collect)
  const names=[...new Set(collect(n))]
  if(names.length===1)focused={label:names[0],bounds:n.bounds}
 }
 return {state:focused?'focused':labels.length?'focus-unknown':'no-labels',focused,labels:labels.slice(0,40),count:labels.length}
}
async function readMenu(adb,focus,options={}){
 const catalog=options.catalog||{}
 const previous=catalog.netflixSelection
 delete catalog.netflixSelection
 if(!focus.includes(' '+netflix+'/'))return {state:'outside-netflix'}
 try{
  const xml=await adb('exec-out','uiautomator','dump','/dev/tty')
  const data=parse(xml)
  if(options.signal?.aborted)return {state:'interrupted'}
  const now=String(await adb('shell','dumpsys','window')).match(/mCurrentFocus=.*/)?.[0]
  if(now!==focus)return {state:'window-changed'}
  if(data.focused){
   const value=JSON.stringify(data.focused)
   data.change=previous?.focus!==focus||Date.now()-previous.at>90000?'baseline':value===previous.value?'same':'changed'
   catalog.netflixSelection={focus,value,at:Date.now()}
  }
  return data
 }catch(e){return {state:e.killed?'timeout':'read-failed'}}
}
module.exports={readMenu,parse}
