/**
 * Lightweight, zero-dependency QR Code matrix generator (Byte mode, ECC Level L)
 * Supports Versions 1..6 (up to 134 UTF-8 bytes) — ideal for stamping scannable
 * channel/challenge URLs directly onto exported video End Cards.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < ecCount; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
  alignCenters: number[];
}

// Version 1..6 ECC-L specifications (single block for V1..V5, 2 blocks for V6)
const QR_SPECS_L: QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecPerBlock: 7, blocks: 1, alignCenters: [] },
  { version: 2, size: 25, dataCodewords: 34, ecPerBlock: 10, blocks: 1, alignCenters: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, ecPerBlock: 15, blocks: 1, alignCenters: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, ecPerBlock: 20, blocks: 1, alignCenters: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, ecPerBlock: 26, blocks: 1, alignCenters: [6, 30] },
  { version: 6, size: 41, dataCodewords: 136, ecPerBlock: 18, blocks: 2, alignCenters: [6, 34] },
];

function computeFormatBits(maskPattern: number): number {
  // ECC Level L = 01
  const data = (0b01 << 3) | (maskPattern & 0x07);
  let rem = data << 10;
  const poly = 0x537;
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >> bit) & 1) {
      rem ^= poly << (bit - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

export interface QrMatrixResult {
  size: number;
  modules: boolean[][];
  version: number;
}

export function generateQrMatrix(inputText: string): QrMatrixResult | null {
  const raw = (inputText || '').trim();
  if (!raw) return null;

  const utf8 = new TextEncoder().encode(raw);
  // Byte mode header: 4 bits mode (0100) + 8 bits length (for V1..V9) + data bytes + 4-bit terminator
  const maxBytes = QR_SPECS_L[QR_SPECS_L.length - 1].dataCodewords - 2;
  const payload = utf8.length > maxBytes ? utf8.slice(0, maxBytes) : utf8;
  const neededDataCodewords = Math.ceil((4 + 8 + payload.length * 8 + 4) / 8);

  const spec =
    QR_SPECS_L.find((s) => s.dataCodewords >= neededDataCodewords) ??
    QR_SPECS_L[QR_SPECS_L.length - 1];

  // Build bit stream
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(payload.length, 8);
  for (let i = 0; i < payload.length; i++) {
    pushBits(payload[i], 8);
  }
  // Terminator up to 4 zero bits
  const maxBits = spec.dataCodewords * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) {
    bits.push(0);
  }
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }
  const dataBytes = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | bits[i * 8 + b];
    }
    dataBytes[i] = byte;
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  for (let i = bits.length / 8; i < spec.dataCodewords; i++) {
    dataBytes[i] = padBytes[padIdx % 2];
    padIdx++;
  }

  // Split into blocks & compute ECC
  const blockLen = Math.floor(spec.dataCodewords / spec.blocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataBytes.slice(offset, offset + blockLen);
    offset += blockLen;
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
  }

  // Interleave codewords
  const finalCodewords: number[] = [];
  for (let i = 0; i < blockLen; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      finalCodewords.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      finalCodewords.push(ecBlocks[b][i]);
    }
  }

  const N = spec.size;
  const grid: (boolean | null)[][] = Array.from({ length: N }, () =>
    Array<boolean | null>(N).fill(null)
  );
  const isReserved: boolean[][] = Array.from({ length: N }, () =>
    Array<boolean>(N).fill(false)
  );

  const setFixed = (r: number, c: number, val: boolean) => {
    if (r < 0 || r >= N || c < 0 || c >= N) return;
    grid[r][c] = val;
    isReserved[r][c] = true;
  };

  const placeFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= N || c < 0 || c >= N) continue;
        const inBorder = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isDark =
          inBorder &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFixed(r, c, isDark);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, N - 7);
  placeFinder(N - 7, 0);

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    const dark = i % 2 === 0;
    if (!isReserved[6][i]) setFixed(6, i, dark);
    if (!isReserved[i][6]) setFixed(i, 6, dark);
  }

  // Alignment patterns
  if (spec.alignCenters.length > 0) {
    for (const r0 of spec.alignCenters) {
      for (const c0 of spec.alignCenters) {
        if (isReserved[r0][c0]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark =
              Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
            setFixed(r0 + dr, c0 + dc, dark);
          }
        }
      }
    }
  }

  // Dark module
  setFixed(4 * spec.version + 9, 8, true);

  // Reserve format info cells (set temporary false, filled below)
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      if (!isReserved[8][i]) setFixed(8, i, false);
      if (!isReserved[i][8]) setFixed(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    if (!isReserved[8][N - 1 - i]) setFixed(8, N - 1 - i, false);
    if (i < 7 && !isReserved[N - 1 - i][8]) setFixed(N - 1 - i, 8, false);
  }

  // Place data bits in zig-zag columns (with mask pattern 0: (r + c) % 2 === 0)
  let bitIndex = 0;
  const totalBits = finalCodewords.length * 8;
  let upward = true;
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < N; step++) {
      const r = upward ? N - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = right + dc;
        if (isReserved[r][c]) continue;
        let bit = false;
        if (bitIndex < totalBits) {
          const byte = finalCodewords[bitIndex >> 3];
          bit = ((byte >> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        // Apply mask 0: (r + c) % 2 === 0
        if ((r + c) % 2 === 0) bit = !bit;
        grid[r][c] = bit;
      }
    }
    upward = !upward;
  }

  // Write format bits for mask pattern 0
  const formatBits = computeFormatBits(0);
  for (let i = 0; i < 15; i++) {
    const dark = ((formatBits >> i) & 1) === 1;
    // Vertical
    if (i < 6) {
      grid[i][8] = dark;
    } else if (i < 8) {
      grid[i + 1][8] = dark;
    } else {
      grid[N - 15 + i][8] = dark;
    }
    // Horizontal
    if (i < 8) {
      grid[8][N - 1 - i] = dark;
    } else if (i < 9) {
      grid[8][7] = dark;
    } else {
      grid[8][14 - i] = dark;
    }
  }

  return {
    size: N,
    version: spec.version,
    modules: grid.map((row) => row.map((cell) => Boolean(cell))),
  };
}

export function drawQrCodeOnCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  options?: { fgColor?: string; bgColor?: string; quietModules?: number; borderRadius?: number }
): boolean {
  const qr = generateQrMatrix(text);
  if (!qr) return false;
  const quiet = options?.quietModules ?? 2;
  const totalMods = qr.size + quiet * 2;
  const modSize = size / totalMods;
  const fg = options?.fgColor ?? '#0f172a';
  const bg = options?.bgColor ?? '#ffffff';
  const radius = options?.borderRadius ?? Math.round(size * 0.08);

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, radius);
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.fillStyle = fg;
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c]) {
        const px = x + (c + quiet) * modSize;
        const py = y + (r + quiet) * modSize;
        ctx.fillRect(px, py, Math.ceil(modSize + 0.25), Math.ceil(modSize + 0.25));
      }
    }
  }
  ctx.restore();
  return true;
}
