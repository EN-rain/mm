import test from 'node:test';
import assert from 'node:assert/strict';
import { remapContrastCurtainPixels, remapPinkObjectPixels } from '../src/scene/textureRemap';

function referenceSofaRemap(d: Uint8ClampedArray, w: number, h: number, mName: string) {
  const xMinWood = Math.floor(0.50 * w);
  const xMaxWood = Math.ceil(0.65 * w);
  const yMinWood = Math.floor(0.16 * h);
  const yMaxWood = Math.ceil(0.51 * h);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const idx = (py * w + px) * 4;
      const r = d[idx];
      const g = d[idx + 1];
      const b = d[idx + 2];
      if (r < 25 && g < 25 && b < 25) continue;
      if (mName === 'mat_68' && px >= xMinWood && px <= xMaxWood && py >= yMinWood && py <= yMaxWood && g - b > 26) {
        continue;
      }
      const shade = 0.55 * r + 0.30 * g + 0.15 * b;
      const t = Math.pow(Math.min(1, Math.max(0, (shade - 125) / 115)), 0.82);
      d[idx] = Math.round(206 + t * 46);
      d[idx + 1] = Math.round(210 + t * 43);
      d[idx + 2] = Math.round(228 + t * 27);
    }
  }
}

function referenceDeskMatRemap(d: Uint8ClampedArray) {
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    if (r < 20 && g < 20 && b < 20) continue;
    const shade = 0.32 * r + 0.50 * g + 0.18 * b;
    const t = Math.pow(Math.min(1, Math.max(0, (shade - 115) / 120)), 0.88);
    d[i] = Math.round(124 + t * 126);
    d[i + 1] = Math.round(130 + t * 121);
    d[i + 2] = Math.round(176 + t * 79);
  }
}

function referenceCurtainRemap(d: Uint8ClampedArray) {
  for (let i = 0; i < d.length; i += 4) {
    const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    const curved = Math.pow(lum, 0.88);
    d[i] = Math.round(58 + curved * 76);
    d[i + 1] = Math.round(54 + curved * 74);
    d[i + 2] = Math.round(92 + curved * 98);
  }
}

function makeSampleBuffer(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = (i * 37) & 255;
    buf[i * 4 + 1] = (i * 73 + 19) & 255;
    buf[i * 4 + 2] = (i * 113 + 51) & 255;
    buf[i * 4 + 3] = 255;
  }
  return buf;
}

function maxChannelDelta(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let maxD = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > maxD) maxD = d;
  }
  return maxD;
}

test('remapPinkObjectPixels matches reference curve within <=1 LSB on mat_68', () => {
  const w = 32;
  const h = 32;
  const a = makeSampleBuffer(w, h);
  const b = new Uint8ClampedArray(a);
  remapPinkObjectPixels(a, w, h, 'mat_68');
  referenceSofaRemap(b, w, h, 'mat_68');
  assert.ok(maxChannelDelta(a, b) <= 1);
});

test('remapPinkObjectPixels preserves wood island pixels on mat_68', () => {
  const w = 20;
  const h = 20;
  const buf = new Uint8ClampedArray(w * h * 4);
  const px = 11; // inside [0.50*20, 0.65*20] = [10..13]
  const py = 5;  // inside [0.16*20, 0.51*20] = [3..11]
  const idx = (py * w + px) * 4;
  buf[idx] = 190;
  buf[idx + 1] = 150;
  buf[idx + 2] = 90; // g - b = 60 > 26
  buf[idx + 3] = 255;
  remapPinkObjectPixels(buf, w, h, 'mat_68');
  assert.equal(buf[idx], 190);
  assert.equal(buf[idx + 1], 150);
  assert.equal(buf[idx + 2], 90);
});

test('remapPinkObjectPixels matches reference curve within <=1 LSB on mat_148', () => {
  const w = 32;
  const h = 32;
  const a = makeSampleBuffer(w, h);
  const b = new Uint8ClampedArray(a);
  remapPinkObjectPixels(a, w, h, 'mat_148');
  referenceDeskMatRemap(b);
  assert.ok(maxChannelDelta(a, b) <= 1);
});

test('remapContrastCurtainPixels matches reference curve within <=1 LSB', () => {
  const a = makeSampleBuffer(32, 32);
  const b = new Uint8ClampedArray(a);
  remapContrastCurtainPixels(a);
  referenceCurtainRemap(b);
  assert.ok(maxChannelDelta(a, b) <= 1);
});

test('remapContrastCurtainPixels keeps curtain pipe hardware steel while remapping cloth purple', () => {
  const w = 100;
  const h = 4;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    buf[i * 4] = 220;
    buf[i * 4 + 1] = 210;
    buf[i * 4 + 2] = 212;
    buf[i * 4 + 3] = 255;
  }
  remapContrastCurtainPixels(buf, w, h);

  // Steel pipe pixel (u = 0.10 < 0.327): neutral bright brushed steel (low blue-red spread)
  const pipeIdx = 10 * 4;
  assert.ok(buf[pipeIdx] >= 185);
  assert.ok(Math.abs(buf[pipeIdx + 2] - buf[pipeIdx]) <= 18);

  // Curtain cloth pixel (u = 0.60 >= 0.327): contrast indigo-purple (blue notably higher than red/green)
  const clothIdx = 60 * 4;
  assert.ok(buf[clothIdx + 2] - buf[clothIdx] >= 40);
});
