const test=require('node:test'),a=require('node:assert/strict')
const {Host}=require('./host.cjs')
const track={id:'TRack_ID_02',title:'Mix',after:5},second={id:'TRack_ID_03',title:'Track 3',after:0}
function setup(){
 let now=1000;const sent=[]
 const h=new Host(async item=>{sent.push(item);return {sent:true}},()=>now)
 const tick=(state='playing',delta=1000,positionMs=1232,opts={})=>{now+=delta;return h.sample({app:'YouTube',state,positionMs,...opts})}
 const plan=(items=[track])=>h.edit({action:'replace',items})
 return {h,sent,tick,plan}
}
test('paused, buffering and long sampling gaps do not consume a timer',async()=>{
 const {h,sent,tick,plan}=setup();plan();await tick();await tick('paused');await tick('playing',30000)
 await tick('buffering');await tick();a.equal(sent.length,0)
 for(let i=0;i<5;i++)await tick()
 a.equal(sent.length,1);a.equal(h.view().items.length,0)
})
test('next supersedes the timer, natural end requires playback and two stops',async()=>{
 const {h,sent,tick,plan}=setup();plan([track,second]);await h.edit({action:'next'})
 for(let i=0;i<9;i++)await tick()
 a.equal(sent.length,1);a.equal(h.view().progress,'unchanged')
 await tick('stopped');a.equal(sent.length,1);await tick('stopped');a.equal(sent.length,2)
})
test('replace, append, hold, resume, clear, context change and bookmark',async()=>{
 const {h,sent,tick,plan}=setup();plan();await tick();plan([second])
 h.edit({action:'append',items:[track]});h.edit({action:'hold'});await tick();a.equal(h.view().held,true)
 h.edit({action:'resume'});await tick();await tick('playing',1000,0,{app:'Netflix'});a.equal(h.view().held,true)
 h.edit({action:'clear'});a.equal(h.view().items.length,0)
 h.edit({action:'bookmark',items:[{...second,offset:818}]});await h.edit({action:'return'})
 a.equal(sent[0].offset,818);a.equal(h.view().recent[0].id,second.id)
})
test('reject unsafe plans atomically, remember lyrics and suppress duplicates',()=>{
 const {h,plan}=setup();plan()
 for(const arr of [[{...track,id:';id'}],[{...track,after:-1}],[track,track],Array(10).fill(track)])a.throws(()=>plan(arr))
 a.equal(h.view().items.length,1);a.equal(h.view().lyrics,true)
})
test('launch failure keeps queue and holds, late response cannot erase replacement',async()=>{
 const {h,plan}=setup();plan();h.play=async()=>({error:'timeout'});await h.edit({action:'next'});a.equal(h.view().held,true);a.equal(h.view().items.length,1)
 let finish;h.play=()=>new Promise(r=>finish=r);const pending=h.edit({action:'next'});plan([second]);finish({sent:true});await pending;a.equal(h.view().items[0].id,second.id)
})
test('no timer advancement during recognized ads and no false stop when never started',async()=>{
 const {h,tick,plan,sent}=setup()
 plan([second]);await tick('stopped');await tick('stopped');a.equal(sent.length,0)
 plan();for(let i=0;i<12;i++)await tick('playing',1000,0,{ad:true})
 a.equal(sent.length,0);a.equal(h.view().remaining,5)
})
test('old dashboard cannot replace a newer queue',()=>{
 const {h,plan}=setup();plan();const revision=h.view().revision
 plan([second]);a.throws(()=>h.edit({action:'clear',revision}));a.equal(h.view().items[0].id,second.id)
})
