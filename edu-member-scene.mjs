export function illustration(T,{$,ic,colors,labels,status,reduce}){
 const box=$('model'),tip=$('tip'),pause=$('pause')
 let renderer,paused=reduce,mode='',values=[],angle=.23,drag=null,raf=0,last=0,t=0,hover=null
 const scene=new T.Scene(),cam=new T.OrthographicCamera(-200,200,150,-150,1,2000)
 cam.position.set(0,0,750)
 const rig=new T.Group(),ring=new T.Group(),study=new T.Group(),cap=new T.Group(),books=new T.Group()
 scene.add(rig);rig.add(ring,study);study.add(cap,books)
 rig.rotation.x=.56;rig.rotation.z=.08
 scene.add(new T.HemisphereLight(0xfffaff,0xa2b9ff,1.6))
 for(const [x,y,z,n] of [[-4,6,4,2.15],[3,2,-4,2.6],[3,-1,3,.65]]){
 const light=new T.DirectionalLight(0xfffcff,n);light.position.set(x,y,z);scene.add(light)}
 function add(g,geo,color,x=0,y=0,z=0){
 const mat=new T.MeshPhysicalMaterial({color,metalness:.13,roughness:.3,clearcoat:.75,clearcoatRoughness:.23})
 const m=new T.Mesh(geo,mat);g.add(m);m.position.set(x,y,z);return m
 }
 function plate(g,w,h,d,r,c,y){
 const path=new T.Shape(),a=w/2-r,b=d/2-r
 path.moveTo(-a,-d/2);path.lineTo(a,-d/2);path.quadraticCurveTo(w/2,-d/2,w/2,-b);path.lineTo(w/2,b);path.quadraticCurveTo(w/2,d/2,a,d/2);path.lineTo(-a,d/2);path.quadraticCurveTo(-w/2,d/2,-w/2,b);path.lineTo(-w/2,-b);path.quadraticCurveTo(-w/2,-d/2,-a,-d/2)
 const bevel=Math.min(h/3,2),depth=h-2*bevel
 const geo=new T.ExtrudeGeometry(path,{depth,bevelSegments:4,bevelSize:bevel,bevelThickness:bevel});geo.translate(0,0,-depth/2)
 const m=add(g,geo,c,0,y);m.rotation.x=-Math.PI/2;return m
 }
 for(let i=0;i<2;i++){
 const book=new T.Group();books.add(book);book.position.y=-71+i*33;book.rotation.y=i?.21:-.23
 const c=i?0x4483ff:0x8153ee
 plate(book,199,5,138,8,c,0);plate(book,192,24,132,7,0xf9faff,14);plate(book,199,5,138,8,c,28)
 plate(book,8,28,138,3,c,14).position.x=-96
 plate(book,18,3,42,2,i?0xffac20:0x5adfef,24).position.set(46,24,62)
 }
 add(cap,new T.CylinderGeometry(55,51,39,64),0x163eb5,0,-11)
 add(cap,new T.CylinderGeometry(52,53,4,64),0x387bf8,0,-30)
 const top=plate(cap,137,10,137,5,0x274ddd,12);top.rotation.z=.78
 const top2=plate(cap,133,3,133,4,0x467bff,17);top2.rotation.z=.78
 const gold=0xffae18
 add(cap,new T.CylinderGeometry(8,9,5,40),gold,0,21)
 const cord=new T.CatmullRomCurve3([new T.Vector3(0,22,0),new T.Vector3(48,22,14),new T.Vector3(75,18,22),new T.Vector3(77,-18,24)])
 add(cap,new T.TubeGeometry(cord,32,2.1,12),gold)
 add(cap,new T.SphereGeometry(5,24,18),gold,77,-19,24)
 add(cap,new T.CylinderGeometry(3,8,22,20),gold,77,-32,24)
 cap.rotation.y=-.16
 const stars=[]
 for(const [x,y,r] of [[-142,65,13],[122,98,10],[159,14,6],[-158,-42,5],[112,-89,7]]){
 const s=new T.Shape()
 for(let j=0;j<8;j++){const v=r*(j%2?.32:1),a=j*Math.PI/4;s[j?'lineTo':'moveTo'](Math.cos(a)*v,Math.sin(a)*v*1.22)}
 s.closePath();stars.push(add(scene,new T.ExtrudeGeometry(s,{depth:3,bevelSize:1,bevelThickness:1,bevelSegments:3}),r>=10?0xffb327:0xf0ffff,x,y,30))
 }
 try{renderer=new T.WebGLRenderer({alpha:true,antialias:true});renderer.setPixelRatio(Math.min(2,devicePixelRatio));box.append(renderer.domElement)}
 catch{pause.hidden=true}
 function build(){
 for(const child of [...ring.children]){ring.remove(child);child.geometry.dispose();child.material.dispose()}
 const sum=values.reduce((a,b)=>a+b,0)
 let a=.86
 values.forEach((v,i)=>{
 if(!v)return
 const arc=v/sum*2*Math.PI,gap=sum===v?0:Math.min(.052,arc*.18)
 const shape=new T.Shape();shape.absarc(0,0,130,-a-arc+gap,-a,false);shape.absarc(0,0,85,-a,-a-arc+gap,true);shape.closePath()
 const geo=new T.ExtrudeGeometry(shape,{depth:28,bevelSize:Math.min(2,arc*5),bevelThickness:3,bevelSegments:5,curveSegments:Math.max(8,Math.round(arc*18))})
 geo.translate(0,0,-14)
 const pos=geo.attributes.position,rgb=[]
 for(let k=0;k<pos.count;k++){
 const u=(pos.getX(k)+pos.getY(k)+360)/720
 const col=new T.Color(colors[i])
 if(!i)col.lerp(new T.Color(u<.5?'#61eaff':'#8446ff'),Math.min(1,Math.abs(u-.5)*2.6))
 if(pos.getZ(k)<13.99)col.multiplyScalar(.51)
 else if(pos.getZ(k)<16.99)col.lerp(new T.Color('#daffff'),.48)
 rgb.push(col.r,col.g,col.b)
 }
 geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
 const m=add(ring,geo,0xffffff);m.material.vertexColors=true;m.userData.i=i;m.rotation.x=-Math.PI/2;a+=arc
 })
 }
 function draw(){
 if(!renderer||!box.clientWidth)return
 const w=box.clientWidth,h=box.clientHeight,s=Math.min(w/354,h/292)
 if(renderer.domElement.clientWidth!==w||renderer.domElement.clientHeight!==h)renderer.setSize(w,h)
 cam.right=w/2/s;cam.left=-cam.right;cam.top=h/2/s;cam.bottom=-cam.top;cam.updateProjectionMatrix()
 const intro=mode==='names'
 ring.rotation.y=angle+.095*Math.sin(t*.55);ring.position.y=-31
 rig.rotation.x=intro?.42:.64
 study.rotation.y=(intro?angle-.23:0)+.13*Math.sin(t*.8)
 cap.position.y=(intro?36:42)+Math.sin(t*1.65)*5
 cap.rotation.z=-.15+.055*Math.cos(t*1.3)
 stars.forEach((m,i)=>{m.rotation.y=.55*Math.sin(t+i);m.scale.setScalar(.91+.15*Math.sin(t*1.8+i))})
 renderer.render(scene,cam)
 }
 function sync(){pause.title=paused?'움직임 재생':'움직임 일시정지';pause.setAttribute('aria-label',pause.title);pause.innerHTML=ic(paused?'play':'pause')}
 function run(now){
 raf=0
 if(!renderer||paused||$('hero').hidden||$('content').hidden||document.hidden||!inView)return
 if(now-last>34){t+=Math.min(60,now-last)/1000;last=now;draw()}
 raf=requestAnimationFrame(run)
 }
 let inView=true
 const start=()=>{if(!raf)raf=requestAnimationFrame(run)}
 new IntersectionObserver(([e])=>{inView=e.isIntersecting;start()}).observe(box)
 document.addEventListener('visibilitychange',start)
 new ResizeObserver(draw).observe(box)
 const ray=new T.Raycaster()
 function pick(e){
 if(!renderer||mode!=='home')return null
 const r=box.getBoundingClientRect();ray.setFromCamera(new T.Vector2((e.clientX-r.left)*2/r.width-1,1-(e.clientY-r.top)*2/r.height),cam)
 return ray.intersectObjects([...ring.children,...cap.children],false)[0]?.object
 }
 function highlight(m){
 if(hover===m)return
 if(hover)hover.material.emissive.setHex(0)
 hover=m;const i=m?.userData.i
 tip.textContent=i==null?'':labels[i]+' · '+values[i]+'개'
 if(i!=null)m.material.emissive.setHex(0x16193c)
 box.style.cursor=i==null?'grab':'pointer';draw()
 }
 box.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,a:angle};highlight(null);box.setPointerCapture(e.pointerId)}
 box.onpointermove=e=>{if(drag){angle=drag.a+(e.clientX-drag.x)*.013;draw()}else if(e.pointerType==='mouse')highlight(pick(e))}
 box.onpointerleave=()=>highlight(null)
 box.onlostpointercapture=()=>drag=null
 box.onpointerup=e=>{if(drag&&Math.hypot(drag.x-e.clientX,drag.y-e.clientY)<6){const i=pick(e)?.userData.i;if(i!=null)status(i)}drag=null}
 sync()
 return {toggle(){paused=!paused;sync();start()},update(v){
 mode=v?'home':'names';values=v||[];highlight(null)
 if(!renderer){box.innerHTML=v&&v.some(Boolean)?'<div class="fallback" style="--rate:'+v[0]/v.reduce((a,b)=>a+b)*100+'%"></div>':ic('book');return}
 books.visible=!v;ring.visible=!!v;cap.scale.setScalar(v?.72:1.13);angle=v?3.82:.23;build();draw();start()
 }}
}

