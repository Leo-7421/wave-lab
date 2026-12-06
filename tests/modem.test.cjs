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
test('recovers actual PCM audio for Chinese, emoji, multiline and maximum-size payloads', () => {
  for (const text of ['你好，世界！🌊', 'Wave Lab\n声学通信', 'A'.repeat(256)]) {
    const a = audio(text); assert.equal(M.decode(a.samples, a.sampleRate).text, text);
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
test('moderate deterministic additive noise does not change the verified message', () => {
  const a = audio('有噪声也要核对'); const n = noise(a.samples.length);
  a.samples.forEach((v, i) => { a.samples[i] = v + n[i]; });
  assert.equal(M.decode(a.samples, a.sampleRate).text, '有噪声也要核对');
});
test('silence and unrelated noise never produce a successful message', () => {
  assert.throws(() => M.decode(new Float32Array(48000), 48000), /未找到/);
  assert.throws(() => M.decode(noise(96000), 48000), /未找到/);
});
test('payload tone substitution is caught by CRC, not displayed as text', () => {
  const a = audio('hello');
  // First payload bit of h (0x68) is zero. Replace its entire symbol with tone 1.
  const start = 5760 + (96 + 40) * 240;
  for (let i = 0; i < 240; i++) a.samples[start + i] = 0.65 * Math.sin(2 * Math.PI * 2200 * i / 48000);
  assert.throws(() => M.decode(a.samples, 48000), /CRC/);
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
