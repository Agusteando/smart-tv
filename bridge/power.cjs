'use strict'
const {setTimeout:wait}=require('node:timers/promises')
const fs=require('node:fs')
function next(when,repeat,now){
 if(repeat==='once'){
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(when))throw Error('Expected local YYYY-MM-DDTHH:mm')
  const d=new Date(when)
  if(!(d>now)||new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)!==when)throw Error('Choose a valid future time')
  return +d
 }
 if(!['daily','weekdays','weekends'].includes(repeat)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(when))throw Error('Expected local HH:mm')
 const [h,m]=when.split(':').map(Number)
 for(let i=0;i<8;i++){
  const d=new Date(now);d.setDate(d.getDate()+i);d.setHours(h,m,0,0)
  const weekday=d.getDay()>0&&d.getDay()<6
  if(+d>now&&d.getHours()===h&&(repeat==='daily'||weekday===(repeat==='weekdays')))return +d
 }
 throw Error('Time unavailable')
}
class Timers{
 constructor(saved={},save=()=>{},clock=Date.now){
  this.clock=clock;this.save=save;this.items=saved.items||[];this.last=saved.last
 }
 view(){return {zone:Intl.DateTimeFormat().resolvedOptions().timeZone,now:this.clock(),items:this.items,last:this.last}}
 commit(items,last=this.last){
  this.save({items,last});this.items=items;this.last=last;return this.view()
 }
 edit({id,action,when,repeat}){
  if(action==='list')return this.view()
  if(typeof id!=='string'||!/^[-\w]{1,32}$/.test(id))throw Error('Invalid timer name')
  const rest=this.items.filter(i=>i.id!==id)
  if(action==='cancel'){
   if(rest.length===this.items.length)throw Error('Timer not found')
   return this.commit(rest)
  }
  if(!['wake','sleep'].includes(action)||rest.length>=24||typeof when!=='string')throw Error('Invalid timer or limit reached')
  const at=next(when,repeat,this.clock())
  if(rest.some(x=>x.at===at))throw Error('Time already used')
  return this.commit([...rest,{id,action,when,repeat,at}].sort((a,b)=>a.at-b.at))
 }
 take(){
  const [event,...rest]=this.items,now=this.clock()
  if(!event||event.at>now)return
  if(event.repeat!=='once')rest.push({...event,at:next(event.when,event.repeat,now)})
  const missed=now-event.at>120000
  this.commit(rest.sort((a,b)=>a.at-b.at),{...event,result:missed?'missed':'started'})
  if(!missed)return event
 }
 finish(result,evidence={}){this.commit(this.items,{...this.last,result,...evidence})}
}
function packet(mac){
 if(!/^([\da-f]{2}:){5}[\da-f]{2}$/i.test(mac)||parseInt(mac,16)%2||mac==='00:00:00:00:00:00')throw Error('Invalid hardware address')
 return Buffer.from('ff'.repeat(6)+mac.replaceAll(':','').repeat(16),'hex')
}
function network(file,adb,ip){
 let record
 try{record=JSON.parse(fs.readFileSync(file,'utf8'))}catch{}
 async function learn(){
  const net=String(await adb('shell','ip','addr','show'))
  for(const block of net.split(/(?=^\d+: )/m)){
   const line=block.split('\n').find(l=>l.includes('inet '+ip+'/'))
   const dst=line?.match(/brd (\d+\.\d+\.\d+\.\d+)/)?.[1]
   const mac=block.match(/link\/ether ([a-f0-9:]+)/i)?.[1]
   if(!dst||!mac)continue
   packet(mac)
   if(record?.mac!==mac||record?.dst!==dst){
    record={ip,mac,dst};if(file)fs.writeFileSync(file,JSON.stringify(record))
   }
   return
  }
 }
 async function wake(){
  if(record?.ip!==ip||record.dst!==ip.slice(0,ip.lastIndexOf('.')+1)+'255')return false
  const socket=require('node:dgram').createSocket('udp4')
  try{
   await new Promise((resolve,reject)=>{
    socket.once('error',reject)
    socket.bind(0,()=>{socket.setBroadcast(true);socket.send(packet(record.mac),9,record.dst,e=>e?reject(e):resolve())})
   });return true
  }finally{socket.close()}
 }
 return {learn,wake,ready:()=>!!record&&record.ip===ip&&record.dst===ip.slice(0,ip.lastIndexOf('.')+1)+'255'}
}
async function power(action,adb,wake=async()=>false,reconnect){
 if(!['status','wake','sleep'].includes(action))throw Error('Invalid power command')
 async function read(){
  try{
   const raw=String(await adb('shell','dumpsys','power'))
   return ({Awake:'awake',Asleep:'asleep',Dozing:'asleep',Dreaming:'screensaver'})[raw.match(/mWakefulness=(\w+)/)?.[1]]||'unknown'
  }catch{return 'unreachable'}
 }
 let state=await read(),magicPacket=false,sent=false
 const target=action==='wake'?'awake':'asleep'
 if(action==='status')return {state,verified:!['unknown','unreachable'].includes(state)}
 if(state==='unreachable'&&action==='wake'){
  magicPacket=await wake().catch(()=>false)
  
  if(reconnect)for(let i=0;i<5&&state==='unreachable';i++){
   if(i===2&&magicPacket)await wake().catch(()=>false)
   await wait(i<2?1200:2100);await reconnect().catch(()=>{});state=await read()
  }
 }
 if(state!==target&&state!=='unreachable'){
  try{await adb('shell','input','keyevent',action==='wake'?'KEYCODE_WAKEUP':'KEYCODE_SLEEP');sent=true}catch{}
  for(let i=0;i<3&&state!==target;i++){await wait(500);state=await read();if(state==='unreachable')break}
 }
 return {state,verified:state===target,magicPacket,sent,...(state===target?{}:{error:'Power change unconfirmed · '+state})}
}
module.exports={Timers,network,power,packet}
