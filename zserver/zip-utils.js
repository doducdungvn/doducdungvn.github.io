/* Z-Server Pro — Pure JS PKZIP Builder (CRC-32 + UTF-8 Flag 0x0800, Store method) */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ZZip = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function toBytes(input) {
    if (input instanceof Uint8Array) return input;
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(input)) return new Uint8Array(input);
    const str = String(input == null ? '' : input);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(str, 'utf8'));
    const arr = [];
    for (let i = 0; i < str.length; i++) arr.push(str.charCodeAt(i) & 0xff);
    return new Uint8Array(arr);
  }

  function dosDateTime(date) {
    const d = date instanceof Date ? date : new Date();
    const year = Math.max(1980, d.getFullYear()) - 1980;
    const month = d.getMonth() + 1;
    const day = d.getDate();
    const hour = d.getHours();
    const min = d.getMinutes();
    const sec = Math.floor(d.getSeconds() / 2);
    return {
      time: ((hour << 11) | (min << 5) | sec) & 0xffff,
      date: ((year << 9) | (month << 5) | day) & 0xffff
    };
  }

  function writeU16(arr, off, val) {
    arr[off] = val & 0xff;
    arr[off + 1] = (val >>> 8) & 0xff;
  }

  function writeU32(arr, off, val) {
    arr[off] = val & 0xff;
    arr[off + 1] = (val >>> 8) & 0xff;
    arr[off + 2] = (val >>> 16) & 0xff;
    arr[off + 3] = (val >>> 24) & 0xff;
  }

  /**
   * Build a standard PKZIP Uint8Array from entries: [{ name, data, mtime }]
   * Optionally accepts `compressFn(uint8) -> uint8` for deflate (level 8) support.
   */
  function buildZip(entries, opts) {
    const compressFn = opts && typeof opts.deflate === 'function' ? opts.deflate : null;
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const cleanName = String(entry.name || 'file').replace(/\\/g, '/').replace(/^\/+/, '');
      const nameBytes = toBytes(cleanName);
      const rawBytes = toBytes(entry.data);
      const crc = crc32(rawBytes);
      let method = 0;
      let bodyBytes = rawBytes;

      if (compressFn && rawBytes.length > 64) {
        try {
          const compressed = toBytes(compressFn(rawBytes));
          if (compressed.length < rawBytes.length) {
            method = 8;
            bodyBytes = compressed;
          }
        } catch {
          method = 0;
          bodyBytes = rawBytes;
        }
      }

      const dt = dosDateTime(entry.mtime);
      const localHeader = new Uint8Array(30 + nameBytes.length);
      writeU32(localHeader, 0, 0x04034b50); // Local file header signature
      writeU16(localHeader, 4, 20);         // Version needed
      writeU16(localHeader, 6, 0x0800);     // General purpose bit flag (UTF-8)
      writeU16(localHeader, 8, method);     // Compression method
      writeU16(localHeader, 10, dt.time);
      writeU16(localHeader, 12, dt.date);
      writeU32(localHeader, 14, crc);
      writeU32(localHeader, 18, bodyBytes.length);
      writeU32(localHeader, 22, rawBytes.length);
      writeU16(localHeader, 26, nameBytes.length);
      writeU16(localHeader, 28, 0);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, bodyBytes);

      const central = new Uint8Array(46 + nameBytes.length);
      writeU32(central, 0, 0x02014b50); // Central directory signature
      writeU16(central, 4, 20);         // Version made by
      writeU16(central, 6, 20);         // Version needed
      writeU16(central, 8, 0x0800);     // UTF-8 flag
      writeU16(central, 10, method);
      writeU16(central, 12, dt.time);
      writeU16(central, 14, dt.date);
      writeU32(central, 16, crc);
      writeU32(central, 20, bodyBytes.length);
      writeU32(central, 24, rawBytes.length);
      writeU16(central, 28, nameBytes.length);
      writeU16(central, 30, 0);
      writeU16(central, 32, 0);
      writeU16(central, 34, 0);
      writeU16(central, 36, 0);
      writeU32(central, 38, 0);
      writeU32(central, 42, offset);
      central.set(nameBytes, 46);
      centralParts.push(central);

      offset += localHeader.length + bodyBytes.length;
    }

    let centralSize = 0;
    for (const c of centralParts) centralSize += c.length;

    const eocd = new Uint8Array(22);
    writeU32(eocd, 0, 0x06054b50);
    writeU16(eocd, 4, 0);
    writeU16(eocd, 6, 0);
    writeU16(eocd, 8, entries.length);
    writeU16(eocd, 10, entries.length);
    writeU32(eocd, 12, centralSize);
    writeU32(eocd, 16, offset);
    writeU16(eocd, 20, 0);

    let totalLen = offset + centralSize + eocd.length;
    const result = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of localParts) { result.set(p, pos); pos += p.length; }
    for (const p of centralParts) { result.set(p, pos); pos += p.length; }
    result.set(eocd, pos);
    return result;
  }

  return { crc32, buildZip };
});
