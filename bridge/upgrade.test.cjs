const a=require('node:assert/strict'),test=require('node:test')
const {panel}=require('./panel.cjs')
const {candidates,context}=require('./stream.cjs')
test('unsupported and ambiguous panels never select',()=>{
 a.equal(panel(()=>20).kind,'unknown')
})
test('service links keep exact ID, remove tracking and support localized pages',()=>{
 const prime=candidates('Prime Video','https://www.primevideo.com/-/es/detail/0123456789ABCDEFGHIJKLMNOP?ref=track')
 a.ok(prime.length>1&&prime.every(url=>url.includes('0123456789ABCDEFGHIJKLMNOP')&&!url.includes('track')))
 a.throws(()=>candidates('Prime Video','https://www.primevideo.com.evil.com/detail/X'))
 a.throws(()=>candidates('Disney+','https://www.disneyplus.com/play/abc;id'))
})
test('profile must be visible and explicitly attributed',()=>{
 const data=label=>({labels:[{label}]})
 a.equal(context(data('Continuar viendo para Demo'),'Demo'),'active')
 a.equal(context(data('Continuar viendo para Demo2'),'Demo'),'unknown')
 a.equal(context(data('¿Quién está viendo ahora?'),'Demo'),'picker')
 a.equal(context(data('Demo'),'Demo'),'unknown')
})
const {eligible}=require('./skip.cjs')
test('Spanish skip and countdown guard',()=>{
 const ad=label=>'<node package="com.google.android.youtube.tv" resource-id="skip_ad_button" enabled="true" focused="true" clickable="true" text="'+label+'"/>'
 a.ok(eligible(ad('Omitir publicidad')))
 a.ok(eligible(ad('Saltar el anuncio')))
 a.ok(eligible(ad('Skip ad')))
 a.ok(!eligible(ad('Omitir publicidad en 4')))
 a.ok(!eligible(ad('Saltar el anuncio').replace('true','false')))
})
test('confirm play control only on matching detail screen',()=>{
 const {playable}=require('./stream.cjs')
 const data={focused:{label:'Reproducir'},labels:[{label:'Coco'},{label:'Reproducir'}]}
 a.ok(playable(data,'Coco'));a.ok(!playable(data,'Coco 2'))
 data.labels.push({label:'Alquilar'});a.ok(!playable(data,'Coco'))
})
test('unsupported Prime link explicitly reports search fallback',async()=>{
 const {launch}=require('./stream.cjs')
 const args={app:'Prime Video',title:'Test Movie',url:'https://www.primevideo.com/detail/0123456789ABCDEFGHIJKLMNOP'}
 let launches=[]
 const state=async()=>({focus:'u0 com.amazon.amazonvideo.livingroom/Main'})
 const out=await launch(args,async()=>'No activity found',state,async(...a)=>launches.push(a),state,{})
 a.equal(out.fallback,'search');a.equal(launches.length,1)
 a.ok(launches[0].includes('android.intent.action.SEARCH'))
})
test('supported Disney link sent once, never guesses a play selection',async()=>{
 const {launch}=require('./stream.cjs')
 const args={app:'Disney+',title:'Coco',url:'https://www.disneyplus.com/es-mx/browse/entity-00000000-0000-4000-8000-000000000000'}
 const state=async()=>({focus:'u0 com.disney.disneyplus/Main'})
 let launches=0
 const out=await launch(args,async()=>'com.disney.disneyplus/Main',state,async()=>{launches++},state,{allowScreen:false})
 a.ok(out.sent);a.equal(launches,1);a.equal(out.detail,'link-sent')
})
test('menu search requires an empty focused search box in the correct app',()=>{
 const {field}=require('./stream.cjs')
 const pkg='com.amazon.amazonvideo.livingroom'
 const xml='<hierarchy><node package="'+pkg+'" class="android.widget.EditText" resource-id="search_box" text="" enabled="true" password="false" focused="true" /></hierarchy>'
 a.ok(field(xml,pkg))
 for(const raw of [xml.replace('false','true'),xml.replace('search_box','pin'),xml.replace(pkg,'other'),xml.replace('text=""','text="private"'),xml.replace('focused="true"','focused="false"')])a.ok(!field(raw,pkg))
})
test('nested Skip caption must belong to one enabled and focused YouTube ad control',()=>{
 const root='<node package="com.google.android.youtube.tv" resource-id="ad_skip_button" clickable="true" enabled="true" focused="true">'
 const caption='<node package="com.google.android.youtube.tv" text="Omitir anuncio" />'
 a.ok(eligible(root+caption+'</node>'))
 for(const xml of [root+caption.replace('Omitir anuncio','Comprar')+'</node>',root+'</node>'+caption,root+caption+caption+'</node>',root+caption.replace('Omitir anuncio','Omitir anuncio en 5')+'</node>'])a.ok(!eligible(xml))
})
