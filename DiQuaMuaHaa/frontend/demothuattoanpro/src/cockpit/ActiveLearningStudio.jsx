import {useEffect,useRef,useState} from "react";
import {ActiveLearningRecorder,ACTION_TRUTH} from "../dms/activeLearning.js";
import {studyToken,validParticipantToken} from "../dms/phoneStudy.js";
import {driverContextKey} from "../dms/temporalFeatureEngine.js";

function downloadStudy(study){
  const url=URL.createObjectURL(new Blob([JSON.stringify(study,null,2)],{type:"application/json"}));
  const link=document.createElement("a");link.href=url;link.download="dms-action-study.json";
  link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function ActiveLearningStudio({runtime,enabled}){
  const recorder=useRef(new ActiveLearningRecorder());
  const [consent,setConsent]=useState(false),[stationary,setStationary]=useState(false);
  const [participant,setParticipant]=useState(""),[observer,setObserver]=useState("");
  const [running,setRunning]=useState(false),[rows,setRows]=useState([]),[message,setMessage]=useState("NOT_STARTED");
  useEffect(()=>{
    if(!enabled&&running){recorder.current.stop("MODE_CHANGED");setRunning(false);setMessage("MODE_CHANGED");}
  },[enabled,running]);
  useEffect(()=>{
    if(running&&driverContextKey(runtime.getVisionContext())!==recorder.current.contextKey){
      recorder.current.stop("CONTEXT_CHANGED");setRunning(false);setMessage("CONTEXT_CHANGED");
    }
  },[running,runtime]);
  const begin=()=>{
    try{
      recorder.current.start({nowMs:performance.now(),consent,stationary,
        participantToken:participant,sessionToken:studyToken("s"),recordingToken:studyToken("r"),
        context:runtime.getVisionContext()});
      setRows([]);setRunning(true);setMessage("CAPTURING");
    }catch(error){setMessage(error.message);}
  };
  const capture=()=>{
    try{
      recorder.current.capture({nowMs:performance.now(),context:runtime.getVisionContext(),
        candidate:runtime.driverIntelligence?.actionCandidate});
      setRows([...recorder.current.rows]);setMessage("CANDIDATE_SAVED_IN_MEMORY");
    }catch(error){setMessage(error.message);if(!recorder.current.running)setRunning(false);}
  };
  const annotate=(index,truth)=>{
    try{recorder.current.annotate(index,truth,observer.trim());
      setRows([...recorder.current.rows]);setMessage("OBSERVER_LABEL_RECORDED_UNVERIFIED");}
    catch(error){setMessage(error.message);}
  };
  const clear=()=>{recorder.current.clear();setRows([]);setRunning(false);setConsent(false);
    setStationary(false);setParticipant("");setObserver("");setMessage("CLEARED_FROM_MEMORY");};
  return <details className="cockpit-card vision-panel" data-testid="active-learning-studio">
    <summary>Active Learning Studio · RESEARCH ONLY</summary>
    <p>Chỉ thao tác khi xe đỗ. Bấm lưu từng candidate; tối đa 120 mẫu hoặc 10 phút trong RAM.
      Không lưu ảnh, video, landmarks, vị trí cổ tay, ID tài khoản hay session thật.
      Tọa độ suy ra và chuyển động vẫn là dữ liệu nhạy cảm: chỉ xuất khi được đồng ý.</p>
    <label><input type="checkbox" disabled={running} checked={consent}
      onChange={event=>setConsent(event.target.checked)}/> Đồng ý thu scalar action features cho nghiên cứu phiên này</label>
    <label><input type="checkbox" disabled={running} checked={stationary}
      onChange={event=>setStationary(event.target.checked)}/> Xe đang đỗ an toàn</label>
    <label>Mã người tham gia giả danh <input aria-label="Action study participant token" disabled={running}
      value={participant} onChange={event=>setParticipant(event.target.value)}/></label>
    <button type="button" className="button-secondary" disabled={running}
      onClick={()=>setParticipant(studyToken("p"))}>Tạo mã người tham gia</button>
    <small>Dùng lại cùng mã cho các phiên của cùng người để tách train/validation/test theo người.</small>
    <p>Candidate hiện tại: {runtime.driverIntelligence?.actionCandidate?.action||"UNKNOWN"} ·
      {runtime.driverIntelligence?.actionCandidate?.reason||"NO_EVIDENCE"}</p>
    <button type="button" className="button-secondary"
      disabled={!enabled||running||!consent||!stationary||!validParticipantToken(participant)||!runtime.videoRef.current?.srcObject}
      onClick={begin}>Start action study</button>
    <button type="button" className="button-secondary" disabled={!running} onClick={capture}>Lưu candidate hiện tại</button>
    <button type="button" className="button-secondary" disabled={!running}
      onClick={()=>{recorder.current.stop();setRunning(false);setMessage("USER_STOP");}}>Stop</button>
    <p aria-live="polite">{message} · {rows.length} mẫu · {rows.filter(row=>row.truth).length} đã gán nhãn</p>
    {!running&&rows.length>0&&<>
      <label>Mã người quan sát độc lập <input aria-label="Action study observer token"
        value={observer} onChange={event=>setObserver(event.target.value)}
        placeholder="Mã giả danh khác người tham gia"/></label>
      <p>Nhãn phải dựa trên quan sát độc lập. Candidate và tên tình huống không phải ground truth.</p>
      <ol>{rows.map((row,index)=><li key={row.start_ms}>
        {row.start_ms} ms · truth {row.truth||"UNLABELED"}
        <select aria-label={`Action truth ${index}`} value={row.truth||""}
          onChange={event=>annotate(index,event.target.value)}>
          <option value="">Chọn nhãn độc lập</option>
          {ACTION_TRUTH.map(truth=><option key={truth} value={truth}>{truth}</option>)}
        </select>
      </li>)}</ol>
      <button type="button" className="button-secondary"
        onClick={()=>downloadStudy(recorder.current.export())}>Xuất JSON nghiên cứu</button>
    </>}
    <button type="button" className="button-secondary" disabled={!running&&!rows.length} onClick={clear}>
      Xóa dữ liệu trong RAM</button>
    <p>File xuất có split UNASSIGNED, trainingEligible false. Cần thẩm định consent, nhãn và tách nhóm
      trước khi tạo dataset cho trainer; không tự huấn luyện hoặc bật cảnh báo.</p>
  </details>;
}
