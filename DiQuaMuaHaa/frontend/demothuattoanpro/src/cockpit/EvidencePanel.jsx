import {useEffect,useRef,useState} from 'react';
import {AlertEvidenceManager} from '../dms/alertEvidence.js';
import {alertSignalMessage} from './cockpitState.js';
import {useLocale} from './useLocale.js';
export default function EvidencePanel({runtime}){
  const { t } = useLocale();
  const latest = useRef(runtime);
  const [manager] = useState(() => new AlertEvidenceManager());
  const [state, setState] = useState({ active: [], history: [] });
  const cameraOn = ["auth", "locked", "active"].includes(runtime.status);
  useEffect(() => { latest.current = runtime; });
  useEffect(() => {
    const tick = () => setState(manager.update(latest.current, performance.now()));
    tick();
    if (!cameraOn) return;
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [manager, cameraOn]);
  if (!cameraOn) return null;

  const { evidence, active, history } = state;
  const currentAlerts = active.filter(alert => runtime.sessionId && alert.sessionId === runtime.sessionId);
  const setupNotices = active.filter(alert => !alert.sessionId);
  function acknowledge(id) {
    manager.acknowledge(id);
    setState(manager.state(evidence));
  }

  return <section className="cockpit-card v7-evidence" data-testid="fatigue-evidence">
    {currentAlerts.length > 0 && <>
      <h2>{t("alerts")}</h2>
      {currentAlerts.map(alert => <article className={`v7-alert tier-${alert.severity.toLowerCase()}`} key={alert.id} data-alert-type={alert.type}>
        <span>{t(`tier${alert.severity}`)}</span><strong>{t(alertSignalMessage(alert.type))}</strong>
        <button className="button-secondary" disabled={alert.acknowledged} onClick={() => acknowledge(alert.id)}>
          {t(alert.acknowledged ? "acknowledged" : "ack")}
        </button>
      </article>)}
      <small>{t("ackNote")}</small>
    </>}
    <details>
      <summary>{t("evidence")}</summary>
      <p>{t("noScore")}</p>
      <dl>
        <div><dt>{t("observed")}</dt><dd>{evidence?.observedSeconds ?? "—"} / {evidence?.windowSeconds ?? "—"} s</dd></div>
        <div><dt>{t("calibrated")}</dt><dd>{t(evidence?.calibrated ? "ready" : "unknown")}</dd></div>
      </dl>
      {setupNotices.map(alert => <p key={alert.id}>{t(alertSignalMessage(alert.type))}</p>)}
      {currentAlerts.map(alert => <p key={alert.id}>{t(alertSignalMessage(alert.type))} · {alert.source} · {alert.quality}</p>)}
      {history.length > 0 && <details>
        <summary>{t("recentAlerts")} · {history.length}</summary><small>{t("memoryOnly")}</small>
        {history.slice(0, 5).map(alert => <p key={alert.id}>{t(alertSignalMessage(alert.type))} · {t("resolved")} · {Math.max(0, (alert.resolvedAt - alert.timestamp) / 1000).toFixed(1)} s</p>)}
      </details>}
    </details>
  </section>;
}
