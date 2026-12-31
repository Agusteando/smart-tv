const {createEngine}=require('./engine.cjs')
const {measure}=require('./bridge.cjs')
const test=require('node:test'),assert=require('node:assert/strict')
const item={id:'TRack_ID_01',app:'YouTube',title:'Track 1',after:60,offset:42}
test('status, queue, next, persistence, manual override and YouTube timestamp',async t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tv22-')),file=path.join(dir,'s')
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const calls=[]
 const adb=async(...args)=>{
 calls.push(args.join(' '))
 if(args.includes('query-activities'))return 'com.google.android.youtube.tv/.Main'
 if(args.includes('window'))return 'mCurrentFocus=Window{abc u0 com.google.android.youtube.tv/.Main}'
 if(args.includes('media_session'))return 'package=com.google.android.youtube.tv\nPlaybackState {state=3, position=1232}'
 return ''
 }
 const make=()=>createEngine({file,allowed:()=>true,epoch:()=>0,action:(n,a,o)=>measure(n,a,adb,o),adb})
 const e=make();t.after(e.stop)
 const run=(action,items=[])=>e.request('program',{action,items},{})
 await run('replace',[item,{...item,id:'TRack_ID_02'}])
 await e.sample()
 const r=await e.request('status',{},{})
 assert.equal(r.host.observed.positionMs,1232);assert.equal(r.version,'2.10.1')
 await e.request('press',{keys:['MEDIA_NEXT']},{})
 assert.ok(calls.some(c=>c.includes('TRack_ID_01\\&t=42s')))
 assert.equal(e.state().host.items.length,1)
 await e.request('press',{keys:['HOME']},{})
 assert.ok(e.state().host.held)
 const restored=make();t.after(restored.stop)
 assert.equal(restored.state().host.items.length,1);assert.ok(restored.state().host.held)
})
test('no legacy launcher, documentation target and sample relay origin',()=>{
 const fs=require('node:fs')
 assert.deepEqual(fs.readdirSync(__dirname).filter(x=>x.endsWith('.cmd')),[])
 assert.equal(require('./bridge.cjs').origin,'https://sample.example.chatgpt.site')
 assert.match(fs.readFileSync(__dirname+'/bridge.cjs','utf8'),/192\.0\.2\.10:5555/)
})
