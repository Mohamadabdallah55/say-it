import {Scene,PerspectiveCamera,WebGLRenderer,Mesh,MeshStandardMaterial,DirectionalLight,HemisphereLight,
  BoxGeometry,OctahedronGeometry,TorusGeometry,CylinderGeometry,IcosahedronGeometry} from 'three';

export function ambient(root:HTMLElement,canvas:HTMLCanvasElement){
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true});
  if(!context)return;
  const gl=new WebGLRenderer({canvas,context,alpha:true});
  const scene=new Scene(),camera=new PerspectiveCamera(48,1,.1,50);
  camera.position.z=9;
  const shapes=[new OctahedronGeometry(),new TorusGeometry(.8,.12,8,30),new BoxGeometry(1.4,1.8,.12),
    new BoxGeometry(1.5,1,.3),new CylinderGeometry(1,1,.22,6),new IcosahedronGeometry(),new BoxGeometry(1,1,.22),new CylinderGeometry(1,1,.2,8)];
  const material=new MeshStandardMaterial({roughness:.32,metalness:.48});
  const meshes=Array.from({length:10},()=>{const m=new Mesh(shapes[0],material);scene.add(m);return m});
  const key=new DirectionalLight(0xffffff,3);key.position.set(3,6,4);scene.add(key,new HemisphereLight(0xfffaff,0x39274b,1.6));
  let x=0,y=0,frame=0,visible=false,last=0,interval=33,slow=0;
  const resize=new ResizeObserver(()=>{
    const w=root.clientWidth,h=root.clientHeight;
    camera.aspect=w/Math.max(h,1);camera.updateProjectionMatrix();
    gl.setSize(Math.min(1100,w),Math.min(720,h),false);
  });
  resize.observe(root);
  function move(e:PointerEvent){x=e.clientX/innerWidth-.5;y=e.clientY/innerHeight-.5}
  function render(now:number){
    frame=requestAnimationFrame(render);
    if(now-last<interval)return;
    if(now-last>70&&++slow>6){interval=64;gl.setPixelRatio(.65);slow=0}
    last=now;
    const t=now*.00035;
    camera.position.x+=(x-camera.position.x)*.13;camera.position.y+=(-y-camera.position.y)*.13;
    material.color.set(root.dataset.tint||'#ffe399');
    meshes.forEach((m,i)=>{
      m.geometry=shapes[Number(root.dataset.scene)||0];
      m.rotation.set(t+i,t*.85+i*3,i+t*.2);
      m.scale.setScalar(.15+(i%4)*.08);
      m.position.set((i%2?1:-1)*camera.aspect*(3.1+.55*Math.cos(t+i)),(i%5-2)*1.65+.5*Math.sin(i+t),-i%3);
    });
    gl.render(scene,camera);
  }
  function sync(){cancelAnimationFrame(frame);if(visible&&!document.hidden)frame=requestAnimationFrame(render)}
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()});
  observer.observe(root);root.addEventListener('pointermove',move);document.addEventListener('visibilitychange',sync);
  return ()=>{observer.disconnect();resize.disconnect();cancelAnimationFrame(frame);root.removeEventListener('pointermove',move);
    document.removeEventListener('visibilitychange',sync);material.dispose();shapes.forEach(g=>g.dispose());gl.dispose()};
}
