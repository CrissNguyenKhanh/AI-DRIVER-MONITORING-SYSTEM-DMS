import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { getDmsApiBase } from "../config/apiEndpoints.js";
import { DMS_AUTH_DRIVER_KEY, DMS_AUTH_TOKEN_KEY, getDmsAuthToken, logoutDmsSession, validateDmsSession } from "../utils/authApi.js";
import DmsAuthFrame from "./DmsAuthFrame.jsx";
import DmsEnrollmentPanel from "./DmsEnrollmentPanel.jsx";
import { DmsSessionContext } from "./DmsSessionContext.js";

const API_BASE = getDmsApiBase();
export default function DmsProtectedRoute({ children, hideSessionBar = false }) {
  const [session, setSession] = useState({ state: "checking", principal: null });
  const [logoutLoading, setLogoutLoading] = useState(false);
  const controllerRef = useRef(null);
  const loggingOut = useRef(false);
  const cleanupRef = useRef(new Set());
  const registerCleanup = useCallback(callback => {
    cleanupRef.current.add(callback);
    return () => cleanupRef.current.delete(callback);
  }, []);

  const checkSession = useCallback(async ({ quiet = false } = {}) => {
    if (loggingOut.current || (quiet && !getDmsAuthToken())) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    if (!quiet) setSession((current) => ({ ...current, state: "checking" }));
    try {
      const result = await validateDmsSession(API_BASE, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setSession({
        state: result.state,
        principal: result.principal || null,
        message: result.message || "",
      });
    } catch (error) {
      if (!controller.signal.aborted && error?.name !== "AbortError") {
        setSession({ state: "unavailable", principal: null, message: "Không thể kiểm tra phiên DMS." });
      }
    }
  }, []);

  useEffect(() => {
    checkSession();
    const onFocus = () => checkSession({ quiet: true });
    const onStorage = event => {
      if (!event.key || event.key === DMS_AUTH_TOKEN_KEY || event.key === DMS_AUTH_DRIVER_KEY) checkSession();
    };
    const timer = setInterval(onFocus, 30000);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    window.addEventListener("storage", onStorage);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      window.removeEventListener("storage", onStorage);
      controllerRef.current?.abort();
    };
  }, [checkSession]);

  const logout = useCallback(async () => {
    if (loggingOut.current) return;
    loggingOut.current = true;
    const token = getDmsAuthToken();
    controllerRef.current?.abort();
    setLogoutLoading(true);
    let serverNotified = false;
    try {
      await Promise.allSettled([...cleanupRef.current].map(callback => Promise.resolve().then(callback)));
      ({ serverNotified } = await logoutDmsSession(API_BASE, { token }));
    } finally {
      loggingOut.current = false;
      setLogoutLoading(false);
      const currentToken = getDmsAuthToken();
      if (currentToken && currentToken !== token) {
        void checkSession();
      } else {
        const confirmed = !token || serverNotified;
        setSession({
          state: "missing", principal: null, messageType: confirmed ? "success" : "info",
          message: confirmed ? "Đã đăng xuất khỏi DMS."
            : "Đã đăng xuất trên thiết bị này. Máy chủ chưa xác nhận thu hồi phiên.",
        });
      }
    }
  }, [checkSession]);

  const invalidate = useCallback((message = "Phiên DMS đã hết hạn hoặc bị thu hồi.") => {
    controllerRef.current?.abort();
    setSession({ state: "expired", principal: null, message });
  }, []);
  const contextValue = useMemo(() => ({
    principal: session.principal,
    invalidate,
    registerCleanup,
    logout,
    logoutLoading,
  }), [invalidate, registerCleanup, session.principal, logout, logoutLoading]);

  if (session.state === "checking") {
    return <DmsAuthFrame title="Đang kiểm tra phiên DMS"><p role="status">Đang chờ máy chủ xác nhận đăng nhập.</p></DmsAuthFrame>;
  }
  if (session.state === "unavailable") {
    return (
      <DmsAuthFrame title="Chưa thể xác minh phiên" description="DMS sẽ kiểm tra lại phiên khi thiết bị có mạng.">
        <div className="dms-auth-status info" role="status">{session.message}</div>
        <div className="dms-auth-actions">
          <button className="dms-auth-button dms-signin-submit" type="button" onClick={() => checkSession()}>
            Thử lại <RefreshCw size={18} aria-hidden="true" />
          </button>
        </div>
      </DmsAuthFrame>
    );
  }
  if (session.state !== "authenticated") {
    return (
      <DmsEnrollmentPanel
        apiBase={API_BASE}
        initialMessage={session.message}
        initialMessageType={session.messageType}
        onAuthenticated={(principal) => setSession({ state: "authenticated", principal })}
      />
    );
  }
  return (
    <DmsSessionContext.Provider value={contextValue}>
      {!hideSessionBar && <div className="dms-session-bar" role="status">
        <span>DMS V7 · App session: {session.principal?.driver_id} · Prototype</span>
        <button className="dms-auth-button secondary" type="button" disabled={logoutLoading} onClick={logout}>
          {logoutLoading ? "Đang đăng xuất…" : "Đăng xuất DMS"}
        </button>
      </div>}
      {children}
    </DmsSessionContext.Provider>
  );
}
