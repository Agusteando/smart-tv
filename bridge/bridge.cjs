const {Timers,power,network}=require('./power.cjs')
const {execute}=require('./remote.cjs')
const {execFile,spawn}=require('node:child_process')
const {promisify}=require('node:util')
const path=require('node:path')
const fs=require('node:fs')
const http=require('node:http')
const origin='https://sample.example.chatgpt.site'
const target='192.0.2.10:5555'
const exe=path.join(process.env.LOCALAPPDATA||'','TVRemote','platform-tools','adb.exe')
async function run(...args){
 const {stdout,stderr}=await promisify(execFile)(exe,args,{encoding:'buffer',windowsHide:true,timeout:args[0]==='connect'?2000:(args.includes('volume')||args.includes('audio'))?1500:args.some(v=>String(v).startsWith('screencap'))?8500:args.includes('uiautomator')?9000:5500,maxBuffer:24000000})
 if(args.includes('volume')&&args.includes('--get'))return String(stdout)+'\n'+String(stderr)
 if(/error:|exception/i.test(String(stderr)))throw Error(String(stderr).slice(0,250))
 return args.some(v=>String(v).startsWith('screencap'))?stdout:String(stdout)
}
const adb=(...args)=>run('-s',target,...args)
async function check(){
 if((await adb('get-state').catch(()=>'' )).trim()!=='device'){
 await run('connect',target)
 if((await adb('get-state')).trim()!=='device')throw Error('Check TV connection and ADB authorization')
 }
}
async function measure(name,args,send,options={}){
 const start=Date.now(),steps=[]
 const timed=async(...a)=>{
 if(a[1]!=='rm'&&(options.signal?.aborted||Date.now()>=options.expiry))throw Error('Cancelled or expired')
 const op=({volume:'volume',audio:'volume',uiautomator:'labels','query-activities':'apps',window:'focus',media_session:'media',input:'input',start:'launch',screencap:'capture',pull:'capture',rm:'capture'})
 const label=a.includes('volume')?'volume':a.find(x=>Object.hasOwn(op,x))
 const t=Date.now()
 try{return await send(...a)}
 finally{steps.push({op:op[label]||'adb',ms:Date.now()-t})}
 }
 let result
 try{
  const visual=options.visual&&['status','press','open_app','search','type_title','guided'].includes(name)
  result=name==='power'?await power(args.action,timed,options.wake,options.reconnect):await execute(name,args,timed,{...options,visual,localKeys:true})
  if(options.signal?.aborted)throw Error('Cancelled')
  if(visual)result.bundle=true
 }
 catch(e){
 const reason=e.killed?'ADB timeout':String(e.stderr||e.message).trim().slice(0,250)
 result={error:reason||'ADB command failed'}
 }
 const bridgeMs=Date.now()-start; if(name==='status')result.version='2.10.1'
 if(Array.isArray(result))return result
 return {...result,steps,bridgeMs}
}
function createServer(connect,action,allowScreen,auto=false,settings={}){
 let observing=false,busy=false,checked=0,current,offline=false,paused=false,learning=false
 const pathTimers=settings.file&&settings.file+'.power'
 const net=network(settings.file&&settings.file+'.lan',adb,target.split(':')[0])
 let saved={}
 if(pathTimers&&fs.existsSync(pathTimers))saved=JSON.parse(fs.readFileSync(pathTimers,'utf8'))
 const timers=new Timers(saved,data=>{
  if(!pathTimers)return
  fs.writeFileSync(pathTimers+'.tmp',JSON.stringify(data))
  fs.renameSync(pathTimers+'.tmp',pathTimers)
 })
 const powerInfo=()=>({timers:timers.view(),networkWakeReady:net.ready(),offline})
 const reconnect=async()=>{await connect();offline=false}
 const powerOptions={wake:net.wake,reconnect}

 const catalog={}
 const seen=new Set()
 let heartbeat=0,epoch=0
 const engine=require('./engine.cjs').createEngine({action,adb,catalog,file:settings.file,auto,allowScreen,
  skipReady:()=>!paused&&(!busy||observing)&&Date.now()-heartbeat<12000,localReady:()=>!busy&&!paused,allowed:()=>!busy&&Date.now()-heartbeat<12000,epoch:()=>epoch})
 const clock=setInterval(async()=>{
  if(busy||paused||engine.isMoving())return
  try{
   const event=timers.take()
   if(!event)return
   busy=true;epoch++
   try{
    const result=await engine.request('power',{action:event.action},{...powerOptions,expiry:Date.now()+30000})
    timers.finish(result.verified?result.state:result.error||'unverified',{magicPacket:!!result.magicPacket,sent:!!result.sent,atCheck:Date.now()})
    console.log('Timer',event.id,event.action,timers.last.result)
   }finally{busy=false;checked=0}
  }catch(e){console.warn('Timer error',e.message)}
 },1000);clock.unref()
 const server=http.createServer(async(req,res)=>{
 if(req.headers.origin!==origin||req.headers.host!=='127.0.0.1:38941'||req.url!=='/'){res.writeHead(403).end();return}
 res.setHeader('Access-Control-Allow-Origin',origin)
 res.setHeader('Access-Control-Allow-Headers','Content-Type, X-Sala')
 res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS')
 res.setHeader('Access-Control-Allow-Private-Network','true')
 res.setHeader('Cache-Control','no-store')
 if(req.method==='OPTIONS'){res.writeHead(204).end();return}
 if(req.method!=='POST'||req.headers['x-sala']!=='1'){res.writeHead(403).end();return}
 const reply=data=>res.end(JSON.stringify(data))
 let locked=false
 try{
 let body=''
 for await(const chunk of req){body+=chunk;if(body.length>4096)throw Error('Invalid request')}
 const {id,expiry,name,args,visual,cancel,suspend}=JSON.parse(body)
 if(suspend===true){paused=true;epoch++;heartbeat=0;current?.controller.abort();engine.suspend();return reply({paused:true})}
 if(cancel){
  if(current?.id===cancel){epoch++;current.controller.abort()}
  return reply({cancelled:current?.id===cancel})
 }
 if(!id){
 paused=false
 if(Date.now()-checked>15000&&!busy){
  checked=Date.now()
  try{await reconnect()
   if(settings.file&&!learning&&!net.ready()){learning=true;net.learn().catch(()=>{}).finally(()=>{learning=false})}
  }catch{offline=true}
 }
 heartbeat=Date.now()
 // Protocol identifier used for parallel observation by the hosted tab.
 return reply({ready:true,version:'2.0',release:'2.10.1',allowScreen,...powerInfo(),...engine.state()})
 }
 if(busy||engine.isMoving()||seen.has(id)||!Number.isFinite(expiry)||expiry<=Date.now())throw Error('Busy, expired or duplicate')
 if(name==='screen'&&!allowScreen)throw Error('Screen sharing is off. Restart with Sala-TV.cmd to enable.')
 if(!['status','screen','apps','get_volume'].includes(name))epoch++
 observing=['status','get_volume','screen','apps'].includes(name);busy=locked=true
 seen.add(id)
 setTimeout(()=>seen.delete(id),30000).unref()
 const started=Date.now()
 current={id,controller:new AbortController()}
 res.on('close',()=>{if(!res.writableEnded&&current?.id===id)current.controller.abort()})
 const result=name==='timer'?{timers:timers.edit(args)}:await engine.request(name,args,{...powerOptions,expiry,visual:visual===true,allowScreen,catalog,signal:current.controller.signal})

 if(name==='status'||name==='power')Object.assign(result,powerInfo())
 if(name==='power')checked=0
 const states=result.sessions?.map(s=>s.app+'='+s.state).join(', ')||''
 const summary=result.error||(result.volume?.level!=null&&name.endsWith('_volume')?'Volume '+result.volume.level+' / '+result.volume.max:null)|| (result.png?'Captured menu':Array.isArray(result)?result.length+' apps':result.focus||'Sent')
 const timing=result.steps?.map(s=>s.op+'='+s.ms+'ms').join(' ')||''
 console.log(new Date().toLocaleTimeString(),String(id).slice(0,8),name,(Date.now()-started)+'ms',summary,states,timing)
 reply(result)
 }catch(e){console.error(e.message);reply({error:e.message.slice(0,300)})}
 finally{if(locked){observing=false;busy=false;current=undefined}}
 })
 server.once('close',()=>{clearInterval(clock);engine.stop()})
 return server
}
if(require.main===module){
 if(!fs.existsSync(exe))throw Error('ADB not found at '+exe)
 const screens=process.argv.includes('--screen')
 const server=createServer(check,(name,args,options)=>measure(name,args,adb,options),screens,process.argv.includes("--skip-ads"),{file:path.join(process.env.LOCALAPPDATA,"TVRemote","session22.json")})
 server.on('error',e=>{console.error(e.message);process.exitCode=1})
 server.listen(38941,'127.0.0.1',async()=>{
 console.log('Sala TV 2.10.1 | '+target+' | Menu screenshots '+(screens?'ON':'OFF'))
 if(process.argv.includes('--skip-ads'))console.log('YouTube local Skip detection enabled. Ctrl+C to stop.')
 console.log('Keep this window and the browser tab open. Ctrl+C stops control.\n'+origin)
 try{await check();console.log('TV authorized:',await adb('shell','getprop','ro.product.model'))}
 catch(e){console.error('Waiting for TV:',e.message)}
 if(process.env.SALA_TV_HOSTED!=='1') spawn('rundll32.exe',['url.dll,FileProtocolHandler',origin],{stdio:'ignore',detached:true}).unref()
 })
}
module.exports={createServer,origin,measure}
