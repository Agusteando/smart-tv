const test=require('node:test'),a=require('node:assert/strict')
const {Timers,packet,power}=require('./power.cjs')
const {web,link,select,fast}=require('./smart.cjs')
const {Host}=require('./host.cjs')
test('one-shot, replace, persistence, stale, weekly and cancel',()=>{
 let t=new Date(2026,11,22,20).getTime(),s,clock=()=>t
 let q=new Timers({},v=>s=v,clock)
 const row={id:'bed',action:'sleep',when:'2026-12-22T20:02',repeat:'once'}
 q.edit(row);q.edit({...row,when:'2026-12-22T20:03'})
 q=new Timers(s,v=>s=v,clock)
 t+=120000;a.equal(q.take(),undefined)
 t+=60000;a.equal(q.take().action,'sleep');a.equal(q.take(),undefined)
 q.edit({...row,action:'wake',when:'20:04',repeat:'weekdays'})
 t+=60000;a.equal(q.take().action,'wake');a.equal(q.take(),undefined)
 t+=86400000+300000;a.equal(q.take(),undefined);a.match(q.view().last.result,/missed/)
 q.edit({id:'bed',action:'cancel'});a.equal(q.view().items.length,0)
 a.throws(()=>q.edit({...row,when:'2026-02-31T21:00'}))
})
test('power verifies state, avoids toggling and handles lost connection',async()=>{
 let state='Awake',count=0
 const adb=async(...args)=>{if(args.includes('input')){state='Asleep';count++}return 'mWakefulness='+state}
 a.equal((await power('sleep',adb)).verified,true);await power('sleep',adb);a.equal(count,1)
 a.equal(packet('02:11:22:33:44:55').length,102)
 a.throws(()=>packet('ff:ff:ff:ff:ff:ff'))
 const r=await power('wake',async()=>{throw Error('offline')},async()=>true)
 a.equal(r.verified,false);a.equal(r.magicPacket,true)
})
test('safe destinations and app links',()=>{
 for(const bad of ['javascript:1','file:///x','https://127.1/','https://a:b@example.com','http://foo.com','https://10.0.0.1','https://[::1]','https://example.com/;$(id)'])a.throws(()=>web(bad))
 a.ok(web('https://example.org/a?x=1&b=2'))
 a.match(link('Disney+','https://www.disneyplus.com/play/abc').url,/disneyplus/)
 a.match(link('Prime Video','https://www.primevideo.com/detail/ABC123').url,/primevideo/)
 a.throws(()=>link('Prime Video','https://www.primevideo.com.attacker.org/detail/ABC'))
})
test('select only a unique exact focused choice, no guessing',async()=>{
 let keys=[],i=0
 const read=async()=>({labels:[{label:'Guest',bounds:'[0,0][30,30]'},{label:'Demo',bounds:'[35,0][70,30]'}],focused:{label:i++?'Demo':'Guest'}})
 a.ok((await select('Demo',read,async k=>keys.push(k))).selected)
 a.deepEqual(keys,['RIGHT','CENTER'])
 a.ok(!(await select('Te',read,async k=>keys.push(k))).selected)
 a.equal(keys.length,2)
})
test('fast speaker batch checks readback',async()=>{
 let n=7,calls=0
 const r=await fast(13,async(...args)=>{calls++;n+=args.length-3},async()=>({volume:{level:n,min:0,max:100,muted:false,output:'speaker'}}))
 a.equal(n,13);a.equal(calls,2);a.equal(r.verified,true)
})
test('radio replenishes and can release control',async()=>{
 const h=new Host(async()=>({sent:true}))
 await h.edit({action:'radio'})
 a.equal(h.items.length,4);a.ok(h.current.title)
 const last=h.current.id
 await h.edit({action:'next'});a.equal(h.items.length,4);a.ok(!h.items.some(x=>x.id===last))
 h.edit({action:'clear'});a.equal(h.items.length,0);a.equal(h.radio,false)
})
const {measure}=require('./bridge.cjs')
test('guided avoids screen on match, returns a fresh capture on mismatch',async()=>{
 let label='News',images=0,moves=0
 const pkg='com.google.android.youtube.tv'
 const adb=async(...args)=>{
  if(args.includes('window'))return 'mCurrentFocus=Window{x u0 '+pkg+'/Home}'
  if(args.includes('uiautomator'))return '<hierarchy><node package="'+pkg+'" text="'+label+'" focused="true"/></hierarchy>'
  if(args.includes('input')){moves++;label='Music'}
  if(args.includes('screencap')){images++;return Buffer.from('89504e470d0a1a0a0000000d49484452'+'00'.repeat(20)+'0000000049454e44ae426082','hex')}
  return ''
 }
 const run=()=>measure('guided',{app:'YouTube',from:'News',to:'Music',keys:['RIGHT']},adb,{allowScreen:true,visual:true})
 a.equal((await run()).matched,true);a.equal(images,0)
 a.ok((await run()).png);a.equal(images,1);a.equal(moves,1)
 label='Sign in';a.equal((await run()).matched,false);a.equal(images,1)
})
test('profile routine stops on private screen and sends no movie intent',async()=>{
 let launches=0
 const adb=async(...args)=>{
  if(args.includes('window'))return launches?'mCurrentFocus=Window{x u0 com.netflix.ninja/Main}':'mCurrentFocus=Window{x u0 com.google.android.tvlauncher/Main}'
  if(args.includes('query-activities'))return 'com.netflix.ninja/.Main'
  if(args.includes('audio'))return '- STREAM_MUSIC:\n  Muted: false\n  Min: 0\n  Max: 100\n  Current: 2 (speaker): 7\n  Devices: speaker'
  if(args.includes('uiautomator'))return '<hierarchy><node package="com.netflix.ninja" text="PIN"/></hierarchy>'
  if(args.includes('start'))launches++
  return ''
 }
 const r=await measure('movie',{app:'Netflix',profile:'Demo',id:'12345678',level:7},adb,{allowScreen:true})
 a.equal(launches,1);a.match(r.error,/Profile/)
})
test('network wake recovery sends one wake and confirms new state',async()=>{
 let up=false,awake=false
 const adb=async(...args)=>{
  if(!up)throw Error('offline')
  if(args.includes('KEYCODE_WAKEUP'))awake=true
  return 'mWakefulness='+(awake?'Awake':'Asleep')
 }
 const r=await power('wake',adb,async()=>true,async()=>{up=true})
 a.ok(r.magicPacket&&r.verified&&r.sent)
})
test('radio turns over after autoplay and stops on manual change',async()=>{
 let now=1000,plays=0
 const h=new Host(async()=>{plays++;return {sent:true}},()=>now)
 await h.edit({action:'radio'})
 for(const positionMs of [93000,95000,1000]){now+=2000;await h.sample({app:'YouTube',positionMs,state:'playing'})}
 a.equal(plays,2);a.equal(h.items.length,4)
 h.edit({action:'hold'});a.equal(h.held,true)
})
