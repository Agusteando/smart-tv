'use strict'
function track(t){
 const {app='YouTube',id,title='',after=0,offset=0}=t
 if(typeof id!=='string'||!(app==='YouTube'?/^[\w-]{11}$/.test(id):app==='Netflix'&&/^\d{1,12}$/.test(id)))throw Error('Use a verified video ID')
 if(![offset,after].every(n=>Number.isInteger(n)&&n>=0&&n<=86400)||app==='Netflix'&&offset)throw Error('Invalid time or Netflix offset')
 if(typeof title!=='string'||title.length>80)throw Error('Invalid title')
 return {app,id,title,after,offset}
}
const pool=require('./radio.json').map(([id,title])=>track({id,title}))
class Host{
 refill(){
  while(this.radio&&this.items.length<4){
   const used=new Set([...this.items,...this.recent.slice(0,Math.min(12,pool.length-4))].map(x=>x.id))
   const choices=pool.filter(x=>!used.has(x.id))
   if(!choices.length)break
   this.items.push(choices[Math.floor(Math.random()*choices.length)])
  }
 }
 constructor(play,clock=Date.now,saved={},save=()=>{}){
  Object.assign(this,{play,clock,save,items:[],recent:[],lyrics:true,held:false,revision:0,progress:'unknown',note:'Ready'})
  this.reset()
  try{
   this.radio=saved.radio===true;this.lyrics=saved.lyrics!==false
   this.recent=(saved.recent||[]).slice(0,12).map(track)
   if(saved.bookmark)this.bookmark=track(saved.bookmark)
   this.items=(saved.items||[]).slice(0,8).map(track)
   if(this.items.length)this.hold('Restored on hold')
  }catch{this.note='Invalid saved session'}
 }
 reset(){this.expect=null;this.elapsed=0;this.prev=null;this.started=false;this.stops=0;this.context=null;this.progress='unknown';this.changed=this.clock()}
 view(){
  const {items,held,recent,lyrics,bookmark,progress,note,revision,elapsed,observed,launching,current}=this
  return {radio:this.radio,items,held,recent,lyrics,bookmark,progress,note,revision,observed,current,launching:!!launching,
   remaining:items[0]?.after?Math.max(0,Math.ceil(items[0].after-elapsed/1000)):null}
 }
 persist(){
  const {items,recent,lyrics,bookmark}=this
  try{this.save({radio:this.radio,items,recent,lyrics,bookmark})}catch{this.note='Could not save session to disk'}
  return this.view()
 }
 remember(t){
  this.current=track(t)
  this.recent=[this.current,...this.recent.filter(r=>r.id!==t.id)].slice(0,12)
  this.persist()
 }
 hold(reason){
  this.revision++;this.held=true;this.prev=null;this.note=reason
 }
 edit({action,items=[],revision}){
  if(revision!=null&&revision!==this.revision)throw Error('Queue changed. Review it before editing.')
  if(!Array.isArray(items))throw Error('Expected items')
  const list=items.map(track)
  if(action==='radio'){
   this.radio=true;this.lyrics=true;this.items=[];this.reset();this.refill();return this.advance()
  }
  if(action==='next')return this.advance()
  if(action==='return'){
   if(!this.bookmark)throw Error('No saved video')
   this.radio=false;return this.advance(this.bookmark)
  }
  if(['replace','append','start'].includes(action)){
   const append=action==='append'&&this.items.length>0
   const next=append?[...this.items,...list]:list
   if(!list.length||next.length>8||new Set(next.map(x=>x.id)).size!==next.length)throw Error('Choose 1–8 distinct videos')
   if(!append){this.reset();this.held=false}
   this.radio=false;this.items=next;this.note=this.held?'On hold':'Scheduled'
  }else if(action==='hold')this.hold('On hold')
  else if(action==='resume'){this.held=false;this.prev=null;this.context=null;this.stops=0;this.started=false;this.note='Resumed'}
  else if(action==='clear'){this.radio=false;this.items=[];this.reset();this.held=false;this.note='Cleared'}
  else if(action==='bookmark'&&list.length===1)this.bookmark=list[0]
  else if(action==='lyrics'||action==='any')this.lyrics=action==='lyrics'
  else if(action==='forget'){this.bookmark=null;this.recent=[];this.current=null}
  else throw Error('Unknown command or missing item')
  this.revision++;this.persist()
  if(action==='start')return this.advance()
  return this.view()
 }
 async advance(target){
  if(this.launching)throw Error('Already opening a title')
  const item=target||this.items[0]
  if(!item)throw Error('Queue empty')
  const generation=++this.revision
  this.launching=true
  try{
   const result=await this.play(item,()=>this.revision===generation)
   if(generation===this.revision){
    if(!result.sent||result.error)throw Error(result.error||'Launch not confirmed')
    this.items=target?[]:this.items.slice(1)
    this.reset();this.held=false;this.remember(item);this.refill()
    this.note='Launch sent · awaiting media'
    this.expect=item.app;this.until=this.clock()+14000
   }
  }catch(e){if(generation===this.revision)this.hold('Check playback · '+e.message.slice(0,90))}
  finally{this.launching=false;this.revision++}
  return this.persist()
 }
 async sample(s){
  if(this.launching)return
  const now=this.clock(),p=this.prev
  this.observed={...s,at:now}
  if(this.expect){
   if(s.app===this.expect&&s.state==='playing'){this.expect=null;this.note='Playing · title unverified'}
   else if(now<this.until)return
   else {this.expect=null;this.hold('Playback unconfirmed');return}
  }
  if(this.held)return
  if(this.items.length&&(!s.app||this.context&&s.app!==this.context)){this.hold('App changed');return}
  this.context=s.app
  const dt=p?now-p.at:0
  const playing=s.state==='playing'&&!s.ad
  if(playing&&p?.playing&&p.app===s.app&&dt>0&&dt<=6000)this.elapsed+=dt
  if(!playing||!p?.playing||p.app!==s.app||p.positionMs!==s.positionMs)this.changed=now
  this.progress=!playing?s.ad?'ad':s.state:s.positionMs==null?'unknown':now-this.changed>=7500?'unchanged':p?.playing&&s.positionMs>p.positionMs?'advancing':'sampling'
  this.prev={...s,at:now,playing}
  if(playing)this.started=true
  this.stops=this.started&&s.state==='stopped'&&!s.ad&&dt<=6000?this.stops+1:0
  const first=this.items[0]
  const autoNext=this.radio&&playing&&p?.playing&&p.positionMs>75000&&s.positionMs!=null&&s.positionMs<7000&&dt>0&&dt<=6000
  if(first&&(autoNext||(first.after?playing&&this.elapsed>=first.after*1000:this.stops>=2)))await this.advance()
 }
}
module.exports={Host,track}
