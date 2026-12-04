import { SESSION_ALERT_TYPES } from "../dms/sessionAlerts.js";

export { SESSION_ALERT_TYPES };

export function serverDate(value){
  if(typeof value!=='string' || value.length>40 || !/^\d{4}-\d{2}-\d{2}[ T](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.test(value))return null;
  const [year,month,day]=value.slice(0,10).split('-').map(Number);
  const calendar=new Date(Date.UTC(year,month-1,day));
  if(calendar.getUTCFullYear()!==year || calendar.getUTCMonth()!==month-1 || calendar.getUTCDate()!==day)return null;
  const iso=value.replace(' ','T'),stamp=Date.parse(/[Zz]|[+-]\d{2}:\d{2}$/.test(iso)?iso:iso+'Z');
  return Number.isFinite(stamp)?stamp:null;
}
export function normalizeSession(item){
  if(!item || !Number.isSafeInteger(item.session_id) || item.session_id<=0)return null;
  const alerts={};
  for(const key of SESSION_ALERT_TYPES){const n=item.alerts?.[key];if(Number.isSafeInteger(n) && n>=0)alerts[key]=n;}
  const started=serverDate(item.started_at),ended=serverDate(item.ended_at);
  const hasEnd = item.ended_at != null && item.ended_at !== '';
  const status = !hasEnd ? 'OPEN' : ended === null ? 'UNKNOWN' : 'ENDED';
  return {id:item.session_id,started,ended,status,alerts,
    durationSeconds:started!==null && ended!==null && ended>=started?(ended-started)/1000:null};
}
export function reportDates(locale, timeZone) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short", timeZone });
  const day = new Intl.DateTimeFormat("en-CA", {
    year: "numeric", month: "2-digit", day: "2-digit", timeZone,
  });
  return {
    timeZone: date.resolvedOptions().timeZone,
    format: stamp => date.format(stamp),
    dayKey(stamp) {
      const fields = Object.fromEntries(day.formatToParts(stamp).map(part => [part.type, part.value]));
      return `${fields.year}-${fields.month}-${fields.day}`;
    },
  };
}

const searchText = value => value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
const utcDay = stamp => new Date(stamp).toISOString().slice(0, 10);

export function filterSessions(items, { query = "", status = "ALL", dates } = {}) {
  const text = searchText(query);
  const id = /^#?(\d+)$/.exec(text);
  return items.filter(row => {
    if (status !== "ALL" && row.status !== status) return false;
    if (!text) return true;
    if (id) return row.id === Number(id[1]);
    if (row.started === null) return false;
    const candidates = [new Date(row.started).toISOString(), dates?.format(row.started), dates?.dayKey(row.started)];
    return candidates.some(value => value && searchText(value).includes(text));
  });
}

export function savedAlertTotal(alerts) {
  const counts = Object.values(alerts);
  return counts.length ? counts.reduce((sum, count) => sum + count, 0) : null;
}

export function formatSessionDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const duration = Math.floor(seconds);
  return [Math.floor(duration / 3600), Math.floor(duration / 60) % 60, duration % 60]
    .map(unit => String(unit).padStart(2, "0")).join(":");
}

export function sessionSummary(items, dayKey = utcDay){
  const alerts={},days={};let duration=0,knownDurations=0;
  for(const row of items){
    if(row.durationSeconds!==null){duration+=row.durationSeconds;knownDurations++;}
    for(const [type,n] of Object.entries(row.alerts))alerts[type]=(alerts[type] || 0)+n;
    const total = savedAlertTotal(row.alerts);
    if (row.started !== null && total !== null) {
      const day = dayKey(row.started);
      days[day] = (days[day] || 0) + total;
    }
  }
  return {sessions:items.length,ended:items.filter(v=>v.status==='ENDED').length,durationSeconds:knownDurations?duration:null,
    knownDurations,alerts,days,coverage:null,safetyScore:null};
}
export function csvCell(value){
  const text=value===null || value===undefined?'':String(value);
  const safe=/^[\s]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)?"'"+text:text;
  return '"'+safe.replaceAll('"','""')+'"';
}
export function sessionsCsv(items){
  const columns=['session','started_utc','ended_utc','duration_seconds',...SESSION_ALERT_TYPES];
  const rows=items.map(row=>[row.id,row.started!==null?new Date(row.started).toISOString():null,row.ended!==null?new Date(row.ended).toISOString():null,
    row.durationSeconds,...SESSION_ALERT_TYPES.map(type=>row.alerts[type] ?? null)]);
  return '\uFEFF'+[columns,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n');
}
