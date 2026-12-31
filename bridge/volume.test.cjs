const test=require('node:test'),assert=require('node:assert/strict')
const {volume,parse}=require('./volume.cjs')
function rig({level=7,max=100,legacy=false,locked=false,muted=false,uncertain=false}={}){
 const writes=[]
 const adb=async(...a)=>{
  if(a.includes('dumpsys'))return ' - STREAM_MUSIC:\n   Muted: '+muted+'\n   Min: 0\n   Max: '+max+'\n   Devices: speaker\n - STREAM_ALARM:\n   Muted: true'
  if(legacy&&a.includes('cmd'))throw Error('Unknown command')
  assert.equal(a[a.indexOf('--stream')+1],'3')
  if(a.includes('--set')){
   writes.push(a);if(!locked)level=Number(a[a.indexOf('--set')+1])
   if(uncertain)throw Error('timeout')
   return ''
  }
  return '[v] Connecting\n[v] volume is '+level+' in range [0..'+max+']'
 }
 return {run:n=>volume(adb,n,async()=>{}),writes}
}
test('read actual index and limits without changes',async()=>{
 const r=rig();const v=await r.run();assert.equal(v.volume.level,7);assert.equal(v.volume.max,100);assert.equal(v.volume.muted,false);assert.equal(r.writes.length,0)
})
test('native exact level including zero and legacy TV, no key presses',async()=>{
 for(const legacy of [true,false])for(const target of [0,3,13]){
 const r=rig({legacy});const v=await r.run(target)
 assert.equal(v.volume.level,target);assert.equal(v.verified,true);assert.equal(v.before,7);assert.equal(r.writes.length,1)
 assert.equal(r.writes[0][1],legacy?'media':'cmd')
 }
})
test('no write for identical value, invalid input or unsupported range',async()=>{
 const r=rig({max:15});assert.ok((await r.run(7)).verified)
 for(const n of [16,-1,1.5,'3','3;id',null,NaN])await assert.rejects(r.run(n))
 assert.equal(r.writes.length,0)
})
test('unavailable never guesses or leaks logs',async()=>{
 let writes=0
 await assert.rejects(volume(async(...a)=>{if(a.includes('--set'))writes++;return 'unrelated secret 12'},3),/unavailable/)
 assert.equal(writes,0)
 assert.equal(parse('volume is 120 in range [0..100]'),null)
})
test('fixed volume, muted and uncertain write verified without repeating',async()=>{
 const a=rig({locked:true});const x=await a.run(13);assert.ok(x.error);assert.equal(x.verified,false);assert.equal(x.volume.level,7);assert.equal(a.writes.length,1)
 const b=rig({uncertain:true});assert.ok((await b.run(3)).verified);assert.equal(b.writes.length,1)
 const c=rig({muted:true});assert.equal((await c.run()).volume.muted,true)
})
function dump(n,devices='speaker(2)'){
 return '- STREAM_VOICE_CALL:\n   Current: 2 (speaker): 9\n - STREAM_MUSIC:\r\n   Muted: false\r\n   Min: 0\n   Max: 100\n   Current: 400 (hdmi): 52, 2 (speaker): '+n+', 40000000 (default): 50\n   Devices: '+devices+'\n - STREAM_ALARM:\n   Current: 2 (speaker): 1'
}
test('fallback reads active speaker, not HDMI, default, or another stream',async()=>{
 for(const n of [0,3,13,100]){
 const r=await volume(async(...a)=>a.includes('audio')?dump(n):'Unknown command')
 assert.equal(r.volume.level,n);assert.equal(r.volume.output,'speaker')
 assert.equal(r.volume.source,'dumpsys')
 }
})
test('ambiguous route never writes and diagnostic excludes raw output',async()=>{
 let sent=0
 await assert.rejects(volume(async(...a)=>{if(a.includes('--set'))sent++;return a.includes('audio')?dump(7,'speaker, hdmi'):'PRIVATE'},13),/unavailable.*route/)
 assert.equal(sent,0)
})
test('unparseable media response with working set: read back via speaker',async()=>{
 let n=7,writes=0
 const result=await volume(async(...a)=>{
 if(a.includes('audio'))return dump(n)
 if(a.includes('cmd'))return 'Unknown command'
 if(a.includes('--set')){n=Number(a.at(-1));writes++}
 return 'volume is '+n
 },3,async()=>{})
 assert.equal(writes,1);assert.equal(result.verified,true);assert.equal(result.before,7);assert.equal(result.volume.level,3)
})
test('status-only fallback never sends an unrecognized setter',async()=>{
 let sent=0
 const result=await volume(async(...a)=>{if(a.includes('--set'))sent++;return a.includes('audio')?dump(5):'Unknown command'},4)
 assert.equal(sent,0);assert.equal(result.verified,false);assert.equal(result.volume.level,5)
})
