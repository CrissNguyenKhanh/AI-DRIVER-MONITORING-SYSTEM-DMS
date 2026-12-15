import { useEffect,useRef,useState } from "react";
import { ACCEPTANCE_SCENARIOS,AcceptanceRecorder } from "../dms/acceptanceTelemetry.js";
export default function ValidationPanel({runtime}){
  const recorder=useRef(new AcceptanceRecorder()),latest=useRef(runtime),scenarioRef=useRef("FORWARD");
  const [scenario,setScenario]=useState("FORWARD"),[recording,setRecording]=useState(false),[count,setCount]=useState(0),[angles,setAngles]=useState(false);
  useEffect(()=>{latest.current=runtime;},[runtime]);
  useEffect(()=>{scenarioRef.current=scenario;},[scenario]);
  useEffect(()=>{
    if(!recording)return;
    const active=recorder.current;
    const timer=setInterval(()=>{active.sample(performance.now(),scenarioRef.current,latest.current);setCount(active.rows.length);if(!active.running)setRecording(false);},500);
    return()=>{clearInterval(timer);active.stop();};
  },[recording]);
  function begin(){recorder.current.start(performance.now(),angles);setCount(0);setRecording(true);}
  function download(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(recorder.current.export(),null,2)],{type:"application/json"}));
    const anchor=document.createElement("a");anchor.href=url;anchor.download="dms-manual-acceptance.json";anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <details className="cockpit-card vision-panel validation-panel" data-testid="validation-panel"><summary>DEMO VALIDATION · kiểm thử tại chỗ</summary>
    <p>Chỉ thử khi ngồi yên, không lái xe. Ghi tối đa10phút ở2mẫu/s vào RAM; chỉ tải khi bấm Export. Không ảnh, landmark, token hoặc driver/session ID.</p>
    <label>Tình huống<select aria-label="Validation scenario" value={scenario} onChange={e=>setScenario(e.target.value)}>{ACCEPTANCE_SCENARIOS.map(item=><option key={item}>{item}</option>)}</select></label>
    <label><input type="checkbox" disabled={recording} checked={angles} onChange={e=>setAngles(e.target.checked)} />Xuất góc gaze/pose phục vụ đánh giá (tùy chọn)</label>
    <button className="button-secondary" disabled={recording} onClick={begin}>Start telemetry test</button>
    <button className="button-secondary" disabled={!recording} onClick={()=>setRecording(false)}>Stop telemetry test</button>
    <button className="button-secondary" disabled={!count || recording} onClick={download}>Export safe telemetry</button>
    <p aria-live="polite">{recording?"Đang ghi":"Đã dừng"}: {count} mẫu. Nhãn tình huống do người dùng nhập, chưa phải ground truth độc lập.</p>
  </details>;
}
