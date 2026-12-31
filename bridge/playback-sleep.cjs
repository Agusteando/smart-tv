'use strict'
const packages={'YouTube':'com.google.android.youtube.tv','Netflix':'com.netflix.ninja','Disney+':'com.disney.disneyplus','Prime Video':'com.amazon.amazonvideo.livingroom'}
function duration(n){
 if(!Number.isInteger(n)||n<1||n>86400)throw Error('Playback seconds must be an integer from 1 to 86400')
 return n
}
function foreground(r){
 const app=Object.values(packages).find(p=>r.focus?.includes(' '+p+'/'))
 return {app,session:app?r.sessions?.find(s=>s.app===app):undefined}
}
// Session-only. Never replay an old sleep command after a launcher restart.
class PlaybackSleep{
 constructor(){this.state='idle';this.ms=0;this.seconds=0}
 view(){
  return {state:this.state,active:!!this.active,app:this.app,seconds:this.seconds,elapsed:Math.floor(this.ms/1000),
   remaining:Math.ceil((this.seconds*1000-this.ms)/1000),reason:this.reason,verified:this.verified}
 }
 arm(seconds,app,now){
  duration(seconds)
  if(!Object.values(packages).includes(app))throw Error('Open a supported streaming app first')
  Object.assign(this,{active:true,seconds,app,ms:0,last:null,state:'waiting',bound:false,reason:null,verified:null,lastPlaying:now})
 }
 cancel(reason='Cancelled'){
  if(this.active)Object.assign(this,{active:false,last:null,reason,state:'cancelled'})
 }
 gap(reason){
  if(this.active)Object.assign(this,{last:null,state:'waiting',reason})
 }
 observe(r,ad,now){
  if(!this.active)return false
  const {app,session}=foreground(r)
  if(now-this.lastPlaying>(this.bound?1800000:120000)){this.cancel('Playback timeout');return false}
  if(app!==this.app){
   if(this.bound&&r.focus&&r.focus!=='unknown'&&/ u\d+ [\w.]+\//.test(r.focus))this.cancel('App changed')
   else this.gap('Waiting for app')
   return false
  }
  if(ad||session?.state!=='playing'){
   this.gap(ad?'Detected ad':session?.state||'No active media')
   return false
  }
  // The Hisense can report the same position for a playing song for minutes.
  // Only count short intervals bracketed by valid media samples. Never count seeks.
  const dt=this.last===null?0:now-this.last
  if(dt>0&&dt<=4500)this.ms=Math.min(this.ms+dt,this.seconds*1000)
  Object.assign(this,{last:now,lastPlaying:now,bound:true,state:'counting',reason:null})
  if(this.ms<this.seconds*1000)return false
  this.active=false;this.state='sleeping';return true
 }
 finish(r){
  this.verified=r?.verified===true&&r.state==='asleep'
  this.state=this.verified?'asleep':'unverified'
  this.reason=this.verified?null:'Check TV power. No automatic retry.'
 }
}
module.exports={PlaybackSleep,foreground,packages,duration}
