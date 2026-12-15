# SafeDrive AI — Unified Design System

- **Theme:** Graphite / Midnight Automotive Cockpit
- **Source Directory:** `DiQuaMuaHaa/frontend/demothuattoanpro/src/design-system/`
- **Status:** Active production presentation system (presentation layer only; runtime & AI semantics preserved)

---

## 1. Visual Philosophy

SafeDrive AI adopts a calm, high-contrast, dark automotive HMI aesthetic designed for prolonged laptop and cockpit monitoring without visual fatigue:

- Deep graphite/midnight canvas (`#0B1018`) with restrained surface layering (`#121A25` → `#192431`) and crisp 1px borders (`#283544`).
- Controlled mint/cyan primary accent (`#55D6BE`) paired with strict semantic state colors.
- Zero decorative neon glows, zero artificial scores, and strict separation between **object visibility**, **diagnostic/shadow outputs**, **unavailable/unknown states**, and **confirmed safety alerts**.

---

## 2. Color Tokens (`tokens.css`)

| Role | CSS Token | Hex / Value | Usage Rule |
|---|---|---|---|
| Application Background | `--sd-bg-base` | `#0B1018` | Base viewport canvas across Cockpit, Auth, ADAS, Road Simulation |
| Primary Surface | `--sd-bg-surface` | `#121A25` | Cards, panels, sidebar drawer, auth containers |
| Elevated Surface | `--sd-bg-elevated` | `#192431` | Metric tiles, popovers, interactive buttons, modals |
| Input Surface | `--sd-bg-input` | `#0D1520` | Form fields, select inputs, tab tracks |
| Primary Border | `--sd-border` | `#283544` | Standard 1px container divider |
| Primary Accent | `--sd-accent` (`--sd-cyan`) | `#55D6BE` | Active nav, primary CTA, focus ring, gaze vector |
| Primary Text | `--sd-text-primary` | `#F1F5F9` | Headings, metric values, primary labels |
| Secondary Text | `--sd-text-secondary` | `#A0AEC0` | Descriptions, metadata labels, inactive navigation |
| Muted Text | `--sd-text-muted` | `#73859B` | Helper copy, secondary timestamps |
| Normal / Verified | `--sd-normal` | `#34D399` | Attentive/verified state ONLY — **NEVER used for `UNKNOWN`** |
| Information / Shadow | `--sd-info` | `#60A5FA` | Hand detection, shadow diagnostics, informational notices |
| Warning / Caution | `--sd-warning` | `#FBBF24` | Drowsiness/yawn/distraction warning, phone object visibility (non-alarm) |
| Critical / Danger | `--sd-critical` | `#F87171` | Confirmed high-risk safety alert ONLY — **NEVER for visibility-only** |
| Unknown / Disabled | `--sd-unknown` | `#64748B` | Unavailable, unverified, missing data, disabled models |

---

## 3. Strict Automotive Semantic Rules (`semantics.js`)

Enforced in `src/design-system/semantics.js` and verified by `tests/designSystem.test.js`:

1. **`UNKNOWN`, `UNAVAILABLE`, `UNVERIFIED`, `NOT_DETECTED`, `STANDBY`, `DISABLED`** NEVER map to green (`normal`) or red (`critical`).
2. **Object visibility alone** (`phoneStatus === "PHONE_DETECTED"` without `phoneAttention.warning === true`, or `hand.state === "HAND_DETECTED"`) NEVER maps to red (`critical`). Phone visibility maps to amber (`warning` — `"Phát hiện vật thể"`); hand visibility maps to info blue (`info` — `"Phát hiện vật thể"`).
3. **Color is never the sole indicator:** `StatusBadge` pairs every semantic tone with an SVG icon or status indicator and explicit text.

---

## 4. Typography & Numeric Readability

- **UI Font:** `Inter`, `'Segoe UI'`, `system-ui`, `-apple-system`, `sans-serif` (Vietnamese diacritics verified).
- **Technical / Code Font:** `JetBrains Mono`, `'Cascadia Code'`, `ui-monospace`, `monospace`.
- **Tabular Numerals (`.sd-tabular`):** Applied to EAR, MAR, PERCLOS, Pitch/Yaw/Roll, latency (ms), FPS, session duration, and alert counts to prevent layout jitter.
- **Reduced Motion:** Honors `@media (prefers-reduced-motion: reduce)` and user `reducedMotion` preference.
- **Overflow Invariant:** `body` NEVER applies `overflow-x: hidden`, preserving automated horizontal-overflow detection (Codex invariant from `65e6f0b`).

---

## 5. Component Inventory (`src/design-system/`)

| Module | Exports | Purpose |
|---|---|---|
| `tokens.css` | CSS Custom Properties | Graphite/Midnight colors, type scale, 4px spacing scale, radius, elevation, z-index, motion |
| `components.css` | `.sd-*` styles | Accessible styling for buttons, badges, cards, tables, modals, drawers, alerts, skeletons, progress |
| `semantics.js` | `STATUS_SEMANTICS`, `resolveStatusSemantic`, `resolveBehaviorTone` | Pure, unit-tested automotive state mapping |
| `StatusBadge.jsx` | `StatusBadge` | Icon + text semantic badge across all automotive and AI states |
| `MetricCard.jsx` | `MetricCard` | Tabular readout card with explicit unavailable state (`—`) |
| `Primitives.jsx` | `Button`, `IconButton`, `PageHeader`, `AlertBanner`, `EmptyState`, `LoadingState`, `ErrorState`, `Tooltip`, `Tabs`, `Toggle`, `Select`, `ProgressIndicator`, `Modal`, `Drawer`, `DataTable`, `Timeline`, `ModelStatusCard`, `CameraPanel` | Shared UI building blocks using `lucide-react` SVG icons |
| `AppShell.jsx` | `AppShell`, `Sidebar`, `Header` | Application shell layout primitives |

---

## 6. Responsive Breakpoints

- **`>= 1440px` (`1440×900`, `1920×1080`):** Expanded grouped sidebar (`232px`, toggleable to `72px`), 2-column primary cockpit (`1.58fr / 0.92fr`), 4×2 Behavioral Monitoring grid.
- **`1024px–1399px` (`1366×768` laptop):** Sidebar defaults to compact collapsed rail (`72px`, expandable anytime with tooltips), maximizing camera + right monitoring column above the fold.
- **`< 1024px` (Tablet / Mobile):** Top quick-nav bar with expandable grouped drawer; single-column reflow preserving camera visibility and readable cards.
