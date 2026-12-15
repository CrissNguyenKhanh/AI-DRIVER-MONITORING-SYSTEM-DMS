import { useMemo, useState } from "react";
import { Check, Copy, QrCode, ShieldCheck, Smartphone, Wifi } from "lucide-react";
import { Modal } from "../design-system/Primitives.jsx";
import { encodeQrMatrix, qrSvgPath, sanitizeMobileLaunchUrl } from "../utils/qrSvg.js";

function initialMobileUrl() {
  if (typeof window === "undefined") return "https://192.168.1.10:5173/test3";
  const host = window.location.hostname;
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1";
  const port = window.location.port || "5173";
  const protocol = "https:";
  if (!isLoopback) {
    return `${protocol}//${host}:${port}/test3`;
  }
  try {
    const saved = window.localStorage.getItem("safedrive_lan_host");
    if (saved && /^[0-9a-zA-Z.-]+$/.test(saved.trim())) {
      return `${protocol}//${saved.trim()}:5173/test3`;
    }
  } catch {
    // ignore storage errors
  }
  return "https://10.100.86.245:5173/test3";
}

export default function MobileConnectModal({ open, onClose }) {
  const [urlInput, setUrlInput] = useState(initialMobileUrl);
  const [copied, setCopied] = useState(false);

  const safeUrl = useMemo(() => sanitizeMobileLaunchUrl(urlInput), [urlInput]);
  const qrData = useMemo(() => {
    if (!safeUrl) return null;
    try {
      const encoded = encodeQrMatrix(safeUrl);
      return { ...encoded, path: qrSvgPath(encoded.matrix) };
    } catch {
      return null;
    }
  }, [safeUrl]);

  const isLoopbackUrl = Boolean(safeUrl && /\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(safeUrl));

  function handleUrlChange(value) {
    setUrlInput(value);
    setCopied(false);
    try {
      const parsed = new URL(value.trim());
      if (parsed.hostname && !["127.0.0.1", "localhost"].includes(parsed.hostname)) {
        window.localStorage.setItem("safedrive_lan_host", parsed.hostname);
      }
    } catch {
      // keep typing freely
    }
  }

  async function handleCopy() {
    if (!safeUrl || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(safeUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Mở SafeDrive trên điện thoại (Wi-Fi LAN)"
      subtitle="Quét mã QR hoặc nhập URL HTTPS cùng mạng Wi-Fi. Mã QR tuyệt đối không chứa token, mật khẩu hay mã bí mật."
      size="md"
    >
      <div data-testid="mobile-connect-modal" style={{ display: "grid", gap: 14 }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "auto minmax(0, 1fr)",
            gap: 16,
            alignItems: "center",
            padding: 14,
            borderRadius: 12,
            border: "1px solid var(--sd-border, #283544)",
            background: "rgba(11, 16, 24, 0.72)",
          }}
        >
          <div
            style={{
              width: 148,
              height: 148,
              padding: 10,
              borderRadius: 10,
              background: "#FFFFFF",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            {qrData ? (
              <svg
                data-testid="mobile-lan-qr-svg"
                viewBox={`-2 -2 ${qrData.size + 4} ${qrData.size + 4}`}
                width="128"
                height="128"
                role="img"
                aria-label={`Mã QR mở ${safeUrl}`}
                shapeRendering="crispEdges"
              >
                <rect x="-2" y="-2" width={qrData.size + 4} height={qrData.size + 4} fill="#FFFFFF" />
                <path d={qrData.path} fill="#0B1018" />
              </svg>
            ) : (
              <div style={{ color: "#475569", textAlign: "center", fontSize: "0.75rem" }}>
                <QrCode size={28} style={{ margin: "0 auto 6px" }} />
                Nhập URL HTTPS hợp lệ
              </div>
            )}
          </div>

          <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
            <label style={{ display: "grid", gap: 4, fontSize: "0.78rem", color: "var(--sd-text-secondary, #a0aec0)" }}>
              <span>Địa chỉ HTTPS mạng LAN (không dùng 127.0.0.1 trên điện thoại)</span>
              <input
                type="url"
                data-testid="mobile-lan-url-input"
                value={urlInput}
                onChange={(e) => handleUrlChange(e.target.value)}
                placeholder="https://10.100.86.245:5173/test3"
                style={{
                  width: "100%",
                  minHeight: 40,
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--sd-border, #283544)",
                  background: "var(--sd-bg-surface, #121a25)",
                  color: "var(--sd-text-primary, #f1f5f9)",
                  fontSize: "0.84rem",
                  fontFamily: "var(--sd-font-mono, monospace)",
                }}
              />
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button
                type="button"
                className="button-secondary sd-btn-sm"
                disabled={!safeUrl}
                onClick={() => void handleCopy()}
              >
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {copied ? "Đã sao chép URL" : "Sao chép URL"}
              </button>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  fontSize: "0.74rem",
                  color: "var(--sd-accent, #55d6be)",
                }}
              >
                <ShieldCheck size={14} aria-hidden="true" /> Không chứa token / secret
              </span>
            </div>
            {isLoopbackUrl && (
              <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--sd-warning, #fbbf24)" }}>
                Lưu ý: Điện thoại không thể mở <code>127.0.0.1</code> của laptop. Hãy đổi sang IP Wi-Fi của laptop (ví dụ <code>10.100.86.245</code>).
              </p>
            )}
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gap: 8,
            padding: 12,
            borderRadius: 10,
            border: "1px solid rgba(40, 53, 68, 0.7)",
            background: "rgba(18, 26, 37, 0.6)",
            fontSize: "0.8rem",
            color: "var(--sd-text-secondary, #a0aec0)",
            lineHeight: 1.5,
          }}
        >
          <strong style={{ color: "var(--sd-text-primary, #f1f5f9)", display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Wifi size={15} aria-hidden="true" /> Hướng dẫn kết nối điện thoại Android / iPhone
          </strong>
          <ol style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
            <li>Khởi động laptop với LAN HTTPS proxy: <code>powershell -ExecutionPolicy Bypass -File scripts\Start-DmsDevelopment.ps1 -NoExternalIntegrations -EnableLan</code></li>
            <li>Kết nối điện thoại và laptop vào <strong>cùng mạng Wi-Fi</strong>. API và Socket.IO đi qua same-origin HTTPS proxy (<code>:5173</code>); Flask (<code>:8000</code>) và MySQL (<code>:3306</code>) vẫn giữ an toàn trên <code>127.0.0.1</code>.</li>
            <li>Mở URL trên trình duyệt điện thoại, xác nhận chứng chỉ HTTPS cục bộ (hoặc dùng <code>mkcert</code>) để bật <strong>Secure Context</strong> cho camera trước (<code>getUserMedia</code>).</li>
            <li><Smartphone size={13} style={{ verticalAlign: "-2px", marginRight: 4 }} aria-hidden="true" />Đăng nhập bằng mã cấp quyền DMS hợp lệ, chọn chế độ <strong>Eco / Standard</strong> cho thiết bị yếu và xoay ngang để bật <strong>Màn hình Ô tô (Automotive Display)</strong>.</li>
          </ol>
        </div>
      </div>
    </Modal>
  );
}
