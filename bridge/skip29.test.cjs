const test=require('node:test'),a=require('node:assert/strict')
const {detect}=require('./ad-icon.cjs')
const {scan}=require('./skip.cjs')
const yt='com.google.android.youtube.tv'
function frame(mode){
 return (x,y)=>{
  if(mode==='pause'&&x<150)return 0
  if(Math.hypot(x-66,y-759)<21)return Math.abs(x-66)>=2&&Math.abs(x-66)<=5&&Math.abs(y-759)<9?20:245
  const i=x-1016,j=y-759
  if(Math.hypot(x-1054,j)<19)return 110
  if(Math.hypot(x-Math.min(1054,Math.max(x,1011)),j)>21)return 60
  if((i>=-6&&Math.abs(j)<(5-i)*.67)||(mode!=='play'&&i>=5&&i<=7&&Math.abs(j)<7))return 20
  return mode==='dim'?120:246
 }
}
test('icon and pause affordance required',()=>{
 a.ok(detect(frame()))
 for(const m of ['pause','play','dim'])a.ok(!detect(frame(m)))
 for(const v of [0,140,255])a.ok(!detect(()=>v))
})
test('numeric control or missing labels, verify and record without retaining UI',async()=>{
 for(const xml of ['', '<node package="'+yt+'" focused="true" text="64" />']){
 let hits=0
 const adb=async(...x)=>x.includes('window')?'mCurrentFocus=x '+yt+'/Main':x.includes('input')?hits++:x.includes('media_session')?'package='+yt+'\nPlaybackState {state=3, position=1}\nmetadata description=private':xml
 const s={attempts:0}
 await scan(adb,()=>true,s,async()=>{},async()=>!hits)
 a.equal(hits,1);a.equal(s.verification,'playing-after-skip');a.ok(s.history.length);a.ok(!JSON.stringify(s).includes('private'))
 }
})
test('go through real PNG stream parser and skip dispatcher',async()=>{
 const {deflateSync}=require('node:zlib')
 const header=Buffer.alloc(41)
 Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(header)
 header.writeUInt32BE(1440,16);header.writeUInt32BE(810,20);header[24]=8;header[25]=2
 const bytes=Buffer.alloc(4321*810),px=frame()
 for(let y=730;y<790;y++)for(let x=0;x<1440;x++){
  let k=y*4321+1+x*3;bytes.fill(px(x,y),k,k+3)
 }
 const data=deflateSync(bytes)
 header.writeUInt32BE(data.length,33);header.write('IDAT',37)
 const png=Buffer.concat([header,data,Buffer.alloc(4),Buffer.from('0000000049454e44ae426082','hex')])
 a.equal(await require('./ad-icon.cjs').screenshot(async()=>png),true)
})
test('never press on conflicts, interrupted scans or failed captures',async()=>{
 for(const mode of ['conflict','interrupt','failure']){
 let hits=0,ok=true
 await scan(async(...v)=>v.includes('window')?'mCurrentFocus=x '+yt+'/Main':v.includes('input')?hits++:mode==='conflict'?'<node package="'+yt+'" focused="true" text="Buy"/>':'',()=>ok,{attempts:0},async()=>{},async()=>{if(mode==='failure')throw Error();if(mode==='interrupt')ok=false;return true})
 a.equal(hits,0)
 }
})
test('notification bell plus skip capsule on sponsored layouts',()=>{
 const px=frame('pause')
 a.ok(detect((x,y)=>Math.hypot(x-967,y-759)<20?(Math.abs(x-967)<=5&&Math.abs(y-759)<8?250:20):px(x,y)))
})
