import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, KeyRound } from "lucide-react";
import {
  createEnrollmentSubmissionManager,
  enrollmentErrorMessage,
  getStoredDmsDriver,
  validateDriverId,
} from "../utils/authApi.js";
import DmsAuthFrame from "./DmsAuthFrame.jsx";

export default function DmsEnrollmentPanel({
  apiBase,
  initialMessage = "",
  initialMessageType = "error",
  onAuthenticated,
}) {
  const [driverId, setDriverId] = useState(() => getStoredDmsDriver());
  const [enrollmentCode, setEnrollmentCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState(null);
  const [invalid, setInvalid] = useState(null);
  const driverInput = useRef(null);
  const codeInput = useRef(null);
  const managerRef = useRef(null);
  const notice = status || (initialMessage && { type: initialMessageType, message: initialMessage });

  useEffect(() => {
    const manager = createEnrollmentSubmissionManager();
    managerRef.current = manager;
    return () => {
      manager.cancel();
      managerRef.current = null;
    };
  }, []);

  async function submit(event) {
    event.preventDefault();
    const manager = managerRef.current;
    if (!manager || manager.pending) return;
    if (!validateDriverId(driverId)) {
      setInvalid("driver");
      setStatus({ type: "error", message: enrollmentErrorMessage("invalid_driver_id") });
      driverInput.current?.focus();
      return;
    }
    if (!enrollmentCode.trim()) {
      setInvalid("code");
      setStatus({ type: "error", message: "Nhập mã dùng một lần do quản trị viên cấp." });
      codeInput.current?.focus();
      return;
    }
    setInvalid(null);
    setShowCode(false);
    setSubmitting(true);
    setStatus({ type: "info", message: "Đang xác thực mã dùng một lần…" });
    try {
      const result = await manager.submit(apiBase, {
        driverId,
        enrollmentCode,
      });
      if (managerRef.current !== manager) return;
      if (!result.ok) {
        if (["invalid_enrollment_code", "enrollment_code_expired", "enrollment_code_used", "enrollment_code_replayed"].includes(result.code)) {
          setInvalid("code");
        } else if (result.code === "driver_id_mismatch" || result.code === "invalid_driver_id") {
          setInvalid("driver");
        }
        setStatus({ type: "error", message: result.message || enrollmentErrorMessage(result.code) });
        return;
      }
      setEnrollmentCode("");
      setStatus({ type: "success", message: result.message });
      onAuthenticated?.(result.principal);
    } catch (error) {
      if (managerRef.current === manager && error?.name !== "AbortError") {
        setStatus({ type: "error", message: "Yêu cầu đã bị gián đoạn. Hãy thử lại." });
      }
    } finally {
      if (managerRef.current === manager) setSubmitting(false);
    }
  }

  useEffect(() => {
    if (submitting) return;
    if (invalid === "driver") driverInput.current?.focus();
    if (invalid === "code") codeInput.current?.focus();
  }, [invalid, submitting]);

  function clearFieldError(field) {
    if (invalid !== field) return;
    setInvalid(null);
    setStatus(null);
  }

  return (
    <DmsAuthFrame title="Đăng nhập DMS" description="Dùng mã tài xế và mã dùng một lần do quản trị viên cấp.">
      <form onSubmit={submit} noValidate className="dms-auth-form" aria-busy={submitting}>
        <div className="dms-auth-field">
          <label htmlFor="dms-driver-id">Mã tài xế (Driver ID)</label>
          <input
            id="dms-driver-id"
            name="driverId"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            ref={driverInput}
            value={driverId}
            aria-invalid={invalid === "driver"}
            aria-describedby={invalid === "driver" ? "dms-signin-message" : undefined}
            onChange={(event) => { setDriverId(event.target.value); clearFieldError("driver"); }}
            disabled={submitting}
          />
        </div>
        <div className="dms-auth-field">
          <label htmlFor="dms-enrollment-code">Mã dùng một lần (Enrollment Code)</label>
          <div className="dms-auth-input-row">
            <input
              id="dms-enrollment-code"
              name="enrollmentCode"
              type={showCode ? "text" : "password"}
              autoComplete="one-time-code"
              required
              ref={codeInput}
              value={enrollmentCode}
              aria-invalid={invalid === "code"}
              aria-describedby={invalid === "code" ? "dms-signin-message" : undefined}
              onChange={(event) => { setEnrollmentCode(event.target.value); clearFieldError("code"); }}
              disabled={submitting}
            />
            <button
              className="dms-auth-button secondary dms-reveal-code"
              type="button"
              onClick={() => setShowCode((value) => !value)}
              aria-controls="dms-enrollment-code"
              aria-label={showCode ? "Ẩn mã" : "Hiện mã"}
              title={showCode ? "Ẩn mã" : "Hiện mã"}
              disabled={submitting}
            >
              {showCode ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {notice && (
          <div id="dms-signin-message" className={`dms-auth-status ${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>
            {notice.message}
          </div>
        )}
        <button className="dms-auth-button dms-signin-submit" type="submit" disabled={submitting}>
          {submitting ? "Đang xác thực…" : "Đăng nhập DMS"}
          <ArrowRight size={20} aria-hidden="true" />
        </button>
      </form>
      <footer className="dms-auth-help">
        <p>Liên hệ quản trị viên nếu bạn cần mã mới.</p>
        <Link className="dms-auth-link" to="/dms/admin/enrollment"><KeyRound size={16} aria-hidden="true" />Khu vực cấp mã quản trị</Link>
      </footer>
    </DmsAuthFrame>
  );
}
