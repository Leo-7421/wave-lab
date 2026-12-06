const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const filename = path.join(__dirname, '../src/wav.js');
const W = fs.existsSync(filename) ? require(filename) : {};
function fixture({channels = 1, rate = 48000, format = 1, bits = 16, values = [-32768, 0, 32767], junk = false} = {}) {
  const extra = junk ? 12 : 0;
  const b = Buffer.alloc(44 + extra + values.length * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(format, 20);
  b.writeUInt16LE(channels, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * channels * bits / 8, 28); b.writeUInt16LE(channels * bits / 8, 32); b.writeUInt16LE(bits, 34);
  if (junk) { b.write('JUNK', 36); b.writeUInt32LE(3, 40); b.write('abc', 44); }
  b.write('data', 36 + extra); b.writeUInt32LE(values.length * 2, 40 + extra);
  values.forEach((v, i) => b.writeInt16LE(v, 44 + extra + i * 2)); return b;
}
test('reads an independently assembled PCM fixture with signed sample values', () => {
  const r = W.decode(fixture());
  assert.equal(r.sampleRate, 48000); assert.equal(r.channels, 1);
  assert.deepEqual(Array.from(r.samples), [-1, 0, 32767 / 32768]);
});
test('skips unknown chunks and their odd-byte padding', () => {
  assert.equal(W.decode(fixture({junk:true})).samples[2], 32767 / 32768);
});
test('stereo downmix averages the channels instead of treating them as consecutive samples', () => {
  const r = W.decode(fixture({channels:2, values:[16384, 0, -16384, 0]}));
  assert.deepEqual(Array.from(r.samples), [0.25, -0.25]);
});
test('export is actual PCM16 WAV with bounded quantization error', () => {
  const samples = Float32Array.from([-1, -0.25, 0, 0.4, 1]);
  const out = W.encode(samples, 48000); const view = new DataView(out);
  assert.equal(view.getUint16(20, true), 1); assert.equal(view.getUint16(34, true), 16);
  const back = W.decode(out);
  samples.forEach((v, i) => assert.ok(Math.abs(v - back.samples[i]) <= 1 / 32768));
});
test('rejects arbitrary files, unsupported encodings and invalid sample layouts', () => {
  assert.throws(() => W.decode(Buffer.from('not audio')), /WAV|RIFF/);
  assert.throws(() => W.decode(fixture({format:3})), /PCM/);
  assert.throws(() => W.decode(fixture({rate:2000})), /采样率/);
  assert.throws(() => W.decode(fixture({channels:2})), /对齐|完整/);
});
test('rejects oversized chunks and truncated data instead of silently shortening the message', () => {
  const b = fixture(); b.writeUInt32LE(0xffffffff, 40);
  assert.throws(() => W.decode(b), /截断|完整/);
  assert.throws(() => W.decode(fixture().subarray(0, 45)), /截断|完整/);
});
test('rejects audio beyond the documented 30-second processing limit', () => {
  const b = fixture({rate:8000, values:new Array(8000 * 31).fill(0)});
  assert.throws(() => W.decode(b), /30/);
});
