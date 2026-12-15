import { createElement, useRef, useState } from "react";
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
  MonitorSmartphone,
  Navigation2,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  Route,
  ScanLine,
  Settings,
  Shield,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { useLocale } from "./useLocale.js";
import { Drawer } from "../design-system/Primitives.jsx";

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
      { kind: "link", key: "smartDriving", to: "/smart-driving", icon: Navigation2, title: "Lái xe thông minh — Smart Driving Cockpit (Live DMS + ADAS Simulation)" },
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

const MOBILE_BOTTOM_ITEMS = [
  { key: "monitor", shortLabel: "Giám sát", icon: Gauge, blockedWhileDriving: false },
  { key: "calibration", shortLabel: "Chuẩn", icon: Crosshair, blockedWhileDriving: true },
  { key: "handControl", shortLabel: "Cử chỉ", icon: Hand, blockedWhileDriving: true },
  { key: "analytics", shortLabel: "Báo cáo", icon: BarChart3, blockedWhileDriving: true },
];
const MOBILE_PRIMARY_KEYS = new Set(MOBILE_BOTTOM_ITEMS.map((item) => item.key));

export default function CockpitNavigation({
  view,
  onNavigate,
  restricted,
  collapsed = false,
  onToggleCollapse,
  automotiveMode = false,
  onToggleAutomotive,
  onOpenMobileConnect,
  onOpenMobileDemoPreset,
}) {
  const { t } = useLocale();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const swipeStartX = useRef(null);

  const inSecondary = !MOBILE_PRIMARY_KEYS.has(view);

  function renderItem(item, { inDrawer = false } = {}) {
    const label = t(item.key);
    if (item.kind === "link") {
      return (
        <Link
          key={item.key}
          to={item.to}
          className="sd-nav-item"
          title={collapsed && !inDrawer ? label : item.title || label}
          data-tooltip={label}
          onClick={() => setDrawerOpen(false)}
        >
          {createElement(item.icon, { className: "v7-nav-icon", "aria-hidden": true, strokeWidth: 1.8 })}
          <span className="sd-nav-label">{label}</span>
        </Link>
      );
    }

    const active = item.key === view;
    if (inDrawer) {
      return (
        <button
          key={item.key}
          type="button"
          className={`sd-nav-item ${active ? "is-active" : ""}`}
          data-testid={`drawer-nav-${item.key}`}
          aria-current={active ? "page" : undefined}
          disabled={restricted && item.blockedWhileDriving}
          onClick={() => {
            onNavigate(item.key);
            setDrawerOpen(false);
          }}
        >
          {createElement(item.icon, { className: "v7-nav-icon", "aria-hidden": true, strokeWidth: 1.8 })}
          <span className="sd-nav-label">{label}</span>
        </button>
      );
    }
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
          setDrawerOpen(false);
        }}
      >
        {createElement(item.icon, { className: "v7-nav-icon", "aria-hidden": true, strokeWidth: 1.8 })}
        <span className="sd-nav-label">{label}</span>
      </button>
    );
  }

  return (
    <>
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

          <div className="sd-mobile-top-actions">
            {onOpenMobileDemoPreset && (
              <button
                type="button"
                className="sd-header-icon-btn sd-mobile-action-btn"
                data-testid="mobile-demo-preset-open"
                aria-label="Mobile Demo Preset (Standard)"
                title="Mobile Demo Preset (Standard)"
                onClick={onOpenMobileDemoPreset}
              >
                <SlidersHorizontal size={16} aria-hidden="true" />
              </button>
            )}
            {onToggleAutomotive && (
              <button
                type="button"
                className={`sd-header-icon-btn sd-mobile-action-btn ${automotiveMode ? "is-active" : ""}`}
                aria-label="Chế độ Màn hình Ô tô"
                title="Chế độ Màn hình Ô tô"
                onClick={onToggleAutomotive}
              >
                <MonitorSmartphone size={17} aria-hidden="true" />
              </button>
            )}
            {onOpenMobileConnect && (
              <button
                type="button"
                className="sd-header-icon-btn sd-mobile-action-btn"
                aria-label="Mở trên điện thoại (QR)"
                title="Mở trên điện thoại (QR)"
                onClick={onOpenMobileConnect}
              >
                <QrCode size={17} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="sd-header-icon-btn sd-mobile-action-btn"
              data-testid="mobile-drawer-open"
              aria-label="Mở menu điều hướng"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
            >
              <Menu size={18} aria-hidden="true" />
            </button>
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

        {/* Desktop grouped sidebar */}
        <div className="sd-sidebar-groups" id="cockpit-more-views">
          {NAV_GROUPS.map((group) => (
            <div key={group.id} className="sd-nav-group" role="group" aria-label={t(group.labelKey)}>
              <span className="sd-nav-group-label">{t(group.labelKey)}</span>
              <div className="sd-nav-group-items">{group.items.map((item) => renderItem(item))}</div>
            </div>
          ))}
        </div>
      </nav>

      {/* Fixed Mobile Bottom Navigation Bar (<1024px) */}
      <nav className="sd-mobile-bottom-nav" data-testid="mobile-bottom-nav" aria-label="Điều hướng nhanh di động">
        {MOBILE_BOTTOM_ITEMS.map((item) => {
          const active = item.key === view;
          const label = item.shortLabel || t(item.key);
          return (
            <button
              key={item.key}
              type="button"
              className={`sd-bottom-nav-btn ${active ? "is-active" : ""}`}
              data-testid={`mobile-nav-${item.key}`}
              aria-current={active ? "page" : undefined}
              disabled={restricted && item.blockedWhileDriving}
              onClick={() => onNavigate(item.key)}
            >
              {createElement(item.icon, { size: 19, "aria-hidden": true, strokeWidth: 1.9 })}
              <span>{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          className={`sd-bottom-nav-btn ${drawerOpen || inSecondary ? "is-active" : ""}`}
          data-testid="mobile-nav-menu"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
        >
          <Menu size={19} aria-hidden="true" strokeWidth={1.9} />
          <span>{t("more")}</span>
        </button>
      </nav>

      {/* Mobile / Tablet Slide-out Navigation Drawer (portaled to document.body) */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="SafeDrive AI · Điều hướng"
        side="left"
      >
        <div
          className="sd-mobile-drawer-content"
          data-testid="mobile-nav-drawer"
          onTouchStart={(e) => {
            swipeStartX.current = e.touches?.[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            const start = swipeStartX.current;
            const end = e.changedTouches?.[0]?.clientX ?? null;
            swipeStartX.current = null;
            if (start !== null && end !== null && start - end > 64) {
              setDrawerOpen(false);
            }
          }}
        >
          <div className="sd-drawer-quick-actions">
            {onOpenMobileDemoPreset && (
              <button
                type="button"
                className="button-secondary sd-drawer-quick-btn"
                data-testid="drawer-mobile-demo-preset"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenMobileDemoPreset();
                }}
              >
                <SlidersHorizontal size={16} aria-hidden="true" />
                Mobile Demo Preset (Standard)
              </button>
            )}
            {onToggleAutomotive && (
              <button
                type="button"
                className="button-primary sd-drawer-quick-btn"
                onClick={() => {
                  setDrawerOpen(false);
                  onToggleAutomotive();
                }}
              >
                <MonitorSmartphone size={16} aria-hidden="true" />
                {automotiveMode ? "Thoát Màn hình Ô tô" : "Chế độ Màn hình Ô tô"}
              </button>
            )}
            {onOpenMobileConnect && (
              <button
                type="button"
                className="button-secondary sd-drawer-quick-btn"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenMobileConnect();
                }}
              >
                <QrCode size={16} aria-hidden="true" />
                Mở trên điện thoại (QR)
              </button>
            )}
          </div>
          {NAV_GROUPS.map((group) => (
            <div key={group.id} className="sd-nav-group" role="group" aria-label={t(group.labelKey)}>
              <span className="sd-nav-group-label">{t(group.labelKey)}</span>
              <div className="sd-nav-group-items">
                {group.items.map((item) => renderItem(item, { inDrawer: true }))}
              </div>
            </div>
          ))}
        </div>
      </Drawer>
    </>
  );
}
