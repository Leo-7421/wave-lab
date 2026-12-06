/* Bounded RIFF / PCM16 reader and writer. No browser audio resampling. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WLWav = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_FILE_BYTES = 16 * 1024 * 1024;
  const MAX_SECONDS = 30;
  function validateRate(rate) {
    if (!Number.isInteger(rate) || rate < 8000 || rate > 96000) throw new Error('支持的采样率范围为 8000–96000 Hz。');
  }
  function encode(samples, sampleRate) {
    validateRate(sampleRate);
    if (!samples.length || samples.length > sampleRate * MAX_SECONDS) throw new Error('音频需非空且不超过 30 秒。');
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const put = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
    put(0, 'RIFF'); view.setUint32(4, buffer.byteLength - 8, true); put(8, 'WAVE');
    put(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); put(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
      if (!Number.isFinite(samples[i])) throw new Error('音频包含无效的样本数值。');
      view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768))), true);
    }
    return buffer;
  }
  function decode(input) {
    const bytes = input instanceof ArrayBuffer ? new Uint8Array(input)
      : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : null;
    if (!bytes || bytes.byteLength < 12) throw new Error('这不是有效的 RIFF WAV 文件。');
    if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('WAV 文件不能超过 16 MiB。');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
    if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('请选择标准 RIFF WAV 文件，暂不支持 MP3 等格式。');
    const end = view.getUint32(4, true) + 8;
    if (end > bytes.length || end < 12) throw new Error('WAV 文件已截断，内容不完整。');
    let format = null;
    let data = null;
    for (let pos = 12; pos < end;) {
      if (pos + 8 > end) throw new Error('WAV 区块头不完整。');
      const size = view.getUint32(pos + 4, true);
      const start = pos + 8;
      if (size > end - start || start + size + (size & 1) > end) throw new Error('WAV 区块已截断，内容不完整。');
      if (tag(pos) === 'fmt ') {
        if (format || size < 16) throw new Error('WAV 格式区块不完整或重复。');
        format = {
          code: view.getUint16(start, true), channels: view.getUint16(start + 2, true),
          sampleRate: view.getUint32(start + 4, true), byteRate: view.getUint32(start + 8, true),
          align: view.getUint16(start + 12, true), bits: view.getUint16(start + 14, true)
        };
      } else if (tag(pos) === 'data') {
        if (data) throw new Error('暂不支持含多个数据区块的 WAV。');
        data = { start, size };
      }
      pos = start + size + (size & 1);
    }
    if (!format || !data) throw new Error('WAV 缺少完整的格式或音频数据区块。');
    const {code, channels, sampleRate, byteRate, align, bits} = format;
    if (code !== 1 || bits !== 16 || (channels !== 1 && channels !== 2)) throw new Error('仅支持 16-bit PCM 单声道或双声道 WAV。');
    validateRate(sampleRate);
    if (align !== channels * 2 || byteRate !== sampleRate * align || data.size % align) throw new Error('WAV 样本对齐异常，数据不完整。');
    const count = data.size / align;
    if (!count) throw new Error('WAV 没有音频样本。');
    if (count / sampleRate > MAX_SECONDS) throw new Error('音频不能超过 30 秒，请裁剪后重试。');
    const samples = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let value = 0;
      for (let c = 0; c < channels; c++) value += view.getInt16(data.start + i * align + c * 2, true) / 32768;
      samples[i] = value / channels;
    }
    return { samples, sampleRate, channels, duration: count / sampleRate };
  }
  return Object.freeze({ MAX_FILE_BYTES, MAX_SECONDS, encode, decode });
});
