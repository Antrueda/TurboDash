import * as THREE from 'three';
import { KartPreset } from './types';
import { getKartMaps, type KartMaps } from './textures';

export interface KartRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  driverGroup: THREE.Group;
  steeringWheel: THREE.Group;
  shifterLever: THREE.Group;
  shifterKnobMat: THREE.MeshStandardMaterial;
  leftShoulderMesh: THREE.Group;
  rightShoulderMesh: THREE.Group;
  leftElbowMesh: THREE.Mesh;
  rightElbowMesh: THREE.Mesh;
  leftUpperArm: THREE.Mesh;
  leftForearm: THREE.Mesh;
  rightUpperArm: THREE.Mesh;
  rightForearm: THREE.Mesh;
  leftHand: THREE.Group;
  rightHand: THREE.Group;
  shoulderPosLeft: [number, number, number];
  shoulderPosRight: [number, number, number];
  shifterPos: [number, number, number];
  wheelBaseY: number;
  wheelCenterZ: number;
  frontWheels: THREE.Group[];
  allWheels: THREE.Group[];
  wheelPivots: THREE.Group[];
  wheelRestY: number[];
  antennaTipMat: THREE.MeshStandardMaterial;
  dashGlowMat: THREE.MeshBasicMaterial;
  flameLeft: THREE.Mesh;
  flameRight: THREE.Mesh;
  contactShadow: THREE.Mesh;
  starHalo: THREE.Mesh;
  paintMat: THREE.MeshPhysicalMaterial;
  brakeMat: THREE.MeshStandardMaterial;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.78)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.34)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNumberDecalTexture(numberLabel: string, accentColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 128, 128);
  // Crisp white racing roundel with dark & accent double ring
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(64, 64, 56, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = 8;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  ctx.lineWidth = 4;
  ctx.strokeStyle = accentColor;
  ctx.beginPath();
  ctx.arc(64, 64, 46, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 italic 66px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numberLabel, 61, 68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildKartRig(
  preset: KartPreset,
  shadowTex: THREE.Texture,
  kartMaps: KartMaps,
  disposables: Array<{ dispose: () => void }>,
): KartRig {
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Soft contact shadow grounded under chassis
  const shadowGeo = track(new THREE.CircleGeometry(1.7, 24));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.y = 0.04;
  root.add(shadowDisc);

  // Calibrated PBR Material Library (varied roughness & metalness)
  // Shared cached kart maps (textures.ts): never tracked for disposal here.
  const paintMat = track(
    new THREE.MeshPhysicalMaterial({
      color: preset.bodyColor,
      map: kartMaps.paintFlakeMap,
      roughness: 0.2,
      metalness: 0.34,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      normalMap: kartMaps.paintFlakeNormal,
      roughnessMap: kartMaps.paintRoughnessMap,
      clearcoatNormalMap: kartMaps.paintFlakeNormal,
    }),
  );
  paintMat.normalScale.set(0.12, 0.12);
  paintMat.clearcoatNormalScale.set(0.1, 0.1);
  const accentMat = track(
    new THREE.MeshPhysicalMaterial({
      color: preset.accentColor,
      map: kartMaps.paintFlakeMap,
      roughness: 0.24,
      metalness: 0.42,
      clearcoat: 0.75,
      normalMap: kartMaps.paintFlakeNormal,
      roughnessMap: kartMaps.paintRoughnessMap,
      clearcoatNormalMap: kartMaps.paintFlakeNormal,
    }),
  );
  accentMat.normalScale.set(0.12, 0.12);
  accentMat.clearcoatNormalScale.set(0.1, 0.1);
  const carbonMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: kartMaps.carbon.map,
      normalMap: kartMaps.carbon.normalMap,
      roughnessMap: kartMaps.carbon.roughnessMap,
      roughness: 1.0,
      metalness: 0.35,
      envMapIntensity: 0.9,
    }),
  );
  carbonMat.normalScale.set(kartMaps.carbon.normalScale, kartMaps.carbon.normalScale);
  const chromeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.1,
      metalness: 0.95,
    }),
  );
  const underglowMat = track(
    new THREE.MeshBasicMaterial({
      color: preset.accentColor,
    }),
  );
  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#bae6fd',
      emissiveIntensity: 1.5,
      roughness: 0.08,
    }),
  );
  const brakeMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#ef4444',
      emissiveIntensity: 0.75,
      roughness: 0.18,
    }),
  );

  // 1. Sculpted Curvilinear Chassis Fuselage (bezier curves, zero flat boxes)
  const hullShape = new THREE.Shape();
  if (preset.bodyStyle === 'formula') {
    hullShape.moveTo(-0.62, -1.36);
    hullShape.lineTo(0.62, -1.36);
    hullShape.quadraticCurveTo(0.95, -0.65, 0.88, 0.08);
    hullShape.quadraticCurveTo(0.45, 0.55, 0.3, 1.56);
    hullShape.quadraticCurveTo(0, 1.72, -0.3, 1.56);
    hullShape.quadraticCurveTo(-0.45, 0.55, -0.88, 0.08);
    hullShape.quadraticCurveTo(-0.95, -0.65, -0.62, -1.36);
  } else if (preset.bodyStyle === 'buggy') {
    hullShape.moveTo(-0.78, -1.26);
    hullShape.lineTo(0.78, -1.26);
    hullShape.quadraticCurveTo(0.96, -0.25, 0.9, 0.55);
    hullShape.quadraticCurveTo(0.74, 1.24, 0.45, 1.38);
    hullShape.lineTo(-0.45, 1.38);
    hullShape.quadraticCurveTo(-0.74, 1.24, -0.9, 0.55);
    hullShape.quadraticCurveTo(-0.96, -0.25, -0.78, -1.26);
  } else {
    // Sport GT curved coupe silhouette
    hullShape.moveTo(-0.76, -1.34);
    hullShape.lineTo(0.76, -1.34);
    hullShape.quadraticCurveTo(0.94, -0.35, 0.88, 0.52);
    hullShape.quadraticCurveTo(0.76, 1.32, 0.38, 1.48);
    hullShape.quadraticCurveTo(0, 1.58, -0.38, 1.48);
    hullShape.quadraticCurveTo(-0.76, 1.32, -0.88, 0.52);
    hullShape.quadraticCurveTo(-0.94, -0.35, -0.76, -1.34);
  }

  const hullGeo = track(
    new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.1,
      bevelSegments: 6,
      curveSegments: 24,
    }),
  );
  hullGeo.rotateX(-Math.PI / 2);
  const baseY = preset.bodyStyle === 'buggy' ? 0.4 : 0.32;
  const hullMesh = new THREE.Mesh(hullGeo, paintMat);
  hullMesh.position.y = baseY;
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  bodyGroup.add(hullMesh);

  // Sculpted tapered upper cowl / hood ridge
  const cowlShape = new THREE.Shape();
  cowlShape.moveTo(-0.34, -0.5);
  cowlShape.lineTo(0.34, -0.5);
  cowlShape.quadraticCurveTo(0.36, 0.45, 0.22, 1.18);
  cowlShape.quadraticCurveTo(0, 1.32, -0.22, 1.18);
  cowlShape.quadraticCurveTo(-0.36, 0.45, -0.34, -0.5);
  const cowlGeo = track(
    new THREE.ExtrudeGeometry(cowlShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 4,
      curveSegments: 18,
    }),
  );
  cowlGeo.rotateX(-Math.PI / 2);
  const cowlMesh = new THREE.Mesh(cowlGeo, accentMat);
  cowlMesh.position.set(0, baseY + 0.36, 0.12);
  cowlMesh.castShadow = true;
  bodyGroup.add(cowlMesh);

  // Racing Number Roundel on front hood
  const numTex = track(createNumberDecalTexture(preset.number, preset.accentColor));
  const numGeo = track(new THREE.CircleGeometry(0.28, 20));
  numGeo.rotateX(-Math.PI / 2);
  const numMat = track(
    new THREE.MeshStandardMaterial({
      map: numTex,
      roughness: 0.3,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const numBadge = new THREE.Mesh(numGeo, numMat);
  numBadge.position.set(0, baseY + 0.61, 0.85);
  bodyGroup.add(numBadge);

  // Carbon lower aero splitter & neon underglow side sills
  const sillGeo = track(new THREE.BoxGeometry(0.1, 0.07, 1.78));
  const glowSillGeo = track(new THREE.BoxGeometry(0.06, 0.05, 1.62));
  [-0.92, 0.92].forEach((sx) => {
    const sill = new THREE.Mesh(sillGeo, carbonMat);
    sill.position.set(sx, baseY - 0.04, -0.05);
    bodyGroup.add(sill);

    const glow = new THREE.Mesh(glowSillGeo, underglowMat);
    glow.position.set(sx * 0.98, baseY - 0.1, -0.05);
    bodyGroup.add(glow);
  });
  
  // Integrated side pods replace the old flat slab silhouette with a more
  // sculpted toy-racer chassis. Each body style gets a different pod profile.
  const sidePodShape = new THREE.Shape();
  const podFront = preset.bodyStyle === 'formula' ? 0.82 : preset.bodyStyle === 'buggy' ? 0.62 : 0.76;
  const podRear = preset.bodyStyle === 'formula' ? 0.8 : preset.bodyStyle === 'buggy' ? 0.74 : 0.9;
  const podWidth = preset.bodyStyle === 'buggy' ? 0.19 : preset.bodyStyle === 'formula' ? 0.22 : 0.25;
  sidePodShape.moveTo(-podWidth, -podFront);
  sidePodShape.quadraticCurveTo(-podWidth * 1.2, -podFront * 0.35, -podWidth * 0.72, 0);
  sidePodShape.quadraticCurveTo(-podWidth * 1.15, podRear * 0.58, -podWidth * 0.55, podRear);
  sidePodShape.lineTo(podWidth * 0.55, podRear);
  sidePodShape.quadraticCurveTo(podWidth * 1.12, podRear * 0.55, podWidth * 0.72, 0);
  sidePodShape.quadraticCurveTo(podWidth * 1.18, -podFront * 0.5, podWidth, -podFront);
  sidePodShape.closePath();
  const sidePodGeo = track(new THREE.ExtrudeGeometry(sidePodShape, {
    depth: preset.bodyStyle === 'buggy' ? 0.22 : 0.28,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.055,
    bevelSegments: 4,
    curveSegments: 16,
  }));
  sidePodGeo.rotateX(-Math.PI / 2);
  [-1, 1].forEach((side) => {
    const pod = new THREE.Mesh(sidePodGeo, paintMat);
    pod.position.set(side * (preset.bodyStyle === 'buggy' ? 0.76 : 0.72), baseY + 0.08, 0);
    pod.castShadow = true;
    pod.receiveShadow = true;
    bodyGroup.add(pod);

    const podStripe = new THREE.Mesh(track(new THREE.BoxGeometry(0.025, 0.025, 0.88)), accentMat);
    podStripe.position.set(side * 0.97, baseY + 0.27, -0.04);
    podStripe.rotation.y = side * 0.08;
    bodyGroup.add(podStripe);

    const inlet = new THREE.Mesh(track(new THREE.BoxGeometry(0.035, 0.13, preset.bodyStyle === 'formula' ? 0.36 : 0.28)), carbonMat);
    inlet.position.set(side * 0.965, baseY + 0.22, -0.2);
    inlet.rotation.z = side * -0.12;
    bodyGroup.add(inlet);
  });

  // Large, readable side-number roundels finish the livery at chase-camera height.
  [-1, 1].forEach((side) => {
    const sideRoundel = new THREE.Mesh(numGeo, numMat);
    sideRoundel.position.set(side * 0.96, baseY + 0.38, -0.17);
    sideRoundel.rotation.z = -side * Math.PI * 0.5;
    sideRoundel.scale.setScalar(0.64);
    bodyGroup.add(sideRoundel);
  });


  // 2. Sculpted Front Aero / Bumper + Dual Headlight Pods
  if (preset.bodyStyle === 'formula') {
    // Twin-plane F1 front wing with angled endplates
    const fWingGeo = track(new THREE.BoxGeometry(1.94, 0.07, 0.42));
    const fWing = new THREE.Mesh(fWingGeo, accentMat);
    fWing.position.set(0, 0.25, 1.56);
    fWing.rotation.x = 0.08;
    bodyGroup.add(fWing);

    const fUpperGeo = track(new THREE.BoxGeometry(1.76, 0.05, 0.22));
    const fUpper = new THREE.Mesh(fUpperGeo, carbonMat);
    fUpper.position.set(0, 0.34, 1.44);
    fUpper.rotation.x = 0.16;
    bodyGroup.add(fUpper);

    const fPlateGeo = track(new THREE.BoxGeometry(0.06, 0.22, 0.48));
    [-0.96, 0.96].forEach((ex) => {
      const ep = new THREE.Mesh(fPlateGeo, paintMat);
      ep.position.set(ex, 0.32, 1.54);
      bodyGroup.add(ep);
    });
  } else if (preset.bodyStyle === 'buggy') {
    // Tubular steel front bullbar + skid plate
    const skidGeo = track(new THREE.BoxGeometry(1.22, 0.12, 0.42));
    const skid = new THREE.Mesh(skidGeo, chromeMat);
    skid.position.set(0, 0.3, 1.35);
    skid.rotation.x = -0.35;
    bodyGroup.add(skid);

    const barGeo = track(new THREE.TorusGeometry(0.55, 0.055, 8, 16, Math.PI));
    const bar = new THREE.Mesh(barGeo, chromeMat);
    bar.position.set(0, 0.48, 1.38);
    bar.rotation.x = Math.PI * 0.35;
    bodyGroup.add(bar);
  } else {
    // Sport GT curved front chin splitter + grille intake
    const lipGeo = track(new THREE.BoxGeometry(1.66, 0.1, 0.36));
    const lip = new THREE.Mesh(lipGeo, carbonMat);
    lip.position.set(0, 0.24, 1.42);
    bodyGroup.add(lip);

    // Flared wheel-arch fenders over front/rear tires
    const fenderGeo = track(new THREE.CylinderGeometry(0.47, 0.47, 0.34, 14, 1, false, -Math.PI * 0.32, Math.PI * 0.64));
    fenderGeo.rotateZ(Math.PI / 2);
    [
      [-0.95, 0.45, 0.95],
      [0.95, 0.45, 0.95],
      [-0.98, 0.49, -0.9],
      [0.98, 0.49, -0.9],
    ].forEach(([fx, fy, fz]) => {
      const fender = new THREE.Mesh(fenderGeo, paintMat);
      fender.position.set(fx, fy, fz);
      bodyGroup.add(fender);
    });
  }

  // Sculpted LED Headlights + Swept Rear Taillight Bar
  const lampRingGeo = track(new THREE.CylinderGeometry(0.11, 0.13, 0.14, 12));
  lampRingGeo.rotateX(Math.PI / 2);
  [-0.48, 0.48].forEach((lx) => {
    const housing = new THREE.Mesh(lampRingGeo, carbonMat);
    housing.position.set(lx, baseY + 0.26, 1.32);
    const lens = new THREE.Mesh(track(new THREE.SphereGeometry(0.095, 10, 8)), headlightMat);
    lens.position.set(lx, baseY + 0.26, 1.38);
    bodyGroup.add(housing, lens);
  });
  const grilleGeo = track(new THREE.BoxGeometry(preset.bodyStyle === 'buggy' ? 0.62 : 0.76, 0.12, 0.035));
  const grilleMat = track(new THREE.MeshStandardMaterial({ color: '#080d17', roughness: 0.82, metalness: 0.18 }));
  const grille = new THREE.Mesh(grilleGeo, grilleMat);
  grille.position.set(0, baseY + 0.16, 1.48);
  bodyGroup.add(grille);
  const grilleSlatGeo = track(new THREE.BoxGeometry(0.035, 0.075, 0.018));
  for (let i = -3; i <= 3; i++) {
    const slat = new THREE.Mesh(grilleSlatGeo, chromeMat);
    slat.position.set(i * 0.085, baseY + 0.16, 1.505);
    bodyGroup.add(slat);
  }

  // Fine LED eyebrow strips above the main lamps.
  const ledStripGeo = track(new THREE.BoxGeometry(0.36, 0.025, 0.035));
  const ledStripMat = track(new THREE.MeshBasicMaterial({ color: '#e0f2fe' }));
  [-0.48, 0.48].forEach((lx) => {
    const strip = new THREE.Mesh(ledStripGeo, ledStripMat);
    strip.position.set(lx, baseY + 0.36, 1.34);
    bodyGroup.add(strip);
  });


  const tailLeft = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.11, 0.1)), brakeMat);
  tailLeft.position.set(-0.46, baseY + 0.28, -1.36);
  const tailRight = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.11, 0.1)), brakeMat);
  tailRight.position.set(0.46, baseY + 0.28, -1.36);
  const diffuser = new THREE.Mesh(track(new THREE.BoxGeometry(1.18, 0.16, 0.22)), carbonMat);
  diffuser.position.set(0, baseY + 0.02, -1.34);
  bodyGroup.add(tailLeft, tailRight, diffuser);

  // 3. Sculpted Rear Turbo Powerplant & Swan-Neck Aero Wing
  const airboxPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.28, 0.34),
    new THREE.Vector2(0.14, 0.52),
    new THREE.Vector2(0.0, 0.56),
  ];
  const engineGeo = track(new THREE.LatheGeometry(airboxPoints, 14));
  const engineDome = new THREE.Mesh(engineGeo, chromeMat);
  engineDome.position.set(0, baseY + 0.35, -0.78);
  engineDome.castShadow = true;
  bodyGroup.add(engineDome);

  if (preset.bodyStyle === 'formula') {
    // Dorsal F1 shark-fin spine
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.85, 0);
    finShape.lineTo(0.75, 0.42);
    finShape.lineTo(0.1, 0.54);
    finShape.closePath();
    const finGeo = track(new THREE.ExtrudeGeometry(finShape, { depth: 0.05, bevelEnabled: false }));
    finGeo.rotateY(Math.PI / 2);
    const fin = new THREE.Mesh(finGeo, paintMat);
    fin.position.set(-0.025, baseY + 0.52, -0.35);
    bodyGroup.add(fin);
  }

  // Dual-tier contoured Rear Wing with stylized endplates
  const wingWidth = preset.bodyStyle === 'buggy' ? 1.62 : 1.94;
  const wingGeo = track(new THREE.BoxGeometry(wingWidth, 0.08, 0.42));
  const wingMain = new THREE.Mesh(wingGeo, accentMat);
  wingMain.position.set(0, 1.32, -1.24);
  wingMain.rotation.x = 0.16;
  wingMain.castShadow = true;
  bodyGroup.add(wingMain);

  const wingFlap = new THREE.Mesh(track(new THREE.BoxGeometry(wingWidth * 0.94, 0.05, 0.18)), paintMat);
  wingFlap.position.set(0, 1.42, -1.36);
  wingFlap.rotation.x = 0.35;
  bodyGroup.add(wingFlap);

  const epShape = new THREE.Shape();
  epShape.moveTo(-0.28, -0.2);
  epShape.lineTo(0.28, -0.14);
  epShape.lineTo(0.22, 0.24);
  epShape.lineTo(-0.24, 0.2);
  epShape.closePath();
  const epGeo = track(new THREE.ExtrudeGeometry(epShape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015 }));
  epGeo.rotateY(Math.PI / 2);
  [-wingWidth * 0.5 - 0.02, wingWidth * 0.5 - 0.02].forEach((ex) => {
    const ep = new THREE.Mesh(epGeo, paintMat);
    ep.position.set(ex, 1.3, -1.24);
    bodyGroup.add(ep);
  });

  const strutGeo = track(new THREE.BoxGeometry(0.08, 0.54, 0.18));
  [-0.42, 0.42].forEach((sx) => {
    const strut = new THREE.Mesh(strutGeo, carbonMat);
    strut.position.set(sx, 1.02, -1.16);
    strut.rotation.x = -0.16;
    bodyGroup.add(strut);
  });

  // Buggy Rollcage + Twin Overhead Rally Spotlights
  if (preset.bodyStyle === 'buggy') {
    const hoopGeo = track(new THREE.TorusGeometry(0.58, 0.065, 8, 20, Math.PI));
    const hoop = new THREE.Mesh(hoopGeo, chromeMat);
    hoop.position.set(0, 1.35, -0.12);
    hoop.rotation.z = Math.PI;
    bodyGroup.add(hoop);

    const cageTubeGeo = track(new THREE.CylinderGeometry(0.045, 0.045, 0.92, 8));
    [-0.48, 0.48].forEach((side) => {
      const frontPost = new THREE.Mesh(cageTubeGeo, chromeMat);
      frontPost.position.set(side, 0.95, 0.32);
      frontPost.rotation.x = -0.12;
      const rearPost = new THREE.Mesh(cageTubeGeo, chromeMat);
      rearPost.position.set(side, 0.95, -0.48);
      rearPost.rotation.x = 0.12;
      bodyGroup.add(frontPost, rearPost);
    });
    const cageBarGeo = track(new THREE.CylinderGeometry(0.045, 0.045, 1.08, 8));
    const cageBar = new THREE.Mesh(cageBarGeo, chromeMat);
    cageBar.rotation.z = Math.PI / 2;
    cageBar.position.set(0, 1.48, -0.12);
    bodyGroup.add(cageBar);

    const lightPodGeo = track(new THREE.CylinderGeometry(0.09, 0.09, 0.14, 10));
    lightPodGeo.rotateX(Math.PI / 2);
    [-0.22, 0.22].forEach((lx) => {
      const pod = new THREE.Mesh(lightPodGeo, carbonMat);
      pod.position.set(lx, 1.82, -0.12);
      const glow = new THREE.Mesh(track(new THREE.SphereGeometry(0.075, 8, 8)), headlightMat);
      glow.position.set(lx, 1.82, -0.04);
      bodyGroup.add(pod, glow);
    });
  } else if (preset.bodyStyle === 'formula') {
    const haloRingGeo = track(new THREE.TorusGeometry(0.34, 0.035, 8, 24, Math.PI));
    const haloRing = new THREE.Mesh(haloRingGeo, chromeMat);
    haloRing.position.set(0, baseY + 1.05, 0.16);
    haloRing.rotation.z = Math.PI;
    bodyGroup.add(haloRing);
    const haloPostGeo = track(new THREE.CylinderGeometry(0.026, 0.026, 0.58, 8));
    const haloPost = new THREE.Mesh(haloPostGeo, chromeMat);
    haloPost.position.set(0, baseY + 0.82, 0.5);
    haloPost.rotation.x = -0.2;
    bodyGroup.add(haloPost);
  }

  // Side mirrors: aero pod on a short stalk + dark reflective glass
  const mirrorStalkGeo = track(new THREE.BoxGeometry(0.2, 0.022, 0.022));
  const mirrorPodGeo = track(new THREE.BoxGeometry(0.11, 0.085, 0.075));
  const mirrorGlassGeo = track(new THREE.BoxGeometry(0.088, 0.066, 0.012));
  const mirrorGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: '#0b1220',
      roughness: 0.06,
      metalness: 0.95,
    }),
  );
  [-1, 1].forEach((side) => {
    const mirror = new THREE.Group();
    mirror.position.set(side * 0.56, baseY + 0.62, 0.3);
    mirror.rotation.y = side * -0.24;
    const stalk = new THREE.Mesh(mirrorStalkGeo, carbonMat);
    stalk.position.x = -side * 0.11;
    stalk.position.z = 0.02;
    const pod = new THREE.Mesh(mirrorPodGeo, accentMat);
    pod.castShadow = true;
    const glass = new THREE.Mesh(mirrorGlassGeo, mirrorGlassMat);
    glass.position.set(0, 0, -0.045);
    mirror.add(stalk, pod, glass);
    bodyGroup.add(mirror);
  });

  // Front splitter lip (carbon blade under the nose), tuned per body style
  if (preset.bodyStyle === 'formula') {
    const splitterGeo = track(new THREE.BoxGeometry(1.66, 0.035, 0.34));
    const splitter = new THREE.Mesh(splitterGeo, carbonMat);
    splitter.position.set(0, 0.18, 1.6);
    splitter.castShadow = true;
    bodyGroup.add(splitter);
  } else if (preset.bodyStyle === 'buggy') {
    const splitterGeo = track(new THREE.BoxGeometry(1.1, 0.035, 0.2));
    const splitter = new THREE.Mesh(splitterGeo, carbonMat);
    splitter.position.set(0, 0.16, 1.56);
    splitter.castShadow = true;
    bodyGroup.add(splitter);
  } else {
    const splitterGeo = track(new THREE.BoxGeometry(1.8, 0.035, 0.42));
    const splitter = new THREE.Mesh(splitterGeo, carbonMat);
    splitter.position.set(0, 0.165, 1.46);
    splitter.castShadow = true;
    bodyGroup.add(splitter);
  }

  // Body-style aero / engine detail
  if (preset.bodyStyle === 'formula') {
    const ventGeo = track(new THREE.BoxGeometry(0.24, 0.03, 0.4));
    [-0.6, 0.6].forEach((vx) => {
      const vent = new THREE.Mesh(ventGeo, carbonMat);
      vent.position.set(vx, baseY + 0.495, 0.3);
      vent.castShadow = true;
      bodyGroup.add(vent);
    });
  } else if (preset.bodyStyle === 'buggy') {
    const stackGeo = track(new THREE.CylinderGeometry(0.04, 0.055, 0.44, 8));
    [-0.56, 0.56].forEach((sx) => {
      const stack = new THREE.Mesh(stackGeo, chromeMat);
      stack.position.set(sx, 1.12, -0.9);
      stack.castShadow = true;
      bodyGroup.add(stack);
    });
  } else {
    const louvreGeo = track(new THREE.BoxGeometry(0.24, 0.03, 0.34));
    [-0.5, 0.5].forEach((lx) => {
      const louvre = new THREE.Mesh(louvreGeo, carbonMat);
      louvre.position.set(lx, baseY + 0.495, -0.62);
      louvre.castShadow = true;
      bodyGroup.add(louvre);
    });
  }

  // 4. Flared Megaphone Exhausts (LatheGeometry) + Dual-Core Boost Flames
  const exhaustPoints = [
    new THREE.Vector2(0.08, 0.0),
    new THREE.Vector2(0.11, 0.28),
    new THREE.Vector2(0.16, 0.52),
    new THREE.Vector2(0.12, 0.52),
    new THREE.Vector2(0.08, 0.28),
  ];
  const pipeGeo = track(new THREE.LatheGeometry(exhaustPoints, 14));
  pipeGeo.rotateX(-Math.PI / 2);
  const flameGeo = track(new THREE.ConeGeometry(0.2, 1.1, 10));
  flameGeo.rotateX(-Math.PI / 2);
  const flameMat = track(
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.9,
    }),
  );

  const pipeLeft = new THREE.Mesh(pipeGeo, chromeMat);
  pipeLeft.position.set(-0.36, baseY + 0.26, -1.16);
  pipeLeft.rotation.x = 0.14;
  const pipeRight = new THREE.Mesh(pipeGeo, chromeMat);
  pipeRight.position.set(0.36, baseY + 0.26, -1.16);
  pipeRight.rotation.x = 0.14;
  bodyGroup.add(pipeLeft, pipeRight);

  const flameLeft = new THREE.Mesh(flameGeo, flameMat);
  flameLeft.position.set(-0.36, baseY + 0.34, -2.02);
  flameLeft.visible = false;
  const flameRight = new THREE.Mesh(flameGeo, flameMat);
  flameRight.position.set(0.36, baseY + 0.34, -2.02);
  flameRight.visible = false;
  bodyGroup.add(flameLeft, flameRight);

  // 5. Curved Aero Canopy Windshield, Cockpit Dash, 3-Spoke Steering Wheel & Driver Group
  const visorShieldGeo = track(
    new THREE.CylinderGeometry(0.44, 0.48, 0.2, 16, 1, true, -Math.PI * 0.36, Math.PI * 0.72),
  );
  const shieldMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#38bdf8',
      roughness: 0.06,
      metalness: 0.25,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    }),
  );
  const shield = new THREE.Mesh(visorShieldGeo, shieldMat);
  shield.position.set(0, baseY + 0.56, 0.42);
  shield.rotation.x = -0.35;
  bodyGroup.add(shield);
  if (preset.bodyStyle !== 'buggy') {
    const canopyGeo = track(new THREE.SphereGeometry(0.48, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5));
    const canopy = new THREE.Mesh(canopyGeo, shieldMat);
    canopy.position.set(0, baseY + 0.52, 0.18);
    canopy.scale.set(
      preset.bodyStyle === 'formula' ? 0.92 : 1.28,
      preset.bodyStyle === 'formula' ? 0.72 : 0.78,
      preset.bodyStyle === 'formula' ? 1.62 : 1.8,
    );
    canopy.rotation.x = -0.08;
    bodyGroup.add(canopy);
  }


  // Sculpted Dashboard Cowl + Telemetry Glow Bar (visible in 1st-person cockpit)
  const dashMat = track(
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.55,
      metalness: 0.25,
    }),
  );
  const dashCowl = new THREE.Mesh(track(new THREE.BoxGeometry(0.72, 0.14, 0.22)), dashMat);
  dashCowl.position.set(0, baseY + 0.54, 0.45);
  dashCowl.rotation.x = -0.22;
  bodyGroup.add(dashCowl);

  const dashGlowMat = track(new THREE.MeshBasicMaterial({ color: '#22c55e' }));
  const dashGlowBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.44, 0.032, 0.04)), dashGlowMat);
  dashGlowBar.position.set(0, baseY + 0.6, 0.35);
  dashGlowBar.rotation.x = -0.22;
  bodyGroup.add(dashGlowBar);

  // Steering column shaft plugged cleanly into the back of the hub
  const steeringCol = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.032, 0.04, 0.18, 10)),
    carbonMat,
  );
  steeringCol.position.set(0, baseY + 0.62, 0.39);
  steeringCol.rotation.x = 1.18;
  bodyGroup.add(steeringCol);

  // Detailed 3-spoke Steering Wheel Group with bright 12-o'clock marker + wheel-locked Gloves
  const steeringWheel = new THREE.Group();
  const wheelBaseY = baseY + 0.66;
  const wheelCenterZ = 0.31;
  steeringWheel.position.set(0, wheelBaseY, wheelCenterZ);
  steeringWheel.rotation.x = 0.36;

  const wheelRim = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.175, 0.028, 10, 24)),
    carbonMat,
  );
  steeringWheel.add(wheelRim);

  const wheelTopMarker = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.065, 0.065, 0.065)),
    accentMat,
  );
  wheelTopMarker.position.set(0, 0.175, 0);
  steeringWheel.add(wheelTopMarker);

  const wheelHub = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.052, 0.052, 0.045, 14)),
    paintMat,
  );
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelHub);

  // Horizontal left/right spokes + bottom spoke
  const sideSpokes = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.034, 0.026)), chromeMat);
  steeringWheel.add(sideSpokes);
  const bottomSpoke = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, 0.155, 0.026)), chromeMat);
  bottomSpoke.position.set(0, -0.088, 0);
  steeringWheel.add(bottomSpoke);
  bodyGroup.add(steeringWheel);

  // Cockpit Right-Side Sequential Gear Shifter Console & Lever
  const shifterPos: [number, number, number] = [-0.24, baseY + 0.57, 0.23];
  const shifterGate = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.06, 0.18)), carbonMat);
  shifterGate.position.set(shifterPos[0], shifterPos[1], shifterPos[2]);
  bodyGroup.add(shifterGate);

  const shifterLever = new THREE.Group();
  shifterLever.position.set(shifterPos[0], shifterPos[1], shifterPos[2]);
  const shifterShaft = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.018, 0.024, 0.2, 8)),
    chromeMat,
  );
  shifterShaft.position.set(0, 0.1, 0);
  const shifterKnobMat = track(
    new THREE.MeshStandardMaterial({
      color: preset.accentColor,
      emissive: preset.accentColor,
      emissiveIntensity: 0.25,
      roughness: 0.22,
      metalness: 0.65,
    }),
  );
  const shifterKnob = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.044, 12, 10)),
    shifterKnobMat,
  );
  shifterKnob.position.set(0, 0.21, 0);
  shifterLever.add(shifterShaft, shifterKnob);
  bodyGroup.add(shifterLever);

  // Driver suit fabric materials (racing suit colors preserved: body paint / accent)
  const suitMat = track(
    new THREE.MeshStandardMaterial({
      color: preset.bodyColor,
      roughness: 0.82,
      metalness: 0.05,
      normalMap: kartMaps.suitFabric.normalMap,
      roughnessMap: kartMaps.suitFabric.roughnessMap,
    }),
  );
  suitMat.normalScale.set(kartMaps.suitFabric.normalScale, kartMaps.suitFabric.normalScale);
  const suitAccentMat = track(
    new THREE.MeshStandardMaterial({
      color: preset.accentColor,
      roughness: 0.78,
      metalness: 0.08,
      normalMap: kartMaps.suitFabric.normalMap,
      roughnessMap: kartMaps.suitFabric.roughnessMap,
    }),
  );
  suitAccentMat.normalScale.set(kartMaps.suitFabric.normalScale, kartMaps.suitFabric.normalScale);
  const harnessMat = track(
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.66,
      metalness: 0.12,
      normalMap: kartMaps.suitFabric.normalMap,
    }),
  );
  harnessMat.normalScale.set(0.5, 0.5);

  // Articulated Driver Shoulders, 2-Segment Arms & Hands in bodyGroup (visible in both 1st & 3rd person!)
  const shoulderGeo = track(new THREE.SphereGeometry(0.076, 14, 10));
  const shoulderPadGeo = track(
    new THREE.SphereGeometry(0.082, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
  );
  const buildShoulder = (sideSign: number) => {
    const grp = new THREE.Group();
    const ball = new THREE.Mesh(shoulderGeo, suitMat);
    const pad = new THREE.Mesh(shoulderPadGeo, accentMat);
    pad.scale.set(1.06, 0.78, 1.16);
    pad.position.set(sideSign * 0.008, 0.016, 0.004);
    pad.rotation.z = -sideSign * 0.24;
    grp.add(ball, pad);
    return grp;
  };
  const leftShoulderMesh = buildShoulder(1);
  const rightShoulderMesh = buildShoulder(-1);
  const shoulderPosLeft: [number, number, number] = [0.265, baseY + 0.71, 0.0];
  const shoulderPosRight: [number, number, number] = [-0.265, baseY + 0.71, 0.0];

  const elbowGeo = track(new THREE.SphereGeometry(0.06, 10, 8));
  const leftElbowMesh = new THREE.Mesh(elbowGeo, suitMat);
  const rightElbowMesh = new THREE.Mesh(elbowGeo, suitMat);

  const limbGeo = track(new THREE.CapsuleGeometry(0.055, 1.0, 6, 10));
  const leftUpperArm = new THREE.Mesh(limbGeo, suitMat);
  const leftForearm = new THREE.Mesh(limbGeo, suitMat);
  const rightUpperArm = new THREE.Mesh(limbGeo, suitMat);
  const rightForearm = new THREE.Mesh(limbGeo, suitMat);
  [leftUpperArm, leftForearm, rightUpperArm, rightForearm].forEach((m) => {
    m.castShadow = true;
  });

  const gloveGeo = track(new THREE.SphereGeometry(0.068, 12, 10));
  const wristCuffGeo = track(new THREE.CylinderGeometry(0.052, 0.056, 0.065, 10));
  wristCuffGeo.rotateX(Math.PI / 2);
  const knuckleGeo = track(new THREE.BoxGeometry(0.085, 0.022, 0.06));
  const buildHand = () => {
    const grp = new THREE.Group();
    const glove = new THREE.Mesh(gloveGeo, carbonMat);
    const cuff = new THREE.Mesh(wristCuffGeo, suitAccentMat);
    cuff.position.set(0, -0.01, -0.042);
    const knuckle = new THREE.Mesh(knuckleGeo, accentMat);
    knuckle.position.set(0, 0.048, 0.012);
    knuckle.rotation.x = 0.25;
    grp.add(glove, cuff, knuckle);
    return grp;
  };
  const leftHand = buildHand();
  const rightHand = buildHand();

  bodyGroup.add(
    leftShoulderMesh,
    rightShoulderMesh,
    leftElbowMesh,
    rightElbowMesh,
    leftUpperArm,
    leftForearm,
    rightUpperArm,
    rightForearm,
    leftHand,
    rightHand,
  );

  // Driver Helmet, Torso & Seat Group (hidden only for active player's kart in 1st-person cockpit camera)
  const driverGroup = new THREE.Group();
  bodyGroup.add(driverGroup);

  const seatMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.68, 0.56, 0.42)), carbonMat);
  seatMesh.position.set(0, baseY + 0.56, -0.32);
  seatMesh.rotation.x = -0.14;
  driverGroup.add(seatMesh);

  const torsoMesh = new THREE.Mesh(
    track(new THREE.CapsuleGeometry(0.28, 0.28, 6, 14)),
    suitAccentMat,
  );
  torsoMesh.position.set(0, baseY + 0.72, -0.02);
  torsoMesh.castShadow = true;
  driverGroup.add(torsoMesh);

  // 5-point harness straps over the shoulders + center buckle
  const strapGeo = track(new THREE.BoxGeometry(0.075, 0.38, 0.035));
  [1, -1].forEach((sideSign) => {
    const strap = new THREE.Mesh(strapGeo, harnessMat);
    strap.position.set(sideSign * 0.135, baseY + 0.83, 0.24);
    strap.rotation.z = -sideSign * 0.28;
    driverGroup.add(strap);
  });
  const buckle = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 0.075, 0.045)), accentMat);
  buckle.position.set(0, baseY + 0.72, 0.265);
  driverGroup.add(buckle);

  const helmetMat = track(
    new THREE.MeshPhysicalMaterial({
      color: preset.helmetColor,
      roughness: 0.1,
      metalness: 0.32,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      map: kartMaps.paintFlakeMap,
      normalMap: kartMaps.paintFlakeNormal,
      roughnessMap: kartMaps.paintRoughnessMap,
      clearcoatNormalMap: kartMaps.paintFlakeNormal,
    }),
  );
  helmetMat.normalScale.set(0.1, 0.1);
  helmetMat.clearcoatNormalScale.set(0.08, 0.08);
  const helmetMesh = new THREE.Mesh(track(new THREE.SphereGeometry(0.36, 28, 20)), helmetMat);
  helmetMesh.position.set(0, baseY + 1.18, 0.02);
  helmetMesh.castShadow = true;
  driverGroup.add(helmetMesh);

  // Helmet livery band wrapping the upper shell
  const stripeMesh = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.368, 18, 2, 0, Math.PI * 2, Math.PI * 0.33, Math.PI * 0.09)),
    accentMat,
  );
  stripeMesh.position.copy(helmetMesh.position);
  driverGroup.add(stripeMesh);

  // Curved helmet aero crest fin
  const crestMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.14, 0.52)), accentMat);
  crestMesh.position.set(0, baseY + 1.48, -0.02);
  driverGroup.add(crestMesh);

  // Helmet chin bar + neck collar
  const chinBar = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 0.1, 0.07)), harnessMat);
  chinBar.position.set(0, baseY + 0.97, 0.31);
  chinBar.rotation.x = 0.62;
  chinBar.castShadow = true;
  driverGroup.add(chinBar);
  const collarGeo = track(new THREE.TorusGeometry(0.29, 0.05, 8, 16));
  collarGeo.rotateX(Math.PI / 2);
  const collar = new THREE.Mesh(collarGeo, harnessMat);
  collar.position.set(0, baseY + 0.96, 0.0);
  collar.castShadow = true;
  driverGroup.add(collar);

  // Dark, glassy, opaque tinted visor
  const visorMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#090d16',
      roughness: 0.04,
      metalness: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.25,
      reflectivity: 0.9,
    }),
  );
  const visorMesh = new THREE.Mesh(
    track(
      new THREE.SphereGeometry(
        0.37,
        16,
        10,
        -Math.PI * 0.36,
        Math.PI * 0.72,
        Math.PI * 0.27,
        Math.PI * 0.32,
      ),
    ),
    visorMat,
  );
  visorMesh.position.set(0, baseY + 1.18, 0.05);
  visorMesh.rotation.y = Math.PI / 2;
  driverGroup.add(visorMesh);

  // 6. Smart Steering Telemetry Antenna
  const antennaRod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.04, 0.66, 8)), chromeMat);
  antennaRod.position.set(-0.66, baseY + 0.82, -1.16);
  bodyGroup.add(antennaRod);

  const antennaTipMat = track(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.9,
      roughness: 0.18,
    }),
  );
  const antennaTip = new THREE.Mesh(track(new THREE.SphereGeometry(0.1, 10, 10)), antennaTipMat);
  antennaTip.position.set(-0.66, baseY + 1.16, -1.16);
  bodyGroup.add(antennaTip);

  // 7. Four Sculpted Wheels with PBR Tread Sleeve, Brake Assembly & 5-Spoke Alloy Rim
  const tireRadius = preset.bodyStyle === 'buggy' ? 0.46 : 0.4;
  const tireGeo = track(new THREE.CylinderGeometry(tireRadius, tireRadius, 0.36, 32));
  tireGeo.rotateZ(Math.PI / 2);
  const treadSleeveGeo = track(
    new THREE.CylinderGeometry(tireRadius + 0.012, tireRadius + 0.012, 0.33, 32, 1, true),
  );
  treadSleeveGeo.rotateZ(Math.PI / 2);
  const rimBarrelGeo = track(
    new THREE.CylinderGeometry(tireRadius * 0.62, tireRadius * 0.62, 0.26, 24),
  );
  rimBarrelGeo.rotateZ(Math.PI / 2);
  const rimLipGeo = track(new THREE.TorusGeometry(tireRadius * 0.61, 0.045, 8, 22));
  rimLipGeo.rotateY(Math.PI / 2);
  const hubGeo = track(
    new THREE.CylinderGeometry(tireRadius * 0.22, tireRadius * 0.22, 0.42, 12),
  );
  hubGeo.rotateZ(Math.PI / 2);
  const spokeGeo = track(new THREE.BoxGeometry(0.38, 0.075, tireRadius * 0.56));
  const markerGeo = track(new THREE.BoxGeometry(0.41, 0.09, 0.09));

  // Brake + hub detail (low-poly geometries shared between the four wheels)
  const brakeDiscGeo = track(
    new THREE.CylinderGeometry(tireRadius * 0.47, tireRadius * 0.47, 0.028, 16),
  );
  brakeDiscGeo.rotateZ(Math.PI / 2);
  const brakeCaliperGeo = track(
    new THREE.BoxGeometry(0.06, tireRadius * 0.24, tireRadius * 0.4),
  );
  const hubCapGeo = track(
    new THREE.CylinderGeometry(tireRadius * 0.16, tireRadius * 0.16, 0.05, 10),
  );
  hubCapGeo.rotateZ(Math.PI / 2);
  const lugGeo = track(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 6));
  lugGeo.rotateZ(Math.PI / 2);
  const rimRingGeo = track(new THREE.TorusGeometry(tireRadius * 0.5, 0.016, 6, 18));
  rimRingGeo.rotateY(Math.PI / 2);
  const lugCount = 5;

  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: kartMaps.tireTread.map,
      roughness: 0.94,
      metalness: 0.01,
      normalMap: kartMaps.tireTread.normalMap,
      roughnessMap: kartMaps.tireTread.roughnessMap,
    }),
  );
  tireMat.normalScale.set(kartMaps.tireTread.normalScale, kartMaps.tireTread.normalScale);
  tireMat.map.colorSpace = THREE.SRGBColorSpace;
  const barrelMat = track(
    new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.48,
      metalness: 0.55,
    }),
  );
  const brakeDiscMat = track(
    new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.38,
      metalness: 0.85,
    }),
  );

  const frontWheels: THREE.Group[] = [];
  const allWheels: THREE.Group[] = [];
  const wheelPivots: THREE.Group[] = [];
  const wheelRestY: number[] = [];
  const lugMatrix = new THREE.Matrix4();
  const wheelCoords: Array<[number, number, number, boolean]> = [
    [-0.98, tireRadius, 0.96, true],
    [0.98, tireRadius, 0.96, true],
    [-1.04, tireRadius + 0.04, -0.9, false],
    [1.04, tireRadius + 0.04, -0.9, false],
  ];

  wheelCoords.forEach(([wx, wy, wz, isFront]) => {
    const pivot = new THREE.Group();
    pivot.position.set(wx, wy, wz);
    wheelPivots.push(pivot);
    wheelRestY.push(wy);
    const spinGroup = new THREE.Group();
    const scale = isFront ? 1.0 : 1.14;
    spinGroup.scale.set(scale, scale, scale);
    const outerSign = wx < 0 ? -1 : 1;

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const treadSleeve = new THREE.Mesh(treadSleeveGeo, tireMat);
    const barrel = new THREE.Mesh(rimBarrelGeo, barrelMat);

    const outerLip = new THREE.Mesh(rimLipGeo, chromeMat);
    outerLip.position.x = outerSign * 0.155;
    const innerLip = new THREE.Mesh(rimLipGeo, chromeMat);
    innerLip.position.x = -outerSign * 0.155;

    // 5-spoke star with 1 accent hero spoke + rim marker so spinning is unmistakable
    for (let s = 0; s < 5; s++) {
      const a = (s / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, s === 0 ? accentMat : chromeMat);
      const rMid = tireRadius * 0.34;
      spoke.position.set(0, Math.cos(a) * rMid, Math.sin(a) * rMid);
      spoke.rotation.x = -a + Math.PI / 2;
      spinGroup.add(spoke);
    }

    const marker = new THREE.Mesh(markerGeo, accentMat);
    marker.position.set(0, tireRadius * 0.62, 0);

    const hub = new THREE.Mesh(hubGeo, paintMat);

    // Brake rotor, hub cap, rim accent ring + 5 lug nuts spin with the wheel
    const brakeDisc = new THREE.Mesh(brakeDiscGeo, brakeDiscMat);
    brakeDisc.position.x = outerSign * 0.138;
    brakeDisc.receiveShadow = true;
    const hubCap = new THREE.Mesh(hubCapGeo, chromeMat);
    hubCap.position.x = outerSign * 0.215;
    hubCap.castShadow = true;
    const rimRing = new THREE.Mesh(rimRingGeo, accentMat);
    rimRing.position.x = outerSign * 0.195;

    const lugs = track(new THREE.InstancedMesh(lugGeo, chromeMat, lugCount));
    for (let l = 0; l < lugCount; l++) {
      const la = (l / lugCount) * Math.PI * 2;
      lugMatrix.makeTranslation(
        outerSign * 0.195,
        Math.cos(la) * tireRadius * 0.26,
        Math.sin(la) * tireRadius * 0.26,
      );
      lugs.setMatrixAt(l, lugMatrix);
    }
    lugs.instanceMatrix.needsUpdate = true;
    lugs.computeBoundingSphere();

    spinGroup.add(
      tire,
      treadSleeve,
      barrel,
      outerLip,
      innerLip,
      marker,
      hub,
      brakeDisc,
      hubCap,
      rimRing,
      lugs,
    );

    // Brake caliper stays fixed to the upright (does not spin with the wheel)
    const caliper = new THREE.Mesh(brakeCaliperGeo, brakeMat);
    caliper.position.set(outerSign * 0.142 * scale, tireRadius * 0.36 * scale, 0);
    caliper.scale.setScalar(scale);
    caliper.castShadow = true;

    pivot.add(spinGroup, caliper);
    root.add(pivot);
    allWheels.push(spinGroup);
    if (isFront) frontWheels.push(pivot);
  });

  // 8. Star Power Aura Ring
  const starHalo = new THREE.Mesh(
    track(new THREE.TorusGeometry(1.65, 0.09, 10, 28)),
    track(new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.88 })),
  );
  starHalo.rotation.x = Math.PI / 2;
  starHalo.position.y = 0.7;
  starHalo.visible = false;
  root.add(starHalo);

  return {
    root,
    bodyGroup,
    driverGroup,
    steeringWheel,
    shifterLever,
    shifterKnobMat,
    leftShoulderMesh,
    rightShoulderMesh,
    leftElbowMesh,
    rightElbowMesh,
    leftUpperArm,
    leftForearm,
    rightUpperArm,
    rightForearm,
    leftHand,
    rightHand,
    shoulderPosLeft,
    shoulderPosRight,
    shifterPos,
    wheelBaseY,
    wheelCenterZ,
    frontWheels,
    allWheels,
    wheelPivots,
    wheelRestY,
    antennaTipMat,
    dashGlowMat,
    flameLeft,
    flameRight,
    contactShadow: shadowDisc,
    starHalo,
    paintMat,
    brakeMat,
  };
}

export function createAllKartRigs(
  presets: KartPreset[],
  opts?: { anisotropy?: number; lowQuality?: boolean },
): {
  rigs: Map<number, KartRig>;
  dispose: () => void;
} {
  const disposables: Array<{ dispose: () => void }> = [];
  const shadowTex = createContactShadowTexture();
  disposables.push(shadowTex);
  // Cached module-level PBR sets from textures.ts: shared across all karts and
  // owned by the texture cache, so they are never pushed into `disposables`.
  const kartMaps = getKartMaps({
    anisotropy: opts?.anisotropy ?? 4,
    lowQuality: opts?.lowQuality ?? false,
  });
  const rigs = new Map<number, KartRig>();
  presets.forEach((preset, idx) => {
    rigs.set(idx, buildKartRig(preset, shadowTex, kartMaps, disposables));
  });
  return {
    rigs,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
