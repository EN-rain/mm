const LUT_STEPS = 4096;

interface RgbCurveLut {
  r: Uint8Array;
  g: Uint8Array;
  b: Uint8Array;
}

function buildRgbCurveLut(
  gamma: number,
  rBase: number,
  rSpan: number,
  gBase: number,
  gSpan: number,
  bBase: number,
  bSpan: number,
): RgbCurveLut {
  const r = new Uint8Array(LUT_STEPS + 1);
  const g = new Uint8Array(LUT_STEPS + 1);
  const b = new Uint8Array(LUT_STEPS + 1);
  for (let i = 0; i <= LUT_STEPS; i++) {
    const t = gamma === 1 ? i / LUT_STEPS : Math.pow(i / LUT_STEPS, gamma);
    r[i] = Math.round(rBase + t * rSpan);
    g[i] = Math.round(gBase + t * gSpan);
    b[i] = Math.round(bBase + t * bSpan);
  }
  return { r, g, b };
}

let sofaLut: RgbCurveLut | null = null;
let deskMatLut: RgbCurveLut | null = null;
let bedMatLut: RgbCurveLut | null = null;
let curtainLut: RgbCurveLut | null = null;
let curtainSteelLut: RgbCurveLut | null = null;

function getSofaLut(): RgbCurveLut {
  if (!sofaLut) sofaLut = buildRgbCurveLut(0.82, 206, 46, 210, 43, 228, 27);
  return sofaLut;
}

function getDeskMatLut(): RgbCurveLut {
  if (!deskMatLut) deskMatLut = buildRgbCurveLut(0.88, 124, 126, 130, 121, 176, 79);
  return deskMatLut;
}

function getBedMatLut(): RgbCurveLut {
  if (!bedMatLut) bedMatLut = buildRgbCurveLut(1.0, 174, 77, 179, 73, 212, 43);
  return bedMatLut;
}

function getCurtainLut(): RgbCurveLut {
  if (!curtainLut) curtainLut = buildRgbCurveLut(0.88, 58, 76, 54, 74, 92, 98);
  return curtainLut;
}

function getCurtainSteelLut(): RgbCurveLut {
  if (!curtainSteelLut) curtainSteelLut = buildRgbCurveLut(1.22, 26, 214, 28, 218, 32, 222);
  return curtainSteelLut;
}

export function getPinkObjectNaturalMul(mName: string): [number, number, number] {
  if (mName === 'mat_160') return [0.64, 0.67, 0.80];
  if (mName === 'pc stuff') return [0.76, 0.78, 0.85];
  if (mName === 'mat_152') return [0.95, 0.94, 0.92];
  if (mName === 'lamp' || mName === 'mat_167' || mName === 'hanging light') return [0.98, 0.95, 0.90];
  if (mName === 'mat_155' || mName === 'mat_162') return [0.97, 0.88, 0.76];
  if (mName === 'book 4' || mName === 'mat_165') return [0.95, 0.85, 0.72];
  return [0.96, 0.92, 0.85];
}

