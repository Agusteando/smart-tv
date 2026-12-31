/* Exercise a staged private release with Node on a Unix build host. The disposable
   profile has a fake adb.exe and shell handler. No actual TV or browser is used. */
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {spawn}=require('node:child_process')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const {setTimeout:delay}=require('node:timers/promises')

async function main(){
  const dir=path.resolve(process.argv[2])
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'tv-standin-'))
  let proc
  try{
    const folder=path.join(base,'TVRemote','platform-tools')
    fs.mkdirSync(folder,{recursive:true})
    fs.writeFileSync(path.join(folder,'adb.exe'),'#!/bin/sh\necho call >> "$LOCALAPPDATA/adb.log"\necho device\n',{mode:0o755})
    fs.writeFileSync(path.join(base,'rundll32.exe'),'#!/bin/sh\ntouch "$LOCALAPPDATA/browser"\n',{mode:0o755})
    const {origin}=require(path.join(dir,'bridge.cjs'))
    const endpoint='http://127.0.0.1:38941/'
    const send=(site,header=true)=>fetch(endpoint,{method:'POST',headers:{origin:site,...(header?{'X-Sala':'1'}:{})},body:'{}',signal:AbortSignal.timeout(4000)})
    const taken=await fetch(endpoint,{method:'OPTIONS'}).then(()=>true,()=>false)
    assert.equal(taken,false,'Port must be free before the test')
    proc=spawn(process.execPath,['bridge.cjs','--screen','--skip-ads'],{cwd:dir,stdio:'ignore',
      env:{...process.env,LOCALAPPDATA:base,SALA_TV_HOSTED:'1',PATH:base+path.delimiter+process.env.PATH}})
    for(let n=0;n<100 && !fs.existsSync(path.join(base,'adb.log'));n++){
      assert.equal(proc.exitCode,null,'child exited')
      await delay(100)
    }
    assert(fs.existsSync(path.join(base,'adb.log')),'expected startup using isolated ADB')
    assert.equal((await send('https://example.org')).status,403)
    assert.equal((await send(origin,false)).status,403)
    const res=await send(origin)
    assert.equal(res.status,200)
    const state=await res.json()
    assert.equal(state.ready,true)
    assert.equal(state.release,'2.10.1')
    assert.equal(state.allowScreen,true)
    assert.notEqual(state.adSkip.last,'disabled')
    await delay(600)
    assert(!fs.existsSync(path.join(base,'browser')),'bridge must not open a second tab')
    console.log('PASS  installed bridge handshake, origin and header enforcement, both flags and no extra browser')
  }finally{
    if(proc && proc.exitCode===null){const stopped=once(proc,'exit');proc.kill();await stopped}
    fs.rmSync(base,{recursive:true,force:true})
  }
}
main().catch(err=>{console.error(err);process.exitCode=1})
