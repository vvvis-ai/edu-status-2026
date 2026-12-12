import {escapeHtml as safe} from './edu-client.mjs'
const palette=['#2968f1','#8053ed','#009d8d','#ef792d']

export function directory(members,config){
 const active=members.filter(m=>m.active!==false)
 const lead=active.find(m=>m.id===config?.leaderId)
 const seen=new Set(lead?[lead.id]:[])
 const groups=Array.from({length:4},(_,i)=>{
  const t=config?.teams?.[i],assigned=new Set(t?.memberIds||[])
  const list=active.filter(m=>assigned.has(m.id)&&!seen.has(m.id))
  list.forEach(m=>seen.add(m.id))
  return {name:t?.name||`${i+1}팀`,list}
 })
 return {lead,groups,waiting:active.filter(m=>!seen.has(m.id)),total:active.length}
}

export function createTree({$,ic,reduce,selectMember}){
 let orgData,tree,loading
 function open(members,chart){
  orgData=directory(members,chart)
  $('org').hidden=false
  $('orgSearch').value=''
  folded.clear()
  refreshTree()
  if(!loading&&window.WebGL2RenderingContext){
   loading=import('./vendor/edu-three.mjs').then(T=>{
    tree=makeTree(T)
    tree.layout()
   }).catch(()=>{$('orgPause').hidden=true;$('orgGraph').classList.remove('three')})
  }
 }
 function hide(){
  $('org').hidden=true
  tree?.pauseView()
 }
 $('org').addEventListener('click',event=>{
  const button=event.target.closest('[data-select-member]')
  if(button)selectMember(button.dataset.selectMember,button)
 })
const folded=new Set()
function memberButton(m){
 return `<button class="leaf" data-select-member="${safe(m.id)}"><span class="initial">${safe(m.name[0])}</span><strong>${safe(m.name)}</strong><small>${safe(m.position||'부서원')}</small>${ic('right')}</button>`
}
function refreshTree(){
 const {lead,groups,waiting,total}=orgData
 const key=$('orgSearch').value.toLocaleLowerCase('ko').replace(/\s/g,'')
 const matches=(m,group)=>[m.name,m.position,m.team,group].some(s=>String(s||'').toLocaleLowerCase('ko').replace(/\s/g,'').includes(key))
 const leaderFound=lead&&matches(lead,'과장')
 let count=leaderFound?1:0
 const leader=lead?`<button class="boss ${leaderFound?'':'faded'}" data-select-member="${safe(lead.id)}"><span class="face"></span><span class="bossText"><small>과장</small><strong>${safe(lead.name)}</strong></span>${ic('right')}</button>`:'<div class="boss"><span class="face"></span>과장 미지정</div>'
 const columns=groups.map(({name,list},i)=>{
  const rows=list.filter(m=>matches(m,name))
  count+=rows.length
  const hide=!key&&folded.has(i)
  return `<section class="branch ${key&&!rows.length?'dim':''}" aria-label="${safe(name)}" data-index="${i}" style="--accent:${palette[i]}">
  <button class="groupTitle" aria-expanded="${!hide}" aria-controls="members-${i}" data-group="${i}" ${key?'disabled':''}><span class="face"></span><strong>${safe(name)}</strong><span class="headCount">${rows.length}명</span>${ic('down')}</button>
  <div class="leaves" id="members-${i}" ${hide?'hidden':''}>${rows.map(memberButton).join('')||'<p>'+(key?'검색 결과 없음':'배치된 부서원 없음')+'</p>'}</div></section>`
 }).join('')
 const other=waiting.filter(m=>matches(m,'팀 배치 대기'))
 count+=other.length
 $('orgBody').innerHTML=leader+'<div class="groups">'+columns+'</div>'
 $('orgCount').textContent=key?count+'명 검색 / 전체 '+total+'명':total+'명'
 $('orgExtra').innerHTML=(other.length?'<section class="unplaced"><h3>팀 배치 대기 · '+other.length+'명</h3>'+other.map(memberButton).join('')+'</section>':'')+(!count?'<p class="empty-state">'+(key?'일치하는 부서원이 없습니다.':'등록된 부서원이 없습니다.')+'</p>':'')
 tree?.layout()
}
$('orgSearch').addEventListener('input',refreshTree)
$('orgBody').addEventListener('click',e=>{
 const b=e.target.closest('[data-group]');if(!b)return
 const i=Number(b.dataset.group)
 if(folded.has(i))folded.delete(i);else folded.add(i)
 b.setAttribute('aria-expanded',String(!folded.has(i)))
 $('members-'+i).hidden=folded.has(i)
 tree?.layout()
})
function makeTree(T){
 const host=$('branches'),graph=$('orgGraph'),button=$('orgPause')
 let renderer,paused=reduce,frame=0,layoutId=0,elapsed=0,last=0,focus=-1,visible=true
 const scene=new T.Scene(),cam=new T.OrthographicCamera(0,1,1,0,.1,1000)
 cam.position.z=480
 const layer=new T.Group();scene.add(layer)
 scene.add(new T.HemisphereLight(0xfffffe,0xbbceff,1.8))
 for(const [x,y,z,n] of [[-4,6,4,2.25],[2,3,-4,2.6],[3,-1,4,.6]]){
  const lamp=new T.DirectionalLight(0xffffff,n);lamp.position.set(x,y,z);scene.add(lamp)
 }
 const icons=[],runs=[]
 try{
  renderer=new T.WebGLRenderer({alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));host.append(renderer.domElement)
  graph.classList.add('three');button.hidden=false
 }catch{button.hidden=true}
 const surface=(c,metal=.14)=>new T.MeshPhysicalMaterial({color:c,metalness:metal,roughness:.23,clearcoat:.95,clearcoatRoughness:.24})
 function mesh(g,geo,mat,x,y,z){
  const o=new T.Mesh(geo,mat);o.position.set(x,-y,z);g.add(o);return o
 }
 function ball(g,x,y,z,r,mat){
  return mesh(g,new T.SphereGeometry(r,28,18),mat,x,y,z)
 }
 function bust(parent,x,y,z,s,c){
  const g=new T.Group();g.position.set(x,-y,z);g.scale.setScalar(s);parent.add(g)
  const mat=surface(c)
  ball(g,0,-10,0,8.4,mat)
  const body=new T.LatheGeometry([new T.Vector2(0,-10),new T.Vector2(10,-10),new T.Vector2(12,-9.5),new T.Vector2(13,-8),new T.Vector2(13,-6),new T.Vector2(12,-2),new T.Vector2(10,1),new T.Vector2(7,3),new T.Vector2(4,4),new T.Vector2(0,4.5)],36)
  mesh(g,body,mat,0,6,0).rotation.x=.22
 }
 function teamIcon(x,y,s,i){
  const g=new T.Group();g.position.set(x,-y,12);layer.add(g)
  const tint=new T.Color(palette[i]).lerp(new T.Color(0xffffff),.33)
  bust(g,-12,-2,-8,.69,tint);bust(g,12,-2,-8,.69,tint)
  bust(g,0,4,3,1,palette[i])
  g.scale.setScalar(s);icons.push({g,i,s})
 }
 function wire(coords,color,i,width=2.5){
  const pts=coords.map(([x,y])=>new T.Vector3(x,-y,0))
  const path=new T.CurvePath();let start=pts[0]
  for(let j=1;j<pts.length-1;j++){
   const p=pts[j],prev=pts[j-1],next=pts[j+1],r=Math.min(17,p.distanceTo(prev)*.48,p.distanceTo(next)*.48)
   const a=p.clone().lerp(prev,r/p.distanceTo(prev)),b=p.clone().lerp(next,r/p.distanceTo(next))
   path.add(new T.LineCurve3(start,a));path.add(new T.QuadraticBezierCurve3(a,p,b));start=b
  }
  path.add(new T.LineCurve3(start,pts.at(-1)))
  const mat=surface(color,.09)
  const pipe=mesh(layer,new T.TubeGeometry(path,Math.max(40,Math.ceil(path.getLength()/3)),width,10,false),mat,0,0,0)
  const bead=ball(layer,0,0,0,width*1.4,new T.MeshBasicMaterial({color:0xffffff}))
  const tip=pts.at(-1)
  ball(layer,tip.x,-tip.y,0,width*2.55,mat)
  ball(layer,tip.x,-tip.y,3,width*1.52,surface(0xffffff))
  runs.push({path,bead,i,pipe})
 }
 function position(){
  layoutId=0
  if(!renderer||$('org').hidden||!graph.clientWidth)return
  layer.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});layer.clear();icons.length=runs.length=0
  const rect=graph.getBoundingClientRect(),w=rect.width
  const box=el=>{const b=el.getBoundingClientRect();return {x:b.left-rect.left+b.width/2,y:b.top-rect.top+b.height/2,top:b.top-rect.top,bottom:b.bottom-rect.top,w:b.width}}
  const leader=box(graph.querySelector('.boss')),leaderFace=box(graph.querySelector('.boss .face'))
  const blocks=[...graph.querySelectorAll('.branch')],dest=blocks.map(b=>box(b.querySelector('.groupTitle')))
  const h=Math.ceil(dest.at(-1).bottom+5)
  renderer.setPixelRatio(Math.min(2,devicePixelRatio,4096/h,4096/w));renderer.setSize(Math.round(w),h)
  cam.left=0;cam.right=w;cam.top=0;cam.bottom=-h;cam.updateProjectionMatrix()
  const chief=new T.Group();chief.position.set(leaderFace.x,-leaderFace.y,12);layer.add(chief)
  bust(chief,0,2,0,leaderFace.w/34,0xf5faff)
  icons.push({g:chief,i:4,s:1})
  const x=leader.x,y=leader.bottom
  const joint=(dest[0].top+y)/2
  const split=dest[2].top>dest[0].top+10
  const stroke=w<600?1.7:2.35
  wire([[x,y-2],[x,joint]],'#5a82fa',4,stroke)
  if(split)wire([[x,joint],[x,dest[2].top-19]],'#839ef7',5,stroke*.75)
  blocks.forEach((block,i)=>{
   const a=dest[i],f=box(block.querySelector('.face'))
   teamIcon(f.x,f.y,f.w/46,i)
   const j=split&&i>=2?dest[2].top-19:joint
   const start=(!split&&(i===0||i===3))?j-5:j
   const offset=(!split&&(i===1||i===2))?j+6:start
   wire([[x,offset],[a.x,offset],[a.x,a.top]],palette[i],i,stroke)
  })
  ball(layer,x,joint,2,split?6:9,surface('#5178f8'))
  ball(layer,x,joint,9,split?2.4:3.4,surface('#ffffff'))
  draw();schedule()
 }
 function draw(){
  for(const {g,i,s} of icons){
   g.rotation.y=.22*Math.sin(elapsed*1.4+i*1.3)
   g.scale.setScalar(s*(focus===i?1.13:1))
  }
  for(const {path,i,bead,pipe} of runs){
   bead.position.copy(path.getPointAt((elapsed*(focus===i?.53:.27)+i*.21)%1));bead.position.z+=2
   bead.visible=i!==4&&i!==5
   pipe.material.emissive.setHex(focus===i?0x233459:0)
  }
  renderer.render(scene,cam)
 }
 function tick(now){
  frame=0;if(!visible||document.hidden||paused||$('org').hidden)return
  if(now-last>40){elapsed+=Math.min(now-last,65)/1000;last=now;draw()}
  schedule()
 }
 function schedule(){if(!frame&&renderer&&visible&&!paused&&!$('org').hidden)frame=requestAnimationFrame(tick)}
 function layout(){if(!layoutId)layoutId=requestAnimationFrame(position)}
 function sync(){
  button.innerHTML=ic(paused?'play':'pause')+'<span>'+(paused?'재생':'일시정지')+'</span>'
  button.title=paused?'조직도 애니메이션 재생':'조직도 애니메이션 정지'
  button.setAttribute('aria-label',button.title)
 }
 button.onclick=()=>{paused=!paused;sync();schedule()}
 function emphasize(e){
  const el=e.target.closest('.branch,.boss')
  const i=el?Number(el.dataset.index??4):-1
  if(i===focus)return;focus=i
  if(renderer)draw()
 }
 for(const type of ['pointerover','focusin'])graph.addEventListener(type,emphasize)
 graph.addEventListener('pointerleave',()=>{focus=-1;if(renderer)draw()})
 new ResizeObserver(layout).observe(graph)
 new IntersectionObserver(([e])=>{visible=e.isIntersecting;schedule()}).observe(graph)
 document.addEventListener('visibilitychange',schedule)
 sync()
 return {layout,pauseView(){cancelAnimationFrame(frame);frame=0;focus=-1}}
}

 return {open,hide}
}
