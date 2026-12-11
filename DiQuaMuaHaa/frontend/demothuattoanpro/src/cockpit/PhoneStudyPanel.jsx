import {useEffect,useRef,useState} from 'react';
import {PHONE_STUDY_SCENARIOS,PhoneStudyRecorder,studyToken,validParticipantToken} from '../dms/phoneStudy.js';
function download(content,type,name){
  const url=URL.createObjectURL(new Blob([content],{type})),link=document.createElement('a');
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function PhoneStudyPanel({runtime,enabled=true}){
  const recorder=useRef(new PhoneStudyRecorder()),latest=useRef(runtime),scenarioRef=useRef('ROAD');
  const [consent,setConsent]=useState(false),[stationary,setStationary]=useState(false),[participant,setParticipant]=useState('');
  const [scenario,setScenario]=useState('ROAD'),[recording,setRecording]=useState(false),[count,setCount]=useState(0),[reason,setReason]=useState('NOT_STARTED');
  useEffect(()=>{latest.current=runtime;},[runtime]);
  useEffect(()=>{scenarioRef.current=scenario;},[scenario]);
  useEffect(()=>{if(!enabled && recording){recorder.current.stop('MODE_CHANGED');setReason('MODE_CHANGED');setRecording(false);}},[enabled,recording]);
  useEffect(()=>{
    if(!recording)return;
    const active=recorder.current;
    const timer=setInterval(()=>{
      const current=latest.current;
      active.sample(performance.now(),scenarioRef.current,current,JSON.stringify(current.getVisionContext()));
      setCount(active.rows.length);setReason(active.reason);if(!active.running)setRecording(false);
    },500);
    return()=>{clearInterval(timer);active.stop();};
  },[recording]);
  const begin=()=>{
    recorder.current.start({now:performance.now(),consent,stationary,participantToken:participant,
      recordingToken:studyToken('r'),context:JSON.stringify(runtime.getVisionContext())});
    setCount(0);setReason('RECORDING');setRecording(true);
  };
  const stop=()=>{recorder.current.stop();setReason(recorder.current.reason);setRecording(false);};
  return <details className="cockpit-card vision-panel phone-study-panel" data-testid="phone-study-panel"><summary>PHONE STUDY · kiểm thử tại chỗ</summary>
    <p>Chỉ dùng khi xe đỗ an toàn. Tối đa 10 phút, 2 mẫu/s trong RAM. Chỉ lưu file khi bạn bấm tải; không ảnh, video, landmarks, tài khoản hay ID phiên lái.</p>
    <label><input type="checkbox" disabled={recording} checked={consent} onChange={e=>setConsent(e.target.checked)} />Tôi đồng ý thu telemetry gồm góc gaze và độ trễ cho phiên kiểm thử này</label>
    <label><input type="checkbox" disabled={recording} checked={stationary} onChange={e=>setStationary(e.target.checked)} />Xe đang đỗ an toàn, tôi không lái xe</label>
    <label>Mã người tham gia ngẫu nhiên<input aria-label="Study participant token" disabled={recording} value={participant} onChange={e=>setParticipant(e.target.value)} placeholder="Tạo mã, không nhập tên hoặc tài khoản" /></label>
    <button className="button-secondary" disabled={recording} onClick={()=>setParticipant(studyToken('p'))}>Tạo mã người tham gia</button>
    <small>Dùng lại cùng mã ngẫu nhiên cho các phiên của cùng người để tách train/validation/test đúng. Không nhập tên thật; mã và góc vẫn là dữ liệu cần giữ riêng.</small>
    <label>Tình huống kiểm thử<select aria-label="Phone study scenario" value={scenario} onChange={e=>setScenario(e.target.value)}>{PHONE_STUDY_SCENARIOS.map(s=><option key={s}>{s}</option>)}</select></label>
    <small>Khi đồng ý, dữ liệu xuất còn có tọa độ chuẩn hóa của hộp điện thoại và vị trí giữa hai mắt nếu hai nguồn cùng ngữ cảnh, đồng bộ. Đây là số đo chẩn đoán, không chứng minh đang nhìn điện thoại.</small>
    <button className="button-secondary" disabled={!enabled || recording || !consent || !stationary || !validParticipantToken(participant) || !runtime.videoRef.current?.srcObject} onClick={begin}>Start phone study</button>
    <button className="button-secondary" disabled={!recording} onClick={stop}>Stop phone study</button>
    <button className="button-secondary" disabled={recording || !count} onClick={()=>download(JSON.stringify(recorder.current.export(),null,2),'application/json','dms-phone-study.json')}>Export phone study</button>
    <button className="button-secondary" disabled={recording || !count} onClick={()=>download(recorder.current.annotationTemplate(),'text/csv','dms-phone-labels.csv')}>Download blank labels</button>
    <button className="button-secondary" disabled={!count && !recording} onClick={()=>{recorder.current.clear();setRecording(false);setCount(0);setReason('CLEARED');setConsent(false);setStationary(false);setParticipant('');}}>Clear study from memory</button>
    <p aria-live="polite" data-testid="phone-study-status">{reason} · {count} mẫu</p>
    <p>Tình huống không phải nhãn. Một người quan sát độc lập cần điền nhãn ROAD / PHONE / OTHER / UNKNOWN và phone YES / NO / UNKNOWN theo thời gian. Chưa có target adapter được đánh giá nên phone warning vẫn UNKNOWN. Đổi camera hoặc phiên sẽ dừng ghi.</p>
  </details>;
}
