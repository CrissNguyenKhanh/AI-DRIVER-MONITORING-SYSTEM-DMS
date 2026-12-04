import {useEffect,useRef,useState} from "react";
import * as THREE from "three";
import {headPresentation} from "./headPresentation.js";

/** Restores the composite Head3D geometry from the legacy cockpit, not a face scan. */
export default function DriverHead3D({observationRef,metricsRef,gazeRef,reducedMotion=false}) {
  const mount=useRef(null), [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    const el=mount.current; if(!el)return;
    setUnavailable(false);
    let renderer;
    try {renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:"low-power",preserveDrawingBuffer:true});}
    catch {setUnavailable(true);return;}
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,1.5));
    el.appendChild(renderer.domElement);
    const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(38,1,.1,100);
    camera.position.set(0,.1,3.4);camera.lookAt(0,.1,0);
    scene.add(new THREE.AmbientLight(0xffffff,.65));
    const key=new THREE.DirectionalLight(0xffffff,1.3);key.position.set(2,3,4);scene.add(key);
    const fill=new THREE.DirectionalLight(0x6ee7e5,.7);fill.position.set(-2,1,2);scene.add(fill);
    const head=new THREE.Group();scene.add(head);head.rotation.order="ZYX";
    const skin=new THREE.MeshPhongMaterial({color:0x9aafbd,shininess:30});
    const eyeMaterial=new THREE.MeshPhongMaterial({color:0xd0e5ed,shininess:15});
    const irisMaterial=new THREE.MeshPhongMaterial({color:0x144859});
    const mouthMaterial=new THREE.MeshPhongMaterial({color:0x405a70});
    function ellipsoid(radius,position,scale,material=skin) {
      const mesh=new THREE.Mesh(new THREE.SphereGeometry(radius,24,16),material);
      mesh.position.set(...position);mesh.scale.set(...scale);head.add(mesh);return mesh;
    }
    // Same cranium, jaw, nose and ears as the prior Head3D, with reduced tessellation.
    ellipsoid(.66,[0,.12,0],[1,1.18,.88]);
    ellipsoid(.48,[0,-.32,.05],[.86,.74,.78]);
    ellipsoid(.11,[0,-.02,.56],[.78,.66,1.1]);
    for(const x of [-.68,.68])ellipsoid(.09,[x,.04,0],[.5,.85,.36]);
    ellipsoid(.2,[0,-.72,-.02],[.8,1,.8]);
    const eyes=[],pupils=[];
    for(const x of [-.22,.22]){
      eyes.push(ellipsoid(.095,[x,.14,.52],[1,.55,.7],eyeMaterial));
      pupils.push(ellipsoid(.04,[x,.14,.582],[1,1,.35],irisMaterial));
    }
    const mouth=ellipsoid(.06,[0,-.21,.49],[2,.5,.8],mouthMaterial);
    const arrow=new THREE.ArrowHelper(new THREE.Vector3(0,0,1),new THREE.Vector3(0,.14,.6),.5,0x55eeee,.1,.06);
    head.add(arrow);arrow.visible=false;
    const direction=new THREE.Vector3(), inverse=new THREE.Quaternion();
    const geometries=new Set(), materials=new Set();
    scene.traverse(object=>{if(object.geometry)geometries.add(object.geometry);
      for(const m of Array.isArray(object.material)?object.material:[object.material])if(m)materials.add(m);});
    let frame,last=-Infinity,lost=false,previousSignature=null,draws=0,viewWidth=0,viewHeight=0;
    function resize(){const w=el.clientWidth || 240,h=el.clientHeight || 250;
      if(w===viewWidth && h===viewHeight)return;viewWidth=w;viewHeight=h;
      renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();previousSignature=null;}
    const observer=new ResizeObserver(resize);observer.observe(el);resize();
    const contextLost=event=>{
      event.preventDefault();lost=true;cancelAnimationFrame(frame);setUnavailable(true);
      el.dataset.state="3D UNAVAILABLE";el.dataset.eyes="UNKNOWN";el.dataset.gaze="false";
      el.setAttribute("aria-label","Đầu 3D · 3D UNAVAILABLE");
      // Detach old renderer-cache disposal listeners while the GL context is lost.
      // BufferGeometry.dispose preserves CPU arrays; they upload again after restore.
      geometries.forEach(geometry=>geometry.dispose());materials.forEach(material=>material.dispose());
    };
    const contextRestored=()=>{
      if(!lost)return;
      // Three restores its own GPU cache. Reuse this renderer and CPU geometry;
      // tearing it down after restore deletes handles from the lost context.
      lost=false;previousSignature=null;last=-Infinity;setUnavailable(false);
      frame=requestAnimationFrame(draw);
    };
    renderer.domElement.addEventListener("webglcontextlost",contextLost);
    renderer.domElement.addEventListener("webglcontextrestored",contextRestored);
    function draw(){
      if(lost)return;
      frame=requestAnimationFrame(draw);
      // RAF's argument is the start of the frame; inference can finish later in that same frame.
      const now=performance.now();
      if(now-last<(reducedMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?200:50) || document.hidden)return;last=now;
      const data=headPresentation({observation:observationRef?.current,metrics:metricsRef?.current,gaze:gazeRef?.current,now});
      const mouthState=data.face ? metricsRef.current?.mouth?.state : "UNKNOWN";
      const signature=JSON.stringify([data.state,data.eyes,data.rotation.map(v=>v.toFixed(3)),data.gaze?.map(v=>v.toFixed(3)),mouthState,el.clientWidth,el.clientHeight]);
      if(signature===previousSignature)return;previousSignature=signature;
      el.dataset.state=data.state;el.dataset.eyes=data.eyes;el.dataset.gaze=String(Boolean(data.gaze));
      el.dataset.rotation=data.rotation.map(v=>v.toFixed(3)).join(",");
      el.setAttribute("aria-label",`Đầu 3D · ${data.state} · ${data.eyes}`);
      if(data.valid){head.rotation.x=data.rotation[0];head.rotation.y=data.rotation[1];head.rotation.z=data.rotation[2];}
      else head.rotation.set(0,0,0,"ZYX");
      skin.color.setHex(data.face?0x9aafbd:0x405062);
      const openness=data.eyes==="CLOSED"?.08:data.eyes==="PARTIAL"?.24:.55;
      eyes.forEach(eye=>{eye.scale.y=openness;});
      mouth.scale.y=data.face && metricsRef.current?.mouth?.state==="YAWNING" ? 1.8 : .5;
      arrow.visible=Boolean(data.gaze && data.valid);
      if(arrow.visible){
        inverse.copy(head.quaternion).invert();direction.set(...data.gaze).normalize().applyQuaternion(inverse);
        arrow.setDirection(direction);
      }
      pupils.forEach((p,i)=>{p.visible=data.face && data.eyes!=="CLOSED" && data.eyes!=="UNKNOWN";
        p.position.x=(i===0?-.22:.22)+(arrow.visible?direction.x*.045:0);
        p.position.y=.14+(arrow.visible?direction.y*.035:0);});
      const began=performance.now();renderer.render(scene,camera);
      el.dataset.draws=String(++draws);el.dataset.renderMs=(performance.now()-began).toFixed(2);
    }
    frame=requestAnimationFrame(draw);
    return ()=>{cancelAnimationFrame(frame);observer.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost",contextLost);
      renderer.domElement.removeEventListener("webglcontextrestored",contextRestored);
      geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());renderer.dispose();renderer.forceContextLoss();
      renderer.domElement.remove();};
  },[observationRef,metricsRef,gazeRef,reducedMotion]);
  return <div className="driver-head-wrap"><div ref={mount} className="driver-head-3d" data-testid="driver-head-3d" />
    {unavailable && <p role="status">3D UNAVAILABLE · WebGL chưa sẵn sàng</p>}
    <small>Mô hình trực quan procedural · không phải bản quét khuôn mặt</small></div>;
}
