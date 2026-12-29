import test from 'node:test';
import assert from 'node:assert/strict';
import { computeWheelSuspensionPose } from './vehicleDynamics';

const BASE = {
  wheelIndex: 0,
  wheelSpin: 18,
  speed: 34,
  surfaceType: 'track' as const,
  airborne: false,
  jumpVy: 0,
  impactIntensity: 0,
  impactStaggerTimer: 0,
};

test('Wheel suspension stays within safe travel limits on every surface', () => {
  const surfaces = ['track', 'grass', 'sand', 'water'] as const;
  for (const surfaceType of surfaces) {
    for (let wheelIndex = 0; wheelIndex < 4; wheelIndex++) {
      const pose = computeWheelSuspensionPose({ ...BASE, surfaceType, wheelIndex });
      assert.ok(pose.offsetY >= -0.11 && pose.offsetY <= 0.09);
      assert.ok(pose.camber >= -0.055 && pose.camber <= 0.055);
    }
  }
});

test('Airborne wheels extend, with extra compression during descent', () => {
  const grounded = computeWheelSuspensionPose(BASE);
  const rising = computeWheelSuspensionPose({ ...BASE, airborne: true, jumpVy: 8 });
  const falling = computeWheelSuspensionPose({ ...BASE, airborne: true, jumpVy: -10 });

  assert.ok(rising.offsetY < grounded.offsetY);
  assert.ok(falling.offsetY > rising.offsetY, 'Descending wheels should begin to compress');
});

test('Uneven surfaces produce independent wheel motion', () => {
  const track = computeWheelSuspensionPose({ ...BASE, surfaceType: 'track', wheelIndex: 0 });
  const grass = computeWheelSuspensionPose({ ...BASE, surfaceType: 'grass', wheelIndex: 0 });
  const otherWheel = computeWheelSuspensionPose({ ...BASE, surfaceType: 'grass', wheelIndex: 1 });

  assert.notEqual(grass.offsetY, track.offsetY);
  assert.notEqual(grass.offsetY, otherWheel.offsetY);
});

test('Impact envelope adds bounded suspension travel', () => {
  const calm = computeWheelSuspensionPose(BASE);
  const impact = computeWheelSuspensionPose({
    ...BASE,
    impactIntensity: 1,
    impactStaggerTimer: 0.55,
  });
  assert.ok(impact.offsetY >= -0.11 && impact.offsetY <= 0.09);
  assert.ok(impact.camber !== calm.camber);
});
