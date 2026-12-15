import { useEffect, useRef } from "react";
import { projectGaze } from "./gazeProjection.js";

export default function GazeDirectionOverlay({videoRef,observationRef,gazeRef,enabled=true}) {
  const canvasRef=useRef(null);
  useEffect(()=>{
    const canvas=canvasRef.current,video=videoRef.current;
    if(!canvas || !video) return;
    const ctx=canvas.getContext("2d"); if(!ctx) return;
    let frame,last=-Infinity,width=0,height=0;
    const resize=()=>{
      const box=video.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);
      const pixelWidth=Math.round(box.width*dpr),pixelHeight=Math.round(box.height*dpr);
      if(width===box.width && height===box.height && canvas.width===pixelWidth && canvas.height===pixelHeight)return;
      width=box.width;height=box.height;canvas.width=pixelWidth;canvas.height=pixelHeight;
      ctx.setTransform(dpr,0,0,dpr,0,0);canvas.dataset.valid="false";last=-Infinity;
    };
    const observer=new ResizeObserver(resize);observer.observe(video);
    video.addEventListener("loadedmetadata",resize);video.addEventListener("resize",resize);
    window.addEventListener("resize",resize);window.addEventListener("orientationchange",resize);resize();
    function draw(){
      const now=performance.now();
      frame=requestAnimationFrame(draw);if(now-last<1000/30)return;last=now;ctx.clearRect(0,0,width,height);
      const arrow=enabled && video.srcObject ? projectGaze({gaze:gazeRef.current,observation:observationRef.current,now,
        width,height,videoWidth:video.videoWidth,videoHeight:video.videoHeight,fit:getComputedStyle(video).objectFit,mirrored:true}) : null;
      canvas.dataset.valid=String(Boolean(arrow));if(!arrow)return;
      const {start,end}=arrow;ctx.strokeStyle="#3de5ed";ctx.fillStyle="#3de5ed";ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(start.x,start.y,3,0,Math.PI*2);ctx.fill();
      if(arrow.forward){ctx.beginPath();ctx.arc(start.x,start.y,8,0,Math.PI*2);ctx.stroke();return;}
      ctx.beginPath();ctx.moveTo(start.x,start.y);ctx.lineTo(end.x,end.y);ctx.stroke();
      const angle=Math.atan2(end.y-start.y,end.x-start.x);ctx.beginPath();ctx.moveTo(end.x,end.y);
      ctx.lineTo(end.x-9*Math.cos(angle-.5),end.y-9*Math.sin(angle-.5));ctx.lineTo(end.x-9*Math.cos(angle+.5),end.y-9*Math.sin(angle+.5));ctx.closePath();ctx.fill();
    }
    frame=requestAnimationFrame(draw);
    return()=>{cancelAnimationFrame(frame);observer.disconnect();
      video.removeEventListener("loadedmetadata",resize);video.removeEventListener("resize",resize);
      window.removeEventListener("resize",resize);window.removeEventListener("orientationchange",resize);
      ctx.clearRect(0,0,width,height);};
  },[videoRef,observationRef,gazeRef,enabled]);
  return <canvas ref={canvasRef} data-testid="gaze-direction-overlay" aria-label="L2CS gaze image projection, not a target location"
    style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none",zIndex:3}} />;
}
