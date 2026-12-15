import { useEffect, useRef, useState } from "react";

export default function AiDiagnostics({ getSnapshot, apiBase, inline = false }) {
  const [enabled, setEnabled] = useState(false);
  const [snapshot, setSnapshot] = useState(null);
  const [groups, setGroups] = useState({ eyes: true, pose: true, phone: true });
  const visible = key => /^(ear|eye|mar|yawn|closed|partial|perclos)/.test(key) ? groups.eyes :
    /^(pitch|yaw$|roll|head_pose)/.test(key) ? groups.pose : /^(phone|gaze|iris)/.test(key) ? groups.phone : true;
  const samples = useRef([]), getter = useRef(getSnapshot), health = useRef(null);
  useEffect(() => { getter.current = getSnapshot; }, [getSnapshot]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false, request = null, healthTimer = null, deadline = null;
    async function refreshHealth() {
      request = new AbortController();
      deadline = setTimeout(() => request.abort(), 5000);
      try {
        const response = await fetch(`${apiBase}/health`, { signal: request.signal });
        const data = await response.json();
        if (!cancelled && !request.signal.aborted) health.current = data;
      } catch { if (!cancelled) health.current = null; }
      finally {
        clearTimeout(deadline);
        if (!cancelled) healthTimer = setTimeout(refreshHealth, 10000);
      }
    }
    health.current = null;
    void refreshHealth();
    const sample = () => {
      const value = getter.current(health.current);
      samples.current.push(value);
      if (samples.current.length > 600) samples.current.shift();
      setSnapshot(value);
    };
    sample();
    const timer = setInterval(sample, 500);
    return () => { cancelled = true; clearInterval(timer); clearTimeout(healthTimer);
      clearTimeout(deadline); request?.abort(); };
  }, [enabled, apiBase]);
  function download() {
    const blob = new Blob([JSON.stringify({ schema_version: 1, samples: samples.current }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = "dms-ai-diagnostics.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return <details data-testid="ai-diagnostics" onToggle={event => setEnabled(event.currentTarget.open)} style={{ position: inline ? "static" : "fixed", right: 12, bottom: 12, zIndex: inline ? "auto" : 9000,
    width: inline ? "100%" : "min(620px, calc(100vw - 24px))", boxSizing: "border-box", maxHeight: "75vh", overflow: "auto", pointerEvents: "auto",
    padding: 10, border: "1px solid #23425e", color: "#b9d5ee", background: "#091625" }}>
    <summary>Debug AI — development</summary>
    {enabled && <>
      <p>Telemetry số, tối đa 600 mẫu. Không xuất ảnh mặt, video, landmarks, embeddings hoặc token. Confidence không được model cung cấp sẽ hiện UNAVAILABLE.</p>
      <p>processed_fps là tốc độ xử lý AI; camera_fps chưa được đo. backend_round_trip_ms gồm thời gian mạng và xử lý server.</p>
      <button type="button" onClick={download} disabled={!snapshot}>Export diagnostic telemetry</button>
      <div>{[["eyes","EAR / MAR"],["pose","Head pose"],["phone","Phone / gaze"]].map(([key,label]) =>
        <label key={key} style={{marginRight:12}}><input type="checkbox" checked={groups[key]}
          onChange={event => setGroups(current => ({...current,[key]:event.target.checked}))} />{label}</label>)}</div>
      <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 8 }}>
        {Object.entries(snapshot || {}).filter(([key]) => visible(key)).map(([key, value]) => <div key={key}>
          <dt>{key}</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{value == null ? "UNAVAILABLE" : typeof value === "object" ? JSON.stringify(value) : String(value)}</dd>
        </div>)}
      </dl>
    </>}
  </details>;
}
