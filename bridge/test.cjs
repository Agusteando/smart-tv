const test=require('node:test'),assert=require('node:assert/strict')
const {execute,parseApps}=require('./remote.cjs')
const fixture='com.vendor.netflix/.Main\ncom.google.android.youtube.tv/com.google.android.youtube.tv.Home\n'
const log=[]
async function adb(...a){
 log.push(a.join(' '))
 if(a.includes('query-activities'))return fixture
 if(a.includes('window'))return 'mCurrentFocus=Window{53e4d53 u0 com.vendor.netflix/.Main}'
 if(a.includes('media_session'))return ' package=com.vendor.netflix\n state=PlaybackState {state=3, position=0}'
 if(a.includes('SEARCH'))return 'Error: unable to resolve'
 return ''
}
test('resolves vendor Netflix without ninja',async()=>{
 assert.equal(parseApps(fixture).length,2)
 const r=await execute('open_app',{app:'Netflix'},adb)
 assert.match(r.focus,/vendor.netflix/);assert.equal(r.sessions[0].state,'playing')
 assert.ok(log.some(x=>x.includes('-n com.vendor.netflix/.Main')))
})
test('navigation',async()=>{await execute('press',{keys:['RIGHT','CENTER']},adb);assert.ok(log.some(x=>x.endsWith('KEYCODE_DPAD_RIGHT')))})
test('safe input',async()=>{for(const [n,a] of [['press',{keys:['POWER;id']}],['type_title',{title:'hey;id'}],['open_app',{app:'bad'}],['play_video',{id:'&id'}],['shell',{}]])await assert.rejects(execute(n,a,adb))})
test('direct youtube',async()=>{await execute('play_video',{id:'abcdefghijk',app:'YouTube'},adb);assert.ok(log.some(x=>x.includes('watch?v=abcdefghijk')))})
test('reject unresolved search',async()=>{await assert.rejects(execute('search',{app:'Netflix',title:'Coco'},async(...a)=>a.includes('start')?'Error: unable to resolve':adb(...a)),/resolve/)})
test('local bridge refuses foreign origin, captures by default, expired and replayed commands',async t=>{
 const {createServer,origin}=require('./bridge.cjs')
 const server=createServer(async()=>{},(n,a)=>execute(n,a,adb),false)
 await new Promise((r,j)=>server.once('error',j).listen(38941,'127.0.0.1',r))
 t.after(()=>server.close())
 const send=(params,o=origin)=>fetch('http://127.0.0.1:38941/',{method:'POST',headers:{origin:o,'x-sala':'1'},body:JSON.stringify(params)})
 assert.equal((await send({},'http://bad.test')).status,403)
 assert.ok((await (await send({})).json()).ready)
 const j={id:'123',expiry:Date.now()+10000,name:'screen'}
 assert.match((await (await send(j)).json()).error,/off/)
 j.name='status'
 assert.match((await (await send({...j,expiry:0})).json()).error,/expired/)
 assert.ok((await (await send(j)).json()).focus)
 assert.match((await (await send(j)).json()).error,/duplicate/)
})
test('status and apps match relay contract',async()=>{
 const {default:keys}=await import('./keys.mjs')
 assert.deepEqual(keys,require('./remote.cjs').keys)
 assert.deepEqual(await execute('apps',{},adb),['com.vendor.netflix','com.google.android.youtube.tv'])
 assert.equal((await execute('status',{},adb)).sessions[0].app,'com.vendor.netflix')
})
test('report empty capture rather than fake success',async()=>{
 await assert.rejects(execute('screen',{},async()=>Buffer.alloc(0)),/Empty capture/)
})
test('probe reports measured timings without ADB arguments',async()=>{
 const {measure}=require('./bridge.cjs')
 const r=await measure('status',{},adb)
 assert.equal(r.steps.length,2)
 assert.deepEqual(r.steps.map(s=>s.op).sort(),['focus','media'])
 assert.ok(r.bridgeMs>=0)
 const e=await measure('screen',{},async()=>Buffer.alloc(0))
 assert.match(e.error,/Empty capture/)
 assert.equal(e.steps[0].op,'capture')
})
test('Netflix Android TV uses source=30, preserving numeric ID',async()=>{
 await execute('play_video',{app:'Netflix',id:'12345678'},adb)
 assert.ok(log.some(x=>x.includes('https://www.netflix.com/title/12345678?source=30')&&x.includes('--es source 30')))
})
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
test('screen removes vendor stdout without altering PNG bytes',async()=>{
 const shot=await execute('screen',{},async()=>Buffer.concat([Buffer.from('vendor logging\n'),png,Buffer.from('end')]))
 assert.equal(shot.png,png.toString('base64'))
})
test('screen uses file transfer when stdout is not an image',async()=>{
 const calls=[]
 const shot=await execute('screen',{},async(...a)=>{
 calls.push(a)
 if(a[0]==='pull')require('node:fs').writeFileSync(a[2],png)
 return Buffer.from('unexpected output')
 })
 assert.equal(shot.png,png.toString('base64'))
 assert.ok(calls.at(-1).includes('rm'))
 assert.ok(!require('node:fs').existsSync(calls.find(a=>a[0]==='pull')[2]))
})
test('media title and position parsed from Netflix session',async()=>{
 const s=await execute('status',{},async(...a)=>a.includes('media_session')?' package=com.netflix.ninja\n state=PlaybackState {state=3, position=9345, buffered position=10000}\n metadata: size=9, description=Klaus, null, null':adb(...a))
 assert.equal(s.sessions[0].title,'Klaus')
 assert.equal(s.sessions[0].positionMs,9345)
})
test('parallel observation, screenshot opt-out and cancellation',async()=>{
 const {measure}=require('./bridge.cjs')
 const events=[]
 async function fake(...a){
 events.push(a[1])
 if(a.includes('screencap')){await new Promise(r=>setTimeout(r,50));events.push('end');return png}
 return adb(...a)
 }
 const r=await measure('status',{},fake,{visual:true,allowScreen:true})
 assert.ok(r.png&&r.focus)
 assert.ok(events.indexOf('dumpsys')<events.indexOf('end'))
 const denied=await measure('status',{},fake,{visual:true,allowScreen:false})
 assert.ok(!denied.png&&denied.captureError)
 const ctrl=new AbortController()
 let count=0
 const cancelled=await measure('press',{keys:['UP','DOWN']},async(...a)=>{count++;ctrl.abort();return ''},{signal:ctrl.signal})
 assert.equal(count,1)
 assert.match(cancelled.error,/cancel/i)
})
