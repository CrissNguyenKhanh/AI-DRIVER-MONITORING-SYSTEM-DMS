/**
 * Reusable SafeDrive Application Shell primitives (AppShell, Sidebar, Header).
 */

export function AppShell({ sidebar, header, children, className = "", ...props }) {
  return (
    <main className={`sd-app-shell ${className}`.trim()} {...props}>
      {sidebar}
      <div className="sd-app-main">
        {header}
        <div className="sd-app-content">{children}</div>
      </div>
    </main>
  );
}

export function Sidebar({ collapsed = false, ariaLabel = "Điều hướng hệ thống", header, footer, children, className = "" }) {
  return (
    <nav
      className={`sd-sidebar ${collapsed ? "is-collapsed" : ""} ${className}`.trim()}
      data-collapsed={collapsed}
      aria-label={ariaLabel}
    >
      {header}
      <div className="sd-sidebar-body">{children}</div>
      {footer}
    </nav>
  );
}

export function Header({ left, center, right, className = "" }) {
  return (
    <header className={`sd-top-header ${className}`.trim()}>
      <div className="sd-top-header-left">{left}</div>
      {center && <div className="sd-top-header-center">{center}</div>}
      {right && <div className="sd-top-header-right">{right}</div>}
    </header>
  );
}

export default AppShell;
