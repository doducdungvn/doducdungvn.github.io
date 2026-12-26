/* Z-Server Pro — Pure JS ISO/IEC 18004 QR Code Generator (Byte Mode, ECC M, Versions 1–10) */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ZQRCode = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // GF(256) with primitive polynomial 0x11D
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Uint8Array(data.length + ecCount);
    res.set(data, 0);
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

  // Version table for ECC Level M: [totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCoords]
  const VERSION_M = [
    null,
    [26, 10, 1, 16, 0, 0, []],
    [44, 16, 1, 28, 0, 0, [6, 18]],
    [70, 26, 1, 44, 0, 0, [6, 22]],
    [100, 18, 2, 32, 0, 0, [6, 26]],
    [134, 24, 2, 43, 0, 0, [6, 30]],
    [172, 16, 4, 27, 0, 0, [6, 34]],
    [196, 18, 4, 31, 0, 0, [6, 22, 38]],
    [242, 22, 2, 38, 2, 39, [6, 24, 42]],
    [292, 22, 3, 36, 2, 37, [6, 26, 46]],
    [346, 26, 4, 43, 1, 44, [6, 28, 50]]
  ];

  // BCH format info for ECC M (00) + mask 0..7, pre-masked with 0x5412
  function calcFormatBits(mask) {
    const data = (0 << 3) | mask; // M = 00
    let d = data << 10;
    const g = 0x537;
    for (let i = 14; i >= 10; i--) {
      if ((d >> i) & 1) d ^= g << (i - 10);
    }
    return (((data << 10) | d) ^ 0x5412) & 0x7fff;
  }

  function calcVersionBits(ver) {
    let d = ver << 12;
    const g = 0x1f25;
    for (let i = 17; i >= 12; i--) {
      if ((d >> i) & 1) d ^= g << (i - 12);
    }
    return (ver << 12) | d;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(str));
    if (typeof Buffer !== 'undefined') return Array.from(Buffer.from(str, 'utf8'));
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  function chooseVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const info = VERSION_M[v];
      const dataCap = info[2] * info[3] + info[4] * info[5];
      const countBits = v <= 9 ? 8 : 16;
      const totalBits = 4 + countBits + byteLen * 8;
      if (Math.ceil(totalBits / 8) <= dataCap) return v;
    }
    throw new Error('Nội dung QR quá dài (tối đa 213 byte UTF-8)');
  }

  function buildCodewords(bytes, version) {
    const info = VERSION_M[version];
    const [, ecPerBlock, g1B, g1D, g2B, g2D] = info;
    const dataCap = g1B * g1D + g2B * g2D;
    const countBits = version <= 9 ? 8 : 16;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, countBits);
    for (const b of bytes) pushBits(b, 8);

    const maxBits = dataCap * 8;
    const term = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }
    const pads = [0xec, 0x11];
    let pIdx = 0;
    while (data.length < dataCap) {
      data.push(pads[pIdx & 1]);
      pIdx++;
    }

    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1B; i++) {
      const blk = new Uint8Array(data.slice(offset, offset + g1D));
      offset += g1D;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecPerBlock));
    }
    for (let i = 0; i < g2B; i++) {
      const blk = new Uint8Array(data.slice(offset, offset + g2D));
      offset += g2D;
      dataBlocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecPerBlock));
    }

    const out = [];
    const maxDataLen = Math.max(g1D, g2D);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]);
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const blk of ecBlocks) if (i < blk.length) out.push(blk[i]);
    }
    return out;
  }

  function createMatrix(size) {
    const m = [];
    const reserved = [];
    for (let r = 0; r < size; r++) {
      m.push(new Int8Array(size));
      reserved.push(new Uint8Array(size));
    }
    return { m, reserved, size };
  }

  function setModule(grid, r, c, val, isReserved) {
    if (r < 0 || c < 0 || r >= grid.size || c >= grid.size) return;
    grid.m[r][c] = val ? 1 : 0;
    if (isReserved) grid.reserved[r][c] = 1;
  }

  function placeFinder(grid, tr, tc) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = tr + r;
        const cc = tc + c;
        if (rr < 0 || cc < 0 || rr >= grid.size || cc >= grid.size) continue;
        const onOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6);
        const onInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setModule(grid, rr, cc, onOuter || onInner ? 1 : 0, true);
      }
    }
  }

  function placeAlignment(grid, cr, cc) {
    for (let r = -2; r <= 2; r++) {
      for (let c = -2; c <= 2; c++) {
        const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
        setModule(grid, cr + r, cc + c, dark ? 1 : 0, true);
      }
    }
  }

  function placePatterns(grid, version) {
    const s = grid.size;
    placeFinder(grid, 0, 0);
    placeFinder(grid, 0, s - 7);
    placeFinder(grid, s - 7, 0);

    // Timing patterns
    for (let i = 8; i < s - 8; i++) {
      const dark = i % 2 === 0 ? 1 : 0;
      if (!grid.reserved[6][i]) setModule(grid, 6, i, dark, true);
      if (!grid.reserved[i][6]) setModule(grid, i, 6, dark, true);
    }

    // Alignment patterns
    const coords = VERSION_M[version][6];
    for (let i = 0; i < coords.length; i++) {
      for (let j = 0; j < coords.length; j++) {
        const r = coords[i];
        const c = coords[j];
        if (grid.reserved[r][c]) continue;
        placeAlignment(grid, r, c);
      }
    }

    // Dark module
    setModule(grid, 4 * version + 9, 8, 1, true);

    // Reserve format info areas
    for (let i = 0; i < 9; i++) {
      if (!grid.reserved[8][i]) grid.reserved[8][i] = 1;
      if (!grid.reserved[i][8]) grid.reserved[i][8] = 1;
    }
    for (let i = 0; i < 8; i++) {
      grid.reserved[8][s - 1 - i] = 1;
      if (i < 7) grid.reserved[s - 1 - i][8] = 1;
    }

    // Version info (>= 7)
    if (version >= 7) {
      const vBits = calcVersionBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = (vBits >> i) & 1;
        const a = Math.floor(i / 3);
        const b = i % 3;
        setModule(grid, s - 11 + b, a, bit, true);
        setModule(grid, a, s - 11 + b, bit, true);
      }
    }
  }

  function placeData(grid, codewords) {
    const s = grid.size;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let up = true;
    for (let col = s - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let i = 0; i < s; i++) {
        const row = up ? s - 1 - i : i;
        for (let dx = 0; dx < 2; dx++) {
          const c = col - dx;
          if (!grid.reserved[row][c]) {
            let bit = 0;
            if (bitIdx < totalBits) {
              bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            grid.m[row][c] = bit;
          }
        }
      }
      up = !up;
    }
  }

  function maskCondition(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function writeFormatInfo(m, size, mask) {
    const bits = calcFormatBits(mask);
    // Horizontal & vertical around top-left
    const coordsA = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    for (let i = 0; i < 15; i++) {
      const bit = (bits >> (14 - i)) & 1;
      const [r1, c1] = coordsA[i];
      m[r1][c1] = bit;
      if (i < 7) m[size - 1 - i][8] = bit;
      else m[8][size - 15 + i] = bit;
    }
  }

  function penaltyScore(m, size) {
    let score = 0;
    // Rule 1: consecutive runs
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (m[r][c] === m[r][c - 1]) {
          run++;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (m[r][c] === m[r - 1][c]) {
          run++;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
      }
    }
    // Rule 3: finder-like patterns
    const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c <= size - 11; c++) {
        let m1 = true, m2 = true;
        for (let k = 0; k < 11; k++) {
          if (m[r][c + k] !== p1[k]) m1 = false;
          if (m[r][c + k] !== p2[k]) m2 = false;
        }
        if (m1 || m2) score += 40;
      }
    }
    for (let c = 0; c < size; c++) {
      for (let r = 0; r <= size - 11; r++) {
        let m1 = true, m2 = true;
        for (let k = 0; k < 11; k++) {
          if (m[r + k][c] !== p1[k]) m1 = false;
          if (m[r + k][c] !== p2[k]) m2 = false;
        }
        if (m1 || m2) score += 40;
      }
    }
    // Rule 4: dark ratio
    let dark = 0;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (m[r][c]) dark++;
    const pct = (dark * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function encode(text) {
    const bytes = utf8Bytes(String(text || ''));
    const version = chooseVersion(bytes.length);
    const size = version * 4 + 17;
    const codewords = buildCodewords(bytes, version);

    const base = createMatrix(size);
    placePatterns(base, version);
    placeData(base, codewords);

    let bestScore = Infinity;
    let bestMatrix = null;
    for (let mask = 0; mask < 8; mask++) {
      const m = base.m.map((row) => new Int8Array(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!base.reserved[r][c] && maskCondition(mask, r, c)) m[r][c] ^= 1;
        }
      }
      writeFormatInfo(m, size, mask);
      const s = penaltyScore(m, size);
      if (s < bestScore) {
        bestScore = s;
        bestMatrix = m;
      }
    }
    return {
      version,
      size,
      modules: bestMatrix.map((row) => Array.from(row))
    };
  }

  function renderToCanvas(canvas, text, opts) {
    const o = Object.assign({ scale: 6, margin: 3, dark: '#0c1018', light: '#ffffff' }, opts);
    const qr = encode(text);
    const total = (qr.size + o.margin * 2) * o.scale;
    canvas.width = total;
    canvas.height = total;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = o.light;
    ctx.fillRect(0, 0, total, total);
    ctx.fillStyle = o.dark;
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          ctx.fillRect((c + o.margin) * o.scale, (r + o.margin) * o.scale, o.scale, o.scale);
        }
      }
    }
    return qr;
  }

  function toSVG(text, opts) {
    const o = Object.assign({ margin: 2, dark: '#0c1018', light: '#ffffff' }, opts);
    const qr = encode(text);
    const dim = qr.size + o.margin * 2;
    const rects = [];
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) rects.push(`M${c + o.margin},${r + o.margin}h1v1h-1z`);
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="${o.light}"/><path d="${rects.join('')}" fill="${o.dark}"/></svg>`;
  }

  return { encode, renderToCanvas, toSVG };
});
