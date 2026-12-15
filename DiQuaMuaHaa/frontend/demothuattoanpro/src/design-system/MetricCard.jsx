import { createElement } from "react";
import StatusBadge from "./StatusBadge.jsx";

/**
 * Automotive cockpit metric readout card with tabular numerals and semantic tone.
 */
export function MetricCard({
  label,
  value,
  unit,
  detail,
  icon,
  badgeStatus,
  badgeLabel,
  tone = "default",
  unavailable = false,
  className = "",
}) {
  const toneClass = unavailable
    ? "sd-metric-unavailable"
    : tone !== "default"
      ? `sd-metric-${tone}`
      : "";

  return (
    <div className={`sd-metric ${toneClass} ${className}`.trim()}>
      <div className="sd-metric-label">
        {icon && createElement(icon, { size: 14, "aria-hidden": true })}
        <span>{label}</span>
        {badgeStatus && (
          <StatusBadge
            status={badgeStatus}
            label={badgeLabel}
            size="sm"
            className="ml-auto"
          />
        )}
      </div>
      <span className="sd-metric-value">
        {unavailable ? "—" : value}
        {!unavailable && unit ? <span className="sd-metric-unit">{unit}</span> : null}
      </span>
      {detail ? <span className="sd-metric-detail">{detail}</span> : null}
    </div>
  );
}

export default MetricCard;
