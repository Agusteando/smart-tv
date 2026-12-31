'use strict'
const {inflateSync}=require('node:zlib')
const {capture}=require('./capture.cjs')
const patterns=require('./patterns.json')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
// Read non-interlaced Android RGB(A) screenshots in memory. Match only the
// right-hand settings panel. Full images never enter the template library.
function pixels(b,full=false){
 const w=b.readUInt32BE(16),h=b.readUInt32BE(20),c=({2:3,6:4})[b[25]]
 if(!c||b[24]!==8||b[28]||w<(full?720:960)||w>4096||Math.abs(w/h-16/9)>0.01)throw Error('Unsupported screen geometry')
 const blocks=[]
 for(let i=8;i+12<=b.length;){
  const n=b.readUInt32BE(i)
  if(b.toString('ascii',i+4,i+8)==='IDAT')blocks.push(b.subarray(i+8,i+8+n))
  i+=12+n
 }
 const stride=w*c+1,data=inflateSync(Buffer.concat(blocks),{maxOutputLength:stride*h})
 if(data.length!==stride*h)throw Error('Incomplete image')
 for(let y=0;y<h;y++){
  const start=y*stride,f=data[start]
  if(f>4)throw Error('Bad PNG filter')
  for(let i=start+1;f&&i<start+stride;i++){
   const a=i>start+c?data[i-c]:0,u=y?data[i-stride]:0,d=y&&i>start+c?data[i-stride-c]:0
   const x=Math.abs(u-d),z=Math.abs(a-d),q=Math.abs(a+u-2*d)
   data[i]+=f===1?a:f===2?u:f===3?(a+u)>>1:x<=z&&x<=q?a:z<=q?u:d
  }
 }
 return (x,y)=>{
  const i=full?Math.floor((y+.5)*h/810)*stride+1+Math.floor((x+.5)*w/1440)*c:Math.floor((y+.5)*h/619)*stride+1+Math.floor((x+690.5)*w/1100)*c
  return (data[i]*3+data[i+1]*6+data[i+2])/10
 }
}
function matches(px,key){
 const [x,y,w,h,pattern]=patterns[key]
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
  let same=0,total=0,n=0
  for(let j=y+dy;j<y+h+dy;j+=2)for(let i=x+dx;i<x+w+dx;i+=2){
   const lit=px(i,j)+px(i+1,j)+px(i,j+1)+px(i+1,j+1)>440,expected=pattern[n++]==='1'
   if(lit&&expected)same++
   if(lit||expected)total++
  }
  if(total>20&&same/total>.63)return true
 }
 return false
}
function panel(px){
 const tone=y=>[6,9,12,15,18].reduce((s,x)=>s+px(x,y),0)/5
 const selected=rows=>{
  const a=rows.map(tone),lo=Math.min(...a),hi=Math.max(...a)
  return hi-lo>=8&&a.filter(x=>x>lo+6).length===1?a.indexOf(hi):-1
 }
 if(matches(px,'root')&&matches(px,'imagen'))return {kind:'root',row:selected([178,234,289,345,399])}
 if(matches(px,'picture')&&matches(px,'brillo')&&matches(px,'backlight'))return {kind:'picture',row:selected([132,190,262,321,379,438,494])}
 if(matches(px,'inputs')){
  const rows=[138,207,276,344,412]
  const enabled=rows.map(y=>{
   let bright=0
   for(let j=y-13;j<=y+13;j++)for(let i=84;i<156;i++)if(px(i,j)>132)bright++
   return bright>45
  })
  return {kind:'inputs',row:selected(rows),enabled}
 }
 return {kind:'unknown'}
}
function pathTo(panel,target){
 if(panel.kind==='root'&&panel.row===0)return ['CENTER',...Array(Math.max(0,target)).fill('DOWN')]
 if(panel.kind!=='picture'||panel.row<0||target<0)return []
 const diff=target-panel.row
 return Array(Math.min(3,Math.abs(diff))).fill(diff>0?'DOWN':'UP')
}
// Compare the filled portion of Brillo. Do not infer a numeric TV value from pixels.
function slider(px){
 let filled=0,empty=0
 for(let x=178;x<343;x++){
  const light=Math.max(...[319,320,321,322].map(y=>px(x,y)))
  if(light<75||light>200)return null
  if(light>130){if(empty>2)return null;filled++}
  else empty++
 }
 return filled
}
async function visualChoice(kind,label,adb,options){
 if(!options.allowScreen)throw Error('Menu access required')
 const input=kind==='input',target=input?Number(label.at(-1)):/brillo|brightness/i.test(label)?3:/backlight|luz de fondo/i.test(label)?0:-1
 if(input&&target>3)return {selected:false,reason:'Port not calibrated'}
 const focus=async()=>String(await adb('shell','dumpsys','window')).match(/mCurrentFocus=.*/)?.[0]||''
 const press=async key=>{await adb('shell','input','keyevent','KEYCODE_DPAD_'+key);await wait(550)}
 const stop=reason=>({selected:false,reason})
 let prior
 for(let n=0;n<5;n++){
  const before=await focus()
  if(!input&&!before.includes(' com.android.tv.settings/'))return stop('Open TV Settings first')
  if(input&&!/ (?:com\.google\.android\.tvlauncher|com\.android\.tv\.settings|com\.mediatek\.wwtv\.tvcenter)\//.test(before))return stop('Open inputs from Home')
  const frame=await capture(adb)
  const px=pixels(Buffer.from(frame.png,'base64')),p=panel(px)
  if(await focus()!==before||p.kind==='unknown'||p.row<0)return stop('Menu or highlight unconfirmed')
  const pos=p.kind+p.row
  if(pos===prior)return stop('Focus stalled')
  prior=pos
  if(input){
   if(p.kind!=='inputs'||!p.enabled[0])return stop('Unrecognized input layout')
   if(!p.enabled[target])return stop('HDMI '+target+' unavailable')
   if(p.row===target){await press('CENTER');return {selected:true,label,source:'highlight',signalVerified:false}}
   await press(p.row<target?'DOWN':'UP');continue
  }
  if(p.kind==='root'&&p.row===0){
   await press('CENTER')
   if(target>0&&(await focus()).includes(' com.android.tv.settings/')){
    await adb('shell','input','keyevent',...pathTo(p,target).slice(1).map(k=>'KEYCODE_DPAD_'+k))
    await wait(300)
   }
   continue
  }
  if(p.kind!=='picture')return stop('Picture menu not selected')
  if(target===3&&p.row===3&&options.delta){
   const mark=slider(px)
   if(mark===null)return stop('Brightness slider unclear')
   const keys=Array(Math.abs(options.delta)).fill(options.delta>0?'KEYCODE_DPAD_RIGHT':'KEYCODE_DPAD_LEFT')
   await adb('shell','input','keyevent',...keys)
   await wait(380)
   const updated=pixels(Buffer.from((await capture(adb)).png,'base64'))
   const after=panel(updated),next=slider(updated)
   const verified=await focus()===before&&after.kind==='picture'&&after.row===3&&next!==null&&
    Math.sign(next-mark)===Math.sign(options.delta)&&Math.abs(next-mark)<=keys.length*3+1
   return {selected:true,label,keysSent:keys.length,stepsRequested:options.delta,verified,captures:n+2,
    ...(verified?{movement:options.delta>0?'brighter':'dimmer'}:{error:'Adjustment sent. Slider motion unconfirmed. Do not repeat.'})}
  }
  if(target<0||p.row===target)return {selected:true,label,source:'highlight',captures:n+1,adjustWith:'LEFT or RIGHT'}
  await adb('shell','input','keyevent',...pathTo(p,target).map(k=>'KEYCODE_DPAD_'+k))
  await wait(300)
 }
 return stop('Navigation limit')
}
module.exports={slider,pathTo,pixels,panel,visualChoice}
