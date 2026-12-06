/* Wave Lab byte protocol. MIT. See docs/PROTOCOL.md. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WLProtocol = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_BYTES = 256;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function encode(text) {
    if (typeof text !== 'string' || !text.trim()) throw new Error('请输入一条非空消息。');
    const payload = encoder.encode(text);
    if (payload.length > MAX_BYTES) throw new Error('消息最多支持 256 个 UTF-8 字节，请缩短内容。');
    const frame = new Uint8Array(5 + payload.length + 4);
    frame.set([0x57, 0x4c, 1, payload.length >>> 8, payload.length & 255]);
    frame.set(payload, 5);
    new DataView(frame.buffer).setUint32(frame.length - 4, crc32(frame.subarray(0, -4)));
    return frame;
  }
  function decode(frame) {
    if (!(frame instanceof Uint8Array) || frame.length < 9) throw new Error('数据帧不完整。');
    if (frame[0] !== 0x57 || frame[1] !== 0x4c) throw new Error('未识别到 Wave Lab 数据帧。');
    if (frame[2] !== 1) throw new Error('暂不支持这个协议版本。');
    const size = frame[3] * 256 + frame[4];
    if (size < 1 || size > MAX_BYTES || frame.length !== size + 9) throw new Error('数据帧长度异常或内容不完整。');
    const crc = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(frame.length - 4);
    if (crc32(frame.subarray(0, -4)) !== crc) {
      const error = new Error('CRC 校验失败：音频中的消息已损坏，请使用完整的原始音频重试。');
      error.code = 'CRC_FAILURE';
      throw error;
    }
    let text;
    try { text = decoder.decode(frame.subarray(5, -4)); }
    catch (_) { throw new Error('消息不是有效的 UTF-8 文本。'); }
    return { text, byteLength: size, crc: crc.toString(16).padStart(8, '0').toUpperCase() };
  }
  return Object.freeze({ MAX_BYTES, crc32, encode, decode });
});
