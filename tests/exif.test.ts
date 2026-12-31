import test from 'node:test';
import assert from 'node:assert/strict';
import { focal35 } from '../src/measure/exif.ts';

/** A minimal JPEG holding only an EXIF block with FocalLengthIn35mmFilm. */
function jpeg(f35: number, le: boolean): ArrayBuffer {
  const b = new DataView(new ArrayBuffer(64));
  const u16 = (o: number, v: number) => b.setUint16(o, v, le), u32 = (o: number, v: number) => b.setUint32(o, v, le);
  b.setUint16(0, 0xffd8); b.setUint16(2, 0xffe1); b.setUint16(4, 58); b.setUint32(6, 0x45786966); // SOI, APP1, size, "Exif"
  const t = 12;
  b.setUint16(t, le ? 0x4949 : 0x4d4d); u16(t + 2, 42); u32(t + 4, 8);
  u16(t + 8, 1); u16(t + 10, 0x8769); u16(t + 12, 4); u32(t + 14, 1); u32(t + 18, 26); u32(t + 22, 0); // IFD0: pointer to Exif IFD at 26
  u16(t + 26, 1); u16(t + 28, 0xa405); u16(t + 30, 3); u32(t + 32, 1); u16(t + 36, f35);            // Exif IFD: the tag
  return b.buffer;
}

test('reads the 35 mm focal length from EXIF, either byte order', () => {
  assert.equal(focal35(jpeg(26, true)), 26);
  assert.equal(focal35(jpeg(13, false)), 13);
});

test('gives nothing for files without it', () => {
  assert.equal(focal35(new ArrayBuffer(0)), undefined);
  assert.equal(focal35(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]).buffer), undefined);
  assert.equal(focal35(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49]).buffer), undefined);
});
