const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const signature=Buffer.from('89504e470d0a1a0a','hex')
const end=Buffer.from('0000000049454e44ae426082','hex')
function extract(raw){
 const data=Buffer.from(raw)
 const i=data.indexOf(signature)
 if(i<0||data.toString('ascii',i+12,i+16)!=='IHDR')return
 const j=data.indexOf(end,i+33)
 if(j>=0)return data.subarray(i,j+end.length)
}
async function capture(adb){
 const raw=await adb('exec-out','screencap','-p')
 const direct=extract(raw)
 if(direct)return {png:direct.toString('base64'),method:'stream',bytes:direct.length}
 if(/permission denied|secure layer|protected content/i.test(raw.toString('utf8',0,200)))throw Error('Screen capture restricted')
 const remote='/data/local/tmp/sala-'+randomUUID()+'.png'
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sala-'))
 const local=path.join(dir,'screen.png')
 try{
 await adb('shell','screencap','-p',remote)
 await adb('pull',remote,local)
 const data=extract(await fs.readFile(local))
 if(!data)throw Error('missing image')
 return {png:data.toString('base64'),method:'file',bytes:data.length}
 }catch(e){
 throw Error((raw.length?'Image decode failed':'Empty capture')+' from TV. Stream bytes '+raw.length+'. File capture failed'+(e.code?' ('+e.code+')':''))
 }finally{
 await Promise.allSettled([adb('shell','rm','-f',remote),fs.rm(dir,{recursive:true,force:true})])
 }
}
module.exports={capture,extract}
