import { Component, Suspense } from "react";
import { useLocation } from "react-router-dom";
import "./RoutePage.css";

class PageErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="route-page-state" role="alert" data-testid="route-load-error">
          <h1>Chưa thể mở trang</h1>
          <p>Kiểm tra kết nối rồi tải lại trang. Phiên đăng nhập sẽ được máy chủ xác minh lại.</p>
          <button type="button" onClick={() => window.location.reload()}>Tải lại trang</button>
          <a href="/test3">Về cockpit DMS</a>
        </main>
      );
    }
    return this.props.children;
  }
}

/** A rejected import stays rejected in React.lazy; recovery is an explicit reload. */
export default function RoutePage({ children }) {
  const { pathname } = useLocation();
  return (
    <PageErrorBoundary key={pathname}>
      <Suspense fallback={<main className="route-page-state" role="status" aria-live="polite" data-testid="route-loading">Đang tải trang…</main>}>
        {children}
      </Suspense>
    </PageErrorBoundary>
  );
}
