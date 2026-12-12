import {getStatus} from './edu-shared.mjs';
import {escapeHtml as e,formatDate,downloadXlsx,showToast} from './edu-client.mjs';

const keys=['approved','pending','needs_revision','not_submitted'];
const states=['이수 완료','검토 대기','보완 요청','미제출'];
const tones=['#3477fa','#a570ff','#ff9955','#96a8cc'];
const colors=['#3169f1','#8552e7','#08a183','#f28a26','#dc559d'];
const count=(a,s)=>a.filter(r=>r.s===s).length;
const pct=a=>a.length?Math.round(1000*count(a,0)/a.length)/10:0;
const teamOf=m=>m.team?.trim()||'팀 미등록';

export function createOverview(host,actions){
 const root=host.attachShadow({mode:'open'});
 const $=s=>root.querySelector(s);
 root.innerHTML=`<link rel="stylesheet" href="./edu-overview.css">
<div class="tools"><select aria-label="팀 선택" id="team"></select><button class="primary" id="download" aria-label="현황 다운로드"></button></div>
<section id="hero"><div class="summary"><div class="flex" id="label"></div><div id="rate"></div><div class="track" id="segments"></div><div class="stats"></div></div><div id="plot" role="group"><div class="shadow"></div><output></output><canvas></canvas><button id="pause"></button></div><div id="teams"><h2>팀별 이수율</h2><div id="bars"></div></div></section>
<div class="grid"><article><div class="head"><h2>교육별 이수 현황</h2><button class="link" data-goto="status">전체 현황 ›</button></div><div id="courses"></div></article>
<article><div class="head"><h2>수료증 검토 대기 <em></em></h2><button class="link" data-goto="review">전체 검토 ›</button></div><div id="pending"></div></article></div>
<dialog><div class="head"><h2></h2><button data-close aria-label="닫기">✕</button></div><div id="detail"></div></dialog>`;
 let records=[],data=[],members=[],courses=[],queue=[],teams=[];
 const paths={
grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
book:'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
users:'M15 21v-2a6 5 0 0 0-12 0v2 M9 3a4 4 0 1 0 .01 8A4 4 0 0 0 9 3 M16 4q6 3 0 6 M18 14q4 1 4 7',
cert:'M6 3h12v10H6z M12 10a4 4 0 1 0 .01 8A4 4 0 0 0 12 10 M9 17v5l3-2 3 2v-5',
down:'M12 3v12m-5-5 5 5 5-5 M4 15v6h16v-6',right:'M9 6l6 6-6 6',
shield:'M12 2 3 6q0 13 9 16 9-3 9-16z M8 12l3 3 5-6',
lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
heart:'M12 21 3 12C-2 4 7 0 12 7 17 0 26 4 21 12z',
case:'M3 7h18v13H3z M8 7V4h8v3 M3 12q9 4 18 0M12 12v4',
chart:'M3 19V9m6 10V4m6 15v-6m6 6V7',
pause:'M8 5v14M16 5v14',play:'M6 4l13 8-13 8z'}
const icon=k=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'

 const team=$('#team');
 const detail=$('dialog');
 function details(title,rows){
   $('dialog h2').textContent=title;
   $('#detail').innerHTML=rows.map(r=>`<button class="row" data-item="${data.indexOf(r)}"><div class="grow"><strong>${e(r.member.name)} · ${e(r.team)}</strong><small>${e(r.course.name)}</small></div><span class="review">${states[r.s]}</span></button>`).join('')||'<p class="empty">해당 내역이 없습니다.</p>';
   detail.showModal();
   detail.scrollTop=0;
 }
 function showStatus(index){details(states[index],data.filter(r=>r.s===index))}
 function render(){
   data=records.filter(r=>!team.value||r.team===team.value);
   $('#rate').innerHTML=(data.length?pct(data):'–')+'<small>%</small>';
   $('#segments').innerHTML=tones.map((t,i)=>count(data,i)?`<i style="background:${t};flex:${count(data,i)}"></i>`:'').join('');
   $('.stats').innerHTML=states.map((s,i)=>`<button data-state="${i}"><label><i style="background:${tones[i]}"></i>${s}</label><b>${count(data,i)}</b><span>건</span></button>`).join('');
   $('#courses').innerHTML=courses.map((c,j)=>{
     const a=data.filter(r=>r.course===c),k=j%5;
     const due=c.submissionDeadline||c.deadline;
     return `<button class="row" data-course="${j}"><span class="tile" style="color:${colors[k]};background:${colors[k]}15">${icon(['shield','lock','users','case','book'][k])}</span><div class="grow"><strong>${e(c.name)}</strong><small>${due?e(formatDate(due))+(c.submissionDeadline?' 제출 마감':' 수강 마감'):'기한 없음'}</small></div><div class="meter"><div class="head" style="margin:0"><span>${count(a,0)} / ${a.length}명</span><b>${a.length?pct(a)+'%':'대상 없음'}</b></div><div class="track"><i style="width:${pct(a)}%"></i></div></div>${icon('right')}</button>`
   }).join('')||'<p class="empty">이 기간에 공개된 교육이 없습니다.</p>';
   const pending=queue.filter(r=>!team.value||r.member&&teamOf(r.member)===team.value);
   $('em').textContent=pending.length;
   $('#pending').innerHTML=pending.map(r=>`<button class="row" data-review="${e(r.id)}"><span class="avatar">${e(r.member?.name?.slice(0,1)||'?')}</span><div class="grow"><strong>${e(r.member?.name||'이름 미상')} <small style="display:inline">${e(r.member?.team||'')}</small></strong><small>${e(r.course?.name||'')}</small></div><span class="review">검토</span></button>`).join('')||'<p class="empty">검토할 수료증이 없습니다.</p>';
   $('#download').disabled=!data.length;
   updateChart();
 }
 function update(source,activeCourses,submissions){
   courses=activeCourses;
   members=source.members.filter(m=>m.active);
   queue=submissions.map(s=>({...s,member:source.members.find(m=>m.id===s.memberId),course:source.courses.find(c=>c.id===s.courseId)})).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt));
   records=members.flatMap(member=>courses.map(course=>({course,member,team:teamOf(member),s:keys.indexOf(getStatus(course,member,source.submissions,source.overrides))})).filter(r=>r.s>=0));
   teams=[...new Set(members.map(teamOf))];
   const previous=team.value;
   team.innerHTML='<option value="">전체 부서</option>'+teams.map(t=>`<option>${e(t)}</option>`).join('');
   if(teams.includes(previous))team.value=previous;
   if(detail.open)detail.close();
   render();
 }
 team.onchange=render;
 root.addEventListener('click',event=>{
   const b=event.target.closest('button');if(!b)return;
   const d=b.dataset;
   if(d.close!==undefined)detail.close();
   if(d.item!==undefined){const r=data[d.item];detail.close();actions.record(r.member.id,r.course.id)}
   if(d.state!==undefined)showStatus(+d.state);
   if(d.review)actions.review(d.review);
   if(d.course!==undefined)details(courses[d.course].name,data.filter(r=>r.course===courses[d.course]));
   if(d.team)choose(+d.team);
   if(d.goto)actions.go(d.goto);
 });
 $('#download').innerHTML=icon('down')+'현황 다운로드';
 $('#download').onclick=async()=>{
   try{await downloadXlsx([['팀','이름','교육','상태'],...data.map(r=>[r.team,r.member.name,r.course.name,states[r.s]])],'교육이수현황.xlsx')}
   catch(error){showToast(error.message,'error')}
 };
 const plot=$('#plot'),canvas=$('canvas'),ctx=canvas.getContext('2d'),tau=Math.PI*2
