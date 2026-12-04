import {lazy,Suspense,useEffect,useRef,useState} from "react";
import {DemoAudioPlayer} from "./demoAudio.js";
const MapPanel=lazy(()=>import("../systeamdetectface/OtoLiveMapPanel.jsx"));
const APP_NAMES={maps:"Bản đồ",music:"Nhạc",phonecall:"Điện thoại demo"};

function MusicPlayer({alerting}){
  const [state,setState]=useState("PAUSED"),[volume,setVolume]=useState(.08);
  const player=useRef(null);
  useEffect(()=>{
    const audio=new DemoAudioPlayer({onState:setState});player.current=audio;
    return ()=>{player.current=null;audio.dispose();};
  },[]);
  useEffect(()=>{if(alerting)player.current?.pause();},[alerting]);
  return <div className="demo-music" data-testid="demo-music-player">
    <p>Giai điệu demo local · sáu nốt, không tải file nhạc</p>
    <strong role="status" data-testid="music-state">{state}</strong>
    <div className="entry-actions">
      <button className="button-primary" disabled={alerting} onClick={()=>void player.current?.play(volume)}>Phát nhạc demo</button>
      <button className="button-secondary" onClick={()=>player.current?.pause()}>Dừng nhạc demo</button>
    </div>
    <label>Âm lượng demo<input aria-label="Demo music volume" type="range" min="0" max="0.15" step="0.01" value={volume} onChange={e=>{const v=Number(e.target.value);setVolume(v);player.current?.setVolume(v);}} /></label>
    {alerting && <p>Nhạc tạm dừng khi DMS có cảnh báo.</p>}
    <a href="https://open.spotify.com/" target="_blank" rel="noopener noreferrer">Mở Spotify</a>
  </div>;
}

function DemoCall(){
  const [contact,setContact]=useState("Demo A"),[state,setState]=useState("IDLE"),[seconds,setSeconds]=useState(0);
  useEffect(()=>{
    if(state==="CONNECTING"){const id=setTimeout(()=>setState("CONNECTED"),600);return ()=>clearTimeout(id);}
    if(state!=="CONNECTED")return;
    const started=Date.now(),id=setInterval(()=>setSeconds(Math.floor((Date.now()-started)/1000)),250);
    return ()=>clearInterval(id);
  },[state]);
  return <div className="demo-call" data-testid="demo-call">
    <p>Cuộc gọi mô phỏng trong ứng dụng; không gửi yêu cầu gọi hay tin nhắn.</p>
    <label>Liên hệ demo<select aria-label="Demo contact" value={contact} disabled={state!=="IDLE"} onChange={e=>setContact(e.target.value)}>
      {["Demo A","Demo B","Demo C"].map(name=><option key={name}>{name}</option>)}
    </select></label>
    <strong role="status" data-testid="call-state">{state} · {contact} · {seconds}s</strong>
    <div className="entry-actions"><button className="button-primary" disabled={state!=="IDLE"} onClick={()=>{setSeconds(0);setState("CONNECTING");}}>Gọi demo</button>
      <button className="button-secondary" disabled={state==="IDLE"} onClick={()=>{setState("IDLE");setSeconds(0);}}>Kết thúc demo</button></div>
  </div>;
}

export default function DemoAppWorkspace({app,close,alerting}){
  if(!APP_NAMES[app])return null;
  return <section className="cockpit-card demo-workspace" data-testid="demo-workspace" data-app={app}>
    <header><div className="card-label">QUICK APP <span>{APP_NAMES[app]}</span></div><button className="button-secondary" onClick={close} aria-label="Đóng ứng dụng demo">×</button></header>
    {app==="maps" && <Suspense fallback={<p>Đang nạp bản đồ…</p>}><MapPanel open embedded locateOnOpen={false} onClose={close} /></Suspense>}
    {app==="music" && <MusicPlayer alerting={alerting} />}
    {app==="phonecall" && <DemoCall />}
  </section>;
}
