import { createElement, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Inbox,
  Info,
  Loader2,
  X,
} from "lucide-react";
import StatusBadge from "./StatusBadge.jsx";

export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  children,
  ...props
}) {
  const sizeClass = size === "sm" ? "sd-btn-sm" : size === "lg" ? "sd-btn-lg" : "";
  return (
    <button
      type={type}
      className={`sd-btn sd-btn-${variant} ${sizeClass} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}

export function IconButton({
  variant = "ghost",
  size = "md",
  className = "",
  label,
  title,
  children,
  ...props
}) {
  const sizeClass = size === "sm" ? "sd-btn-sm" : "";
  return (
    <button
      type="button"
      aria-label={label}
      title={title || label}
      className={`sd-btn sd-btn-${variant} sd-btn-icon ${sizeClass} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}

export function PageHeader({ kicker, title, description, actions, className = "" }) {
  return (
    <header className={`sd-page-header ${className}`.trim()}>
      <div>
        {kicker && <span className="sd-page-header-kicker">{kicker}</span>}
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="sd-page-header-actions">{actions}</div>}
    </header>
  );
}

const ALERT_ICONS = {
  info: Info,
  normal: CheckCircle2,
  warning: AlertTriangle,
  critical: AlertOctagon,
};

export function AlertBanner({
  tone = "info",
  title,
  description,
  action,
  role,
  className = "",
  children,
}) {
  const Icon = ALERT_ICONS[tone] || Info;
  return (
    <div
      className={`sd-alert sd-alert-${tone} ${className}`.trim()}
      role={role || (tone === "critical" || tone === "warning" ? "alert" : "status")}
    >
      <Icon size={17} className="sd-alert-icon" aria-hidden="true" />
      <div className="sd-alert-body">
        {title && <strong className="sd-alert-title">{title}</strong>}
        {description && <p className="sd-alert-desc">{description}</p>}
        {children}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}

export function EmptyState({ icon = Inbox, title, description, action, className = "" }) {
  return (
    <div className={`sd-state-box ${className}`.trim()} role="status">
      <span className="sd-state-box-icon" aria-hidden="true">
        {createElement(icon, { size: 20 })}
      </span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}

export function LoadingState({ label = "Đang tải dữ liệu…", rows = 0, className = "" }) {
  if (rows > 0) {
    return (
      <div className={`grid gap-2 ${className}`.trim()} role="status" aria-label={label}>
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="sd-skeleton" style={{ height: 36 }} />
        ))}
      </div>
    );
  }
  return (
    <div className={`sd-state-box ${className}`.trim()} role="status">
      <span className="sd-state-box-icon" aria-hidden="true">
        <Loader2 size={20} className="animate-spin" />
      </span>
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({ title = "Không thể tải dữ liệu", description, action, className = "" }) {
  return (
    <div className={`sd-state-box is-error ${className}`.trim()} role="alert">
      <span className="sd-state-box-icon" aria-hidden="true">
        <AlertOctagon size={20} />
      </span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}

export function Tooltip({ text, children }) {
  return (
    <span className="sd-tooltip-wrap">
      {children}
      <span className="sd-tooltip-bubble" role="tooltip">
        {text}
      </span>
    </span>
  );
}

export function Tabs({ items, activeId, onChange, ariaLabel = "Chuyển mục", className = "" }) {
  return (
    <div className={`sd-tabs ${className}`.trim()} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            className={`sd-tab ${active ? "is-active" : ""}`}
            onClick={() => onChange(item.id)}
          >
            {Icon && <Icon size={14} aria-hidden="true" />}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled = false, id, className = "" }) {
  return (
    <label htmlFor={id} className={`sd-toggle ${className}`.trim()}>
      <input
        id={id}
        type="checkbox"
        checked={Boolean(checked)}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function Select({ label, id, value, onChange, options = [], disabled = false, className = "" }) {
  return (
    <label htmlFor={id} className={`sd-field ${className}`.trim()}>
      {label && <span className="sd-field-label">{label}</span>}
      <select
        id={id}
        className="sd-select"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ProgressIndicator({ label, value = 0, tone = "accent", valueLabel, className = "" }) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div className={`sd-progress ${className}`.trim()}>
      {(label || valueLabel) && (
        <div className="sd-progress-head">
          <span>{label}</span>
          <strong className="sd-tabular">{valueLabel ?? `${Math.round(pct)}%`}</strong>
        </div>
      )}
      <div className="sd-progress-bar" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className={`sd-progress-fill is-${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Modal({ open, onClose, title, children, maxWidth = 720, testId }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const content = (
    <div
      className="sd-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <section
        className="sd-modal"
        style={{ width: `min(100%, ${maxWidth}px)` }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
      >
        <header className="sd-modal-header">
          <h2>{title}</h2>
          <IconButton label="Đóng hộp thoại" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </IconButton>
        </header>
        <div>{children}</div>
      </section>
    </div>
  );
  return typeof document !== "undefined" && document.body ? createPortal(content, document.body) : content;
}

export function Drawer({ open, onClose, title, children, testId }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const content = (
    <div
      className="sd-drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <aside className="sd-drawer" role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
        <header className="sd-drawer-header">
          <h2>{title}</h2>
          <IconButton label="Đóng bảng" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </IconButton>
        </header>
        <div>{children}</div>
      </aside>
    </div>
  );
  return typeof document !== "undefined" && document.body ? createPortal(content, document.body) : content;
}

export function DataTable({ columns = [], rows = [], rowKey, ariaLabel = "Bảng dữ liệu", emptyText = "Chưa có dữ liệu." }) {
  if (!rows.length) {
    return <EmptyState title={emptyText} />;
  }
  return (
    <div className="sd-table-wrap">
      <table className="sd-table" aria-label={ariaLabel}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} scope="col">
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey ? rowKey(row, index) : index}>
              {columns.map((col) => (
                <td key={col.key}>{col.render ? col.render(row) : row[col.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Timeline({ items = [], emptyText = "Chưa có sự kiện nào." }) {
  if (!items.length) {
    return <p className="sd-metric-detail">{emptyText}</p>;
  }
  return (
    <ol className="sd-timeline">
      {items.map((item) => (
        <li key={item.id} className="sd-timeline-item">
          <span className={`sd-timeline-dot ${item.tone || "unknown"}`} aria-hidden="true" />
          <div>
            {item.time && <time className="sd-metric-detail sd-tabular">{item.time}</time>}
            <div className="sd-alert-title">{item.title}</div>
            {item.detail && <div className="sd-alert-desc">{item.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ModelStatusCard({
  title,
  subtitle,
  icon,
  status = "UNKNOWN",
  statusLabel,
  version,
  alertAuthorized = false,
  children,
  className = "",
  testId,
}) {
  return (
    <article className={`sd-model-card ${className}`.trim()} data-testid={testId}>
      <header className="sd-card-header" style={{ marginBottom: 0 }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0 }}>
          {icon && (
            <span className="sd-state-box-icon" style={{ width: 34, height: 34 }} aria-hidden="true">
              {createElement(icon, { size: 17 })}
            </span>
          )}
          <div style={{ minWidth: 0 }}>
            <strong style={{ display: "block", fontSize: "0.94rem", color: "var(--sd-text-primary)" }}>{title}</strong>
            {subtitle && <small style={{ color: "var(--sd-text-secondary)", fontSize: "0.75rem" }}>{subtitle}</small>}
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end" }}>
          {version && <StatusBadge status="ACTIVE" label={`v${version}`} size="sm" showIcon={false} />}
          <StatusBadge status={status} label={statusLabel} size="sm" />
          <StatusBadge
            status={alertAuthorized ? "NORMAL" : "SHADOW"}
            label={alertAuthorized ? "Alert Auth: ON" : "Shadow Only"}
            size="sm"
          />
        </div>
      </header>
      {children}
    </article>
  );
}

export function CameraPanel({ title, icon, statusBadge, headerActions, footer, children, className = "", labelledBy }) {
  return (
    <section className={`monitor-camera-card ${className}`.trim()} aria-labelledby={labelledBy}>
      <header className="camera-card-header">
        {icon && (
          <span className="camera-card-icon" aria-hidden="true">
            {createElement(icon, { size: 17 })}
          </span>
        )}
        <h2 id={labelledBy}>{title}</h2>
        {headerActions}
        {statusBadge}
      </header>
      {children}
      {footer && <div className="camera-card-actions">{footer}</div>}
    </section>
  );
}