let angle=.03,paused=matchMedia('(prefers-reduced-motion: reduce)').matches,drag,last=0,visible=true,engine=null,parts=[]
function updateChart(){
 let start=-1.38
 parts=tones.flatMap((color,i)=>{
 const span=tau*count(data,i)/Math.max(1,data.length),from=start;start+=span
 const gap=span===tau?0:Math.min(.034,span*.2)
 return span?[{color,from:from+gap/2,to:start-gap/2,i}]:[]
 })
 $('#label').innerHTML=icon('chart')+e($('#team').value||'전체')+' 교육 이수율'
 $('#bars').innerHTML=Array.from($('#team').options).slice(1).map(({value},i)=>{
 const n=pct(records.filter(r=>r.team===value))
 return `<button aria-pressed="${$('#team').value===value}" data-team="${i+1}"><b>${records.some(r=>r.team===value)?n+"%":"–"}</b><i style="height:${n*1.14}px"></i>${e(value)}</button>`
 }).join('')
 plot.setAttribute('aria-label','교육 이수율 '+pct(data)+'%, 드래그로 회전')
 if(engine)engine.build();canvas.style.visibility=data.length?'visible':'hidden'
 draw()
}
function choose(i){const team=$('#team');team.selectedIndex=team.selectedIndex===i?0:i;render()}
function sync(){let btn=$('#pause');btn.innerHTML=icon(paused?'play':'pause');btn.title=paused?'애니메이션 재생':'애니메이션 정지';btn.setAttribute('aria-label',btn.title)}
sync();$('#pause').onclick=()=>{paused=!paused;sync();start()}
plot.onpointerdown=e=>{if(e.target.closest('button'))return;drag=e.clientX;plot.setPointerCapture(e.pointerId)}
plot.onpointermove=e=>{if(drag!=null){angle+=(e.clientX-drag)*.014;drag=e.clientX;draw()}}
plot.onlostpointercapture=()=>drag=null
new IntersectionObserver(([e])=>{visible=e.isIntersecting;if(visible)start()}).observe(plot)
function draw(){
 const w=plot.clientWidth,h=plot.clientHeight,d=Math.min(devicePixelRatio,2)
 if(!w||!h)return
 const scale=Math.min(h/290,w/348),tilt=.82+Math.sin(angle)*.09,turn=-.22+.06*Math.sin(angle*.7)
 if(engine){engine.draw(w,h,scale,tilt,turn);return}
 if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
 ctx.setTransform(d,0,0,d,w*d/2,h*d/2)
 ctx.scale(scale,scale);ctx.rotate(turn);ctx.scale(1,Math.cos(tilt))
 function path(part,z){
 const {from,to}=part
 const y=z*Math.tan(tilt)
 ctx.beginPath();ctx.arc(0,y,149,from+angle,to+angle);ctx.arc(0,y,79,to+angle,from+angle,true);ctx.closePath()
 }
 const paint=parts.map(p=>{
 const side=ctx.createLinearGradient(-149,0,149,0),top=ctx.createLinearGradient(-90,-130,92,130)
 const blue=p.i===0
 ;[.0,.08,.22,.38,.61,.87,1].forEach((t,i)=>side.addColorStop(t,blue?['#416fff','#79d8ff','#284de0','#526fff','#3930be','#7664ef','#a7baff'][i]:p.color))
 top.addColorStop(0,blue?'#88ffee':p.color);top.addColorStop(.43,p.color);top.addColorStop(1,blue?'#187edb':p.color)
 return {side,top}
 })
 for(let z=24;z>=-24;z-=1)parts.forEach((p,i)=>{
 path(p,z);ctx.fillStyle=paint[i].side;ctx.fill()
 if(p.i){ctx.fillStyle='#1a19580b';ctx.fill()}
 })
 parts.forEach((p,i)=>{
 path(p,-24);ctx.fillStyle=paint[i].top;ctx.fill()
 const gloss=ctx.createLinearGradient(-145,-50,145,32)
 ;[[0,.4],[.12,0],[.29,.24],[.4,0],[.69,0],[.86,.37],[1,.06]].forEach(([x,a])=>gloss.addColorStop(x,'rgba(255,255,255,'+a+')'))
 ctx.fillStyle=gloss;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#ffffffbb';ctx.stroke()
 ctx.save();ctx.clip();ctx.lineWidth=8;ctx.strokeStyle='#ffffff31';ctx.stroke();ctx.restore()
 })
}
// Three.js uses the same angular spans and camera projection as the offline renderer.
function enableWebGL(T){
 const surface=document.createElement('canvas')
 const renderer=new T.WebGLRenderer({canvas:surface,alpha:true,antialias:true})
 renderer.setPixelRatio(Math.min(devicePixelRatio,2))
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,1,2000)
 camera.position.z=800
 const pivot=new T.Group(),ring=new T.Group()
 scene.add(pivot);pivot.add(ring)
 scene.add(new T.HemisphereLight(0xeaffff,0x85aaff,1.65))
 function light(x,y,z,intensity){const l=new T.DirectionalLight(0xffffff,intensity);l.position.set(x,y,z);scene.add(l)}
 light(-2,3,4,1.35);light(3,4,2,1.1);light(0,1,-3,2.1)
 function build(){
 while(ring.children.length){const m=ring.children[0];ring.remove(m);m.geometry.dispose();m.material.dispose()}
 for(const p of parts){
 const shape=new T.Shape()
 shape.absarc(0,0,147,-p.to,-p.from,false)
 shape.absarc(0,0,81,-p.from,-p.to,true);shape.closePath()
 const geo=new T.ExtrudeGeometry(shape,{depth:44,bevelEnabled:true,bevelSize:Math.min(1.5,(p.to-p.from)*4),bevelThickness:2,bevelSegments:5,curveSegments:Math.max(10,Math.ceil(90*(p.to-p.from)/tau))})
 geo.translate(0,0,-22)
 const pos=geo.attributes.position,colors=[]
 for(let i=0;i<pos.count;i++){
 const t=Math.max(0,Math.min(1,.5+(pos.getX(i)-pos.getY(i))/406))
 const c=new T.Color(p.color)
 if(!p.i)c.lerp(new T.Color(t<.5?'#65dbff':'#854dff'),Math.abs(t-.5)*2)
 if(pos.getZ(i)<21)c.multiplyScalar(.48);else if(pos.getZ(i)<23.99)c.lerp(new T.Color(0xd0ffff),.45)
 colors.push(c.r,c.g,c.b)
 }
 geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 const mat=new T.MeshPhysicalMaterial({vertexColors:true,roughness:.27,metalness:.08,clearcoat:1,clearcoatRoughness:.17})
 const mesh=new T.Mesh(geo,mat);mesh.userData.state=p.i;ring.add(mesh)
 }}
 function display(w,h,s,tilt,turn){
 if(surface.width!==Math.floor(w*renderer.getPixelRatio())||surface.height!==Math.floor(h*renderer.getPixelRatio()))renderer.setSize(w,h,false)
 camera.right=w/(2*s);camera.left=-camera.right;camera.top=h/(2*s);camera.bottom=-camera.top;camera.updateProjectionMatrix()
 pivot.rotation.set(-tilt,0,-turn,'ZXY');ring.rotation.z=-angle
 renderer.render(scene,camera)
 }
 const ray=new T.Raycaster()
 const point=new T.Vector2()
 const tip=plot.querySelector('output')
 function pick(e){
 const rect=surface.getBoundingClientRect()
 point.set(2*(e.clientX-rect.left)/rect.width-1,1-2*(e.clientY-rect.top)/rect.height)
 ray.setFromCamera(point,camera)
 return ray.intersectObjects(ring.children,false)[0]?.object
 }
 function highlight(mesh){
 for(const child of ring.children)child.material.emissive.setHex(child===mesh?0x123039:0)
 const i=mesh?.userData.state
 tip.textContent=mesh?states[i]+' · '+count(data,i)+'건':''
 plot.style.cursor=mesh?'pointer':'grab'
 if(paused)draw()
 }
 let downX,downY
 plot.addEventListener('pointerdown',e=>{downX=e.clientX;downY=e.clientY;highlight(null)})
 plot.addEventListener('pointermove',e=>{if(engine&&drag==null&&e.pointerType==='mouse')highlight(pick(e))})
 plot.addEventListener('pointerleave',()=>highlight(null))
 plot.addEventListener('pointerup',e=>{
 if(!engine||e.target.closest('button')||Math.hypot(e.clientX-downX,e.clientY-downY)>5)return
 const mesh=pick(e)
 if(mesh){highlight(null);showStatus(mesh.userData.state)}
 })
 build();plot.prepend(surface)
 engine={build,draw:display};draw();canvas.hidden=true
 surface.addEventListener('webglcontextlost',()=>{engine=null;surface.remove();canvas.hidden=false;draw()})
}
new ResizeObserver(draw).observe(plot)
let raf=0
function start(){if(!raf&&visible&&!paused)raf=requestAnimationFrame(frame)}
function frame(t){raf=0;if(!visible||paused)return;if(drag==null&&t-last>=40){angle+=.004;last=t;draw()}start()}
if(window.WebGL2RenderingContext)import('./vendor/edu-three.mjs').then(T=>enableWebGL(T)).catch(()=>{engine=null;canvas.hidden=false;draw()})

 return update;
}
