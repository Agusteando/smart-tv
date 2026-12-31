const test=require('node:test'),a=require('node:assert/strict')
const {monitor,region,pack}=require('./local-skip.cjs')
const yt='com.google.android.youtube.tv'
function fake(){
 let hits=0
 const adb=async(...v)=>v.includes('window')?'mCurrentFocus=x '+yt+'/Main':v.includes('input')?hits++:v.includes('media_session')?'package='+yt+'\nPlaybackState {state=3, position=1}\nmetadata description=private':new Promise(()=>{})
 return {adb,count:()=>hits}
}
test('visual skip and verification despite stalled labels, no duplicate',async()=>{
 const f=fake(),w=monitor(f.adb,()=>true,()=>1,true,async()=>({hit:!f.count(),via:'raw'}))
 void w.tick('labels')
 await w.tick('visual');await w.tick('visual')
 a.equal(f.count(),1);a.equal(w.state().verification,'playing-after-skip')
 a.ok(!JSON.stringify(w.state()).includes('private'));w.stop()
})
test('capture failure and miss are different; clip expires',async()=>{
 let n=0,now=100
 const w=monitor(fake().adb,()=>true,()=>1,true,async()=>{
 if(!n++)throw Error('private')
 return {hit:false,via:'png',candidate:true,px:()=>200}
 },()=>now)
 await w.tick('visual');await w.tick('visual')
 a.deepEqual(w.state().history.map(x=>x.event),['capture-error','no-icon'])
 a.ok(w.state(true).evidence.length);now+=121000;a.equal(w.state(true).evidence.length,0);w.stop()
})
test('never act on stale focus, disabled capture or changed generation',async()=>{
 for(const mode of ['focus','off','epoch']){
 const f=fake();let id=0,changed=false
 const w=monitor(async(...v)=>changed&&mode==='focus'?'other':f.adb(...v),()=>true,()=>id,mode!=='off',async()=>{changed=true;if(mode==='epoch')id++;return {hit:true}})
 await w.tick('visual');a.equal(f.count(),0);w.stop()
 }
})
test('raw strip normalizes Android resolutions and rejects malformed geometry',()=>{
 for(const w of [1280,1920]){
  let b=Buffer.alloc(1244176),h=w*9/16
  b.writeUInt32LE(w);b.writeUInt32LE(h,4);b.writeUInt32LE(1,8)
  b.fill(255,b.length-4)
  a.equal(region(b)(1439,809),255);a.equal(region(b)(900,706),0)
  a.equal(pack(region(b)).length,3584)
  a.throws(()=>region(b.subarray(0,200)))
 }
})
test('label-only operation verifies playback and never captures',async()=>{
 const f=fake()
 const w=monitor(async(...v)=>v.includes('uiautomator')?'<node package="'+yt+'" enabled="true" clickable="true" focused="true" text="'+(f.count()?'Pause':'Omitir anuncio')+'"/>':f.adb(...v),()=>true,()=>1,false,async()=>a.fail())
 await w.tick('labels');a.equal(w.state().confirmedPlayback,1);a.equal(f.count(),1);w.stop()
})
test('stale images never trigger input; status hides samples unless explicitly requested',async()=>{
 let t=10000;const f=fake()
 const w=monitor(f.adb,()=>true,()=>1,true,async()=>{t+=6000;return {hit:true,px:()=>123}},()=>t)
 await w.tick('visual');a.equal(w.state().last,'stale-frame');a.equal(w.state().evidence.length,0)
 a.equal(w.state(true).evidence.length,1);a.equal(f.count(),0);w.stop()
})
test('standalone selected skip icon without bell, reject countdown and missing bar',()=>{
 const {detect}=require('./ad-icon.cjs')
 for(const mode of ['ready','countdown','no-bar']){
  const px=(x,y)=>{
   const i=x-1303,j=y-729
   if(Math.hypot(i-51,j)<24)return 120
   if(mode==='countdown'||Math.hypot(i-Math.max(-3,Math.min(i,51)),j)>27)return 0
   if((i>=-8&&Math.abs(j)<(8-i)*.59)||(mode==='ready'&&i>=9&&i<=11&&Math.abs(j)<9))return 15
   return 245
  }
  a.equal(detect(px),mode==='ready')
 }
})
