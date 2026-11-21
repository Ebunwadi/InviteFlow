import { inflateSync } from 'node:zlib';
import { makeCheckInPass } from './check-in-token';
import { checkInQrPng } from './check-in-qr-png';
import { qrMatrix } from './check-in-qr';

describe('real QR PNG, suitable for CID email delivery', () => {
  const before = process.env.INVITATION_LINK_SECRET;
  beforeAll(() => {
    process.env.INVITATION_LINK_SECRET = 'sprint14-png-test-secret-do-not-use-live-1234567';
  });
  afterAll(() => {
    if (before === undefined) delete process.env.INVITATION_LINK_SECRET;
    else process.env.INVITATION_LINK_SECRET = before;
  });

  it('embeds the same QR matrix seen in the guest portal, with quiet zone', () => {
    const pass = makeCheckInPass();
    const png = checkInQrPng(pass.qr);
    expect(png.subarray(0, 8).equals(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    )).toBe(true);
    const side = 37 * 6;
    expect(png.toString('ascii', 12, 16)).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(side);
    expect(png.readUInt32BE(20)).toBe(side);
    // PNG chunks are standard CRC-protected and the RGB raster is inflated
    // to check the actual pixels, not just whether a signature was written.
    let position = 8;
    const compressed: Buffer[] = [];
    while (position < png.length) {
      const length = png.readUInt32BE(position);
      const kind = png.toString('ascii', position + 4, position + 8);
      if (kind === 'IDAT') compressed.push(
        png.subarray(position + 8, position + 8 + length),
      );
      position += length + 12;
      if (kind === 'IEND') break;
    }
    const raster = inflateSync(Buffer.concat(compressed));
    const pixel = (x: number, y: number) =>
      raster[y * (side * 3 + 1) + 1 + x * 3];
    expect(pixel(0, 0)).toBe(255); // 4-module quiet zone
    const matrix = qrMatrix(pass.qr);
    for (let y = 0; y < 29; y++) {
      for (let x = 0; x < 29; x++) {
        expect(pixel((x + 4) * 6 + 3, (y + 4) * 6 + 3))
          .toBe(matrix[y][x] ? 0 : 255);
      }
    }
    expect(png.length).toBeGreaterThan(200);
    expect(png.length).toBeLessThan(20_000);
  });
});
