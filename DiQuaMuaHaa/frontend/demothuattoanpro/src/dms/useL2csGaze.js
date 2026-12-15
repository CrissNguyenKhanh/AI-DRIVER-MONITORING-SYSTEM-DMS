import { useEffect, useRef, useState } from "react";
import { dmsAuthHeaders } from "../utils/authApi.js";
import { requestIdentityJson } from "../utils/identityEnrollmentApi.js";
import { createVisionRequest } from "./visionRequest.js";
import { captureGazeCrop, GazeSmoother, GazeCalibration, PhoneGazeFusion, unknownGaze } from "./l2csGaze.js";
import { pairedTargetGeometry, referenceGazeZone } from "./phoneSynchronization.js";
import { createVideoFrameGate } from "./faceTracking.js";
import { DeadlineAwareInferenceController } from "./edgeRuntime.js";
import { PhoneTargetCandidate } from "./phoneTargetCandidate.js";

export function useL2csGaze({apiBase,status,videoRef,observationRef,phoneRef,phoneObservationsRef,metricsRef,sessionRef,getVisionContext}) {
  const [settings,setSettings]=useState({enabled:false,arrow:true,angles:true,vector:false,calibration:true,adaptive:true,fps:2});
  const [retryToken,setRetryToken]=useState(0);
  const gazeRef=useRef(unknownGaze()),smooth=useRef(new GazeSmoother({maxAgeMs:1000})),wizard=useRef(new GazeCalibration());
  const fusion=useRef(new PhoneGazeFusion()),candidate=useRef(new PhoneTargetCandidate()),accepted=useRef([]),contextRef=useRef(null);
  const performanceRef=useRef({requested:0,accepted:0,stale:0,contextDrops:0,latencies:[],warmup:"UNLOADED"});
  const [telemetry,setTelemetry]=useState({...unknownGaze(),calibration:wizard.current.state(),fusion:{state:"GAZE_TARGET_UNKNOWN"},fps:0});
  useEffect(()=>{
    const smoother=smooth.current,calibration=wizard.current,gate=fusion.current;
    const context=()=>JSON.stringify({...getVisionContext(),sessionId:sessionRef.current});
    const clear=reason=>{gazeRef.current=unknownGaze(reason);accepted.current=[];smoother.reset();};
    clear(settings.enabled ? "awaiting_face_crop" : "disabled");
    candidate.current.reset();
    let channel,stopped=false,prepareTimer;
    const prepareAbort=new AbortController();
    const stats=performanceRef.current={requested:0,accepted:0,stale:0,contextDrops:0,errors:0,invalid:0,latencies:[],warmup:"DISABLED"};
    const scheduler=new DeadlineAwareInferenceController({targetFps:settings.fps,deadlineMs:1000});
    const sent=[],frames=createVideoFrameGate();
    if(settings.enabled && ["auth","locked","active"].includes(status)) {
      stats.warmup="WARMING";
      channel=createVisionRequest({context,interval:()=>scheduler.intervalMs(settings.adaptive),maxAge:1000,
        sample:()=>frames.take(videoRef.current,context()) ? captureGazeCrop(videoRef.current,observationRef.current) : null,
        request:async(value,{signal,frameId})=>{
          stats.requested++;
          sent.push(performance.now());
          const bound=JSON.parse(context());
          const result=await requestIdentityJson(`${apiBase}/api/gaze/estimate`,{method:"POST",
            headers:dmsAuthHeaders({"Content-Type":"application/json"}),body:JSON.stringify({image:value.image,
              driver_id:bound.driverId,frame_id:frameId,stream_id:bound.cameraId,timestamp_ms:value.timestampMs,face_count:1})},{signal,timeoutMs:6000});
          if(result.ok && (result.data.frame_id!==frameId || result.data.stream_id!==bound.cameraId || result.data.timestamp_ms!==value.timestampMs))
            throw Error("gaze_context_mismatch");
          return result;
        },
        onResult:(result,value)=>{
          gazeRef.current=smoother.update({...result,origin:value.origin},result.context,performance.now());
          if(gazeRef.current.valid){accepted.current.push(performance.now());stats.accepted++;scheduler.observeOutcome("accepted");}
          else {stats.invalid++;scheduler.observeOutcome("invalid");}
        },onError:error=>{stats.errors++;scheduler.observeOutcome("error");clear(error.code || error.message || "gaze_unavailable");},
        onTiming:({latencyMs})=>{stats.latencies.push(latencyMs);scheduler.observeLatency(latencyMs);if(stats.latencies.length>120)stats.latencies.shift();},
        onDrop:reason=>{if(reason==="stale_result"){stats.stale++;scheduler.observeOutcome("stale");}else stats.contextDrops++;},
      });
      let prepareAttempts=0;
      const prepare=async()=>{
        try{
          const bound=JSON.parse(context());
          const response=await requestIdentityJson(`${apiBase}/api/gaze/prepare`,{method:"POST",headers:dmsAuthHeaders({"Content-Type":"application/json"}),
            body:JSON.stringify({driver_id:bound.driverId,retry:prepareAttempts===0 && retryToken>0})},{signal:prepareAbort.signal,timeoutMs:5000});
          if(stopped)return;
          if(!response.ok)throw Error("gaze_prepare_unavailable");
          const data=response.data;
          if(data.ready){stats.warmup="READY";channel.start();return;}
          if(data.reason || !data.enabled){stats.warmup="UNAVAILABLE";clear(data.reason || "disabled");return;}
          clear("model_warming");
          if(++prepareAttempts>=120)throw Error("gaze_prepare_timeout");
          prepareTimer=setTimeout(prepare,500);
        }catch(error){if(!stopped){stats.warmup="UNAVAILABLE";clear(error.code || error.message || "gaze_prepare_unavailable");}}
      };
      void prepare();
    }
    const tick=()=>{
      const now=performance.now(),binding=context(),face=observationRef.current;
      if(binding!==contextRef.current){contextRef.current=binding;clear("context_changed");calibration.start(binding);}
      if(!["auth","locked","active"].includes(status) || face?.state!=="FACE_DETECTED" ||
        !Number.isFinite(face?.timestampMs) || now-face.timestampMs>750 || face.timestampMs>now) clear(settings.enabled ? "face_unavailable" : "disabled");
      if(gazeRef.current.valid && (gazeRef.current.context!==binding || now-gazeRef.current.timestampMs>1000)) clear("gaze_stale");
      const state=calibration.update(gazeRef.current,binding,now);
      const bound=JSON.parse(binding),latest=phoneRef.current;
      const matched=phoneObservationsRef?.current.select(gazeRef.current,bound,now,latest);
      const selected=matched || latest;
      const syncGap=Number.isFinite(gazeRef.current.timestampMs) && Number.isFinite(selected?.capturedAt) ? Math.abs(gazeRef.current.timestampMs-selected.capturedAt) : null;
      accepted.current=accepted.current.filter(t=>now-t<=3000);
      while(sent.length && now-sent[0]>3000)sent.shift();
      const sorted=stats.latencies.toSorted((a,b)=>a-b),count=sorted.length;
      setTelemetry({...gazeRef.current,calibration:state,fps:accepted.current.length/3,requestFps:sent.length/3,
        zone:referenceGazeZone(gazeRef.current,state,bound,now),synchronization:{gapMs:syncGap,matchedHistory:Boolean(matched),
          gazeAgeMs:gazeRef.current.valid ? now-gazeRef.current.timestampMs : null,phoneAgeMs:Number.isFinite(selected?.capturedAt) ? now-selected.capturedAt : null,
          targetGeometry:pairedTargetGeometry(selected,gazeRef.current,bound,now)},
        candidate:candidate.current.update({phone:selected,gaze:gazeRef.current,face,context:bound,now}),
        performance:{...stats,latencies:undefined,medianMs:count?sorted[Math.floor(count/2)]:null,p95Ms:count?sorted[Math.ceil(count*.95)-1]:null,
          scheduler:scheduler.snapshot(settings.adaptive)},
        fusion:gate.update({phone:selected,gaze:gazeRef.current,context:bound,face,pose:metricsRef.current?.head_pose,calibration:state,now})});
    };
    tick();const timer=setInterval(tick,250);
    return()=>{stopped=true;prepareAbort.abort();clearTimeout(prepareTimer);channel?.dispose();clearInterval(timer);clear("pipeline_stopped");};
  },[apiBase,status,settings.enabled,settings.fps,settings.adaptive,retryToken,videoRef,observationRef,phoneRef,phoneObservationsRef,metricsRef,sessionRef,getVisionContext]);
  return {gazeRef,...telemetry,settings,updateSettings:setSettings,
    collect:()=>wizard.current.collect(),reset:()=>wizard.current.start(contextRef.current),retry:()=>setRetryToken(n=>n+1)};
}
