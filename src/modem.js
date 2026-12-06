/* Fixed-rate BFSK modem. Decodes PCM samples; never reads cached transmit text. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./protocol.js'));
  else root.WLModem = factory(root.WLProtocol);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Protocol) {
  'use strict';
  const SAMPLE_RATE = 48000;
  const BIT_RATE = 200;
  const TONES = Object.freeze([1200, 2200]);
  const GUARD_SECONDS = 0.12;
  const PREFIX = Uint8Array.from([0xaa, 0xaa, 0xaa, 0xaa, 0xd3, 0x91, 0x5a, 0xc7, 0x2e, 0xb4, 0x68, 0x0f]);
  function toBits(bytes) {
    const bits = new Uint8Array(bytes.length * 8);
    bytes.forEach((byte, i) => { for (let b = 0; b < 8; b++) bits[i * 8 + b] = (byte >>> (7 - b)) & 1; });
    return bits;
  }
  const prefixBits = toBits(PREFIX);
  function encode(text) {
    const frame = Protocol.encode(text);
    const all = new Uint8Array(PREFIX.length + frame.length);
    all.set(PREFIX); all.set(frame, PREFIX.length);
    const bits = toBits(all);
    const sps = SAMPLE_RATE / BIT_RATE;
    const guard = Math.round(SAMPLE_RATE * GUARD_SECONDS);
    const samples = new Float32Array(guard * 2 + bits.length * sps);
    // Integer tone periods per symbol at 48 kHz keep the waveform phase continuous.
    for (let k = 0; k < bits.length; k++) {
      const omega = 2 * Math.PI * TONES[bits[k]] / SAMPLE_RATE;
      for (let n = 0; n < sps; n++) samples[guard + k * sps + n] = 0.65 * Math.sin(omega * n);
    }
    const result = Protocol.decode(frame);
    return { samples, sampleRate: SAMPLE_RATE, duration: samples.length / SAMPLE_RATE,
      byteLength: result.byteLength, crc: result.crc };
  }
  function decode(samples, sampleRate) {
    if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000) throw new Error('采样率需在 8000–96000 Hz 之间。');
    if (!samples || samples.length > sampleRate * 30) throw new Error('音频不能超过 30 秒。');
    for (let i = 0; i < samples.length; i++) if (!Number.isFinite(samples[i])) throw new Error('音频包含无效的样本数值。');
    const sps = sampleRate / BIT_RATE;
    const phases = 8;
    const hops = Math.max(0, Math.floor((samples.length - Math.ceil(sps)) / (sps / phases)) + 1);
    if (hops < prefixBits.length * phases) throw new Error('未找到完整的 Wave Lab 同步序列，音频可能过短。');
    const c0 = 2 * Math.cos(2 * Math.PI * TONES[0] / sampleRate);
    const c1 = 2 * Math.cos(2 * Math.PI * TONES[1] / sampleRate);
    const decisions = new Float32Array(hops);
    // Evaluate both tone energies at 8 timing phases. O(samples * phases), bounded to 30 s.
    for (let h = 0; h < hops; h++) {
      const start = Math.round(h * sps / phases);
      const end = Math.min(samples.length, Math.round((h + phases) * sps / phases));
      let a0 = 0, b0 = 0, a1 = 0, b1 = 0;
      for (let i = start; i < end; i++) {
        const v = samples[i];
        const next0 = v + c0 * a0 - b0; b0 = a0; a0 = next0;
        const next1 = v + c1 * a1 - b1; b1 = a1; a1 = next1;
      }
      const p0 = Math.max(0, a0 * a0 + b0 * b0 - c0 * a0 * b0);
      const p1 = Math.max(0, a1 * a1 + b1 * b1 - c1 * a1 * b1);
      decisions[h] = (p1 - p0) / (p1 + p0 + 1e-14);
    }
    const candidates = [];
    const last = hops - (prefixBits.length - 1) * phases;
    for (let h = 0; h < last; h++) {
      let score = 0;
      for (let k = 0; k < prefixBits.length; k++) score += decisions[h + k * phases] * (prefixBits[k] ? 1 : -1);
      score /= prefixBits.length;
      if (score >= 0.82) candidates.push({ h, score });
    }
    if (!candidates.length) throw new Error('未找到 Wave Lab 消息。请导入本项目生成的完整 WAV 音频。');
    candidates.sort((a, b) => b.score - a.score || a.h - b.h);
    function bytesAt(h, count) {
      const bytes = new Uint8Array(count);
      for (let i = 0; i < count * 8; i++) {
        const index = h + i * phases;
        if (index >= decisions.length) throw new Error('已找到同步序列，但消息被截断，数据不完整。');
        bytes[i >>> 3] |= (decisions[index] > 0 ? 1 : 0) << (7 - (i & 7));
      }
      return bytes;
    }
    let frameError = null;
    for (const candidate of candidates.slice(0, 64)) {
      const dataHop = candidate.h + prefixBits.length * phases;
      try {
        const head = bytesAt(dataHop, 5);
        if (head[0] !== 0x57 || head[1] !== 0x4c) continue;
        if (head[2] !== 1) { frameError ||= new Error('暂不支持这个协议版本。'); continue; }
        const size = head[3] * 256 + head[4];
        if (!size || size > Protocol.MAX_BYTES) { frameError ||= new Error('消息长度异常，音频可能已损坏。'); continue; }
        const frame = bytesAt(dataHop, size + 9);
        const result = Protocol.decode(frame);
        return { ...result, startSeconds: candidate.h * sps / phases / sampleRate,
          duration: (prefixBits.length + frame.length * 8) / BIT_RATE };
      } catch (error) { frameError ||= error; }
    }
    throw frameError || new Error('同步序列已找到，但未能恢复有效的数据帧。');
  }
  return Object.freeze({ SAMPLE_RATE, BIT_RATE, TONES, GUARD_SECONDS, encode, decode });
});
