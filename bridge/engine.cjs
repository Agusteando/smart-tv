const {PlaybackSleep,foreground,packages,duration}=require('./playback-sleep.cjs')
const {Host}=require('./host.cjs')
const {watch}=require('./skip.cjs')
const fs=require('node:fs')
function createEngine({action,adb,allowed,skipReady=allowed,epoch,catalog,file,auto,allowScreen=false,clock=()=>performance.now(),localReady=allowed}){
 const countdown=new PlaybackSleep()
 const ready=()=>allowed()||(countdown.active&&localReady())
 let lastAd=0
 const adActive=()=>{
  const ads=skip?.state()
  if(countdown.app!==packages.YouTube||!ads)return false
  const detected=ads.lastAd>lastAd
  lastAd=ads.lastAd||0
  return detected||!!ads.ad&&Date.now()-ads.lastRead<11000
 }

 let controlSignal, saved={},sampling=false,stopped=false,moving=false
 if(file&&fs.existsSync(file))try{saved=JSON.parse(fs.readFileSync(file,'utf8'))}catch{console.warn('Saved queue unreadable')}
 const save=s=>{
  if(!file)return
  fs.writeFileSync(file+'.tmp',JSON.stringify(s))
  fs.renameSync(file+'.tmp',file)
 }
 const host=new Host(async(item,valid)=>{
  const generation=epoch(),signalAtStart=controlSignal
  moving=true
  try{
   const signal={get aborted(){return stopped||signalAtStart?.aborted||!valid()||generation!==epoch()}}
   return await action('play_video',item,{catalog,signal,expiry:Date.now()+10500})
  }finally{moving=false}
 },Date.now,saved,save)
 const skip=auto?watch(adb,()=>!stopped&&!moving&&(ready()||skipReady()),epoch,allowScreen):null
 function state(compact=false,diagnose=false){
  const view=host.view()
  if(compact){delete view.recent;delete view.observed}
  return {playbackSleep:countdown.view(),host:view,adSkip:skip?.state(diagnose)||{last:'disabled',attempts:0}}
 }
 async function sample(){
  if(stopped||sampling||moving||!ready())return
  sampling=true
  const generation=epoch(),version=host.revision
  try{
   const r=await action('status',{}, {expiry:Date.now()+4500})
   if(!ready()||stopped||generation!==epoch()||host.revision!==version)return
   if(r.error)throw Error('TV unavailable')
   if(countdown.observe(r,adActive(),clock())){
    moving=true
    if(host.items.length)host.hold('Playback timer ended')
    try{
     const result=await action('power',{action:'sleep'},{expiry:Date.now()+15000,signal:{get aborted(){return stopped||generation!==epoch()}}})
     countdown.finish(result)
    }catch{countdown.finish(null)}
    finally{moving=false}
    console.log('Playback sleep',countdown.state)
    return
   }
   if(!allowed())return
   const app=r.focus?.includes(' com.google.android.youtube.tv/')?'YouTube':r.focus?.includes(' com.netflix.ninja/')?'Netflix':null
   const session=r.sessions?.find(s=>s.app===(app==='YouTube'?'com.google.android.youtube.tv':'com.netflix.ninja'))
   const ads=skip?.state()
   await host.sample({app,state:session?.state||'unknown',positionMs:session?.positionMs,ad:app==='YouTube'&&!!ads?.ad&&Date.now()-ads.lastRead<11000})
  }catch{countdown.gap('Connection interrupted');host.prev=null;host.progress='unavailable'}
  finally{sampling=false}
 }
 let tick=0
 const timer=setInterval(()=>{tick++;if(countdown.active||tick%2===0)void sample()},1000);timer.unref()
 async function request(name,args,options){
  if(name==='playback_sleep'){
   if(args.action==='cancel')countdown.cancel()
   else if(args.action==='arm'){
    duration(args.seconds)
    const r=await action('status',{},options)
    if(r.error||options.signal?.aborted)throw Error('Cannot read active player')
    countdown.arm(args.seconds,foreground(r).app,clock())
    countdown.observe(r,adActive(),clock())
   }else if(args.action!=='status')throw Error('Invalid playback timer action')
   return {playbackSleep:countdown.view(),adDetection:!!skip}
  }
  if(name==='play_for'){
   duration(args.seconds)
   if(!['Netflix','YouTube'].includes(args.app)||typeof args.id!=='string'||!(args.app==='YouTube'?/^[\w-]{11}$/:/^\d{1,12}$/).test(args.id))throw Error('Use a verified YouTube or Netflix video ID')
   const r=await request('play_video',{app:args.app,id:args.id},options)
   if(r.error||!r.sent||options.signal?.aborted)return {...r,error:r.error||'Launch unconfirmed. Timer not armed.'}
   countdown.arm(args.seconds,packages[args.app],clock())
   countdown.observe(r,adActive(),clock())
   return {...r,playbackSleep:countdown.view(),adDetection:!!skip}
  }
  if(name==='program'){
   if(['start','radio','return'].includes(args.action))countdown.cancel('New program')
   let view
   controlSignal=options.signal
   try{view=await host.edit(args)}finally{controlSignal=null}
   return {host:view,...(view.held&&view.note.startsWith('Check playback')?{error:view.note}:{})}
  }
  if(name==='press'&&args.keys?.length===1&&args.keys[0]==='MEDIA_NEXT'&&host.items.length){
   let h
   controlSignal=options.signal
   try{h=await host.edit({action:'next'})}finally{controlSignal=null}
   return {host:h,sent:!h.held,...(h.held?{error:h.note}:{})}
  }
  const manual=name==='power'&&args.action==='sleep'||['stream_title','shortcut','open_link','movie','open_app','play_video','search'].includes(name)||name==='press'&&args.keys?.some(k=>['HOME','SLEEP','BACK','MEDIA_STOP','MEDIA_PREVIOUS','TV_INPUT'].includes(k))
  if(manual&&name!=='shortcut')countdown.cancel('Manual override')
  if(name==='press'&&args.keys?.some(k=>['MEDIA_PAUSE','MEDIA_PLAY_PAUSE'].includes(k)))countdown.gap('Playback interrupted')
  if(manual){
   host.expect=null;host.current=null;host.reset()
   if(host.items.length)host.hold('Manual override')
  }
  if(name==='press'&&args.keys?.some(k=>['MEDIA_PAUSE','MEDIA_PLAY_PAUSE'].includes(k)))host.prev=null
  // Only foreground status requests include audio. Keep the queue sampler lightweight.
  const withVolume=name==='status'&&!options.visual
  const [r,audio]=await Promise.all([action(name,args,options),withVolume?action('get_volume',{},options).catch(()=>({})):null])
  if(audio)r.volume=audio.volume||{unavailable:true}
  if(name==='play_video'&&r.sent&&/^(youtube|netflix)$/i.test(args.app))host.remember({...args,app:args.app.toLowerCase()==='youtube'?'YouTube':'Netflix'})
  if(name==='status')Object.assign(r,state(options.visual,true))
  return r
 }
 return {state,request,sample,isMoving:()=>moving,suspend(){countdown.cancel('Connection paused');if(host.items.length)host.hold('Connection paused')},stop(){stopped=true;clearInterval(timer);skip?.stop()}}
}
module.exports={createEngine}