export function remapPinkObjectPixels(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  mName: string,
): void {
  if (mName === 'mat_68' || mName === 'mat_77') {
    const lut = getSofaLut();
    const isSofa = mName === 'mat_68';
    const xMinWood = Math.floor(0.50 * w);
    const xMaxWood = Math.ceil(0.65 * w);
    const yMinWood = Math.floor(0.16 * h);
    const yMaxWood = Math.ceil(0.51 * h);
    const scale = LUT_STEPS / 115;

    for (let py = 0; py < h; py++) {
      const inWoodY = isSofa && py >= yMinWood && py <= yMaxWood;
      const rowOff = py * w * 4;
      for (let px = 0; px < w; px++) {
        const idx = rowOff + px * 4;
        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];

        if (r < 25 && g < 25 && b < 25) continue;
        if (inWoodY && px >= xMinWood && px <= xMaxWood && g - b > 26) continue;

        const shade = 0.55 * r + 0.30 * g + 0.15 * b;
        let li = ((shade - 125) * scale + 0.5) | 0;
        if (li < 0) li = 0;
        else if (li > LUT_STEPS) li = LUT_STEPS;

        d[idx] = lut.r[li];
        d[idx + 1] = lut.g[li];
        d[idx + 2] = lut.b[li];
      }
    }
    return;
  }

  if (mName === 'mat_75' || mName === 'mat_148') {
    const lut = getDeskMatLut();
    const scale = LUT_STEPS / 120;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      if (r < 20 && g < 20 && b < 20) continue;

      const shade = 0.32 * r + 0.50 * g + 0.18 * b;
      let li = ((shade - 115) * scale + 0.5) | 0;
      if (li < 0) li = 0;
      else if (li > LUT_STEPS) li = LUT_STEPS;

      d[i] = lut.r[li];
      d[i + 1] = lut.g[li];
      d[i + 2] = lut.b[li];
    }
    return;
  }

  if (mName === 'mat_72') {
    const lut = getBedMatLut();
    const scale = LUT_STEPS / 85;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      if (r < 20 && g < 20 && b < 20) continue;

      const shade = 0.35 * r + 0.48 * g + 0.17 * b;
      let li = ((shade - 150) * scale + 0.5) | 0;
      if (li < 0) li = 0;
      else if (li > LUT_STEPS) li = LUT_STEPS;

      d[i] = lut.r[li];
      d[i + 1] = lut.g[li];
      d[i + 2] = lut.b[li];
    }
    return;
  }

  const [rMul, gMul, bMul] = getPinkObjectNaturalMul(mName);
  const inv22 = 1 / 22;
  const inv14 = 1 / 14;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];

    const rgDiff = r - g;
    if (rgDiff <= 6) continue;
    const woodCheck = g - b;
    if (woodCheck > 14) continue;

    const w1 = rgDiff >= 28 ? 1 : (rgDiff - 6) * inv22;
    const w2 = woodCheck <= 0 ? 1 : (14 - woodCheck) * inv14;
    const pinkWeight = w1 * w2;
    if (pinkWeight <= 0.001) continue;

    let bright = 0.68 * r + 0.22 * g + 0.10 * b;
    if (bright > 255) bright = 255;
    let nr = bright * rMul;
    let ng = bright * gMul;
    let nb = bright * bMul;
    if (nr > 255) nr = 255;
    if (ng > 255) ng = 255;
    if (nb > 255) nb = 255;

    d[i] = Math.round(r + (nr - r) * pinkWeight);
    d[i + 1] = Math.round(g + (ng - g) * pinkWeight);
    d[i + 2] = Math.round(b + (nb - b) * pinkWeight);
  }
}

export function remapContrastCurtainPixels(
  d: Uint8ClampedArray,
  w?: number,
  h?: number,
): void {
  const clothLut = getCurtainLut();
  const scale = LUT_STEPS / 255;

  // In mat_70's texture atlas, u in [0, 0.327) holds the steel curtain pipe,
  // wall brackets, rings, and hooks; u in [0.327, 1.0] holds the curtain fabric.
  if (w && h && w > 0 && h > 0) {
    const steelLut = getCurtainSteelLut();
    const hardwareXMax = Math.floor(0.327 * w);
    for (let py = 0; py < h; py++) {
      const rowOff = py * w * 4;
      for (let px = 0; px < w; px++) {
        const idx = rowOff + px * 4;
        const lum255 = 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
        let li = (lum255 * scale + 0.5) | 0;
        if (li < 0) li = 0;
        else if (li > LUT_STEPS) li = LUT_STEPS;
        const lut = px < hardwareXMax ? steelLut : clothLut;
        d[idx] = lut.r[li];
        d[idx + 1] = lut.g[li];
        d[idx + 2] = lut.b[li];
      }
    }
    return;
  }

  for (let i = 0; i < d.length; i += 4) {
    const lum255 = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let li = (lum255 * scale + 0.5) | 0;
    if (li < 0) li = 0;
    else if (li > LUT_STEPS) li = LUT_STEPS;
    d[i] = clothLut.r[li];
    d[i + 1] = clothLut.g[li];
    d[i + 2] = clothLut.b[li];
  }
}
