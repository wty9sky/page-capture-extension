/*
 * 轻量 ZIP 生成器（无外部依赖）。
 * 使用 CompressionStream('deflate-raw') 进行 DEFLATE 压缩（方法 8），
 * 若环境不支持或压缩后体积更大，则回退为 STORE（方法 0）。
 * 仅在扩展的 offscreen 文档中使用（存在 Blob / CompressionStream / TextEncoder）。
 */
(function (global) {
  'use strict';

  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(u8) {
    var c = 0xffffffff;
    for (var i = 0; i < u8.length; i++) {
      c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  async function deflateRaw(u8) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      var cs = new CompressionStream('deflate-raw');
      var src = new Blob([u8]).stream();
      var stream = src.pipeThrough(cs);
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (e) {
      return null;
    }
  }

  function concat(arrays) {
    var total = 0;
    for (var i = 0; i < arrays.length; i++) total += arrays[i].length;
    var out = new Uint8Array(total);
    var off = 0;
    for (var j = 0; j < arrays.length; j++) {
      out.set(arrays[j], off);
      off += arrays[j].length;
    }
    return out;
  }

  function u16(v) {
    var b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v, true);
    return b;
  }

  function u32(v) {
    var b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v, true);
    return b;
  }

  function dosDateTime(d) {
    var time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time: time, date: date };
  }

  /**
   * files: [{ name: string, data: Uint8Array, mtime?: Date }]
   * 返回 Blob(application/zip)
   */
  async function buildZip(files) {
    var enc = new TextEncoder();
    var localParts = [];
    var centralParts = [];
    var offset = 0;

    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var nameBytes = enc.encode(f.name);
      var raw = f.data;
      var data = raw;
      var method = 0;

      var def = await deflateRaw(raw);
      if (def && def.length < raw.length) {
        method = 8;
        data = def;
      }

      var crc = crc32(raw);
      var dt = dosDateTime(f.mtime || new Date());
      var flags = 0x0800; // UTF-8 文件名

      var local = concat([
        u32(0x04034b50), u16(20), u16(flags), u16(method),
        u16(dt.time), u16(dt.date),
        u32(crc), u32(data.length), u32(raw.length),
        u16(nameBytes.length), u16(0),
        nameBytes
      ]);
      localParts.push(local, data);

      var central = concat([
        u32(0x02014b50), u16(20), u16(20), u16(flags), u16(method),
        u16(dt.time), u16(dt.date),
        u32(crc), u32(data.length), u32(raw.length),
        u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0),
        u32(0), u32(offset),
        nameBytes
      ]);
      centralParts.push(central);

      offset += local.length + data.length;
    }

    var centralDir = concat(centralParts);
    var eocd = concat([
      u32(0x06054b50), u16(0), u16(0),
      u16(files.length), u16(files.length),
      u32(centralDir.length), u32(offset), u16(0)
    ]);

    return new Blob([concat(localParts.concat([centralDir, eocd]))], { type: 'application/zip' });
  }

  global.PageCaptureZip = { buildZip: buildZip, crc32: crc32 };
})(typeof self !== 'undefined' ? self : this);
