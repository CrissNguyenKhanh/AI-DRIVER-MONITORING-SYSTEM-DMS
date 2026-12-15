import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  Radio,
  Slash,
} from "lucide-react";
import { resolveStatusSemantic } from "./semantics.js";

const TONE_ICONS = {
  normal: CheckCircle2,
  accent: Radio,
  info: Info,
  shadow: Info,
  warning: AlertTriangle,
  critical: AlertOctagon,
  disabled: Slash,
  unknown: HelpCircle,
};

/**
 * Semantic automotive status badge.
 * Always pairs color with an icon or status indicator and explicit text (never color-only).
 */
export function StatusBadge({
  status = "UNKNOWN",
  label,
  size = "md",
  dot = false,
  showIcon = true,
  className = "",
}) {
  const cfg = resolveStatusSemantic(status);
  const displayLabel = label || cfg.labelVi;
  const sizeClass = size === "sm" ? "sd-badge-sm" : size === "lg" ? "sd-badge-lg" : "";
  const Icon = TONE_ICONS[cfg.tone] || HelpCircle;
  const iconSize = size === "sm" ? 11 : 13;

  return (
    <span className={`sd-badge sd-badge-${cfg.tone} ${sizeClass} ${className}`.trim()}>
      {dot ? (
        <span className={`sd-status-dot sd-status-dot-${cfg.tone}`} aria-hidden="true" />
      ) : showIcon ? (
        <Icon size={iconSize} aria-hidden="true" />
      ) : null}
      <span>{displayLabel}</span>
    </span>
  );
}

export default StatusBadge;
