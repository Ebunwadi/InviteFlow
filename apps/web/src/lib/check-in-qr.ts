/**
 * Self-contained ISO/IEC 18004 QR Version 3, ECC level L, byte-mode encoder.
 * One 48-byte, MAC-authenticated InviteFlow pass fits comfortably into the
 * 53-byte payload. No third-party QR/image service ever receives the token.
 *
 * The fixed symbol uses mask 0, proper Reed–Solomon error correction,
 * ISO finder/timing/alignment/format patterns and a four-module quiet zone.
 * Use only for the short C1.* check-in payload, not arbitrary text.
 */
const SIZE = 29;
const DATA_CODEWORDS = 55;
const ECC_CODEWORDS = 15;

function gfMultiply(a: number, b: number) {
  let product = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) product ^= a;
    b >>>= 1;
    a = (a << 1) ^ (a & 0x80 ? 0x11d : 0);
  }
  return product;
}

function correctionCodewords(data: number[]) {
  let generator = [1];
  let root = 1;
  for (let i = 0; i < ECC_CODEWORDS; i++) {
    const next = Array<number>(generator.length + 1).fill(0);
    generator.forEach((coefficient, index) => {
      next[index] ^= coefficient;
      next[index + 1] ^= gfMultiply(coefficient, root);
    });
    generator = next;
    root = gfMultiply(root, 2);
  }
  let remainder = Array<number>(ECC_CODEWORDS).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder[0];
    remainder = [...remainder.slice(1), 0];
    for (let i = 0; i < ECC_CODEWORDS; i++) {
      remainder[i] ^= gfMultiply(generator[i + 1], factor);
    }
  }
  return remainder;
}

export function qrMatrix(value: string): boolean[][] {
  // QR version 3 uses an 8-bit byte-count field and 55 data codewords.
  const bytes = new TextEncoder().encode(value);
  if (!/^C1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/.test(value) ||
      bytes.length > 53) throw new Error('Invalid or oversized check-in QR payload');
  const bits: number[] = [];
  function append(num: number, count: number) {
    for (let i = count - 1; i >= 0; i--) bits.push((num >>> i) & 1);
  }
  append(4, 4); // byte-mode indicator
  append(bytes.length, 8);
  for (const byte of bytes) append(byte, 8);
  append(0, Math.min(4, DATA_CODEWORDS * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte |= bits[i + j] << (7 - j);
    data.push(byte);
  }
  while (data.length < DATA_CODEWORDS) {
    data.push(data.length % 2 === 0 ? 0xec : 0x11);
  }
  const codewords = [...data, ...correctionCodewords(data)];
  const matrix = Array.from({ length: SIZE }, () => Array<boolean>(SIZE).fill(false));
  const reserved = Array.from({ length: SIZE }, () => Array<boolean>(SIZE).fill(false));
  function pattern(x: number, y: number, dark: boolean) {
    if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) {
      matrix[y][x] = dark;
      reserved[y][x] = true;
    }
  }
  // Finder squares with one-cell white separators.
  for (const [cx, cy] of [[3, 3], [SIZE - 4, 3], [3, SIZE - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const outer = Math.max(Math.abs(dx), Math.abs(dy));
        pattern(cx + dx, cy + dy, outer !== 2 && outer !== 4);
      }
    }
  }
  // Timing, single v3 alignment square and mandatory dark module.
  for (let i = 8; i < SIZE - 8; i++) {
    pattern(6, i, i % 2 === 0);
    pattern(i, 6, i % 2 === 0);
  }
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      pattern(22 + dx, 22 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  pattern(8, SIZE - 8, true);

  // Level L (binary 01), mask 0 (binary 000), BCH + mask constant.
  const formatInput = 1 << 3;
  let remainder = formatInput;
  for (let i = 0; i < 10; i++) {
    remainder = (remainder << 1) ^ (((remainder >>> 9) & 1) * 0x537);
  }
  const format = ((formatInput << 10) | remainder) ^ 0x5412;
  const isSet = (index: number) => ((format >>> index) & 1) !== 0;
  for (let i = 0; i <= 5; i++) pattern(8, i, isSet(i));
  pattern(8, 7, isSet(6));
  pattern(8, 8, isSet(7));
  pattern(7, 8, isSet(8));
  for (let i = 9; i <= 14; i++) pattern(14 - i, 8, isSet(i));
  for (let i = 0; i < 8; i++) pattern(SIZE - 1 - i, 8, isSet(i));
  for (let i = 8; i < 15; i++) pattern(8, SIZE - 15 + i, isSet(i));

  // Zigzag traversal, skip timing column 6. Mask 0 toggles (x+y)%2=0.
  let bitIndex = 0;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < SIZE; vertical++) {
      const y = ((right + 1) & 2) === 0 ? SIZE - 1 - vertical : vertical;
      for (let dx = 0; dx < 2; dx++) {
        const x = right - dx;
        if (reserved[y][x]) continue;
        const bit = bitIndex < codewords.length * 8
          ? ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0
          : false;
        matrix[y][x] = bit !== ((x + y) % 2 === 0);
        bitIndex++;
      }
    }
  }
  if (bitIndex !== 567) throw new Error('QR layout error');
  return matrix;
}

/** One compact SVG path, suitable for an inline high-contrast guest ticket. */
export function qrSvgPath(value: string): string {
  const matrix = qrMatrix(value);
  return matrix.flatMap((row, y) => row.flatMap((dark, x) =>
    dark ? ['M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'] : [],
  )).join('');
}
