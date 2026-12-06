const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const filename = path.join(__dirname, '../src/protocol.js');
const P = fs.existsSync(filename) ? require(filename) : {};
test('CRC-32 matches the published check value, not an internal round trip', () => {
  assert.equal(P.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});
test('Chinese, emoji, line breaks and boundary spaces survive framing', () => {
  const message = '  你好，Wave Lab 🌊\n开源实验  ';
  const frame = P.encode(message);
  assert.deepEqual(Array.from(frame.slice(0, 5)), [0x57, 0x4c, 1, 0, new TextEncoder().encode(message).length]);
  assert.equal(P.decode(frame).text, message);
});
test('payload limits are UTF-8 bytes, with 256 accepted and 257 rejected', () => {
  assert.equal(P.decode(P.encode('A'.repeat(256))).text, 'A'.repeat(256));
  assert.throws(() => P.encode('A'.repeat(257)), /256/);
  assert.throws(() => P.encode('中'.repeat(86)), /256/);
  assert.throws(() => P.encode(' \n\t'), /消息/);
});
test('a changed payload cannot be reported as verified text', () => {
  const frame = P.encode('hello'); frame[5] ^= 1;
  assert.throws(() => P.decode(frame), /CRC/);
});
test('a truncated frame or unsupported version is rejected', () => {
  const frame = P.encode('测试');
  assert.throws(() => P.decode(frame.slice(0, -1)), /完整|长度/);
  frame[2] = 2; assert.throws(() => P.decode(frame), /版本/);
});
test('preserves an intentional leading U+FEFF instead of stripping it as a byte-order mark', () => {
  assert.equal(P.decode(P.encode('\ufeffhello 🌊')).text, '\ufeffhello 🌊');
});
