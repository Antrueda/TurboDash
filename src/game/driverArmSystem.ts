export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface DriverArmPose {
  leftShoulder: Vec3Tuple;
  rightShoulder: Vec3Tuple;
  leftElbow: Vec3Tuple;
  rightElbow: Vec3Tuple;
  leftHand: Vec3Tuple;
  rightHand: Vec3Tuple;
  leftShoulderRoll: number;
  rightShoulderRoll: number;
  shifterPitch: number;
  gearReachBlend: number;
  impactIntensity: number;
}

export interface DriverArmInput {
  wheelAngle: number;
  wheelY: number;
  wheelZ: number;
  wheelTiltX: number;
  wheelRadius: number;
  visualSteer: number;
  /** Optional motion cues used to brace the driver during gameplay. */
  speed?: number;
  driftDir?: number;
  driftCharge?: number;
  braking?: boolean;
  accelerating?: boolean;
  gearShiftTimer: number;
  gearShiftDir: number;
  hitSpinTimer: number;
  wallScrapeTimer: number;
  impactStaggerTimer?: number;
  impactIntensity?: number;
  impactSide: number;
  airborne: boolean;
  jumpVy: number;
  animClock: number;
  shoulderBaseLeft: readonly [number, number, number];
  shoulderBaseRight: readonly [number, number, number];
  shifterPos: readonly [number, number, number];
}

export const GEAR_SHIFT_DURATION = 0.38;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createDriverArmPose(): DriverArmPose {
  return {
    leftShoulder: { x: 0, y: 0, z: 0 },
    rightShoulder: { x: 0, y: 0, z: 0 },
    leftElbow: { x: 0, y: 0, z: 0 },
    rightElbow: { x: 0, y: 0, z: 0 },
    leftHand: { x: 0, y: 0, z: 0 },
    rightHand: { x: 0, y: 0, z: 0 },
    leftShoulderRoll: 0,
    rightShoulderRoll: 0,
    shifterPitch: 0,
    gearReachBlend: 0,
    impactIntensity: 0,
  };
}

function solveTwoBoneElbow(
  shoulder: Vec3Tuple,
  hand: Vec3Tuple,
  poleX: number,
  poleY: number,
  poleZ: number,
  upperLen: number,
  forearmLen: number,
  outElbow: Vec3Tuple,
): void {
  const dx = hand.x - shoulder.x;
  const dy = hand.y - shoulder.y;
  const dz = hand.z - shoulder.z;
  const rawDist = Math.hypot(dx, dy, dz);
  const safeDist = Math.max(0.06, rawDist);
  const ux = dx / safeDist;
  const uy = dy / safeDist;
  const uz = dz / safeDist;

  // Clamp effective reach inside triangle inequality so elbows keep natural bend
  const minReach = Math.abs(upperLen - forearmLen) + 0.02;
  const maxReach = upperLen + forearmLen - 0.015;
  const effDist = clamp(safeDist, minReach, maxReach);

  const along =
    (effDist * effDist + upperLen * upperLen - forearmLen * forearmLen) / (2 * effDist);
  const perp = Math.sqrt(Math.max(0.0001, upperLen * upperLen - along * along));

  // Gram-Schmidt orthogonalization of pole vector against shoulder->hand axis
  const dot = poleX * ux + poleY * uy + poleZ * uz;
  let px = poleX - dot * ux;
  let py = poleY - dot * uy;
  let pz = poleZ - dot * uz;
  const pLen = Math.hypot(px, py, pz);
  if (pLen < 1e-4) {
    px = poleX >= 0 ? 1 : -1;
    py = -0.5;
    pz = 0;
  } else {
    px /= pLen;
    py /= pLen;
    pz /= pLen;
  }

  // Scale along proportionally if rawDist exceeded maxReach
  const stretchRatio = rawDist > maxReach ? rawDist / effDist : 1;
  outElbow.x = shoulder.x + ux * along * stretchRatio + px * perp;
  outElbow.y = shoulder.y + uy * along * stretchRatio + py * perp;
  outElbow.z = shoulder.z + uz * along * stretchRatio + pz * perp;
}

