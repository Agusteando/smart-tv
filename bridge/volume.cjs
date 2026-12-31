'use strict'
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const methods=[
 ['cmd','media_session','volume','--stream','3'],
 ['media','volume','--stream','3']
]
function parse(output){
 const matches=[...String(output).matchAll(/\bvolume is\s+(\d+)\s+in range\s*\[\s*(\d+)\s*\.\.\s*(\d+)\s*\]/gi)]
 if(matches.length!==1)return null
 const [level,min,max]=matches[0].slice(1).map(Number)
 if(!Number.isSafeInteger(max)||max<=min||level<min||level>max)return null
 return {level,min,max}
}
function inspectAudio(raw){
 const section=String(raw).split(/^[ \t]*-?[ \t]*STREAM_MUSIC\s*:[ \t]*\r?$/im)[1]?.split(/^[ \t]*-?[ \t]*STREAM_\w+\s*:/im)[0]
 if(!section)return {reason:'no-music-section'}
 const field=name=>section.match(new RegExp('^[ \\t]*'+name+':[ \\t]*([^\\r\\n]*)','im'))?.[1].trim()
 const rawMute=field('Muted')
 const muted=/^(true|false)$/i.test(rawMute)?rawMute.toLowerCase()==='true':null
 const route=field('Devices')?.match(/^([\w-]+)(?:\s*\((?:0x)?[0-9a-f]+\))?$/i)?.[1].toLowerCase()
 const output=route==='speaker'?'speaker':field('Devices')?'other-or-multiple':'unknown'
 const info={muted,output}
 if(!route||route==='default')return {...info,reason:'ambiguous-route'}
 const min=Number(field('Min')??0),max=Number(field('Max'))
 const matches=[...(field('Current')||'').matchAll(/(?:^|,)\s*(?:0x)?[\da-f]+\s*\(([^)]+)\)\s*:\s*(\d+)\s*(?=,|$)/gi)]
 const active=matches.filter(m=>m[1].trim().toLowerCase()===route)
 if(active.length!==1)return {...info,reason:'no-active-index'}
 const level=Number(active[0][2])
 if(!Number.isInteger(min)||min<0||!Number.isSafeInteger(max)||max<=min||level<min||level>max)return {...info,reason:'invalid-range'}
 return {...info,index:{level,min,max},route}
}
async function details(adb){
 try{return inspectAudio(await adb('shell','dumpsys','audio'))}
 catch{return {reason:'audio-read-failed'}}
}
function classify(raw){
 if(/unknown command|not found|unknown option|can't find service/i.test(raw))return 'unsupported'
 if(/permission denied|securityexception/i.test(raw))return 'denied'
 return raw.trim()?'format':'empty'
}
async function volume(adb,target,delay=wait){
 if(target!==undefined&&(!Number.isInteger(target)||target<0||target>100))throw Error('Expected an integer TV level from 0 to 100')
 const diagnostics=[]
 async function probe(method){
  try{
   const raw=String(await adb('shell',...method,'--get'))
   const index=parse(raw)
   if(!index)diagnostics.push(method[0]+'='+classify(raw))
   const short=raw.match(/\bvolume is\s+(\d+)\s*$/im)
   return {index,short:short?Number(short[1]):null}
  }catch(e){diagnostics.push(method[0]+'='+(e.killed?'timeout':'failed'));return {}}
 }
 const pending=details(adb)
 let first,method
 const partial=[]
 for(const candidate of methods){
  const r=await probe(candidate)
  if(r.index){first=r.index;method=candidate;break}
  if(Number.isInteger(r.short))partial.push([candidate,r.short])
 }
 const audio=await pending
 const fallback=!first
 if(fallback){
  first=audio.index
  if(!first)throw Error('Android media volume unavailable. No level sent. '+diagnostics.join(', ')+' audio='+audio.reason)
  method=partial.find(([,level])=>level===first.level)?.[0]
 }
 const source=fallback?'dumpsys':method[0]==='cmd'?'media_session':'media'
 const describe=(index,info)=>({...index,source,muted:info.muted??null,output:info.output||'unknown'})
 const initial=describe(first,audio)
 const before=first.level
 if(target===undefined)return {volume:initial,diagnostics}
 if(target<first.min||target>first.max)throw Error('TV volume outside supported range '+first.min+'..'+first.max)
 if(target===before)return {volume:initial,before,requested:target,verified:true,changed:false}
 if(fallback&&!method&&audio.route==='speaker'){
  // Some releases expose the writer but no --get output. Require explicit help.
  for(const candidate of methods){
   try{
    const help=String(await adb('shell',...candidate.slice(0,-3),'help'))
    if(/\bvolume\b/i.test(help)&&/--set\b/.test(help)&&/--stream\b/.test(help)){method=candidate;break}
   }catch{}
  }
 }
 if(!method||fallback&&audio.route!=='speaker')return {volume:initial,before,requested:target,verified:false,diagnostics,error:'Read only. No verified native setter for this output.'}
 let writeUncertain=false
 try{await adb('shell',...method,'--set',String(target))}catch{writeUncertain=true}
 let current=null
 for(const ms of [180,420,650]){
  await delay(ms)
  if(fallback){
   const snapshot=await details(adb)
   current=snapshot.index&&snapshot.route===audio.route?describe(snapshot.index,snapshot):null
  }else{
   const index=(await probe(method)).index
   current=index?describe(index,{}):null
  }
  if(current?.level===target)break
 }
 if(current&&!fallback)current=describe(current,await details(adb))
 const verified=!!current&&current.level===target&&current.min===first.min&&current.max===first.max
 return {volume:current,before,requested:target,verified,writeUncertain,diagnostics,
  ...(verified?{changed:true}:{error:current?'TV reported a different level or range. Do not repeat automatically.':'No volume readback. Check get_volume before retrying.'})}
}
module.exports={volume,parse,inspectAudio}
