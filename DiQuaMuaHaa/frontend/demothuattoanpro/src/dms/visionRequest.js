/** One request at a time; sample latest only after completion, never queue old images. */
export function createVisionRequest({sample,request,context,onResult,onError,interval=250,maxAge=750,
  onDrop=()=>{},onTiming=()=>{},
  now=()=>performance.now(),schedule=setTimeout,cancel=clearTimeout}) {
  let disposed=false,started=false,timer=null,abort=null,sequence=0,lastStamp=-Infinity;
  async function loop(){
    if(disposed) return;
    const cycleBegan=now();
    const value=sample(),capturedContext=context();
    if(value && value.timestampMs>lastStamp && now()-value.timestampMs<=maxAge && value.timestampMs<=now()){
      lastStamp=value.timestampMs;abort=new AbortController(); const id=++sequence;
      const began=now();
      try{
        const response=await request(value,{signal:abort.signal,frameId:id});
        onTiming({latencyMs:Math.max(0,now()-began),ageMs:Math.max(0,now()-value.timestampMs)});
        if(!disposed && context()===capturedContext && now()-value.timestampMs<=maxAge){
          if(!response.ok) throw Error(response.data?.code || "vision_unavailable");
          onResult({...response.data,timestampMs:value.timestampMs,context:capturedContext,frameId:id},value);
        } else if(!disposed) onDrop(context()!==capturedContext ? "context_changed" : "stale_result");
      }catch(error){if(!disposed && context()===capturedContext) onError(error);}
    }
    // Rate is start-to-start, including inference/transport. Never catch up with old crops.
    const period=typeof interval==="function" ? interval() : interval;
    if(!disposed) timer=schedule(loop,Math.max(0,period-(now()-cycleBegan)));
  }
  return {start(){if(started || disposed)return;started=true;return loop();},dispose(){disposed=true;cancel(timer);abort?.abort();}};
}
