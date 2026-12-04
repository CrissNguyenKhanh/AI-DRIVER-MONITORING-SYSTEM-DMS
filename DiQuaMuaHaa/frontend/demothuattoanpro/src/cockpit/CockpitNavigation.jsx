import { createElement, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Crosshair,
  Gauge,
  History,
  KeyRound,
  Menu,
  ScanLine,
  Settings,
  Shield,
  UserRound,
} from "lucide-react";
import { useLocale } from "./useLocale.js";

const mainViews = [
  ["monitor", Gauge],
  ["driver", UserRound],
  ["sessions", History, true],
];
const moreViews = [
  ["analytics", BarChart3, true],
  ["calibration", Crosshair, true],
  ["privacy", Shield],
  ["settings", Settings],
  ["diagnostics", Activity, true],
];

export default function CockpitNavigation({ view, onNavigate, restricted }) {
  const { t } = useLocale();
  const [expanded, setExpanded] = useState(false);
  const inMore = moreViews.some(([key]) => key === view);

  function renderView([key, icon, blockedWhileDriving]) {
    return (
      <button
        key={key}
        type="button"
        data-testid={`nav-${key}`}
        aria-current={key === view ? "page" : undefined}
        disabled={restricted && blockedWhileDriving}
        onClick={() => {
          onNavigate(key);
          setExpanded(false);
        }}
      >
        {createElement(icon, { className: "v7-nav-icon", "aria-hidden": true, strokeWidth: 1.75 })}
        <span>{t(key)}</span>
      </button>
    );
  }

  return (
    <nav className="cockpit-rail" aria-label={t("navigation")}>
      <div className="cockpit-brand">
        <span className="cockpit-brand-mark">
          <ScanLine size={20} aria-hidden="true" />
        </span>
        <div className="cockpit-brand-copy">
          <strong>SafeDrive</strong>
          <span>DMS Cockpit</span>
        </div>
      </div>

      <div className="cockpit-nav-main">
        {mainViews.map(renderView)}
        <button
          className="cockpit-nav-more"
          type="button"
          aria-expanded={expanded}
          aria-controls="cockpit-more-views"
          data-current={inMore}
          onClick={() => setExpanded((value) => !value)}
        >
          <Menu className="v7-nav-icon" aria-hidden="true" strokeWidth={1.75} />
          <span>{t("more")}</span>
        </button>
      </div>

      <div className="cockpit-nav-secondary" id="cockpit-more-views" data-expanded={expanded}>
        {moreViews.map(renderView)}
        <Link to="/dms/admin/enrollment">
          <KeyRound className="v7-nav-icon" aria-hidden="true" strokeWidth={1.75} />
          <span>Admin</span>
        </Link>
        <Link to="/" className="cockpit-nav-home">
          <ArrowLeft className="v7-nav-icon" aria-hidden="true" strokeWidth={1.75} />
          <span>Trang chủ</span>
        </Link>
      </div>
    </nav>
  );
}
