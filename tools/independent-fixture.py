"""Independent fixture / reference receiver. Python stdlib only; no JS imports."""
import argparse
import cmath
import json
import math
from pathlib import Path
import struct
import wave
import zlib

SYNC = bytes.fromhex('aaaaaaaa d3915ac72eb4680f')

def generate(path):
    payload = '独立验证 🌊'.encode('utf-8')
    header = b'WL\x01' + len(payload).to_bytes(2, 'big')
    frame = header + payload
    frame += struct.pack('>I', zlib.crc32(frame))
    bits = [(byte >> bit) & 1 for byte in SYNC + frame for bit in range(7, -1, -1)]
    rate = 44100
    samples = [0] * 1913  # deliberately not a symbol or hop boundary
    for k, bit in enumerate(bits):
        count = round((k + 1) * rate / 200) - round(k * rate / 200)
        freq = 2200 if bit else 1200
        samples.extend(round(0.21 * 32767 * math.sin(2 * math.pi * freq * j / rate + 0.73)) for j in range(count))
    samples.extend([0] * 1301)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), 'wb') as wav:
        wav.setparams((1, 2, rate, len(samples), 'NONE', 'not compressed'))
        wav.writeframes(struct.pack('<' + 'h' * len(samples), *samples))
    print(json.dumps({'fixture': str(path), 'message': payload.decode(), 'sampleRate': rate}, ensure_ascii=True))

def receive(path):
    # Independent DFT receiver for the known, unshifted 48 kHz exported format.
    with wave.open(str(path), 'rb') as wav:
        rate = wav.getframerate()
        assert wav.getnchannels() == 1 and wav.getsampwidth() == 2
        raw = wav.readframes(wav.getnframes())
    samples = struct.unpack('<' + 'h' * (len(raw) // 2), raw)
    start = round(rate * 0.12)
    length = rate // 200
    basis = [[cmath.exp(-2j * math.pi * f * i / rate) for i in range(length)] for f in (1200, 2200)]
    bits = []
    while start + length <= len(samples) - round(rate * 0.12):
        segment = samples[start:start + length]
        power = [abs(sum(v * w for v, w in zip(segment, b))) ** 2 for b in basis]
        bits.append(int(power[1] > power[0]))
        start += length
    values = bytes(sum(bits[i + j] << (7 - j) for j in range(8)) for i in range(0, len(bits) - 7, 8))
    assert values[:12] == SYNC
    frame = values[12:]
    assert frame[:3] == b'WL\x01'
    size = int.from_bytes(frame[3:5], 'big')
    assert len(frame) == size + 9
    crc = struct.unpack('>I', frame[-4:])[0]
    assert zlib.crc32(frame[:-4]) == crc
    print(json.dumps({'text':frame[5:-4].decode('utf-8'), 'crc':f'{crc:08X}', 'byteLength':size, 'verified':True}, ensure_ascii=True))

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['generate', 'receive'])
    parser.add_argument('path', type=Path)
    args = parser.parse_args()
    (generate if args.action == 'generate' else receive)(args.path)
