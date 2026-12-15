import { useEffect, useState } from "react";

/**
 * Resolve stable physical orientation key so portrait, landscape-left (front camera
 * on left edge), and landscape-right (front camera on right edge) stay isolated.
 */
export function detectViewportOrientation(win = typeof window !== "undefined" ? window : null) {
  if (!win) return "landscape";
  const screenType = win.screen?.orientation?.type;
  if (screenType === "landscape-primary") return "landscape-left";
  if (screenType === "landscape-secondary") return "landscape-right";
  if (screenType === "portrait-primary" || screenType === "portrait-secondary") return "portrait";

  // iOS Safari legacy window.orientation fallback: 90 = rotated left, -90/270 = rotated right
  const legacyAngle = typeof win.orientation === "number" ? win.orientation : null;
  if (legacyAngle === 90) return "landscape-left";
  if (legacyAngle === -90 || legacyAngle === 270) return "landscape-right";
  if (legacyAngle === 0 || legacyAngle === 180) return "portrait";

  const w = win.visualViewport?.width || win.innerWidth || 1280;
  const h = win.visualViewport?.height || win.innerHeight || 720;
  return w >= h ? "landscape" : "portrait";
}

/**
 * Detects whether DOM Element Fullscreen API is actually usable on this device.
 * iPhone iOS Safari does NOT support Element.requestFullscreen on container divs
 * (only HTMLVideoElement.webkitEnterFullscreen), so showing a dead Fullscreen button
 * wastes precious landscape toolbar space.
 */
export function isContainerFullscreenSupported(
  doc = typeof document !== "undefined" ? document : null,
  nav = typeof navigator !== "undefined" ? navigator : null,
) {
  if (!doc || !doc.documentElement) return false;
  const ua = String(nav?.userAgent || "");
  const isIPhoneOrIPod = /iPhone|iPod/i.test(ua);
  if (isIPhoneOrIPod) return false;
  const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled;
  if (enabled === false) return false;
  return typeof doc.documentElement.requestFullscreen === "function";
}

export function readViewportMetrics(
  win = typeof window !== "undefined" ? window : null,
  doc = typeof document !== "undefined" ? document : null,
  nav = typeof navigator !== "undefined" ? navigator : null,
) {
  if (!win) {
    return {
      width: 1280,
      height: 720,
      offsetTop: 0,
      orientation: "landscape",
      isMobileWidth: false,
      isCompactLandscape: false,
      fullscreenSupported: true,
      isIPhone: false,
      isStandalone: false,
    };
  }
  const vv = win.visualViewport;
  const width = Math.round(vv?.width || win.innerWidth || 1280);
  const height = Math.round(vv?.height || win.innerHeight || 720);
  const offsetTop = Math.max(0, Math.round(vv?.offsetTop || 0));
  const orientation = detectViewportOrientation(win);
  const isLandscape = orientation.startsWith("landscape") || width > height;
  const isMobileWidth = width < 1024;
  const isCompactLandscape = isLandscape && height <= 500;
  const ua = String(nav?.userAgent || "");
  const isIPhone = /iPhone|iPod/i.test(ua);
  const isStandalone = Boolean(
    nav?.standalone === true || win.matchMedia?.("(display-mode: standalone)")?.matches,
  );
  const fullscreenSupported = isContainerFullscreenSupported(doc, nav);
  return {
    width,
    height,
    offsetTop,
    orientation,
    isMobileWidth,
    isCompactLandscape,
    fullscreenSupported,
    isIPhone,
    isStandalone,
  };
}

/**
 * Tracks window.visualViewport height & offsetTop so iOS Safari address bar / bottom
 * toolbar show/hide transitions never clip Automotive Display or Mobile Cockpit panels.
 */
export function useVisualViewport() {
  const [metrics, setMetrics] = useState(() => readViewportMetrics());

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let rafId = null;

    const apply = () => {
      rafId = null;
      const next = readViewportMetrics(window, document, navigator);
      if (document?.documentElement?.style) {
        document.documentElement.style.setProperty("--sd-vvh", `${next.height}px`);
        document.documentElement.style.setProperty("--sd-vv-top", `${next.offsetTop}px`);
      }
      setMetrics((prev) =>
        prev.width === next.width &&
        prev.height === next.height &&
        prev.offsetTop === next.offsetTop &&
        prev.orientation === next.orientation &&
        prev.fullscreenSupported === next.fullscreenSupported &&
        prev.isIPhone === next.isIPhone &&
        prev.isStandalone === next.isStandalone
          ? prev
          : next,
      );
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(apply);
    };

    apply();
    const vv = window.visualViewport;
    vv?.addEventListener?.("resize", schedule);
    vv?.addEventListener?.("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    window.screen?.orientation?.addEventListener?.("change", schedule);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      vv?.removeEventListener?.("resize", schedule);
      vv?.removeEventListener?.("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      window.screen?.orientation?.removeEventListener?.("change", schedule);
    };
  }, []);

  return metrics;
}
