const test=require('node:test'),a=require('node:assert/strict')
const {decide,drive,screenData}=require('./choices.cjs')
const {pathTo}=require('./panel.cjs')
const menu=(...names)=>({state:'focused',focused:{label:names[0]},labels:names.map((label,i)=>({label,bounds:'['+(50+i*100)+',250]['+(140+i*100)+',300]'}))})
const profile={kind:'profile',value:'Demo'}
const play={kind:'play',value:'Coco'}
test('quick panel path only on recognized, highlighted settings',()=>{
 a.deepEqual(pathTo({kind:'root',row:0},3),['CENTER','DOWN','DOWN','DOWN'])
 a.deepEqual(pathTo({kind:'root',row:1},3),[])
 a.deepEqual(pathTo({kind:'picture',row:2},3),['DOWN'])
 a.deepEqual(pathTo({kind:'picture',row:3},3),[])
})
test('guard profile picker, duplicate names and active row',()=>{
 a.equal(decide(menu('Demo','¿Quién está viendo?'),profile).key,'CENTER')
 a.equal(decide(menu('Otro','Demo','¿Quién está viendo?'),profile).key,'RIGHT')
 a.equal(decide(menu('Demo','Demo','¿Quién está viendo?'),profile).key,undefined)
 a.equal(decide(menu('Demo','Series'),profile).key,undefined)
 a.equal(decide(menu('Continuar viendo para Demo'),profile).state,'active')
 a.equal(decide(menu('Cambiar de perfil','Inicio'),profile).state,'switch')
})
test('no activation on risky, wrong, or ambiguous pages',()=>{
 for(const s of ['PIN','Compra','Suscríbete','Login','Rentar','Iniciar sesión','Gratis por 30 días','Buy now','Escanea el código','prueba gratis','Ver tráiler','MXN 79'])a.ok(!decide(menu('Ver ahora','Coco',s),play).key,s)
 for(const n of ['Coco 2','Coco (tráiler)','Otro'])a.ok(!decide(menu('Reproducir',n),play).key)
 a.equal(decide(menu('Reproducir','Coco'),play).key,'CENTER')
 a.equal(decide(menu('Coco','Reproducir'),play).key,'RIGHT')
})
test('transition waits and confirms twice, unsafe changes interrupt',async()=>{
 const d=menu('Play','Coco')
 for(const end of [d,menu('Rent','Coco')]){
  const pages=[{state:'no-labels'},d,end],sent=[]
  const r=await drive(play,async()=>pages.shift()||end,async x=>sent.push(x),async()=>{})
  a.equal(sent.length,end===d?1:0);a.equal(!!r.activated,end===d)
 }
})
test('profile selection requires postcondition',async()=>{
 for(const result of [menu('Continuar viendo para Demo'),menu('PIN')]){
  const d=menu('Demo','Who is watching?'),seq=[d,d,result],sent=[]
  const r=await drive(profile,async()=>seq.shift()||result,async x=>sent.push(x),async()=>{})
  a.equal(sent.length,1);a.equal(!!r.selected,result.labels[0].label.includes('Demo'))
 }
})
test('OCR bounds restricted, input discarded on private pages',()=>{
 const raw=[['Demo',100,150,100,35],['Who is watching?',110,70,380,50]]
 const o=screenData(raw,1280,720)
 a.deepEqual(decide(o,profile).point,[150,167])
 a.equal(screenData([...raw,['PIN',2,2,44,30]],1280,720).state,'private-screen')
 a.ok(!decide(screenData([['Demo',-40,150,100,35],raw[1]],1280,720),profile).point)
})
test('relative brightness reads motion and refuses invalid requests',async()=>{
 const {slider}=require('./panel.cjs')
 const bar=end=>(x,y)=>x<end?160:102
 a.equal(slider(bar(273))-slider(bar(270)),3)
 a.equal(slider(()=>30),null)
 const {execute}=require('./remote.cjs')
 for(const n of [-6,6,'3',1.2])await a.rejects(execute('brightness',{steps:n},async()=>a.fail('invalid request reached TV'),{allowScreen:true}),/steps/)
})
const {act}=require('./reader.cjs')
const win='com.netflix.ninja'
const status=async()=>({focus:'mCurrentFocus=Window{x u0 '+win+'/Main}',sessions:[]})
const wait=async()=>{}
const options={allowScreen:true,wait}
const png=Buffer.from('89504e470d0a1a0a0000000d4948445200000500000002d00802000000000000000000000049454e44ae426082','hex')
test('local OCR on a readable picker with no Android labels verifies the new profile row',async()=>{
 const clicks=[]
 const adb=async(...args)=>{
  if(args.includes('uiautomator'))return '<hierarchy></hierarchy>'
  if(args.includes('screencap'))return png
  if(args.includes('input'))clicks.push(args)
 }
 const ocr=async()=>clicks.length?[['Continuar viendo para Demo',20,30,450,50]]:[['¿Quién está viendo?',50,30,400,50],['Demo',110,340,140,40]]
 const r=await act(profile,win,adb,{...options,ocr},status)
 a.equal(r.selected,true);a.equal(r.source,'local-ocr');a.deepEqual(clicks,[['shell','input','tap','180','360']])
})
test('Prime and Disney wait for the right app and check play before a single press',async()=>{
 for(const pkg of ['com.amazon.amazonvideo.livingroom','com.disney.disneyplus']){
  let checks=0,buttons=0
  const adb=async(...args)=>{
   if(args.includes('input')){buttons++;a.equal(args.at(-1),'KEYCODE_DPAD_CENTER')}
   if(args.includes('uiautomator')){
    checks++
    return '<hierarchy><node package="'+pkg+'" text="Coco" /><node package="'+pkg+'" focused="true" text="Reproducir" /></hierarchy>'
   }
  }
  const st=async()=>({focus:'window u0 '+pkg+'/Main',sessions:[]})
  const r=await act(play,pkg,adb,options,st)
  a.ok(r.activated);a.equal(checks,2);a.equal(buttons,1)
 }
})
test('black frame, OCR missing, changing window or media starting cannot cause selection',async()=>{
 for(const mode of ['black','missing','change','media','private']){
  let checks=0,press=0
  const st=async()=>{checks++;return {focus:'u0 '+(mode==='change'&&checks>1?'other':win)+'/Main',sessions:mode==='media'?[{app:win,state:'playing'}]:[]}}
  const adb=async(...args)=>{if(args.includes('input'))press++;if(args.includes('screencap'))return png;return '<hierarchy></hierarchy>'}
  const ocr=async()=>{if(mode==='missing')throw Error('engine unavailable');return mode==='private'?[['Iniciar sesión',40,80,400,50]]:[]}
  const r=await act(profile,win,adb,{...options,ocr},st)
  a.ok(!r.selected);a.equal(press,0)
 }
})
test('switch screen, named profile, and home verification are separate checks',async()=>{
 const home=menu('Switch profiles','Home'),pick=menu('Demo','Who is watching?')
 const frames=[home,home,pick,pick,menu('Home','Movies')]
 const sent=[]
 const out=await drive(profile,async()=>frames.shift(),async d=>sent.push(d.state),wait)
 a.equal(out.selected,true);a.deepEqual(sent,['switch','profile'])
})
test('profile management footer is not selected',()=>{
 a.equal(decide(menu('Demo','Who is watching?','Manage profiles'),profile).key,'CENTER')
 a.ok(!decide(menu('Manage profiles','Who is watching?'),{kind:'profile',value:'Manage profiles'}).key)
})
