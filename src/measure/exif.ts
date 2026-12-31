/** The lens's 35 mm-equivalent focal length from a JPEG's EXIF data, when the camera wrote one. */
export function focal35(buf: ArrayBuffer): number | undefined {
  try {
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xffd8) return undefined;
    for (let o = 2; o + 4 < v.byteLength;) {
      const marker = v.getUint16(o), size = v.getUint16(o + 2);
      if ((marker & 0xff00) !== 0xff00) return undefined;
      if (marker === 0xffe1 && v.getUint32(o + 4) === 0x45786966) { // "Exif"
        const t = o + 10, le = v.getUint16(t) === 0x4949;
        const find = (ifd: number, tag: number) => {
          for (let i = 0, n = v.getUint16(ifd, le); i < n; i++) if (v.getUint16(ifd + 2 + 12 * i, le) === tag) return ifd + 2 + 12 * i;
          return -1;
        };
        const sub = find(t + v.getUint32(t + 4, le), 0x8769); // pointer to the Exif block
        if (sub < 0) return undefined;
        const e = find(t + v.getUint32(sub + 8, le), 0xa405); // FocalLengthIn35mmFilm
        return e < 0 ? undefined : v.getUint16(e + 8, le) || undefined;
      }
      o += 2 + size;
    }
  } catch { /* cut-off or odd file: no lens info */ }
  return undefined;
}
