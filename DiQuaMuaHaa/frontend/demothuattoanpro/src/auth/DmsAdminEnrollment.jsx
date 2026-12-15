import React, { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { KeyRound, ShieldAlert } from "lucide-react";
import { getDmsApiBase } from "../config/apiEndpoints.js";
import {
  createDmsAdminSession,
  createDriverEnrollmentCode,
  validateDriverId,
} from "../utils/authApi.js";
import "./DmsAuth.css";
import { requestIdentityJson } from "../utils/identityEnrollmentApi.js";

const API_BASE = getDmsApiBase();

export default function DmsAdminEnrollment() {
  const adminTokenRef = useRef("");
  const [bootstrapSecret, setBootstrapSecret] = useState("");
  const [driverId, setDriverId] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [issued, setIssued] = useState(null);
  const [status, setStatus] = useState(null);
  const [challengeId, setChallengeId] = useState("");
  const [challenge, setChallenge] = useState(null);
  const actionRef = useRef(false);

  async function authorizationAction(decision) {
    if (actionRef.current || !adminTokenRef.current || !challengeId.trim()) return;
    actionRef.current = true;
    setLoading(true);
    try {
      const root = `${API_BASE}/api/admin/authorization/challenge/${encodeURIComponent(challengeId.trim())}`;
      const result = await requestIdentityJson(decision ? `${root}/decision` : root, {
        method: decision ? "POST" : "GET",
        headers: { Authorization: `Bearer ${adminTokenRef.current}`, "Content-Type": "application/json" },
        ...(decision ? { body: JSON.stringify({ decision }) } : {}),
      });
      if (!result.ok) {
        if ([401, 403].includes(result.status)) {
          adminTokenRef.current = "";
          setAuthenticated(false);
        }
        throw Error(result.data?.error || result.data?.code || "Không thể xử lý phê duyệt.");
      }
      if (!decision) setChallenge(result.data);
      else {
        setChallenge(null);
        setStatus({ type: "success", message: `Server xác nhận yêu cầu đã ${result.data.status}.` });
      }
    } catch (error) {
      setStatus({ type: "error", message: error.message });
    } finally {
      actionRef.current = false;
      setLoading(false);
    }
  }

  async function authenticate(event) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setStatus({ type: "info", message: "Đang xác thực quản trị viên…" });
    try {
      const result = await createDmsAdminSession(API_BASE, bootstrapSecret);
      setBootstrapSecret("");
      if (!result.ok || !result.data?.access_token) {
        adminTokenRef.current = "";
        setAuthenticated(false);
        setStatus({ type: "error", message: result.message });
        return;
      }
      adminTokenRef.current = result.data.access_token;
      setAuthenticated(true);
      setStatus({ type: "success", message: result.message });
    } finally {
      setLoading(false);
    }
  }

  async function issueCode(event) {
    event.preventDefault();
    if (loading) return;
    if (!validateDriverId(driverId)) {
      setStatus({ type: "error", message: "Driver ID không hợp lệ." });
      return;
    }
    setIssued(null);
    setLoading(true);
    setStatus({ type: "info", message: "Đang tạo mã một lần…" });
    try {
      const result = await createDriverEnrollmentCode(API_BASE, {
        adminToken: adminTokenRef.current,
        driverId,
      });
      if (!result.ok) {
        if (result.status === 401 || result.status === 403) {
          adminTokenRef.current = "";
          setAuthenticated(false);
        }
        setStatus({ type: "error", message: result.message });
        return;
      }
      setIssued(result.data);
      setStatus({ type: "success", message: result.message });
    } finally {
      setLoading(false);
    }
  }

  async function copyCode() {
    if (!issued?.enrollment_code) return;
    try {
      await navigator.clipboard.writeText(issued.enrollment_code);
      setStatus({ type: "success", message: "Đã sao chép mã. Không dán mã vào URL hoặc log." });
    } catch {
      setStatus({ type: "error", message: "Không thể sao chép tự động. Hãy chọn và sao chép thủ công." });
    }
  }

  return (
    <main className="dms-auth-shell">
      <section className="dms-auth-card" aria-labelledby="dms-admin-title">
        <div className="dms-admin-badge">
          <ShieldAlert size={14} aria-hidden="true" />
          <span>DMS ADMIN · SENSITIVE</span>
        </div>

        <h1 id="dms-admin-title">Cấp Enrollment Code</h1>
        <p className="dms-auth-subtitle">
          Bootstrap secret và admin token chỉ nằm trong bộ nhớ của tab này, không được lưu vào URL, localStorage hoặc sessionStorage.
        </p>

        {!authenticated ? (
          <form onSubmit={authenticate}>
            <label className="dms-auth-field">
              <span>Bootstrap secret</span>
              <input
                type="password"
                autoComplete="off"
                value={bootstrapSecret}
                onChange={(event) => setBootstrapSecret(event.target.value)}
                disabled={loading}
              />
            </label>
            <button className="dms-auth-button" type="submit" disabled={loading || !bootstrapSecret}>
              <KeyRound size={16} aria-hidden="true" />
              <span>{loading ? "Đang xác thực…" : "Xác thực quản trị viên"}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={issueCode}>
            <label className="dms-auth-field">
              <span>Driver ID cần cấp mã</span>
              <input value={driverId} onChange={(event) => setDriverId(event.target.value)} disabled={loading} autoFocus />
            </label>
            <button className="dms-auth-button" type="submit" disabled={loading}>
              {loading ? "Đang tạo mã…" : "Tạo mã một lần"}
            </button>
          </form>
        )}

        {issued && (
          <div className="dms-admin-issued">
            <div className="dms-admin-code" aria-label="Enrollment Code được cấp">
              {issued.enrollment_code}
            </div>
            <p className="dms-admin-meta">
              Driver: <strong>{issued.driver_id}</strong>
              <br />
              Hết hạn: <strong>{issued.expires_at}</strong>
            </p>
            <button className="dms-auth-button secondary" type="button" onClick={copyCode}>
              Sao chép mã
            </button>
          </div>
        )}

        {authenticated && (
          <section className="dms-admin-section">
            <h2>Phê duyệt yêu cầu tài xế</h2>
            <p className="dms-auth-subtitle">
              Dùng khi Telegram chưa sẵn sàng. Xem đúng tài xế và mục đích trước khi quyết định.
            </p>
            <label className="dms-auth-field">
              <span>Mã yêu cầu (challenge ID)</span>
              <input
                value={challengeId}
                onChange={(event) => {
                  setChallengeId(event.target.value);
                  setChallenge(null);
                }}
                disabled={loading}
              />
            </label>
            <button
              className="dms-auth-button secondary"
              type="button"
              disabled={loading || !challengeId.trim()}
              onClick={() => authorizationAction()}
            >
              Xem yêu cầu
            </button>
            {challenge && (
              <div className="dms-auth-status info">
                <p>
                  Driver: <strong>{challenge.driver_id}</strong>
                  <br />
                  Mục đích: <strong>{challenge.purpose}</strong>
                  <br />
                  Trạng thái: {challenge.status}
                  <br />
                  Hết hạn: {challenge.expires_at}
                </p>
                <div className="dms-auth-actions">
                  <button
                    className="dms-auth-button"
                    type="button"
                    disabled={loading || challenge.status !== "pending"}
                    onClick={() => authorizationAction("approve")}
                  >
                    Phê duyệt đúng yêu cầu này
                  </button>
                  <button
                    className="dms-auth-button secondary"
                    type="button"
                    disabled={loading || challenge.status !== "pending"}
                    onClick={() => authorizationAction("reject")}
                  >
                    Từ chối
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {status && (
          <div className={`dms-auth-status ${status.type}`} role="status" aria-live="polite">
            {status.message}
          </div>
        )}

        <p className="dms-auth-footer">
          <Link className="dms-auth-link" to="/test5">
            Quay lại đăng nhập/đăng ký DMS
          </Link>
        </p>
      </section>
    </main>
  );
}