export function computeDriverArmPose(
  input: DriverArmInput,
  out: DriverArmPose = createDriverArmPose(),
): DriverArmPose {
  const steerNorm = clamp(input.visualSteer / 0.52, -1, 1);
  const speedLoad = clamp(Math.abs(input.speed ?? 0) / 38, 0, 1);
  const driftLoad = clamp((input.driftCharge ?? 0) / 2, 0, 1) * speedLoad;
  const driftDirection = Math.sign(input.driftDir ?? 0);
  const brakeBrace = input.braking ? 0.032 * speedLoad : 0;
  const accelerationBrace = input.accelerating ? 0.018 * speedLoad : 0;
  const driftBraceX = driftDirection * driftLoad * 0.018;
  const driftBraceZ = driftLoad * 0.012;

  // Impact & wall-scrape energy
  const hitEnergy = input.hitSpinTimer > 0 ? clamp(input.hitSpinTimer / 0.85, 0, 1) : 0;
  const scrapeEnergy =
    input.wallScrapeTimer > 0 ? clamp(input.wallScrapeTimer / 0.22, 0, 1) * 0.72 : 0;
  const staggerEnergy =
    (input.impactStaggerTimer ?? 0) > 0
      ? clamp((input.impactStaggerTimer ?? 0) / 0.45, 0, 1) *
        Math.max(0.35, input.impactIntensity ?? 0.6)
      : 0;
  const impactIntensity = Math.max(hitEnergy, scrapeEnergy, staggerEnergy);
  out.impactIntensity = impactIntensity;

  const impactWave = impactIntensity > 0 ? Math.sin(input.animClock * 32) * impactIntensity : 0;
  const impactLateralPush =
    impactIntensity > 0 ? input.impactSide * 0.062 * impactIntensity + impactWave * 0.028 : 0;
  const impactRecoilZ =
    impactIntensity > 0 ? -0.052 * impactIntensity - Math.abs(impactWave) * 0.022 : 0;
  const impactDipY = impactIntensity > 0 ? -0.035 * impactIntensity : 0;

  // Jump/landing compression
  const airBraceY = input.airborne
    ? clamp(-input.jumpVy * 0.0035, -0.026, 0.024)
    : 0;

  // Gear shift reach envelope (right hand leaves 3-o'clock rim to throw console shifter)
  let gearReachBlend = 0;
  let shifterPitch = -0.08;
  let shiftArcY = 0;
  if (input.gearShiftTimer > 0) {
    const u = clamp(1 - input.gearShiftTimer / GEAR_SHIFT_DURATION, 0, 1);
    gearReachBlend = Math.pow(Math.sin(u * Math.PI), 0.72);
    shiftArcY = Math.sin(u * Math.PI) * 0.045;
    const throwEnv = Math.sin(clamp((u - 0.15) / 0.7, 0, 1) * Math.PI);
    const dir = input.gearShiftDir >= 0 ? 1 : -1;
    shifterPitch = -0.08 + dir * 0.46 * throwEnv;
  }
  out.gearReachBlend = gearReachBlend;
  out.shifterPitch = shifterPitch;

  // Shoulders: dynamic athletic reach/lean during steering, gear shifts, and impacts
  // Remember bodyGroup axes: +X = driver's left, -X = driver's right, +Z = forward
  const [lsx, lsy, lsz] = input.shoulderBaseLeft;
  const [rsx, rsy, rsz] = input.shoulderBaseRight;

  out.leftShoulder.x = lsx - steerNorm * 0.032 + impactLateralPush + driftBraceX;
  out.leftShoulder.y =
    lsy + steerNorm * 0.026 - brakeBrace * 0.42 - accelerationBrace * 0.16 + impactDipY + airBraceY;
  out.leftShoulder.z =
    lsz + steerNorm * 0.055 + brakeBrace - accelerationBrace - driftBraceZ + impactRecoilZ;

  out.rightShoulder.x =
    rsx - steerNorm * 0.032 - gearReachBlend * 0.018 + impactLateralPush + driftBraceX;
  out.rightShoulder.y =
    rsy - steerNorm * 0.026 - gearReachBlend * 0.032 - brakeBrace * 0.42 -
    accelerationBrace * 0.16 + impactDipY + airBraceY;
  out.rightShoulder.z =
    rsz - steerNorm * 0.055 + gearReachBlend * 0.054 + brakeBrace -
    accelerationBrace - driftBraceZ + impactRecoilZ;

  const driftShoulderRoll = driftDirection * driftLoad * 0.13;
  out.leftShoulderRoll = steerNorm * 0.3 + driftShoulderRoll + impactWave * 0.24;
  out.rightShoulderRoll =
    steerNorm * 0.3 - gearReachBlend * 0.28 + driftShoulderRoll + impactWave * 0.24;

  // Wheel grip points in bodyGroup space
  const cosW = Math.cos(input.wheelAngle);
  const sinW = Math.sin(input.wheelAngle);
  const cosT = Math.cos(input.wheelTiltX);
  const sinT = Math.sin(input.wheelTiltX);
  const gripZOffset = -0.028;

  // Left hand (at +R on wheel rim) always stays locked onto the steering wheel
  const lRx = input.wheelRadius * cosW;
  const lRy = input.wheelRadius * sinW;
  out.leftHand.x = lRx + impactWave * 0.016;
  out.leftHand.y = input.wheelY + lRy * cosT - gripZOffset * sinT;
  out.leftHand.z = input.wheelZ + lRy * sinT + gripZOffset * cosT;

  // Right hand blends smoothly from 3-o'clock wheel rim (-R) to shifter knob
  const rRx = -input.wheelRadius * cosW;
  const rRy = -input.wheelRadius * sinW;
  const wheelRightX = rRx + impactWave * 0.016;
  const wheelRightY = input.wheelY + rRy * cosT - gripZOffset * sinT;
  const wheelRightZ = input.wheelZ + rRy * sinT + gripZOffset * cosT;

  // Shifter knob tip moves forward/back with shifterPitch
  const leverLen = 0.22;
  const knobX = input.shifterPos[0];
  const knobY = input.shifterPos[1] + Math.cos(shifterPitch) * leverLen;
  const knobZ = input.shifterPos[2] + Math.sin(shifterPitch) * leverLen;

  out.rightHand.x = wheelRightX + (knobX - wheelRightX) * gearReachBlend;
  out.rightHand.y = wheelRightY + (knobY - wheelRightY) * gearReachBlend + shiftArcY;
  out.rightHand.z = wheelRightZ + (knobZ - wheelRightZ) * gearReachBlend;

  // Solve natural bent elbows via 2-bone analytic IK
  const elbowFlare = 0.08 * impactIntensity + (input.airborne ? 0.04 : 0);
  solveTwoBoneElbow(
    out.leftShoulder,
    out.leftHand,
    0.84 + elbowFlare,
    -0.34,
    -0.12,
    0.215,
    0.205,
    out.leftElbow,
  );
  solveTwoBoneElbow(
    out.rightShoulder,
    out.rightHand,
    -(0.84 + elbowFlare + gearReachBlend * 0.14),
    -0.34,
    -0.12,
    0.215,
    0.205,
    out.rightElbow,
  );

  return out;
}
