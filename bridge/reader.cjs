'use strict'
const {execFile}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {capture}=require('./capture.cjs')
const {screenData,drive,decide}=require('./choices.cjs')
const {parse}=require('./menu.cjs')
const code=fs.readFileSync(path.join(__dirname,'read-menu.ps1'),'utf8')
function recognize(png){
 return new Promise((resolve,reject)=>{
  const exe=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
  const child=execFile(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',code],
   {encoding:'utf8',timeout:7500,maxBuffer:150000,windowsHide:true},(e,data)=>{
    try{if(e)throw e;resolve(JSON.parse(data))}catch{reject(Error('Windows OCR unavailable'))}
   })
  child.stdin.on('error',()=>{})
  child.stdin.end(png)
 })
}
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function act(goal,pkg,adb,options,status){
 if(!options.allowScreen)return {state:'menu-permission-off'}
 const until=Math.min(options.expiry||Infinity,Date.now()+32000)-1800
 let windowAtRead,source='accessibility',useImage=false
 const ok=()=>!options.signal?.aborted&&Date.now()<until
 const check=async()=>{
  const r=await status()
  if(!r.focus?.includes(' '+pkg+'/'))return {state:'other-app'}
  if(r.sessions?.some(s=>s.app===pkg&&['playing','buffering'].includes(s.state)))return {state:'playing'}
  return {window:r.focus}
 }
 const read=async()=>{
  if(!ok())return {state:'deadline'}
  const before=await check()
  if(before.state)return before
  let data
  if(!useImage){
   const xml=await adb('exec-out','uiautomator','dump','/dev/tty')
   data=parse(xml,pkg)
   if(['other-window','private-screen'].includes(data.state))return {state:'private-screen'}
   const d=decide(data,goal)
   if(d.state==='private-screen')return d
   useImage=['no-labels','no-hierarchy'].includes(data.state)||['no-focus','no-bounds'].includes(d.state)
  }
  if(useImage){
   source='local-ocr'
   if(!ok())return {state:'deadline'}
   const gate=await check()
   if(gate.state||gate.window!==before.window)return {state:gate.state||'window-changed'}
   let frame
   try{frame=await capture(adb)}catch{return {state:'blocked'}}
   const b=Buffer.from(frame.png,'base64')
   try{data=screenData(await (options.ocr||recognize)(frame.png),b.readUInt32BE(16),b.readUInt32BE(20))}
   catch{return {state:'unavailable'}}
  }
  const after=await check()
  if(after.state||after.window!==before.window)return {state:after.state||'window-changed'}
  windowAtRead=before.window
  return {...data,window:windowAtRead}
 }
 const send=async d=>{
  if(!ok()||(await check()).window!==windowAtRead||!ok())throw Error('Menu changed or operation interrupted')
  if(d.key)await adb('shell','input','keyevent','KEYCODE_DPAD_'+d.key)
  else if(d.point)await adb('shell','input','tap',...d.point.map(String))
  else throw Error('No confirmed control')
 }
 const result=await drive(goal,read,send,options.wait||delay)
 return {...result,source}
}
module.exports={act,recognize}
