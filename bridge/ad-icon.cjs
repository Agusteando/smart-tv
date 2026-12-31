'use strict'
// Reference coordinates in a 1440 x 810 frame. Match the pause control,
// selected white capsule, dark triangle, separate stop bar and timer disk.
function detect(px){
 if(standalone(px))return true
 for(const scale of [1440/1120,1]){
  const p=(x,y)=>px(Math.floor(x*scale),Math.floor(y*scale))
  if(match(p,scale===1?759:567))return true
 }
 return false
}
function match(p,base){
 const white=(x,y)=>p(x,y)>196
 const dark=(x,y)=>p(x,y)<101
 let pause=false
 for(let x=63;x<=69;x++)for(let y=base-3;y<=base+3;y++)
  if(white(x-13,y)&&white(x+13,y)&&white(x,y-13)&&white(x,y+13)&&white(x,y)
    &&[-4,4].every(dx=>[-4,0,4].every(dy=>dark(x+dx,y+dy))))pause=true
 // Some sponsored layouts replace pause with the advertiser logo.
 // Require the separate white notification bell in its dark circle instead.
 function bell(x,y){
  for(let b=x-55;b<=x-43;b++)for(let j=y-2;j<=y+2;j++){
   if(white(b,j)&&white(b-4,j)&&white(b+4,j)&&white(b,j-6)
     &&dark(b-12,j)&&dark(b+12,j)&&dark(b,j-13)&&dark(b,j+13))return true
  }
  return false
 }
 for(let y=base-5;y<=base+5;y++)for(let x=970;x<=1080;x++){
  if(!dark(x-4,y)||!white(x-11,y)||!white(x+13,y))continue
  if(![-4,0,4].every(j=>dark(x-5,y+j)&&white(x+11,y+j)))continue
  if(![5,6,7,8,9].some(dx=>[-4,0,4].every(j=>dark(x+dx,y+j))))continue
  if(!pause&&!bell(x,y))continue
  if(!dark(x,y)||!white(x+1,y-5)||!white(x+1,y+5))continue
  if(![-14,14].every(j=>white(x,y+j)&&white(x+10,y+j)))continue
  if([34,38,42].some(i=>[-12,12].every(j=>p(x+i,y+j)<178)&&[19,20,21].some(d=>white(x+i,y-d)&&white(x+i,y+d))))return true
 }
 return false
}
async function screenshot(adb){
 const buf=await adb('exec-out','screencap','-p')
 const png=require('./capture.cjs').extract(buf)
 if(!png)throw Error('Frame unavailable')
 return detect(require('./panel.cjs').pixels(png,true))
}
module.exports={detect,screenshot}
// Standalone YouTube TV pill: white capsule, black triangle, separate
// vertical stroke and gray circular countdown with a bright outline.
function standalone(p){
 for(let y=726;y<=732;y++)for(let x=1283;x<=1308;x++){
  const light=(i,j)=>p(x+i,y+j)>192
  const dark=(i,j)=>p(x+i,y+j)<113
  if(!dark(-6,0)||!dark(0,0)||!light(-13,0)||!light(15,0))continue
  if(![-4,0,4].every(j=>dark(-6,j)&&light(-12,j)&&light(14,j)))continue
  if(![8,9,10,11].some(i=>[-6,-3,0,3,6].every(j=>dark(i,j))))continue
  if(![-7,7].every(j=>light(3,j)&&light(6,j)))continue
  if(![-20,20].every(j=>light(0,j)&&light(12,j)))continue
  for(let r=46;r<=54;r++){
   if(![-16,16].every(j=>[-7,0,7].every(i=>p(x+r+i,y+j)<190)))continue
   if([-1,1].every(sign=>[24,25,26,27].some(d=>light(r,d*sign))))return true
  }
 }
 return false
}
