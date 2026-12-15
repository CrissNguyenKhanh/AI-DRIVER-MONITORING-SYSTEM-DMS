import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Compass, Grid3x3, Maximize2, Minimize2, RotateCcw } from "lucide-react";
import { headPresentation } from "./headPresentation.js";

/**
 * Technical automotive 3D Driver Head visualization (procedural, illustrative — not a face scan).
 * Preserves pose algorithm, single WebGL context, stale-data rejection, and explicit NO FACE state.
 */
export default function DriverHead3D({
  observationRef,
  metricsRef,
  gazeRef,
  reducedMotion = false,
  engineeringMode = false,
}) {
  const mount = useRef(null);
  const resetOffsetRef = useRef([0, 0, 0]);
  const [unavailable, setUnavailable] = useState(false);
  const [showAxes, setShowAxes] = useState(false);
  const [showGazeVector, setShowGazeVector] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const showAxesRef = useRef(false);
  const showGazeRef = useRef(true);
  const wireframeRef = useRef(false);

  useEffect(() => {
    showAxesRef.current = showAxes;
  }, [showAxes]);

  useEffect(() => {
    showGazeRef.current = showGazeVector;
  }, [showGazeVector]);

  useEffect(() => {
    wireframeRef.current = wireframe;
  }, [wireframe]);

  useEffect(() => {
    const el = mount.current;
    if (!el) return;
    setUnavailable(false);
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
        preserveDrawingBuffer: true,
      });
    } catch {
      setUnavailable(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 0.08, 3.35);
    camera.lookAt(0, 0.08, 0);
    scene.add(new THREE.AmbientLight(0xdce7f3, 0.68));
    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(2.2, 3.0, 4.0);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x55d6be, 0.72);
    fill.position.set(-2.4, 1.1, 2.2);
    scene.add(fill);

    const head = new THREE.Group();
    scene.add(head);
    head.rotation.order = "ZYX";

    const axes = new THREE.AxesHelper(1.15);
    axes.visible = showAxesRef.current;
    head.add(axes);

    const skin = new THREE.MeshPhongMaterial({ color: 0x9ab0c4, shininess: 26, wireframe: wireframeRef.current });
    const eyeMaterial = new THREE.MeshPhongMaterial({ color: 0xdbe9f2, shininess: 18 });
    const irisMaterial = new THREE.MeshPhongMaterial({ color: 0x154d5a });
    const mouthMaterial = new THREE.MeshPhongMaterial({ color: 0x3f586e });

    function ellipsoid(radius, position, scale, material = skin) {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 16), material);
      mesh.position.set(...position);
      mesh.scale.set(...scale);
      head.add(mesh);
      return mesh;
    }

    // Cranium, jaw, nose, ears, neck
    ellipsoid(0.66, [0, 0.12, 0], [1, 1.18, 0.88]);
    ellipsoid(0.48, [0, -0.32, 0.05], [0.86, 0.74, 0.78]);
    ellipsoid(0.11, [0, -0.02, 0.56], [0.78, 0.66, 1.1]);
    for (const x of [-0.68, 0.68]) ellipsoid(0.09, [x, 0.04, 0], [0.5, 0.85, 0.36]);
    ellipsoid(0.2, [0, -0.72, -0.02], [0.8, 1, 0.8]);

    const eyes = [];
    const pupils = [];
    for (const x of [-0.22, 0.22]) {
      eyes.push(ellipsoid(0.095, [x, 0.14, 0.52], [1, 0.55, 0.7], eyeMaterial));
      pupils.push(ellipsoid(0.04, [x, 0.14, 0.582], [1, 1, 0.35], irisMaterial));
    }
    const mouth = ellipsoid(0.06, [0, -0.21, 0.49], [2, 0.5, 0.8], mouthMaterial);
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0.14, 0.6), 0.58, 0x55d6be, 0.12, 0.065);
    head.add(arrow);
    arrow.visible = false;

    const direction = new THREE.Vector3();
    const inverse = new THREE.Quaternion();
    const smoothRot = [0, 0, 0];
    const geometries = new Set();
    const materials = new Set();
    scene.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      for (const m of Array.isArray(object.material) ? object.material : [object.material]) {
        if (m) materials.add(m);
      }
    });

    let frame;
    let last = -Infinity;
    let lost = false;
    let visibleInViewport = true;
    let previousSignature = null;
    let draws = 0;
    let viewWidth = 0;
    let viewHeight = 0;

    function resize() {
      const w = el.clientWidth || 240;
      const h = el.clientHeight || 200;
      if (w === viewWidth && h === viewHeight) return;
      viewWidth = w;
      viewHeight = h;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      previousSignature = null;
    }

    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();

    let visibilityObserver = null;
    if (typeof IntersectionObserver !== "undefined") {
      visibilityObserver = new IntersectionObserver(
        (entries) => {
          visibleInViewport = entries.some((entry) => entry.isIntersecting);
        },
        { threshold: 0.05 },
      );
      visibilityObserver.observe(el);
    }

    const contextLost = (event) => {
      event.preventDefault();
      lost = true;
      cancelAnimationFrame(frame);
      setUnavailable(true);
      el.dataset.state = "3D UNAVAILABLE";
      el.dataset.eyes = "UNKNOWN";
      el.dataset.gaze = "false";
      el.setAttribute("aria-label", "Đầu 3D · 3D UNAVAILABLE");
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
    };
    const contextRestored = () => {
      if (!lost) return;
      lost = false;
      previousSignature = null;
      last = -Infinity;
      setUnavailable(false);
      frame = requestAnimationFrame(draw);
    };
    renderer.domElement.addEventListener("webglcontextlost", contextLost);
    renderer.domElement.addEventListener("webglcontextrestored", contextRestored);

    function draw() {
      if (lost) return;
      frame = requestAnimationFrame(draw);
      const now = performance.now();
      const reduce = reducedMotion || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (now - last < (reduce ? 200 : 50) || document.hidden || !visibleInViewport) return;
      last = now;

      const data = headPresentation({
        observation: observationRef?.current,
        metrics: metricsRef?.current,
        gaze: gazeRef?.current,
        now,
      });
      const mouthState = data.face ? metricsRef.current?.mouth?.state || "UNKNOWN" : "UNKNOWN";
      const off = resetOffsetRef.current;
      const targetRot = data.valid
        ? [data.rotation[0] - off[0], data.rotation[1] - off[1], data.rotation[2] - off[2]]
        : [0, 0, 0];
      const alpha = reduce ? 1.0 : 0.35;
      for (let i = 0; i < 3; i += 1) {
        smoothRot[i] = smoothRot[i] + (targetRot[i] - smoothRot[i]) * alpha;
      }

      const axesVisible = showAxesRef.current;
      const gazeEnabled = showGazeRef.current;
      const wireOn = wireframeRef.current;
      const signature = JSON.stringify([
        data.state,
        data.eyes,
        smoothRot.map((v) => v.toFixed(3)),
        gazeEnabled ? data.gaze?.map((v) => v.toFixed(3)) : null,
        mouthState,
        axesVisible,
        wireOn,
        el.clientWidth,
        el.clientHeight,
      ]);
      if (signature === previousSignature) return;
      previousSignature = signature;

      el.dataset.state = data.state;
      el.dataset.eyes = data.eyes;
      el.dataset.gaze = String(Boolean(data.gaze && gazeEnabled));
      el.dataset.rotation = smoothRot.map((v) => v.toFixed(3)).join(",");
      el.setAttribute("aria-label", `Đầu 3D · ${data.state} · ${data.eyes}`);

      axes.visible = axesVisible;
      skin.wireframe = wireOn;
      head.rotation.set(smoothRot[0], smoothRot[1], smoothRot[2], "ZYX");
      skin.color.setHex(data.face ? 0x9ab0c4 : 0x3c4b5c);

      const openness = data.eyes === "CLOSED" ? 0.08 : data.eyes === "PARTIAL" ? 0.24 : 0.55;
      eyes.forEach((eye) => {
        eye.scale.y = openness;
      });
      mouth.scale.y = mouthState === "YAWNING" ? 1.85 : mouthState === "MOUTH_OPEN" ? 1.1 : 0.5;

      arrow.visible = Boolean(gazeEnabled && data.gaze && data.valid);
      if (arrow.visible) {
        inverse.copy(head.quaternion).invert();
        direction.set(...data.gaze).normalize().applyQuaternion(inverse);
        arrow.setDirection(direction);
      }
      pupils.forEach((p, i) => {
        p.visible = data.face && data.eyes !== "CLOSED" && data.eyes !== "UNKNOWN";
        p.position.x = (i === 0 ? -0.22 : 0.22) + (arrow.visible ? direction.x * 0.045 : 0);
        p.position.y = 0.14 + (arrow.visible ? direction.y * 0.035 : 0);
      });

      const began = performance.now();
      renderer.render(scene, camera);
      el.dataset.draws = String(++draws);
      el.dataset.renderMs = (performance.now() - began).toFixed(2);
    }

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      visibilityObserver?.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", contextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", contextRestored);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [observationRef, metricsRef, gazeRef, reducedMotion]);

  function handleResetOrientation() {
    const data = headPresentation({
      observation: observationRef?.current,
      metrics: metricsRef?.current,
      gaze: gazeRef?.current,
      now: performance.now(),
    });
    resetOffsetRef.current = data.valid ? [...data.rotation] : [0, 0, 0];
  }

  return (
    <div className="driver-head-wrap">
      <div
        ref={mount}
        className={`driver-head-3d ${expanded ? "is-expanded" : ""}`}
        data-testid="driver-head-3d"
        style={{ height: expanded ? 330 : 210 }}
      />
      <div className="driver-head-controls" style={{ padding: "8px 10px", flexWrap: "wrap", borderTop: "1px solid var(--sd-border-muted)" }}>
        <button type="button" className="hud-mini-btn" onClick={handleResetOrientation} title="Đặt lại góc quan sát tham chiếu">
          <RotateCcw size={12} aria-hidden="true" style={{ display: "inline", marginRight: 4, verticalAlign: "-2px" }} />
          Đặt lại góc
        </button>
        <button
          type="button"
          className="hud-mini-btn"
          aria-pressed={showGazeVector}
          onClick={() => setShowGazeVector((v) => !v)}
          title="Bật hoặc tắt mũi tên hướng nhìn"
        >
          <Compass size={12} aria-hidden="true" style={{ display: "inline", marginRight: 4, verticalAlign: "-2px" }} />
          Gaze {showGazeVector ? "ON" : "OFF"}
        </button>
        <button
          type="button"
          className="hud-mini-btn"
          aria-pressed={wireframe}
          onClick={() => setWireframe((v) => !v)}
          title="Bật hoặc tắt chế độ khung lưới kỹ thuật"
        >
          <Grid3x3 size={12} aria-hidden="true" style={{ display: "inline", marginRight: 4, verticalAlign: "-2px" }} />
          Lưới {wireframe ? "ON" : "OFF"}
        </button>
        {engineeringMode && (
          <label className="hud-mini-check">
            <input type="checkbox" checked={showAxes} onChange={(e) => setShowAxes(e.target.checked)} />
            <span>Trục XYZ</span>
          </label>
        )}
        <button
          type="button"
          className="hud-mini-btn"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
          title={expanded ? "Thu gọn mô hình 3D" : "Mở rộng mô hình 3D"}
          style={{ marginLeft: "auto" }}
        >
          {expanded ? <Minimize2 size={12} aria-hidden="true" /> : <Maximize2 size={12} aria-hidden="true" />}
        </button>
      </div>
      {unavailable && <p role="status" style={{ padding: "0 10px 8px", fontSize: "0.75rem", color: "var(--sd-warning)" }}>3D UNAVAILABLE · WebGL chưa sẵn sàng</p>}
    </div>
  );
}
