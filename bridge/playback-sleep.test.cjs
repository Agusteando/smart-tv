const test=require('node:test'),a=require('node:assert/strict')
const {PlaybackSleep}=require('./playback-sleep.cjs')
const {createEngine}=require('./engine.cjs')
const pkg='com.google.android.youtube.tv'
const report=(state='playing',positionMs=1820,app=pkg)=>({focus:'mCurrentFocus=Window{x u0 '+app+'/Main}',sessions:[{app,state,positionMs}]})
test('120 seconds of playing time despite stalls in timestamp, skips, pauses, buffering and a missed sample window',()=>{
 const t=new PlaybackSleep()
 let time=0
 t.arm(120,pkg,time)
 const read=(state='playing',ad=false,ms=1000,pos=1820)=>t.observe(report(state,pos),ad,time+=ms)
 for(const state of ['stopped','buffering','paused'])a.equal(read(state),false)
 read()
 for(let n=0;n<60;n++)a.equal(read(),false)
 a.equal(t.view().remaining,60)
 read('paused');read('paused');read('buffering');read('playing',true)
 read('playing',true);read('playing',false,1000,600000)
 read('playing',false,20000)
 a.equal(t.view().remaining,60)
 for(let n=0;n<59;n++)a.equal(read(),false)
 a.equal(t.view().remaining,1)
 a.equal(read(),true);a.equal(read(),false)
})
test('cancel, replacement and leaving the app disarm the old deadline',()=>{
 const t=new PlaybackSleep()
 t.arm(2,pkg,0);t.observe(report(),false,0);t.observe(report(),false,1000)
 a.throws(()=>t.arm(-1,pkg,1000));a.equal(t.view().remaining,1)
 t.arm(20,pkg,1000);a.equal(t.view().remaining,20)
 t.observe(report(),false,1100);t.observe(report('playing',0,'com.netflix.ninja'),false,2100)
 a.equal(t.view().state,'cancelled')
 t.arm(1,pkg,3000);t.cancel();a.equal(t.observe(report(),false,5000),false)
})
function setup(t,success=true){
 let now=0,actions=[],current=report(),connected=true
 const engine=createEngine({allowed:()=>connected,localReady:()=>true,epoch:()=>0,clock:()=>now,
 action:async(name,args)=>{actions.push([name,args]);if(name==='status')return current
 if(name==='power')return {state:success?'asleep':'unreachable',verified:success}
 if(name==='play_video')return {...current,sent:true}
 return {sent:true}}})
 t.after(engine.stop)
 return {engine,actions,cmd:(action,seconds=0)=>engine.request('playback_sleep',{action,seconds},{}),
 tick:async(state='playing')=>{now+=1000;current=report(state);await engine.sample()},
 disconnect(){connected=false}}
}
test('no browser heartbeat required, sleeps once, verifies and exposes the outcome',async t=>{
 for(const good of [true,false]){
  const x=setup(t,good)
  await x.cmd('arm',3);x.disconnect()
  for(let n=0;n<8;n++)await x.tick()
  a.deepEqual(x.actions.filter(([k])=>k==='power'),[['power',{action:'sleep'}]])
  a.equal((await x.cmd('status')).playbackSleep.state,good?'asleep':'unverified')
 }
})
test('manual standby or home cancels, and local stop prevents stale actions',async t=>{
 const x=setup(t);await x.cmd('arm',2);await x.tick()
 await x.engine.request('press',{keys:['HOME']},{})
 await x.tick();await x.tick()
 a.equal(x.actions.some(([n])=>n==='power'),false)
 a.equal((await x.cmd('status')).playbackSleep.state,'cancelled')
})
test('launch and arm in a single call including first sample',async t=>{
 const x=setup(t)
 const result=await x.engine.request('play_for',{app:'YouTube',id:'TRack_ID_04',seconds:120},{})
 a.equal(result.playbackSleep.remaining,120)
 for(let i=0;i<119;i++)await x.tick()
 a.equal(x.actions.some(([n])=>n==='power'),false)
 await x.tick()
 a.equal(x.actions.filter(([n])=>n==='power').length,1)
})
