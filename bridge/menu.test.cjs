const test=require('node:test'),assert=require('node:assert/strict')
const {readMenu,parse}=require('./menu.cjs')
const focus='mCurrentFocus=Window{abc u0 com.netflix.ninja/com.netflix.ninja.MainActivity}'
const node=(s,a='',children='')=>'<node package="com.netflix.ninja" text="'+s+'" '+a+'>'+children+'</node>'
const xml=(...rows)=>'<hierarchy rotation="0">'+rows.join('')+'</hierarchy>'
const page=xml(node('Continuar viendo para Demo'),node('','focused="true" bounds="[10,20][300,200]"',node('','content-desc="A &amp; B"')))
test('child labels identify the focused title, not the heading',()=>{
 const m=parse(page);assert.equal(m.focused.label,'A & B');assert.equal(m.labels[0].label,'Continuar viendo para Demo')
})
test('multiple focus targets, selection alone and empty nodes never imply focus',()=>{
 for(const x of [xml(node('Demo','selected="true"')),xml(node('Demo','focused="true"'),node('Other','focused="true"')),xml(node(''))])assert.ok(!parse(x).focused)
})
test('no sensitive fields, other apps or truncated XML',()=>{
 for(const x of [xml(node('PIN'),node('Demo')),xml(node('private','password="true"')),xml(node('Iniciar sesión')),xml(node('private','class="android.widget.EditText"')),page.slice(0,-12),page.replaceAll('com.netflix.ninja','other')])assert.ok(!parse(x).labels)
})
test('compare two readings and discard stale results if focus changed',async()=>{
 const catalog={},opts={catalog}
 const read=async(x,f=focus)=>readMenu(async(...a)=>a.includes('window')?f:x,focus,opts)
 assert.equal((await read(page)).change,'baseline')
 assert.equal((await read(page)).change,'same')
 assert.equal((await read(page.replace('A &amp; B','Klaus'))).change,'changed')
 assert.equal((await read(page,'other')).state,'window-changed')
})
test('inspect opt-in only, no extra keys, no media or background probes',async()=>{
 const {measure}=require('./bridge.cjs')
 for(const [visual,allowScreen,state,expected] of [[false,true,1,0],[true,false,1,0],[true,true,3,0],[true,true,1,1]]){
 let count=0
 const fake=async(...a)=>{
 if(a.includes('input'))assert.fail('unexpected button')
 if(a.includes('window'))return focus
 if(a.includes('media_session'))return 'package=com.netflix.ninja\nPlaybackState {state='+state+', position=0}'
 if(a.includes('uiautomator')){count++;return page}
 return Buffer.alloc(0)
 }
 const r=await measure('status',{},fake,{visual,allowScreen,catalog:{}})
 assert.equal(count,expected);if(expected)assert.equal(r.menu.focused.label,'A & B')
 }
})
