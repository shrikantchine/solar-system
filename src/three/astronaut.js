import * as THREE from 'three';

// Builds a detailed, articulated 3D Astronaut dummy explorer
// with helmet visor, PLSS backpack, glowing chest LEDs, joints,
// contact shadow, optional floating ocean ring, and gas-giant descent parachute.
export function createAstronaut() {
  const root = new THREE.Group();
  const rig = new THREE.Group(); // rotates/tilts for walking, tumbling, bobbing
  root.add(rig);

  // Materials
  const suitMat = new THREE.MeshStandardMaterial({ color: '#eef2f7', roughness: 0.62, metalness: 0.08 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#d9772c', roughness: 0.52, metalness: 0.12 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#39424f', roughness: 0.72, metalness: 0.25 });
  const bootMat = new THREE.MeshStandardMaterial({ color: '#2b313b', roughness: 0.85, metalness: 0.18 });
  const visorMat = new THREE.MeshStandardMaterial({
    color: '#ffbf59',
    roughness: 0.08,
    metalness: 0.92,
    emissive: '#3a2204',
    emissiveIntensity: 0.35,
  });
  const ledCyanMat = new THREE.MeshBasicMaterial({ color: '#5be0ff' });
  const ledRedMat = new THREE.MeshBasicMaterial({ color: '#ff5e5e' });

  // Torso (centered ~1.08m above ground)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.34, 8, 16), suitMat);
  torso.position.y = 1.08;
  rig.add(torso);

  // Chest control module (DCM)
  const chestBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.12), darkMat);
  chestBox.position.set(0, 1.12, 0.22);
  rig.add(chestBox);

  const chestLed1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.02), ledCyanMat);
  chestLed1.position.set(-0.07, 1.16, 0.285);
  rig.add(chestLed1);

  const chestLed2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.02), new THREE.MeshBasicMaterial({ color: '#5be0a0' }));
  chestLed2.position.set(0.01, 1.16, 0.285);
  rig.add(chestLed2);

  // Waist / mission belt with orange accent
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.235, 0.11, 16), trimMat);
  belt.position.y = 0.83;
  rig.add(belt);

  // Backpack (PLSS life support)
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.24), suitMat);
  pack.position.set(0, 1.14, -0.26);
  rig.add(pack);

  const packStripe = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.09, 0.25), trimMat);
  packStripe.position.set(0, 1.24, -0.26);
  rig.add(packStripe);

  // Antenna + blinking beacon LED on backpack
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.42, 8), darkMat);
  ant.position.set(0.14, 1.58, -0.28);
  rig.add(ant);

  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 10), ledRedMat);
  beacon.position.set(0.14, 1.8, -0.28);
  rig.add(beacon);

  // Thruster flame cones (visible during jump & gas-giant descent!)
  const thrusterGeo = new THREE.ConeGeometry(0.065, 0.34, 10);
  thrusterGeo.rotateX(Math.PI);
  const thrusterMat = new THREE.MeshBasicMaterial({
    color: '#6ce2ff',
    transparent: true,
    opacity: 0.85,
  });
  const thrusterL = new THREE.Mesh(thrusterGeo, thrusterMat);
  thrusterL.position.set(-0.12, 0.72, -0.26);
  thrusterL.visible = false;
  rig.add(thrusterL);

  const thrusterR = new THREE.Mesh(thrusterGeo, thrusterMat.clone());
  thrusterR.position.set(0.12, 0.72, -0.26);
  thrusterR.visible = false;
  rig.add(thrusterR);

  // Head / Helmet
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.56, 0.0);
  rig.add(headGroup);

  const neckRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 10, 20), darkMat);
  neckRing.rotation.x = Math.PI / 2;
  neckRing.position.y = -0.18;
  headGroup.add(neckRing);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.25, 24, 18), suitMat);
  headGroup.add(helmet);

  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.215, 22, 16, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.22, Math.PI * 0.56), visorMat);
  visor.rotation.y = Math.PI / 2;
  visor.position.set(0, 0.01, 0.055);
  headGroup.add(visor);

  // Tiny helmet side headlamp
  const lampRing = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.06, 10), darkMat);
  lampRing.rotation.x = Math.PI / 2;
  lampRing.position.set(0.24, 0.06, 0.07);
  headGroup.add(lampRing);

  const lampGlow = new THREE.Mesh(new THREE.CircleGeometry(0.025, 10), new THREE.MeshBasicMaterial({ color: '#fff8d4' }));
  lampGlow.position.set(0.24, 0.06, 0.102);
  headGroup.add(lampGlow);

  // Articulated Arms
  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.31, 1.29, 0);

    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), trimMat);
    pivot.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.32, 6, 12), suitMat);
    upper.position.set(side * 0.04, -0.22, 0.02);
    upper.rotation.z = side * 0.12;
    pivot.add(upper);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), darkMat);
    glove.position.set(side * 0.08, -0.45, 0.04);
    pivot.add(glove);

    return pivot;
  }

  const armL = makeArm(-1);
  const armR = makeArm(1);
  rig.add(armL);
  rig.add(armR);

  // Articulated Legs
  function makeLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.135, 0.78, 0);

    const limb = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.44, 6, 12), suitMat);
    limb.position.y = -0.3;
    pivot.add(limb);

    const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.08), trimMat);
    kneePad.position.set(0, -0.34, 0.08);
    pivot.add(kneePad);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.28), bootMat);
    boot.position.set(0, -0.64, 0.05);
    pivot.add(boot);

    return pivot;
  }

  const legL = makeLeg(-1);
  const legR = makeLeg(1);
  rig.add(legL);
  rig.add(legR);

  // Soft ground contact shadow (stays on the terrain underneath while jumping!)
  const shadowGeo = new THREE.CircleGeometry(0.55, 24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const sCtx = shadowCanvas.getContext('2d');
  const sGrad = sCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  sGrad.addColorStop(0, 'rgba(0,0,0,0.62)');
  sGrad.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 64, 64);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  const shadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  shadow.position.y = 0.03;
  root.add(shadow);

  // Floating safety raft ring (only shown on Kepler-22b Global Ocean World!)
  const oceanRing = new THREE.Group();
  const torus = new THREE.Mesh(
    new THREE.TorusGeometry(0.72, 0.18, 12, 28),
    new THREE.MeshStandardMaterial({ color: '#ff8a2b', roughness: 0.48 })
  );
  torus.rotation.x = Math.PI / 2;
  oceanRing.add(torus);
  const deck = new THREE.Mesh(
    new THREE.CircleGeometry(0.68, 24),
    new THREE.MeshStandardMaterial({ color: '#2b394a', roughness: 0.8 })
  );
  deck.rotation.x = -Math.PI / 2;
  deck.position.y = -0.02;
  oceanRing.add(deck);
  oceanRing.position.y = 0.06;
  oceanRing.visible = false;
  rig.add(oceanRing);

  // Gas-giant descent parachute (only shown in upper cloud layers of gas giants!)
  const chute = new THREE.Group();
  const canopyGeo = new THREE.SphereGeometry(2.1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.46);
  const canopyMat = new THREE.MeshStandardMaterial({
    color: '#ff9438',
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.y = 3.2;
  chute.add(canopy);

  const lineMat = new THREE.LineBasicMaterial({ color: '#d8e4f5', transparent: true, opacity: 0.75 });
  const anchors = [
    [-1.7, 3.25, 0],
    [1.7, 3.25, 0],
    [0, 3.25, 1.7],
    [0, 3.25, -1.7],
    [-1.2, 3.25, 1.2],
    [1.2, 3.25, -1.2],
  ];
  for (const [ax, ay, az] of anchors) {
    const g = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ax > 0 ? 0.18 : -0.18, 1.38, -0.2),
      new THREE.Vector3(ax, ay, az),
    ]);
    chute.add(new THREE.Line(g, lineMat));
  }
  chute.visible = false;
  rig.add(chute);

  // Update pose each frame
  function update(elapsed, state) {
    // Blinking beacon LED
    beacon.visible = Math.sin(elapsed * 5.0) > -0.2;

    if (state.isGasMode) {
      shadow.visible = false;
      oceanRing.visible = false;

      // Show parachute at upper layers (< 32% depth), shred/detach deeper in!
      const showChute = state.depthNorm < 0.3;
      chute.visible = showChute;

      if (showChute) {
        chute.rotation.z = Math.sin(elapsed * 2.2) * 0.08;
        chute.rotation.x = Math.cos(elapsed * 1.7) * 0.06;
        rig.rotation.x = 0.16 + Math.sin(elapsed * 2.0) * 0.08;
        rig.rotation.z = Math.sin(elapsed * 2.4) * 0.1;
        rig.position.y = Math.sin(elapsed * 2.8) * 0.09;
      } else {
        // Free-falling / tumbling through roaring storm clouds!
        const tumble = state.isDropping ? 1.0 : 0.45;
        rig.rotation.x = 0.9 + Math.sin(elapsed * 2.8 * tumble) * 0.35;
        rig.rotation.z = Math.cos(elapsed * 2.1 * tumble) * 0.28;
        rig.position.y = Math.sin(elapsed * 4.0) * 0.12;
      }

      // Arms & legs flailing softly in wind
      const windFlail = 0.55 + Math.min(1.0, state.depthNorm * 1.6);
      armL.rotation.x = -0.8 + Math.sin(elapsed * 9.5) * 0.28 * windFlail;
      armR.rotation.x = -0.7 + Math.cos(elapsed * 8.8) * 0.28 * windFlail;
      armL.rotation.z = -0.45 + Math.sin(elapsed * 6.2) * 0.14;
      armR.rotation.z = 0.45 - Math.cos(elapsed * 6.2) * 0.14;
      legL.rotation.x = Math.sin(elapsed * 8.5) * 0.24 * windFlail;
      legR.rotation.x = -Math.sin(elapsed * 8.5) * 0.24 * windFlail;

      // Thrusters ignite to try stabilizing deeper in!
      const showJets = state.isDropping || state.depthNorm > 0.25;
      thrusterL.visible = showJets;
      thrusterR.visible = showJets;
      if (showJets) {
        const flicker = 0.75 + Math.random() * 0.6;
        thrusterL.scale.set(1, flicker, 1);
        thrusterR.scale.set(1, flicker * 0.95, 1);
        const jetCol = state.depthNorm > 0.55 ? '#ff9944' : '#6ce2ff';
        thrusterL.material.color.set(jetCol);
        thrusterR.material.color.set(jetCol);
      }
      return;
    }

    // Solid surface (or Kepler-22b floating ocean raft!)
    chute.visible = false;
    oceanRing.visible = Boolean(state.isOcean);
    shadow.visible = !state.isOcean;

    // Position astronaut height + keep contact shadow anchored on the ground!
    rig.position.y = state.jumpY;
    rig.rotation.x = state.isJumping ? 0.12 : state.isWalking ? 0.08 : 0;
    rig.rotation.z = 0;

    if (shadow.visible) {
      const h = Math.max(0, state.jumpY);
      const sScale = Math.max(0.28, 1.0 - h * 0.16);
      shadow.scale.setScalar(sScale);
      shadow.material.opacity = Math.max(0.18, 0.85 - h * 0.15);
    }

    if (state.isJumping) {
      // Mid-air tuck & balance arms
      armL.rotation.x = -1.2;
      armR.rotation.x = -1.0;
      armL.rotation.z = -0.35;
      armR.rotation.z = 0.35;
      legL.rotation.x = -0.32;
      legR.rotation.x = 0.22;
      thrusterL.visible = true;
      thrusterR.visible = true;
      const flicker = 0.6 + Math.random() * 0.55;
      thrusterL.scale.set(0.8, flicker, 0.8);
      thrusterR.scale.set(0.8, flicker, 0.8);
    } else if (state.isWalking) {
      // Crisp walk cycle (slowed gently on low-gravity worlds for moon-hop feel!)
      const freq = Math.max(4.5, Math.min(9.5, 5.5 + state.gravG * 2.5));
      const swing = Math.sin(elapsed * freq);
      armL.rotation.x = swing * 0.55;
      armR.rotation.x = -swing * 0.55;
      armL.rotation.z = -0.08;
      armR.rotation.z = 0.08;
      legL.rotation.x = -swing * 0.62;
      legR.rotation.x = swing * 0.62;
      rig.position.y += Math.abs(Math.cos(elapsed * freq)) * 0.06;
      thrusterL.visible = false;
      thrusterR.visible = false;
    } else {
      // Gentle idle breathing
      const breath = Math.sin(elapsed * 2.0);
      armL.rotation.x = breath * 0.04;
      armR.rotation.x = -breath * 0.04;
      armL.rotation.z = -0.08 - breath * 0.02;
      armR.rotation.z = 0.08 + breath * 0.02;
      legL.rotation.x = 0;
      legR.rotation.x = 0;
      headGroup.rotation.y = Math.sin(elapsed * 0.7) * 0.14;
      thrusterL.visible = false;
      thrusterR.visible = false;
    }
  }

  return { root, rig, update };
}
