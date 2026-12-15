import { Link } from "react-router-dom";
import { ArrowLeft, ScanLine } from "lucide-react";
import "./DmsAuth.css";

export default function DmsAuthFrame({ title, description, children }) {
  return (
    <main className="dms-auth-shell dms-driver-auth" lang="vi">
      <section className="dms-auth-card" aria-labelledby="dms-auth-title">
        <header className="dms-auth-header">
          <div className="dms-auth-topbar">
            <div className="dms-auth-brand">
              <span aria-hidden="true"><ScanLine size={21} /></span>
              <div>
                <strong>SafeDrive AI</strong>
                <small>Driver Monitoring Platform</small>
              </div>
            </div>
            <Link className="dms-auth-back" to="/">
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Trang chủ</span>
            </Link>
          </div>
          <h1 id="dms-auth-title">{title}</h1>
          {description && <p>{description}</p>}
        </header>
        {children}
      </section>
    </main>
  );
}
