import { useEffect, useRef } from "react";
import { drawVision } from "./visionGeometry.js";

export default function VisionOverlay({ videoRef, observationRef, metricsRef, phoneRef, gazeRef, handsRef, virtualPointerRef,
  mode = "full", boxes = true, showGaze = true, showHands = true, showFaceBox = false, showHandBoxes = true,
  showEyes = true, showMouth = true, showPoseAxes = true, showVirtualPointer = true }) {
  const canvasRef = useRef(null), options = useRef(null);
  useEffect(() => {
    options.current = { mode, boxes, showGaze, showHands, showFaceBox, showHandBoxes, showEyes, showMouth, showPoseAxes, showVirtualPointer };
  }, [mode, boxes, showGaze, showHands, showFaceBox, showHandBoxes, showEyes, showMouth, showPoseAxes, showVirtualPointer]);
  useEffect(() => {
    const canvas=canvasRef.current, video=videoRef.current;
    if(!canvas || !video) return;
    const ctx=canvas.getContext("2d"); if(!ctx) return;
    let frame, last=-Infinity, width=0, height=0, dpr=1;
    function resize() {
      const rect=video.getBoundingClientRect(); width=rect.width; height=rect.height;
      dpr=Math.min(2, window.devicePixelRatio || 1);
      canvas.width=Math.round(width*dpr); canvas.height=Math.round(height*dpr);
      ctx.setTransform(dpr,0,0,dpr,0,0);
    }
    const observer=new ResizeObserver(resize); observer.observe(video);
    video.addEventListener("loadedmetadata",resize); video.addEventListener("resize",resize);
    window.addEventListener("resize",resize); window.addEventListener("orientationchange",resize); resize();
    function draw() {
      frame=requestAnimationFrame(draw);
      const now=performance.now();
      if(now-last<1000/30) return; last=now;
      const opt = options.current || {};
      const stats=drawVision(ctx,{ width,height,videoWidth:video.videoWidth,videoHeight:video.videoHeight,
        fit:getComputedStyle(video).objectFit, observation:video.srcObject ? observationRef?.current : null,
        metrics:metricsRef?.current, phone:video.srcObject ? phoneRef?.current : null,
        gaze:gazeRef?.current, hands:video.srcObject ? handsRef?.current : null,
        virtualPointer: opt.showVirtualPointer ? virtualPointerRef?.current : null,
        now,...opt });
      // Counts only: browser QA can prove actual pixels were drawn without exposing face geometry.
      canvas.dataset.points=String(stats.points); canvas.dataset.boxes=String(stats.boxes);
      canvas.dataset.handPoints=String(stats.handPoints || 0);
      canvas.dataset.faceBox=String(Boolean(stats.faceBox));
    }
    frame=requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); observer.disconnect();
      video.removeEventListener("loadedmetadata",resize); video.removeEventListener("resize",resize);
      window.removeEventListener("resize",resize); window.removeEventListener("orientationchange",resize);
      ctx.clearRect(0,0,width,height); };
  }, [videoRef, observationRef, metricsRef, phoneRef, gazeRef, handsRef, virtualPointerRef]);
  return <canvas ref={canvasRef} data-testid="vision-overlay" aria-label="Face geometry overlay; not identity verification"
    style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none",zIndex:2}} />;
}
