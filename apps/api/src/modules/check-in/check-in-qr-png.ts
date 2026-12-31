import qrcode from 'qrcode-generator';
import { deflateSync } from 'node:zlib';
import { qrMatrix } from './check-in-qr';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function crc32(data: Buffer): number {
  let value = 0xffffffff;
  for (const byte of data) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    }
  }
  return (value ^ 0xffffffff) >>> 0;
}

function pngChunk(kind: string, data: Buffer): Buffer {
  const type = Buffer.from(kind, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const payload = Buffer.concat([type, data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(payload));
  return Buffer.concat([length, payload, checksum]);
}

/**
 * Full 4-module quiet zone, scaled to crisp black/white pixels. Generates a
 * real PNG for inline CID email attachments using only Node built-ins.
 * The signed QR is rendered entirely in our own backend. Nothing is
 * uploaded to an external QR or image-generation service.
 */
export function checkInQrPng(token: string, scale = 6): Buffer {
  if (!Number.isInteger(scale) || scale < 2 || scale > 12) {
    throw new Error('INVALID_QR_SCALE');
  }
  const matrix = /^https?:/.test(token) ? passMatrix(token) : qrMatrix(token);
  const side = (matrix.length + 8) * scale;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(side, 0);
  ihdr.writeUInt32BE(side, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 2; // RGB
  const stride = side * 3;
  const image = Buffer.alloc((stride + 1) * side, 255);
  for (let y = 0; y < side; y++) {
    const start = y * (stride + 1);
    image[start] = 0; // PNG scanline filter: none
    for (let x = 0; x < side; x++) {
      const xx = Math.floor(x / scale) - 4;
      const yy = Math.floor(y / scale) - 4;
      const isDark = xx >= 0 && xx < matrix.length &&
        yy >= 0 && yy < matrix.length && matrix[yy][xx];
      if (isDark) image.fill(0, start + 1 + x * 3, start + 1 + x * 3 + 3);
    }
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(image, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function passMatrix(url: string) {
  const qr = qrcode(0, 'M');
  qr.addData(url, 'Byte');
  qr.make();
  const length = qr.getModuleCount();
  return Array.from({ length }, (_, y) =>
    Array.from({ length }, (_, x) => qr.isDark(y, x)));
}
