import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDriverArmPose,
  GEAR_SHIFT_DURATION,
  type DriverArmInput,
} from './driverArmSystem.ts';
import { createInitialRaceState, stepRaceSimulation, triggerKartItem } from './physics.ts';
import { DEFAULT_ACCESSIBILITY, TRACKS } from './tracks.ts';
import type { InputState } from './types.ts';

const BASE_INPUT: DriverArmInput = {
  wheelAngle: 0,
  wheelY: 0.98,
  wheelZ: 0.31,
  wheelTiltX: 0.36,
  wheelRadius: 0.175,
  visualSteer: 0,
  gearShiftTimer: 0,
  gearShiftDir: 1,
  hitSpinTimer: 0,
  wallScrapeTimer: 0,
  impactSide: 0,
  airborne: false,
  jumpVy: 0,
  animClock: 1.0,
  shoulderBaseLeft: [0.265, 1.03, 0.0],
  shoulderBaseRight: [-0.265, 1.03, 0.0],
  shifterPos: [-0.24, 0.89, 0.23],
};

function dist(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

test('Neutral straight pose keeps symmetric hands, shoulders, and bent elbows', () => {
  const pose = computeDriverArmPose(BASE_INPUT);

  assert.ok(Math.abs(pose.leftHand.x + pose.rightHand.x) < 1e-6);
  assert.ok(Math.abs(pose.leftShoulder.y - pose.rightShoulder.y) < 1e-6);
  assert.equal(pose.gearReachBlend, 0);
  assert.equal(pose.impactIntensity, 0);

  // Elbows stay bent outward & below shoulder->hand line
  assert.ok(pose.leftElbow.x > pose.leftShoulder.x);
  assert.ok(pose.rightElbow.x < pose.rightShoulder.x);
  assert.ok(pose.leftElbow.y < pose.leftShoulder.y);

  // Limb segment lengths remain finite and positive
  const lUpper = dist(pose.leftShoulder, pose.leftElbow);
  const lFore = dist(pose.leftElbow, pose.leftHand);
  assert.ok(lUpper > 0.15 && lUpper < 0.4, `Unexpected left upper arm len=${lUpper}`);
  assert.ok(lFore > 0.15 && lFore < 0.4, `Unexpected left forearm len=${lFore}`);
});

test('Steering left/right shifts opposite shoulders forward and rolls arms asymmetrically', () => {
  const turnRight = computeDriverArmPose({
    ...BASE_INPUT,
    visualSteer: 0.5,
    wheelAngle: 0.5 * 1.45,
  });
  const turnLeft = computeDriverArmPose({
    ...BASE_INPUT,
    visualSteer: -0.5,
    wheelAngle: -0.5 * 1.45,
  });

  // Turning right pushes left shoulder (+X) forward (+Z) and lifts left hand
  assert.ok(turnRight.leftShoulder.z > turnRight.rightShoulder.z);
  assert.ok(turnRight.leftHand.y > turnRight.rightHand.y);
  assert.ok(turnRight.leftShoulderRoll > 0.1);

  // Turning left pushes right shoulder (-X) forward (+Z) and lifts right hand
  assert.ok(turnLeft.rightShoulder.z > turnLeft.leftShoulder.z);
  assert.ok(turnLeft.rightHand.y > turnLeft.leftHand.y);
  assert.ok(turnLeft.rightShoulderRoll < -0.1);
});

test('Driver braces forward under braking and settles backward under acceleration', () => {
  const neutral = computeDriverArmPose(BASE_INPUT);
  const braking = computeDriverArmPose({
    ...BASE_INPUT,
    speed: 36,
    braking: true,
  });
  const accelerating = computeDriverArmPose({
    ...BASE_INPUT,
    speed: 36,
    accelerating: true,
  });

  assert.ok(braking.leftShoulder.z > neutral.leftShoulder.z);
  assert.ok(braking.leftShoulder.y < neutral.leftShoulder.y);
  assert.ok(accelerating.leftShoulder.z < neutral.leftShoulder.z);
});

test('Drift charge adds a speed-weighted brace to the driver pose', () => {
  const steeringOnly = computeDriverArmPose({
    ...BASE_INPUT,
    speed: 36,
    visualSteer: 0.4,
  });
  const drifting = computeDriverArmPose({
    ...BASE_INPUT,
    speed: 36,
    visualSteer: 0.4,
    driftDir: 1,
    driftCharge: 1.8,
  });

  assert.ok(drifting.leftShoulderRoll > steeringOnly.leftShoulderRoll);
  assert.ok(drifting.rightShoulderRoll > steeringOnly.rightShoulderRoll);
  assert.ok(drifting.leftShoulder.z < steeringOnly.leftShoulder.z);
});

test('Gear shifting moves right hand onto shifter lever while left hand stays on steering wheel', () => {
  const neutral = computeDriverArmPose(BASE_INPUT);
  const midShift = computeDriverArmPose({
    ...BASE_INPUT,
    gearShiftTimer: GEAR_SHIFT_DURATION * 0.5,
    gearShiftDir: 1,
  });

  assert.ok(midShift.gearReachBlend > 0.9, 'Right hand should reach shifter at mid-shift');
  assert.ok(midShift.shifterPitch > 0.25, 'Upshift should throw shifter lever forward');
  assert.ok(
    dist(midShift.rightHand, {
      x: BASE_INPUT.shifterPos[0],
      y: BASE_INPUT.shifterPos[1] + 0.22,
      z: BASE_INPUT.shifterPos[2],
    }) < 0.15,
    'Right hand should align close to shifter knob',
  );
  // Left hand remains anchored on wheel rim
  assert.ok(dist(midShift.leftHand, neutral.leftHand) < 1e-6);
});

test('Impact events recoil shoulders away from impact side and flare elbows', () => {
  const neutral = computeDriverArmPose(BASE_INPUT);
  const rightImpact = computeDriverArmPose({
    ...BASE_INPUT,
    hitSpinTimer: 0.75,
    impactSide: 1,
  });
  const leftImpact = computeDriverArmPose({
    ...BASE_INPUT,
    wallScrapeTimer: 0.16,
    impactSide: -1,
  });

  assert.ok(rightImpact.impactIntensity > 0.8);
  assert.ok(rightImpact.leftShoulder.y < neutral.leftShoulder.y);
  assert.ok(rightImpact.leftShoulder.z < neutral.leftShoulder.z);
  assert.ok(rightImpact.leftShoulder.x > leftImpact.leftShoulder.x);

  assert.ok(leftImpact.impactIntensity > 0.5);
  assert.ok(leftImpact.rightShoulder.x < rightImpact.rightShoulder.x);
});

test('Acceleration through gears and turbo item triggers automatic gearShiftTimer in physics', () => {
  const track = TRACKS[0];
  const state = createInitialRaceState(track, 0);
  state.countdown = 0;

  const player = state.karts.find((k) => k.isPlayer)!;
  const idle: InputState = {
    steer: 0,
    throttle: true,
    brake: false,
    drift: false,
    useItemPressed: false,
    jumpPressed: false,
  };

  let sawShift = false;
  for (let i = 0; i < 45; i++) {
    stepRaceSimulation(state, idle, { ...DEFAULT_ACCESSIBILITY, smartSteering: false }, 1 / 30);
    if (player.gearShiftTimer > 0) sawShift = true;
  }

  assert.ok(player.gear >= 2, `Expected upshift above gear 1 while accelerating, got gear=${player.gear}`);
  assert.equal(sawShift, true, 'Expected gearShiftTimer to trigger during acceleration upshifts');

  // Using turbo item also triggers a gear-shift animation
  player.gearShiftTimer = 0;
  player.item = 'turbo';
  player.itemCharges = 1;
  triggerKartItem(player);
  assert.ok(player.gearShiftTimer > 0.3, 'Expected turbo boost activation to trigger gear shift');
});
