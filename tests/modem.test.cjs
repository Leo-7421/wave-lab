const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, '../src/modem.js');
const M = fs.existsSync(file) ? require(file) : {};
const W = require('../src/wav.js');
function audio(text) { const tx = M.encode(text); return W.decode(W.encode(tx.samples, tx.sampleRate)); }
function noise(length) {
  let state = 0x12345678;
  return Float32Array.from({length}, () => {state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return ((state >>> 0) / 4294967296 - 0.5) * 0.2;});
}
function stretch(samples, factor) {
  const output = new Float32Array(Math.round(samples.length * factor));
  for (let i = 0; i < output.length; i++) {
    const position = i / factor;
    const left = Math.floor(position);
    const right = Math.min(samples.length - 1, left + 1);
    const fraction = position - left;
    output[i] = samples[left] * (1 - fraction) + samples[right] * fraction;
  }
  return output;
}
test('recovers actual PCM audio for Chinese, emoji, multiline and maximum-size payloads', () => {
  for (const text of ['你好，世界！🌊', 'Wave Lab\n声学通信', 'A'.repeat(256)]) {
    const a = audio(text); const result=M.decode(a.samples, a.sampleRate); assert.equal(result.text, text); assert.ok(result.syncScore >= 0.82 && result.syncScore <= 1);
  }
});
test('locates a frame after arbitrary leading silence, with attenuation and polarity inversion', () => {
  const a = audio('位置与音量独立');
  const shifted = new Float32Array(a.samples.length + 1619);
  shifted.set(a.samples.map(v => -v * 0.07), 1619);
  assert.equal(M.decode(shifted, a.sampleRate).text, '位置与音量独立');
});
test('recovers a phase-shifted 44.1 kHz fixture made by independent Python code', () => {
  const a = W.decode(fs.readFileSync(path.join(__dirname, 'fixtures/independent.wav')));
  assert.equal(M.decode(a.samples, a.sampleRate).text, '独立验证 🌊');
});
test('recovers a long message across positive and negative 0.5% sample-clock mismatch', () => {
  const text = '跨设备时钟偏差 🌊'.repeat(6);
  const encoded = M.encode(text);
  for (const factor of [0.995, 1.005]) {
    const captured = stretch(encoded.samples, factor);
    const result = M.decode(captured, encoded.sampleRate);
    assert.equal(result.text, text);
    assert.ok(Math.abs(result.sampleRateCorrectionPercent - (factor - 1) * 100) <= 0.05);
  }
});
test('recovers messages at the limits of the supported one-percent clock search', () => {
  const encoded = M.encode('时钟搜索边界');
  for (const factor of [0.99, 1.01]) {
    assert.equal(M.decode(stretch(encoded.samples, factor), encoded.sampleRate).text, '时钟搜索边界');
  }
});
test('moderate deterministic additive noise does not change the verified message', () => {
  const a = audio('有噪声也要核对'); const n = noise(a.samples.length);
  a.samples.forEach((v, i) => { a.samples[i] = v + n[i]; });
  assert.equal(M.decode(a.samples, a.sampleRate).text, '有噪声也要核对');
});
test('silence and unrelated noise never produce a successful message', () => {
  assert.throws(() => M.decode(new Float32Array(48000), 48000), /未找到/);
  assert.throws(() => M.decode(noise(96000), 48000), /未找到/);
});
test('decode errors report the best sync score without changing the no-sync message', () => {
  let failure;
  assert.throws(() => M.decode(new Float32Array(48000), 48000), error => { failure = error; return /未找到/.test(error.message); });
  assert.equal(failure.code, 'NO_SYNC');
  assert.equal(failure.bestSyncScore, 0);
});
test('payload tone substitution is caught by CRC, not displayed as text', () => {
  const a = audio('hello');
  // First payload bit of h (0x68) is zero. Replace its entire symbol with tone 1.
  const start = 5760 + (96 + 40) * 240;
  for (let i = 0; i < 240; i++) a.samples[start + i] = 0.65 * Math.sin(2 * Math.PI * 2200 * i / 48000);
  let failure;
  assert.throws(() => M.decode(a.samples, 48000), error => { failure = error; return /CRC/.test(error.message); });
  assert.equal(failure.code, 'CRC_FAILURE');
  assert.ok(failure.bestSyncScore >= 0.82);
});
test('truncated payload reports failure rather than recovering a prefix', () => {
  const a = audio('这是一个被截断的消息');
  assert.throws(() => M.decode(a.samples.slice(0, -15000), 48000), /完整|截断/);
});
test('rejects nonfinite samples and unbounded direct decoder input', () => {
  const a = new Float32Array(48000); a[200] = NaN;
  assert.throws(() => M.decode(a, 48000), /无效/);
  assert.throws(() => M.decode(new Float32Array(48000 * 31), 48000), /30/);
});
test('reports capture peak and RMS from real sample values', () => {
  const d = M.diagnose(Float32Array.from([-1, 1, 0, 0]), 48000);
  assert.equal(d.peak, 1);
  assert.ok(Math.abs(d.rms - Math.sqrt(0.5)) < 1e-12);
  assert.equal(d.estimatedSnrDb, null);
});
test('per-symbol energy is larger at the transmitted BFSK tone', () => {
  const sampleRate = 48000;
  const at1200 = Float32Array.from({length:240}, (_, i) => 0.5 * Math.sin(2 * Math.PI * 1200 * i / sampleRate));
  const at2200 = Float32Array.from({length:240}, (_, i) => 0.5 * Math.sin(2 * Math.PI * 2200 * i / sampleRate));
  const low = M.diagnose(at1200, sampleRate).energyTrace[0];
  const high = M.diagnose(at2200, sampleRate).energyTrace[0];
  assert.ok(low.e1200 > low.e2200 * 100);
  assert.ok(high.e2200 > high.e1200 * 100);
});
test('estimates known guard-referenced broadband SNR without clipping the capture', () => {
  const sampleRate = 48000;
  const encoded = M.encode('SNR 🌊');
  const pre = Math.round(sampleRate * 0.3);
  const post = Math.round(sampleRate * 0.5);
  const signalScale = 0.4;
  const signalPower = (0.65 * signalScale) ** 2 / 2;
  const sigma = Math.sqrt(signalPower / 10);
  const samples = new Float32Array(pre + encoded.samples.length + post);
  let state = 0x5eed1234;
  for (let i = 0; i < samples.length; i++) {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    const uniform = (state >>> 0) / 0x100000000;
    const noise = (uniform - 0.5) * Math.sqrt(12) * sigma;
    const sourceIndex = i - pre;
    const tone = sourceIndex >= 0 && sourceIndex < encoded.samples.length ? encoded.samples[sourceIndex] * signalScale : 0;
    samples[i] = tone + noise;
  }
  const decoded = M.decode(samples, sampleRate);
  assert.equal(decoded.text, 'SNR 🌊');
  const d = M.diagnose(samples, sampleRate, decoded);
  assert.ok(Math.abs(d.estimatedSnrDb - 10) < 1, `estimated ${d.estimatedSnrDb} dB`);
  assert.equal(d.clippedFraction, 0);
});
test('does not estimate SNR when there is no synchronized frame or when capture clips', () => {
  const silence = M.diagnose(new Float32Array(48000), 48000);
  assert.equal(silence.estimatedSnrDb, null);
  const encoded = M.encode('clip test');
  const padded = new Float32Array(14400 + encoded.samples.length + 24000);
  padded.set(encoded.samples, 14400);
  const result = M.decode(padded, 48000);
  for (let i = 0; i < Math.floor(padded.length * 0.01); i++) padded[i] = 1;
  const d = M.diagnose(padded, 48000, result);
  assert.ok(d.clippedFraction > 0.001);
  assert.equal(d.estimatedSnrDb, null);
});
