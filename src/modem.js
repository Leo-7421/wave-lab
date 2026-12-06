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
  const SYNC_THRESHOLD = 0.82;
  const CLOCK_SEARCH_RANGE = 0.01;
  const CLOCK_SEARCH_STEP = 0.0005;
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
    try {
      return { ...decodeAtSampleRate(samples, sampleRate), sampleRateCorrectionPercent: 0 };
    } catch (initialError) {
      let bestError = initialError;
      let bestScore = Number.isFinite(initialError.bestSyncScore) ? initialError.bestSyncScore : -Infinity;
      let bestDecode = null;
      for (let offset = -CLOCK_SEARCH_RANGE; offset <= CLOCK_SEARCH_RANGE; offset += CLOCK_SEARCH_STEP) {
        if (Math.abs(offset) < CLOCK_SEARCH_STEP / 2) continue;
        const candidateRate = sampleRate * (1 + offset);
        if (candidateRate < 8000 || candidateRate > 96000) continue;
        try {
          const decoded = decodeAtSampleRate(samples, candidateRate);
          const candidate = {
            ...decoded,
            startSeconds: decoded.startSeconds * candidateRate / sampleRate,
            sampleRateCorrectionPercent: offset * 100
          };
          if (!bestDecode || candidate.syncScore > bestDecode.syncScore ||
              (candidate.syncScore === bestDecode.syncScore && Math.abs(offset) < Math.abs(bestDecode.sampleRateCorrectionPercent / 100))) {
            bestDecode = candidate;
          }
        } catch (error) {
          const score = Number.isFinite(error.bestSyncScore) ? error.bestSyncScore : -Infinity;
          if (score > bestScore) { bestError = error; bestScore = score; }
        }
      }
      if (bestDecode) return bestDecode;
      throw bestError;
    }
  }
  function decodeAtSampleRate(samples, sampleRate) {
    const decodeError = (message, code, bestSyncScore = null) => {
      const error = new Error(message);
      error.code = code;
      if (Number.isFinite(bestSyncScore)) error.bestSyncScore = bestSyncScore;
      return error;
    };
    if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 96000) throw new Error('采样率需在 8000–96000 Hz 之间。');
    const sps = sampleRate / BIT_RATE;
    const phases = 8;
    const hops = Math.max(0, Math.floor((samples.length - Math.ceil(sps)) / (sps / phases)) + 1);
    if (hops < prefixBits.length * phases) throw decodeError('未找到完整的 Wave Lab 同步序列，音频可能过短。', 'NO_SYNC');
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
    let bestSyncScore = -Infinity;
    const last = hops - (prefixBits.length - 1) * phases;
    for (let h = 0; h < last; h++) {
      let score = 0;
      for (let k = 0; k < prefixBits.length; k++) score += decisions[h + k * phases] * (prefixBits[k] ? 1 : -1);
      score /= prefixBits.length;
      if (score > bestSyncScore) bestSyncScore = score;
      if (score >= SYNC_THRESHOLD) candidates.push({ h, score });
    }
    if (!candidates.length) throw decodeError('未找到 Wave Lab 消息。请导入本项目生成的完整 WAV 音频。', 'NO_SYNC', bestSyncScore);
    candidates.sort((a, b) => b.score - a.score || a.h - b.h);
    function bytesAt(h, count) {
      const bytes = new Uint8Array(count);
      for (let i = 0; i < count * 8; i++) {
        const index = h + i * phases;
        if (index >= decisions.length) throw decodeError('已找到同步序列，但消息被截断，数据不完整。', 'TRUNCATED_FRAME');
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
        if (head[2] !== 1) { frameError ||= decodeError('暂不支持这个协议版本。', 'UNSUPPORTED_PROTOCOL'); continue; }
        const size = head[3] * 256 + head[4];
        if (!size || size > Protocol.MAX_BYTES) { frameError ||= decodeError('消息长度异常，音频可能已损坏。', 'INVALID_LENGTH'); continue; }
        const frame = bytesAt(dataHop, size + 9);
        const result = Protocol.decode(frame);
        return { ...result, syncScore:candidate.score, startSeconds: candidate.h * sps / phases / sampleRate,
          duration: (prefixBits.length + frame.length * 8) / BIT_RATE };
      } catch (error) { frameError ||= error; }
    }
    throw decodeError(
      frameError?.message || '同步序列已找到，但未能恢复有效的数据帧。',
      frameError?.code || 'INVALID_FRAME',
      bestSyncScore
    );
  }
  function diagnose(samples, sampleRate, decodeResult = null) {
    if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000) throw new Error('采样率需在 8000–96000 Hz 之间。');
    if (!samples || samples.length > sampleRate * 30) throw new Error('音频不能超过 30 秒。');
    if (!samples.length) throw new Error('音频没有样本。');
    let peak = 0, squareSum = 0, clipped = 0;
    for (let i = 0; i < samples.length; i++) {
      const value = samples[i];
      if (!Number.isFinite(value)) throw new Error('音频包含无效的样本数值。');
      const magnitude = Math.abs(value);
      if (magnitude > peak) peak = magnitude;
      if (magnitude >= 0.999) clipped++;
      squareSum += value * value;
    }
    const rms = Math.sqrt(squareSum / samples.length);
    const clippedFraction = clipped / samples.length;
    const samplesPerSymbol = sampleRate / BIT_RATE;
    const coeff0 = 2 * Math.cos(2 * Math.PI * TONES[0] / sampleRate);
    const coeff1 = 2 * Math.cos(2 * Math.PI * TONES[1] / sampleRate);
    const energyTrace = [];
    for (let symbol = 0; ; symbol++) {
      const start = Math.round(symbol * samplesPerSymbol);
      const end = Math.round((symbol + 1) * samplesPerSymbol);
      if (end > samples.length || end <= start) break;
      let q10 = 0, q20 = 0, q11 = 0, q21 = 0;
      for (let i = start; i < end; i++) {
        const value = samples[i];
        const next0 = value + coeff0 * q10 - q20; q20 = q10; q10 = next0;
        const next1 = value + coeff1 * q11 - q21; q21 = q11; q11 = next1;
      }
      const length = end - start;
      const e1200 = Math.max(0, q10 * q10 + q20 * q20 - coeff0 * q10 * q20) / (length * length);
      const e2200 = Math.max(0, q11 * q11 + q21 * q21 - coeff1 * q11 * q21) / (length * length);
      energyTrace.push({ timeSeconds: (start + end) / (2 * sampleRate), e1200, e2200 });
    }
    let estimatedSnrDb = null;
    if (decodeResult && Number.isFinite(decodeResult.startSeconds) && Number.isFinite(decodeResult.duration) &&
        decodeResult.startSeconds >= 0 && decodeResult.duration > 0 && clippedFraction <= 0.001) {
      const frameStart = Math.round(decodeResult.startSeconds * sampleRate);
      const frameEnd = Math.round((decodeResult.startSeconds + decodeResult.duration) * sampleRate);
      const leadingEnd = Math.max(0, Math.round((decodeResult.startSeconds - GUARD_SECONDS) * sampleRate));
      const trailingStart = Math.min(samples.length, Math.round((decodeResult.startSeconds + decodeResult.duration + GUARD_SECONDS) * sampleRate));
      const activeCount = Math.max(0, frameEnd - frameStart);
      const noiseRanges = [[0, leadingEnd], [trailingStart, samples.length]];
      const noiseCount = noiseRanges.reduce((total, [start, end]) => total + Math.max(0, end - start), 0);
      if (activeCount >= sampleRate * 0.1 && noiseCount >= sampleRate * 0.05) {
        let activeSquares = 0, noiseSquares = 0;
        for (let i = frameStart; i < frameEnd && i < samples.length; i++) activeSquares += samples[i] * samples[i];
        for (const [start, end] of noiseRanges) for (let i = start; i < end; i++) noiseSquares += samples[i] * samples[i];
        const pActive = activeSquares / activeCount;
        const pNoise = noiseSquares / noiseCount;
        const signalPower = pActive - pNoise;
        if (pNoise > 1e-12 && signalPower > 1e-12) estimatedSnrDb = 10 * Math.log10(signalPower / pNoise);
      }
    }
    return { peak, rms, clippedFraction, energyTrace, estimatedSnrDb };
  }
  return Object.freeze({ SAMPLE_RATE, BIT_RATE, TONES, GUARD_SECONDS, SYNC_THRESHOLD, encode, decode, diagnose });
});
