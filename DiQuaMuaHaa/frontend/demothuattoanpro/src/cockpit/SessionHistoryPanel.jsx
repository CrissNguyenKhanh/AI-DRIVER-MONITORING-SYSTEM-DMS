import {useEffect,useState} from "react";
import {dmsAuthHeaders} from "../utils/authApi.js";
import {requestIdentityJson} from "../utils/identityEnrollmentApi.js";
import {useLocale} from "./useLocale.js";

/** Restores the existing driver-scoped history endpoint, fetched only on demand. */
export default function SessionHistoryPanel({apiBase,driverId,onAuthExpired}) {
  const { t } = useLocale();
  const [open,setOpen]=useState(false),[retry,setRetry]=useState(0);
  const [result,setResult]=useState({state:"IDLE",items:[]});
  useEffect(()=>{
    if(!open)return;
    const abort=new AbortController();setResult({state:"LOADING",items:[]});
    const query=new URLSearchParams({limit:"25",driver_id:String(driverId)});
    void requestIdentityJson(`${apiBase}/api/driving/sessions?${query}`,{headers:dmsAuthHeaders()},{signal:abort.signal,timeoutMs:5000})
      .then(response=>{
        if(abort.signal.aborted)return;
        if(response.status===401 || response.status===403 && response.data?.code==="auth_session_required"){onAuthExpired();return;}
        setResult(response.ok && Array.isArray(response.data?.sessions) ?
          {state:"READY",items:response.data.sessions} : {state:"UNAVAILABLE",items:[]});
      }).catch(()=>{if(!abort.signal.aborted)setResult({state:"UNAVAILABLE",items:[]});});
    return ()=>abort.abort();
  },[apiBase,driverId,onAuthExpired,open,retry]);
  return <details className="cockpit-card session-history" data-testid="session-history" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("history")}</summary>
    {result.state==="LOADING" && <p>Đang tải…</p>}
    {result.state==="UNAVAILABLE" && <p role="status">HISTORY UNAVAILABLE · không thể đọc dữ liệu lúc này.</p>}
    {result.state==="READY" && (result.items.length ? <div className="session-history-table"><table><thead><tr><th>Phiên</th><th>Bắt đầu</th><th>Trạng thái</th><th>Cảnh báo đã lưu</th></tr></thead><tbody>
      {result.items.map(item=><tr key={item.session_id}><td>#{item.session_id}</td><td>{item.started_at || "UNKNOWN"}</td><td>{item.ended_at?"Đã kết thúc":"Chưa kết thúc"}</td><td>{Object.entries(item.alerts || {}).map(([kind,count])=>`${kind}: ${count}`).join(" · ") || "0"}</td></tr>)}
    </tbody></table></div> : <p>Chưa có phiên đã lưu.</p>)}
    <button className="button-secondary" onClick={()=>setRetry(n=>n+1)}>Tải lại lịch sử phiên</button>
    <small>Chỉ đọc các phiên được server cho phép; trạng thái hiện tại và lịch sử đã lưu là hai nguồn riêng.</small>
  </details>;
}
