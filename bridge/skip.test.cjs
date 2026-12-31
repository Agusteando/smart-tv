const test=require('node:test'),assert=require('node:assert/strict')
const {eligible,probe}=require('./skip.cjs')
const pkg='com.google.android.youtube.tv'
const node=(label,focus='true',id='skip_ad_button')=>'<node package="'+pkg+'" text="'+label+'" resource-id="'+pkg+':id/'+id+'" enabled="true" focused="'+focus+'" clickable="true" />'
test('Spanish and English selected buttons',()=>{
 for(const label of ['Omitir','Omitir anuncios','Saltar anuncio','Skip ads'])assert.ok(eligible(node(label)))
})
test('ignore ads without focus, countdowns, unrelated buttons, titles and other apps',()=>{
 for(const x of [node('Omitir','false'),node('Omitir en 5'),node('Comprar'),node('Omitir','true','title'),node('Skip').replaceAll(pkg,'other'),node('Omitir')+node('Omitir')])assert.equal(eligible(x),false)
})
test('verify foreground twice and cancel on user input',async()=>{
 for(const changed of ['none','focus','input']){
 let focus=0,clicks=0,ready=true
 const fake=async(...a)=>{
 if(a.includes('dumpsys'))return 'mCurrentFocus=Window{abc u0 '+(++focus===2&&changed==='focus'?'other':pkg)+'/Main}'
 if(a.includes('uiautomator')){if(changed==='input')ready=false;return node('Omitir')}
 if(a.includes('input'))clicks++
 }
 await probe(fake,()=>ready)
 assert.equal(clicks,changed==='none'?1:0)
 }
})
test('Hisense uses full focus dump and checks result after click',async()=>{
 const {scan}=require('./skip.cjs')
 let pressed=0
 const adb=async(...a)=>a.includes('windows')?'':a.includes('window')?'mCurrentFocus=Window{x u0 '+pkg+'/Main}':a.includes('input')?pressed++:pressed?node('Pause','true','pause'):node('Omitir')
 const state={attempts:0}
 await scan(adb,()=>true,state,async()=>{})
 assert.equal(state.last,'button-gone');assert.equal(pressed,1);assert.ok(state.lastRead)
})
test('no labels, a different app, still-visible button, and a menu with no matching control',async()=>{
 const {scan}=require('./skip.cjs')
 for(const [xml,expected] of [['','labels-unavailable'],[node('Omitir'),'still-visible'],[node('Pause'),'no-match'],['other','outside-youtube']]){
  const status={attempts:0}
  await scan(async(...a)=>a.includes('window')?'mCurrentFocus=Window{x u0 '+(xml==='other'?'other':pkg)+'/Main}':xml,()=>true,status,async()=>{})
  assert.equal(status.last,expected);assert.equal(status.attempts,expected==='still-visible'?1:0)
 }
})
