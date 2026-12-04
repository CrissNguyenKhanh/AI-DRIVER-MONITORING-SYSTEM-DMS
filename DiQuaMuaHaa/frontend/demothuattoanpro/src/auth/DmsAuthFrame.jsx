import { ScanLine } from "lucide-react";
import "./DmsAuth.css";

export default function DmsAuthFrame({ title, description, children }) {
  return (
    <main className="dms-auth-shell dms-driver-auth" lang="vi">
      <section className="dms-auth-card" aria-labelledby="dms-auth-title">
        <header className="dms-auth-header">
          <div className="dms-auth-brand">
            <span><ScanLine size={23} aria-hidden="true" /></span>
            <strong>DMS</strong>
          </div>
          <h1 id="dms-auth-title">{title}</h1>
          {description && <p>{description}</p>}
        </header>
        {children}
      </section>
    </main>
  );
}
