import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REVEAL_PRESETS,
  computePictureFrameDomState,
  computePictureSceneTransform,
  computePictureWindowClipPath,
} from '../src/scene/revealPresets';

const FORBIDDEN_JAPANESE_TERMS = [
  'sakura',
  'washi',
  'shoji',
  'koma-wari',
  'sensu',
  'orizuru',
  'tsuru',
  'nishijin',
  'mitsudomoe',
  'hanafuda',
  'nishikigoi',
  'seigaiha',
  'kakejiku',
  'mangekyo',
  'byobu',
  'mizuhiki',
  'tatogami',
  'kirie',
  'hoshizora',
  'asanoha',
  'sumi-e',
  'momiji',
  'kotatsu',
];

test('REVEAL_PRESETS defines the single improved Wax-Sealed Envelope & Polaroid Frame Rise design', () => {
  assert.equal(REVEAL_PRESETS.length, 1);
  assert.equal(REVEAL_PRESETS[0].id, 1);
  assert.equal(
    REVEAL_PRESETS[0].name,
    '2D Cel-Shaded Wax-Sealed Envelope Slide-In & Polaroid Frame Rise',
  );
});

test('Preset #1 honors LOADING_REVEAL_AGENT_PROMPT.md shader rules and transparent loading background support', () => {
  for (const preset of REVEAL_PRESETS) {
    assert.ok(preset.quadFs.includes('#version 300 es'), `Preset ${preset.id} missing GLSL ES 3.00`);
    assert.ok(preset.quadFs.includes('evalRestBackdrop'), `Preset ${preset.id} missing evalRestBackdrop`);
    assert.ok(preset.quadFs.includes('uTransparentBg'), `Preset ${preset.id} missing uTransparentBg`);
    assert.ok(
      preset.quadFs.includes('t <= 0.001') || preset.quadFs.includes('uProgress <= 0.001'),
      `Preset ${preset.id} missing zero-pop-in guard`,
    );
    assert.ok(preset.quadFs.includes('0.965, 0.847, 0.886'), `Preset ${preset.id} missing blush palette token`);
    assert.ok(preset.quadFs.includes('0.353, 0.204, 0.329'), `Preset ${preset.id} missing cel-ink token`);
    assert.ok(preset.particleVs.includes('#version 300 es'), `Preset ${preset.id} missing particle VS`);
    assert.ok(preset.particleFs.includes('#version 300 es'), `Preset ${preset.id} missing particle FS`);

    const combinedLower = `${preset.name}\n${preset.quadFs}`.toLowerCase();
    for (const term of FORBIDDEN_JAPANESE_TERMS) {
      assert.equal(
        combinedLower.includes(term),
        false,
        `Preset ${preset.id} unexpectedly contains forbidden motif "${term}"`,
      );
    }
  }
});

test('computePictureWindowClipPath keeps loading background unclipped before frame rise and moves window up to center', () => {
  assert.equal(computePictureWindowClipPath(0.0, 1.77), 'none');
  assert.equal(computePictureWindowClipPath(0.16, 1.77), 'none');
  assert.equal(computePictureWindowClipPath(0.22, 1.77), 'none');
  const earlyRiseClip = computePictureWindowClipPath(0.26, 1.77);
  const centeredClip = computePictureWindowClipPath(0.48, 1.77);
  assert.ok(earlyRiseClip.startsWith('polygon(evenodd,'));
  assert.ok(centeredClip.startsWith('polygon(evenodd,'));

  // Extract the inner hole's top-left Y% (6th coordinate pair after outer 5 corners)
  const extractHoleTopY = (clip: string) => {
    const coords = clip.replace('polygon(evenodd,', '').replace(')', '').split(',').map((s) => s.trim());
    const topLeft = coords[5].split(' ');
    return parseFloat(topLeft[1]);
  };
  // Smaller Y% in CSS top-down coordinates means the picture window moved UP toward center
  assert.ok(extractHoleTopY(centeredClip) < extractHoleTopY(earlyRiseClip));
  assert.equal(computePictureWindowClipPath(1.0, 1.77), 'polygon(0% 0%, 0% 0%, 0% 0%)');
});

test('computePictureSceneTransform moves the whole 3D scene upward with the picture frame and zooms to scale(1)', () => {
  assert.equal(computePictureSceneTransform(0.0, 1.77), 'none');
  assert.equal(computePictureSceneTransform(1.0, 1.77), 'none');

  const earlyRiseXform = computePictureSceneTransform(0.26, 1.77);
  const centeredXform = computePictureSceneTransform(0.48, 1.77);
  const midZoomXform = computePictureSceneTransform(0.72, 1.77);

  const parseTyAndScale = (xform: string) => {
    const tyMatch = xform.match(/translate3d\([^,]+,\s*([-\d.]+)%/);
    const scaleMatch = xform.match(/scale\(([-\d.]+)\)/);
    assert.ok(tyMatch && scaleMatch, `Unexpected transform format: ${xform}`);
    return {
      ty: parseFloat(tyMatch[1]),
      scale: parseFloat(scaleMatch[1]),
    };
  };

  const early = parseTyAndScale(earlyRiseXform);
  const centered = parseTyAndScale(centeredXform);
  const midZoom = parseTyAndScale(midZoomXform);

  // Moving upward in CSS top-down coordinates decreases ty%
  assert.ok(centered.ty < early.ty);
  // While rising (zoomU == 0), scale stays locked to the miniature picture frame scale (~0.308)
  assert.ok(early.scale > 0.25 && early.scale < 0.45);
  assert.equal(early.scale, centered.scale);
  // During Beat 4 zoom, the 3D scene scales up with the picture frame toward 1.0
  assert.ok(midZoom.scale > centered.scale && midZoom.scale <= 1.0);
});

test('computePictureFrameDomState matches individual clip-path and scene transform functions bit-for-bit', () => {
  for (let i = 0; i <= 50; i++) {
    const t = i / 50;
    const state = computePictureFrameDomState(t, 1.77, 0.35, 0.65);
    assert.equal(state.clipPath, computePictureWindowClipPath(t, 1.77, 0.35, 0.65));
    assert.equal(state.sceneTransform, computePictureSceneTransform(t, 1.77, 0.35, 0.65));
  }
  assert.equal(REVEAL_PRESETS[0].hasParticles, false);
  assert.ok(REVEAL_PRESETS[0].quadFs.includes('occludedByPictureFrame'));
  assert.ok(REVEAL_PRESETS[0].quadFs.includes('inEnvBounds'));
  assert.ok(REVEAL_PRESETS[0].quadFs.includes('inPicBounds'));
});



