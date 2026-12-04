import React from "react";

/**
 * Automotive cockpit metric readout card with tabular numerals and semantic tone.
 */
export function MetricCard({
  label,
  value,
  unit,
  detail,
  icon: Icon,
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
        {Icon && <Icon size={13} aria-hidden="true" />}
        <span>{label}</span>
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
