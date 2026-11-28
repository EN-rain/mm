import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampIconPosition,
  clampWindowPosition,
  DESKTOP_WORKAREA_H,
  formatDesktopClock,
  MONITOR_TASKBAR_H,
  MONITOR_VIRTUAL_H,
  MONITOR_VIRTUAL_W,
} from '../src/scene/desktopLayout';

test('monitor virtual dimensions allocate exact 576px wallpaper height above 44px taskbar', () => {
  assert.equal(MONITOR_VIRTUAL_W, 1024);
  assert.equal(MONITOR_VIRTUAL_H, 620);
  assert.equal(MONITOR_TASKBAR_H, 44);
  assert.equal(DESKTOP_WORKAREA_H, 576);
});

test('clampIconPosition keeps icons inside desktop work area above taskbar', () => {
  assert.deepEqual(clampIconPosition(-40, -10), { x: 8, y: 8 });
  assert.deepEqual(clampIconPosition(2000, 900), { x: 912, y: 474 });
  assert.deepEqual(clampIconPosition(140.4, 24.6), { x: 140, y: 25 });
});

test('clampWindowPosition keeps titlebar draggable inside work area', () => {
  assert.deepEqual(clampWindowPosition(-1200, -50), { x: -736, y: 0 });
  assert.deepEqual(clampWindowPosition(2000, 700), { x: 844, y: 540 });
});

test('formatDesktopClock uses single space between date and time', () => {
  const d = new Date(2026, 10, 27, 7, 5);
  assert.equal(formatDesktopClock(d), 'Fri Nov 27 07:05');
});
