/**
 * Minimal standards-compliant ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level L, Versions 1–4).
 * Zero external dependencies. Strictly strips query/hash/credentials so tokens or secrets are NEVER encoded.
 */

const VERSIONS = [
  // [version, size, totalDataBytes, ecBytesPerBlock, alignmentCenters]
  { version: 1, size: 21, dataBytes: 19, ecBytes: 7, align: [] },
  { version: 2, size: 25, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, ecBytes: 20, align: [6, 26] },
];

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Array(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ res.shift();
    res.push(0);
    for (let i = 0; i < ecCount; i += 1) {
      res[i] ^= gfMul(gen[i + 1], factor);
    }
  }
  return res;
}

/** Sanitize a LAN URL for safe QR encoding: protocol + host + port + safe path only (never query/hash/credentials). */
export function sanitizeMobileLaunchUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    const cleanPath = parsed.pathname && parsed.pathname.startsWith("/") ? parsed.pathname : "/test3";
    return `${parsed.protocol}//${parsed.host}${cleanPath}`;
  } catch {
    return null;
  }
}

export function encodeQrMatrix(text) {
  const bytes = Array.from(new TextEncoder().encode(String(text || "")));
  const spec = VERSIONS.find((v) => bytes.length + 2 <= v.dataBytes);
  if (!spec) throw new RangeError("QR payload exceeds Version 4 Byte-mode capacity (78 bytes)");

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  const maxDataBits = spec.dataBytes * 8;
  for (let i = 0; i < 4 && bits.length < maxDataBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const dataCodewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    dataCodewords.push(b);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < spec.dataBytes) {
    dataCodewords.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }
  const ecCodewords = rsRemainder(dataCodewords, spec.ecBytes);
  const allCodewords = [...dataCodewords, ...ecCodewords];
  const allBits = [];
  for (const cw of allCodewords) {
    for (let i = 7; i >= 0; i -= 1) allBits.push((cw >>> i) & 1);
  }

  const n = spec.size;
  const grid = Array.from({ length: n }, () => new Array(n).fill(false));
  const reserved = Array.from({ length: n }, () => new Array(n).fill(false));

  const setModule = (r, c, dark) => {
    if (r >= 0 && r < n && c >= 0 && c < n) {
      grid[r][c] = Boolean(dark);
      reserved[r][c] = true;
    }
  };

  // Finder patterns + separators
  for (const [fr, fc] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = fr + dr;
        const c = fc + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inFinder = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inFinder && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setModule(r, c, dark);
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  // Alignment patterns (Versions 2-4)
  for (const ar of spec.align) {
    for (const ac of spec.align) {
      if (reserved[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setModule(ar + dr, ac + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i <= 8; i += 1) {
    if (!reserved[8][i]) reserved[8][i] = true;
    if (!reserved[i][8]) reserved[i][8] = true;
  }
  for (let i = n - 8; i < n; i += 1) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  setModule(n - 8, 8, true);

  // Place data & ECC bits with mask 0: (r + c) % 2 === 0
  let bitIdx = 0;
  let upward = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < n; step += 1) {
      const r = upward ? n - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[r][c]) continue;
        const bit = bitIdx < allBits.length ? allBits[bitIdx] : 0;
        bitIdx += 1;
        grid[r][c] = Boolean(bit ^ ((r + c) % 2 === 0 ? 1 : 0));
      }
    }
    upward = !upward;
  }

  // Format information for ECC Level L (01) + Mask 0 (000) -> 5-bit data 01000
  // Precomputed ISO/IEC 18004 format bits for L + Mask 0: 0x77C4 (111011111000100)
  const formatBits = 0x77c4;
  for (let i = 0; i < 6; i += 1) {
    const bit = Boolean((formatBits >>> (14 - i)) & 1);
    grid[8][i] = bit;
    grid[n - 1 - i][8] = bit;
  }
  grid[8][7] = Boolean((formatBits >>> 8) & 1);
  grid[8][8] = Boolean((formatBits >>> 7) & 1);
  grid[7][8] = Boolean((formatBits >>> 6) & 1);
  for (let i = 9; i < 15; i += 1) {
    const bit = Boolean((formatBits >>> (14 - i)) & 1);
    grid[14 - i][8] = bit;
  }
  for (let i = 0; i < 8; i += 1) {
    grid[8][n - 8 + i] = Boolean((formatBits >>> (7 - i)) & 1);
  }
  grid[n - 7][8] = Boolean((formatBits >>> 8) & 1);

  return { size: n, version: spec.version, matrix: grid };
}

export function qrSvgPath(matrix) {
  const parts = [];
  for (let r = 0; r < matrix.length; r += 1) {
    for (let c = 0; c < matrix[r].length; c += 1) {
      if (matrix[r][c]) parts.push(`M${c},${r}h1v1h-1z`);
    }
  }
  return parts.join("");
}
