import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPetalUniformBuffers,
  getStaticPetalSpecs,
  hash11,
  packActiveSakuraPetals,
  PERP_DIR_X,
  PERP_DIR_Y,
  TIER0_END,
  TIER1_END,
  TOTAL_SAKURA_PETALS,
  WIND_DIR_X,
  WIND_DIR_Y,
} from './introRevealPetals.ts';

function glslFract(x: number): number {
  return x - Math.floor(x);
}

function glslSmoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

test('packActiveSakuraPetals returns 0 active petals at rest and finish', () => {
  const buf = createPetalUniformBuffers();

  packActiveSakuraPetals(buf, 0, 0, 16 / 9, 1080, 0.5, 0.5);
  assert.equal(buf.farEnd, 0);
  assert.equal(buf.midEnd, 0);
  assert.equal(buf.fgEnd, 0);

  packActiveSakuraPetals(buf, 0.02, 0.05, 16 / 9, 1080, 0.5, 0.5);
  assert.equal(buf.fgEnd, 0);

  packActiveSakuraPetals(buf, 0.99, 1.85, 16 / 9, 1080, 0.5, 0.5);
  assert.equal(buf.fgEnd, 0);
});

test('packActiveSakuraPetals matches reference per-petal transform and tier ordering', () => {
  const buf = createPetalUniformBuffers();
  const progress = 0.42;
  const time = 0.78;
  const aspect = 16 / 9;
  const height = 1080;
  const mouseX = 0.62;
  const mouseY = 0.35;

  packActiveSakuraPetals(buf, progress, time, aspect, height, mouseX, mouseY);

  assert.ok(buf.farEnd > 0, 'far petals should be active at midpoint');
  assert.ok(buf.midEnd > buf.farEnd, 'mid petals should be active at midpoint');
  assert.ok(buf.fgEnd > buf.midEnd, 'fg petals should be active at midpoint');
  assert.ok(buf.fgEnd <= TOTAL_SAKURA_PETALS);

  const specs = getStaticPetalSpecs();
  assert.equal(specs.length, TOTAL_SAKURA_PETALS);

  // Independently compute first active Tier-1 petal to verify column-major rotation & scaling matrix
  const maxAlong = 0.5 * (aspect * Math.abs(WIND_DIR_X) + Math.abs(WIND_DIR_Y));
  const maxPerp = 0.5 * (aspect * Math.abs(PERP_DIR_X) + Math.abs(PERP_DIR_Y));
  const mouseSway = (mouseY - 0.5) * 0.11;

  let expectedMidOffset = -1;
  let activeCount = 0;
  for (let i = 0; i < TOTAL_SAKURA_PETALS; i++) {
    const s = specs[i];
    const pt = (progress - s.pStart) / s.pDur;
    if (pt <= 0.001 || pt >= 0.999) continue;
    const lifeEnv = glslSmoothstep(0, 0.09, pt) * (1 - glslSmoothstep(0.88, 1, pt));
    if (lifeEnv * s.baseAlpha <= 0.0002) continue;
    if (i >= TIER0_END && i < TIER1_END && expectedMidOffset < 0) {
      expectedMidOffset = activeCount;
      const fi = i + 1;
      const h0 = hash11(fi * 1.37 + 0.19);
      const h1 = hash11(fi * 2.91 + 1.73);
      const h2 = hash11(fi * 4.53 + 3.11);
      const h3 = hash11(fi * 6.17 + 5.29);
      const h4 = hash11(fi * 8.41 + 7.63);
      const h5 = hash11(fi * 11.13 + 9.47);
      const travelRaw = pt * pt * (2.4 - 1.4 * pt);
      const travel = pt + (travelRaw - pt) * 0.42;
      const size = 0.062 + (0.118 - 0.062) * h2;
      const alongPos = -maxAlong - size * 1.55 + (2 * (maxAlong + size * 1.55)) * travel;
      const lane = (h3 * 2 - 1) * maxPerp * 0.96;
      const sway =
        0.13 * Math.sin(alongPos * 2.2 - progress * 2.8) +
        0.085 * Math.sin(pt * (4.5 + h4 * 4.0) + h5 * Math.PI * 2) +
        mouseSway * 0.9;
      const cx = WIND_DIR_X * alongPos + PERP_DIR_X * (lane + sway);
      const cy = WIND_DIR_Y * alongPos + PERP_DIR_Y * (lane + sway);

      const off = expectedMidOffset * 4;
      assert.ok(Math.abs(buf.p0[off] - cx) < 1e-6);
      assert.ok(Math.abs(buf.p0[off + 1] - cy) < 1e-6);
      assert.ok(Math.abs(buf.p0[off + 2] - (size * 0.7) ** 2) < 1e-7);

      // Verify sample offset vector transformation matches GLSL mat2(c, -s, s, c) * d / size / vec2(scX, scY)
      const dx = 0.025;
      const dy = -0.018;
      const spinDir = h0 > 0.5 ? 1 : -1;
      const rotZ =
        h1 * Math.PI * 2 + pt * (2.8 + h4 * 3.6) * spinDir + time * 0.45 * spinDir;
      const cRZ = Math.cos(-rotZ);
      const sRZ = Math.sin(-rotZ);
      const cX = Math.cos(h2 * Math.PI * 2 + pt * (4.4 + h5 * 4.8));
      const cY = Math.cos(h3 * Math.PI * 2 + pt * (3.2 + h0 * 4.2));
      const scX = (cX >= 0 ? 1 : -1) * Math.max(Math.abs(cX), 0.19);
      const scY = (cY >= 0 ? 1 : -1) * Math.max(Math.abs(cY), 0.19);
      const refQx = ((cRZ * dx + sRZ * dy) / size) / scX;
      const refQy = ((-sRZ * dx + cRZ * dy) / size) / scY;

      const packedQx = buf.p1[off] * dx + buf.p1[off + 1] * dy;
      const packedQy = buf.p1[off + 2] * dx + buf.p1[off + 3] * dy;
      assert.ok(Math.abs(packedQx - refQx) < 1e-5);
      assert.ok(Math.abs(packedQy - refQy) < 1e-5);
      assert.ok(Math.abs(glslFract(h0) - h0) < 1e-7);
    }
    activeCount += 1;
  }
  assert.ok(expectedMidOffset >= 0);
});
