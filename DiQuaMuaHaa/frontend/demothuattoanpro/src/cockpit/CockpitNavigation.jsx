import { createElement, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Car,
  Cpu,
  Crosshair,
  Gauge,
  Hand,
  History,
  KeyRound,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  ScanLine,
  Settings,
  Shield,
  UserRound,
} from "lucide-react";
import { useLocale } from "./useLocale.js";

const NAV_GROUPS = [
  {
    id: "workspace",
    labelKey: "navGroupWorkspace",
    items: [
      { kind: "view", key: "monitor", icon: Gauge, blockedWhileDriving: false },
      { kind: "view", key: "driver", icon: UserRound, blockedWhileDriving: false },
      { kind: "view", key: "sessions", icon: History, blockedWhileDriving: true },
      { kind: "view", key: "analytics", icon: BarChart3, blockedWhileDriving: true },
    ],
  },
  {
    id: "ai",
    labelKey: "navGroupAi",
    items: [
      { kind: "view", key: "calibration", icon: Crosshair, blockedWhileDriving: true },
      { kind: "view", key: "testCenter", icon: Cpu, blockedWhileDriving: true },
      { kind: "view", key: "handControl", icon: Hand, blockedWhileDriving: true },
      { kind: "view", key: "diagnostics", icon: Activity, blockedWhileDriving: true },
    ],
  },
  {
    id: "sim",
    labelKey: "navGroupSim",
    items: [
      { kind: "link", key: "adasSim", to: "/adas-simulation", icon: Route, title: "ADAS Road Video Simulation (Simulation Only)" },
      { kind: "link", key: "roadSim", to: "/demo/road-driving", icon: Car, title: "Road Driving Simulation (Simulation Only)" },
    ],
  },
  {
    id: "system",
    labelKey: "navGroupSystem",
    items: [
      { kind: "view", key: "privacy", icon: Shield, blockedWhileDriving: false },
      { kind: "view", key: "settings", icon: Settings, blockedWhileDriving: false },
      { kind: "link", key: "adminArea", to: "/dms/admin/enrollment", icon: KeyRound },
      { kind: "link", key: "homePage", to: "/", icon: ArrowLeft },
    ],
  },
];

const MOBILE_PRIMARY_KEYS = new Set(["monitor", "driver", "sessions"]);

export default function CockpitNavigation({
  view,
  onNavigate,
  restricted,
  collapsed = false,
  onToggleCollapse,
}) {
  const { t } = useLocale();
  const [mobileExpanded, setMobileExpanded] = useState(false);

  const primaryItems = NAV_GROUPS[0].items.filter((item) => MOBILE_PRIMARY_KEYS.has(item.key));
  const inSecondary = !MOBILE_PRIMARY_KEYS.has(view);

  function renderItem(item) {
    const label = t(item.key);
    if (item.kind === "link") {
      return (
        <Link
          key={item.key}
          to={item.to}
          className="sd-nav-item"
          title={collapsed ? label : item.title || label}
          data-tooltip={label}
        >
          {createElement(item.icon, { className: "v7-nav-icon", "aria-hidden": true, strokeWidth: 1.8 })}
          <span className="sd-nav-label">{label}</span>
        </Link>
      );
    }

    const active = item.key === view;
    return (
      <button
        key={item.key}
        type="button"
        className={`sd-nav-item ${active ? "is-active" : ""}`}
        data-testid={`nav-${item.key}`}
        aria-current={active ? "page" : undefined}
        disabled={restricted && item.blockedWhileDriving}
        title={collapsed ? label : undefined}
        data-tooltip={label}
        onClick={() => {
          onNavigate(item.key);
          setMobileExpanded(false);
        }}
      >
        {createElement(item.icon, { className: "v7-nav-icon", "aria-hidden": true, strokeWidth: 1.8 })}
        <span className="sd-nav-label">{label}</span>
      </button>
    );
  }

  return (
    <nav
      className={`cockpit-rail sd-cockpit-sidebar ${collapsed ? "is-collapsed" : ""}`}
      data-collapsed={collapsed}
      aria-label={t("navigation")}
    >
      <div className="sd-sidebar-top">
        <div className="cockpit-brand">
          <span className="cockpit-brand-mark" aria-hidden="true">
            <ScanLine size={19} />
          </span>
          <div className="cockpit-brand-copy">
            <strong>SafeDrive AI</strong>
            <span>DMS Cockpit</span>
          </div>
        </div>
        {onToggleCollapse && (
          <button
            type="button"
            className="sd-sidebar-collapse-btn"
            data-testid="sidebar-collapse-toggle"
            aria-label={t(collapsed ? "expandSidebar" : "collapseSidebar")}
            title={t(collapsed ? "expandSidebar" : "collapseSidebar")}
            onClick={onToggleCollapse}
          >
            {collapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
          </button>
        )}
      </div>

      {/* Mobile compact quick bar */}
      <div className="cockpit-nav-main sd-mobile-nav-bar">
        {primaryItems.map(renderItem)}
        <button
          className="cockpit-nav-more sd-nav-item"
          type="button"
          aria-expanded={mobileExpanded}
          aria-controls="cockpit-more-views"
          data-current={inSecondary}
          onClick={() => setMobileExpanded((value) => !value)}
        >
          <Menu className="v7-nav-icon" aria-hidden="true" strokeWidth={1.8} />
          <span className="sd-nav-label">{t("more")}</span>
        </button>
      </div>

      {/* Grouped desktop sidebar & expandable mobile drawer */}
      <div className="sd-sidebar-groups" id="cockpit-more-views" data-expanded={mobileExpanded}>
        {NAV_GROUPS.map((group) => (
          <div key={group.id} className="sd-nav-group" role="group" aria-label={t(group.labelKey)}>
            <span className="sd-nav-group-label">{t(group.labelKey)}</span>
            <div className="sd-nav-group-items">{group.items.map(renderItem)}</div>
          </div>
        ))}
      </div>
    </nav>
  );
}
