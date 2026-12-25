import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { BODIES, MOONS, ALL_BODIES } from '../data/planets.js';
import { getPlanetTextures, getRingTexture, getGlowTexture } from './textures.js';
import { createSunMaterial, createAtmosphereMaterial, createRingMaterial } from './shaders.js';
import { mulberry32 } from '../utils/noise.js';

function createRadialRingGeometry(innerRadius, outerRadius, segments = 128) {
  const geo = new THREE.RingGeometry(innerRadius, outerRadius, segments, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const v3 = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v3.fromBufferAttribute(pos, i);
    const r = v3.length();
    const u = (r - innerRadius) / (outerRadius - innerRadius);
    uv.setXY(i, u, 0.5);
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}

// Creates a sliced cutaway sphere showing realistic concentric interior layers
function createCutawayGroup(body, radius) {
  const group = new THREE.Group();
  const layers = body.interior || [];
  if (!layers.length) return group;

  // Render concentric spherical shells with a 90° wedge cut open (phiStart=0, phiLength=1.5*PI)
  const phiLength = Math.PI * 1.5;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    const r = Math.max(0.06, l.r * radius * 0.995);
    const geo = new THREE.SphereGeometry(r, 40, 28, 0, phiLength, 0, Math.PI);
    const mat = new THREE.MeshStandardMaterial({
      color: l.color,
      roughness: i === 0 ? 0.3 : 0.72,
      metalness: i === 0 ? 0.25 : 0.05,
      emissive: l.color,
      emissiveIntensity: i === 0 ? 0.45 : i === 1 ? 0.14 : 0.02,
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    group.add(m);
  }

  // Two flat semicircular cross-section planes so the cutaway reads cleanly as a solid slice
  const buildSliceDisc = (angleY) => {
    const discGroup = new THREE.Group();
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      const r = Math.max(0.06, l.r * radius * 0.998);
      const geo = new THREE.CircleGeometry(r, 40, -Math.PI / 2, Math.PI);
      const mat = new THREE.MeshBasicMaterial({
        color: l.color,
        side: THREE.DoubleSide,
      });
      const disc = new THREE.Mesh(geo, mat);
      disc.position.z = (layers.length - i) * 0.002;
      discGroup.add(disc);
    }
    discGroup.rotation.y = angleY;
    return discGroup;
  };

  group.add(buildSliceDisc(0));
  group.add(buildSliceDisc(Math.PI * 0.5));
  group.rotation.y = 0.6;
  return group;
}

export class SolarEngine {
  constructor(canvas, labelsLayer, callbacks) {
    this.canvas = canvas;
    this.labelsLayer = labelsLayer;
    this.cb = callbacks;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.08, 12000);
    this.camera.position.set(0, 82, 168);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 2600;
    this.controls.rotateSpeed = 0.62;
    this.controls.zoomSpeed = 0.95;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };

    this.simDays = 0; // simulation days since epoch
    this.isPlaying = true;
    this.speedDaysPerSec = 10;
    this.scaleMode = 'explore'; // 'explore' | 'true'
    this.showOrbits = true;
    this.showLabels = true;
    this.selectedId = null;
    this.cutawayActive = false;
    this.paused = false; // true when surface mode is open
    this.keplerModel = 'ocean';

    this.bodyEntries = new Map();
    this.orbitLines = [];
    this.pickMeshes = [];
    this.labelEls = new Map();

    this.camTransition = null;
    this.prevTargetWorldPos = new THREE.Vector3();
    this.hasPrevTarget = false;

    this._buildLighting();
    this._buildStarfield();
    this._buildBodies();
    this._buildAsteroidBelt();
    this._bindEvents();

    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this._raf = requestAnimationFrame(() => this._animate());
  }

  _buildLighting() {
    // Primary sunlight radiating from origin
    this.sunLight = new THREE.PointLight('#fff6e8', 3.4, 0, 0);
    this.sunLight.position.set(0, 0, 0);
    this.scene.add(this.sunLight);

    // Very gentle ambient starlight fill so night sides are still subtly visible
    const hemi = new THREE.HemisphereLight('#334b7a', '#0c1220', 0.28);
    this.scene.add(hemi);
  }

  _buildStarfield() {
    const rng = mulberry32(2026);
    const count = 6500;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      // Mix isotropic sphere + subtle tilted Milky Way galactic band
      const inBand = rng() < 0.36;
      const theta = rng() * Math.PI * 2;
      let phi;
      if (inBand) {
        phi = Math.PI / 2 + (rng() + rng() - 1) * 0.22;
      } else {
        phi = Math.acos(2 * rng() - 1);
      }
      const r = 2800 + rng() * 2400;
      let x = r * Math.sin(phi) * Math.cos(theta);
      let y = r * Math.cos(phi);
      let z = r * Math.sin(phi) * Math.sin(theta);

      if (inBand) {
        // Tilt Milky Way ~32 degrees
        const tilt = 0.56;
        const ny = y * Math.cos(tilt) - z * Math.sin(tilt);
        const nz = y * Math.sin(tilt) + z * Math.cos(tilt);
        y = ny;
        z = nz;
      }

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;

      // Realistic star spectral colors (blue-white, white, warm yellow, pale orange)
      const spec = rng();
      const bright = inBand ? 0.45 + rng() * 0.55 : 0.35 + rng() * 0.65;
      let cr = 1, cg = 1, cb = 1;
      if (spec < 0.22) { cr = 0.72; cg = 0.85; cb = 1.0; }
      else if (spec > 0.82) { cr = 1.0; cg = 0.82; cb = 0.64; }
      else if (spec > 0.62) { cr = 1.0; cg = 0.96; cb = 0.84; }

      colors[i * 3] = cr * bright;
      colors[i * 3 + 1] = cg * bright;
      colors[i * 3 + 2] = cb * bright;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 2.3,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      sizeAttenuation: false,
      depthWrite: false,
    });
    this.scene.add(new THREE.Points(geo, mat));
  }

  _buildAsteroidBelt() {
    const count = 2200;
    const geo = new THREE.IcosahedronGeometry(0.11, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: '#8f857b',
      roughness: 0.95,
      metalness: 0.08,
    });
    this.asteroidBelt = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    const rng = mulberry32(9911);
    this.asteroidData = [];

    for (let i = 0; i < count; i++) {
      const t = rng();
      const angle = rng() * Math.PI * 2;
      const y = (rng() - 0.5) * 2.2;
      const s = 0.4 + Math.pow(rng(), 2) * 2.1;
      const rotX = rng() * Math.PI;
      const rotY = rng() * Math.PI;
      this.asteroidData.push({ t, angle, y, s, rotX, rotY });

      const r = 43 + t * 8.5;
      dummy.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
      dummy.scale.set(s * (0.7 + rng() * 0.6), s * (0.6 + rng() * 0.6), s * (0.7 + rng() * 0.6));
      dummy.rotation.set(rotX, rotY, 0);
      dummy.updateMatrix();
      this.asteroidBelt.setMatrixAt(i, dummy.matrix);
    }
    this.asteroidBelt.instanceMatrix.needsUpdate = true;
    this.scene.add(this.asteroidBelt);
  }

  _updateAsteroidBeltRadius() {
    if (!this.asteroidBelt) return;
    const dummy = new THREE.Object3D();
    const inner = this.scaleMode === 'true' ? 132 : 43;
    const width = this.scaleMode === 'true' ? 46 : 8.5;
    for (let i = 0; i < this.asteroidData.length; i++) {
      const a = this.asteroidData[i];
      const r = inner + a.t * width;
      dummy.position.set(Math.cos(a.angle) * r, a.y * (this.scaleMode === 'true' ? 2.5 : 1), Math.sin(a.angle) * r);
      dummy.scale.setScalar(a.s);
      dummy.rotation.set(a.rotX, a.rotY, 0);
      dummy.updateMatrix();
      this.asteroidBelt.setMatrixAt(i, dummy.matrix);
    }
    this.asteroidBelt.instanceMatrix.needsUpdate = true;
  }

  _buildBodies() {
    const rng = mulberry32(314159);

    for (const body of BODIES) {
      const pivot = new THREE.Group(); // moves along orbit
      this.scene.add(pivot);

      const tiltGroup = new THREE.Group();
      tiltGroup.rotation.z = THREE.MathUtils.degToRad(body.axialTiltDeg || 0);
      pivot.add(tiltGroup);

      const radius = body.exploreRadius;
      let mesh, cloudMesh = null, atmoMat = null, ringMat = null, cutawayGroup = null;

      if (body.isStar) {
        this.sunMaterial = createSunMaterial();
        mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 48), this.sunMaterial);
        tiltGroup.add(mesh);

        // Multi-layered glowing solar corona sprites
        const coronaOuter = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: getGlowTexture('rgba(255,245,205,0.95)', 'rgba(255,155,40,0.42)', 'rgba(255,60,0,0)'),
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            transparent: true,
          })
        );
        coronaOuter.scale.set(radius * 5.6, radius * 5.6, 1);
        pivot.add(coronaOuter);

        cutawayGroup = createCutawayGroup(body, radius);
        cutawayGroup.visible = false;
        tiltGroup.add(cutawayGroup);
      } else {
        const tex = getPlanetTextures(body.id, body.id === 'kepler22b' ? this.keplerModel : 'default');
        const matParams = {
          map: tex.map,
          roughness: body.id === 'earth' ? 0.85 : 0.88,
          metalness: 0.04,
        };
        if (tex.bumpMap) {
          matParams.bumpMap = tex.bumpMap;
          matParams.bumpScale = tex.bumpScale || 0.04;
        }
        if (tex.roughnessMap) matParams.roughnessMap = tex.roughnessMap;
        if (tex.emissiveMap) {
          matParams.emissiveMap = tex.emissiveMap;
          matParams.emissive = new THREE.Color('#ffcf88');
          matParams.emissiveIntensity = 0.55;
        }
        const mat = new THREE.MeshStandardMaterial(matParams);
        mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 56, 40), mat);
        tiltGroup.add(mesh);

        // Cloud shell for Earth & Kepler-22b
        if (tex.cloudMap) {
          const clMat = new THREE.MeshStandardMaterial({
            map: tex.cloudMap,
            transparent: true,
            opacity: body.id === 'earth' ? 0.78 : 0.65,
            depthWrite: false,
          });
          cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.018, 48, 36), clMat);
          tiltGroup.add(cloudMesh);
        }

        // Atmosphere Fresnel rim glow for worlds with noticeable atmospheres
        const atmoColors = {
          earth: ['#5ab6ff', 0.9, 3.4],
          venus: ['#f0b265', 0.75, 2.8],
          mars: ['#e08963', 0.45, 3.8],
          jupiter: ['#d8ae82', 0.45, 4.0],
          saturn: ['#e6d09c', 0.42, 4.0],
          uranus: ['#7cdce6', 0.62, 3.2],
          neptune: ['#4d88ff', 0.72, 3.2],
          kepler22b: ['#4bd9e6', 0.85, 3.2],
        };
        if (atmoColors[body.id]) {
          const [col, intens, pow] = atmoColors[body.id];
          atmoMat = createAtmosphereMaterial(col, intens, pow);
          const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.06, 48, 36), atmoMat);
          tiltGroup.add(atmoMesh);
        }

        // Rings for Saturn & Uranus with real planet shadow projection!
        if (body.hasRings) {
          const ringTex = getRingTexture(body.faintRings);
          const ringGeo = createRadialRingGeometry(radius * body.ringInner, radius * body.ringOuter, 128);
          ringMat = createRingMaterial(ringTex, new THREE.Vector3(0, 0, 0), radius);
          const ringMesh = new THREE.Mesh(ringGeo, ringMat);
          tiltGroup.add(ringMesh);
        }

        // Subtle locator ring visible especially in True Distance scale mode
        const markerGeo = new THREE.RingGeometry(radius * 1.5, radius * 1.85, 32);
        const markerMat = new THREE.MeshBasicMaterial({
          color: body.color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.0,
          depthWrite: false,
        });
        const trueMarker = new THREE.Mesh(markerGeo, markerMat);
        trueMarker.rotation.x = Math.PI / 2;
        pivot.add(trueMarker);

        // Interior cutaway sphere
        cutawayGroup = createCutawayGroup(body, radius);
        cutawayGroup.visible = false;
        tiltGroup.add(cutawayGroup);

        this.bodyEntries.set(body.id, {
          body,
          pivot,
          tiltGroup,
          mesh,
          cloudMesh,
          atmoMat,
          ringMat,
          cutawayGroup,
          trueMarker,
          basePhase: body.isExoplanet ? 1.1 : rng() * Math.PI * 2,
          radius,
          isMoon: false,
        });
      }

      if (body.isStar) {
        this.bodyEntries.set(body.id, {
          body,
          pivot,
          tiltGroup,
          mesh,
          cutawayGroup,
          basePhase: 0,
          radius,
          isMoon: false,
        });
      }

      // Clickable raycast target (slightly larger hit sphere for easier clicking on small worlds)
      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(radius * 1.25, 1.3), 16, 12),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitMesh.userData.bodyId = body.id;
      pivot.add(hitMesh);
      this.pickMeshes.push(hitMesh);

      // Orbit ellipse path
      if (!body.isStar) {
        const line = this._createOrbitLine(body, body.exploreOrbit);
        this.scene.add(line);
        this.orbitLines.push({ body, line });
      }

      this._createLabel(body, false);
    }

    // Build major moons attached to their parent planet's pivot!
    for (const moon of MOONS) {
      const parentEntry = this.bodyEntries.get(moon.parentId);
      if (!parentEntry) continue;

      const moonPivot = new THREE.Group();
      parentEntry.pivot.add(moonPivot);

      const tex = getPlanetTextures(moon.id);
      const mat = new THREE.MeshStandardMaterial({
        map: tex.map,
        bumpMap: tex.bumpMap || null,
        bumpScale: tex.bumpScale || 0.04,
        roughness: 0.92,
      });
      const radius = moon.exploreRadius;
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 36, 28), mat);
      moonPivot.add(mesh);

      const cutawayGroup = createCutawayGroup(moon, radius);
      cutawayGroup.visible = false;
      moonPivot.add(cutawayGroup);

      // Moon orbit ring around parent
      const pts = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * moon.exploreOrbit, 0, Math.sin(a) * moon.exploreOrbit));
      }
      const mLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: '#7ea2cf', transparent: true, opacity: 0.22 })
      );
      parentEntry.pivot.add(mLine);

      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(radius * 1.6, 0.7), 12, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitMesh.userData.bodyId = moon.id;
      moonPivot.add(hitMesh);
      this.pickMeshes.push(hitMesh);

      this.bodyEntries.set(moon.id, {
        body: moon,
        parentEntry,
        pivot: moonPivot,
        mesh,
        cutawayGroup,
        orbitLine: mLine,
        basePhase: rng() * Math.PI * 2,
        radius,
        isMoon: true,
      });

      this._createLabel(moon, true);
    }
  }

  _createOrbitLine(body, semiMajor) {
    const segs = 180;
    const pts = [];
    const e = this.scaleMode === 'true' ? body.eccentricity : body.eccentricity * 0.35;
    const inc = THREE.MathUtils.degToRad(body.inclinationDeg || 0);
    for (let i = 0; i <= segs; i++) {
      const theta = (i / segs) * Math.PI * 2;
      const r = (semiMajor * (1 - e * e)) / (1 + e * Math.cos(theta));
      const x = r * Math.cos(theta);
      const zFlat = r * Math.sin(theta);
      const y = zFlat * Math.sin(inc);
      const z = zFlat * Math.cos(inc);
      pts.push(new THREE.Vector3(x, y, z));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: body.isExoplanet ? '#a884ff' : '#6f98cc',
      transparent: true,
      opacity: body.isExoplanet ? 0.26 : 0.28,
    });
    return new THREE.Line(geo, mat);
  }

  _createLabel(body, isMoon) {
    const el = document.createElement('button');
    el.className = 'planet-label' + (isMoon ? ' moon-label' : '') + (body.isExoplanet ? ' exo-label' : '');
    el.innerHTML = `<span class="dot" style="background:${body.color}"></span>${body.name}`;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onSelectBody(body.id);
    });
    this.labelsLayer.appendChild(el);
    this.labelEls.set(body.id, el);
  }

  _getOrbitPosition(body, basePhase, outVec) {
    if (body.isStar) {
      outVec.set(0, 0, 0);
      return outVec;
    }
    const a = this.scaleMode === 'true' ? body.trueOrbit : body.exploreOrbit;
    const e = this.scaleMode === 'true' ? body.eccentricity : body.eccentricity * 0.35;
    const period = body.orbitPeriodDays || 365.25;
    const angle = basePhase + (this.simDays / period) * Math.PI * 2;
    const r = (a * (1 - e * e)) / (1 + e * Math.cos(angle));
    const inc = THREE.MathUtils.degToRad(body.inclinationDeg || 0);
    const x = r * Math.cos(angle);
    const zFlat = r * Math.sin(angle);
    outVec.set(x, zFlat * Math.sin(inc), zFlat * Math.cos(inc));
    return outVec;
  }

  setScaleMode(mode) {
    if (this.scaleMode === mode) return;
    this.scaleMode = mode;

    // Rebuild orbit ellipses for the new spacing
    for (const o of this.orbitLines) {
      this.scene.remove(o.line);
      o.line.geometry.dispose();
      const semi = mode === 'true' ? o.body.trueOrbit : o.body.exploreOrbit;
      o.line = this._createOrbitLine(o.body, semi);
      o.line.visible = this.showOrbits;
      this.scene.add(o.line);
    }

    this._updateAsteroidBeltRadius();

    // Update immediately so selected planet camera follows seamlessly
    this._updateOrbits(0);
    if (this.selectedId) {
      this.focusBody(this.selectedId, true);
    } else {
      const dist = mode === 'true' ? 1050 : 185;
      this._startTransition(new THREE.Vector3(0, dist * 0.52, dist), new THREE.Vector3(0, 0, 0));
    }
  }

  setOrbitsVisible(v) {
    this.showOrbits = v;
    for (const o of this.orbitLines) o.line.visible = v;
    for (const entry of this.bodyEntries.values()) {
      if (entry.orbitLine) entry.orbitLine.visible = v;
    }
  }

  setLabelsVisible(v) {
    this.showLabels = v;
    this.labelsLayer.style.display = v ? 'block' : 'none';
  }

  setCutaway(active) {
    this.cutawayActive = active;
    for (const [id, entry] of this.bodyEntries.entries()) {
      if (!entry.cutawayGroup) continue;
      const show = active && id === this.selectedId;
      entry.cutawayGroup.visible = show;
      entry.mesh.visible = !show;
      if (entry.cloudMesh) entry.cloudMesh.visible = !show;
    }
  }

  setKeplerModel(model) {
    this.keplerModel = model;
    const entry = this.bodyEntries.get('kepler22b');
    if (!entry) return;
    const tex = getPlanetTextures('kepler22b', model);
    entry.mesh.material.map = tex.map;
    entry.mesh.material.needsUpdate = true;
    if (entry.cloudMesh && tex.cloudMap) {
      entry.cloudMesh.material.map = tex.cloudMap;
      entry.cloudMesh.material.opacity = model === 'gas' ? 0 : 0.65;
      entry.cloudMesh.material.needsUpdate = true;
    }
  }

  focusBody(id, instant = false) {
    const entry = this.bodyEntries.get(id);
    if (!entry) return;
    this.selectedId = id;
    this.setCutaway(this.cutawayActive);

    const worldPos = new THREE.Vector3();
    entry.pivot.getWorldPosition(worldPos);
    const r = entry.radius;
    const mult = entry.body.hasRings ? 4.3 : entry.body.isStar ? 3.8 : entry.isMoon ? 4.5 : 3.6;
    const offset = new THREE.Vector3(r * mult * 0.72, r * mult * 0.36, r * mult * 0.9);
    const camPos = worldPos.clone().add(offset);

    this.controls.minDistance = r * 1.45;
    this.prevTargetWorldPos.copy(worldPos);
    this.hasPrevTarget = true;

    if (instant) {
      this.camera.position.copy(camPos);
      this.controls.target.copy(worldPos);
      this.camTransition = null;
    } else {
      this._startTransition(camPos, worldPos);
    }
  }

  goOverview() {
    this.selectedId = null;
    this.hasPrevTarget = false;
    this.setCutaway(false);
    this.controls.minDistance = 2.0;
    const dist = this.scaleMode === 'true' ? 980 : 170;
    this._startTransition(new THREE.Vector3(0, dist * 0.48, dist), new THREE.Vector3(0, 0, 0));
  }

  _startTransition(toPos, toTarget) {
    this.camTransition = {
      fromPos: this.camera.position.clone(),
      toPos: toPos.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: toTarget.clone(),
      t: 0,
      duration: 1.15,
    };
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (this.paused) return;
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (dx * dx + dy * dy > 36) return; // dragged, not clicked

      this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.pickMeshes, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.bodyId;
        if (id) this.cb.onSelectBody(id);
      }
    });
  }

  _updateOrbits(dt) {
    if (this.isPlaying) {
      this.simDays += this.speedDaysPerSec * dt;
    }

    const tmp = new THREE.Vector3();
    for (const entry of this.bodyEntries.values()) {
      const b = entry.body;
      if (!entry.isMoon) {
        this._getOrbitPosition(b, entry.basePhase, tmp);
        entry.pivot.position.copy(tmp);

        // Update atmosphere sunlight direction & ring planet shadow uniform!
        if (entry.atmoMat) {
          entry.atmoMat.uniforms.uSunDir.value.copy(tmp).negate().normalize();
        }
        if (entry.ringMat) {
          entry.ringMat.uniforms.uPlanetPos.value.copy(tmp);
        }

        // Subtle locator ring in True Distance scale when far away
        if (entry.trueMarker) {
          const camDist = this.camera.position.distanceTo(tmp);
          const showMarker = this.scaleMode === 'true' && camDist > entry.radius * 28;
          entry.trueMarker.material.opacity = showMarker ? 0.65 : 0.0;
          if (showMarker) {
            const s = Math.min(8, camDist * 0.008);
            entry.trueMarker.scale.setScalar(s);
          }
        }
      } else {
        const angle = entry.basePhase + (this.simDays / (b.orbitPeriodDays || 10)) * Math.PI * 2;
        entry.pivot.position.set(Math.cos(angle) * b.exploreOrbit, 0, Math.sin(angle) * b.exploreOrbit);
      }

      // Spin around own axis (respecting Venus/Uranus retrograde spin!)
      const rotHours = b.rotationHours || 24;
      const spinDir = rotHours < 0 ? -1 : 1;
      const absH = Math.abs(rotHours);
      const visualSpin = Math.min(0.65, 16 / Math.max(absH, 6)) * dt * (this.isPlaying ? 1 : 0.15);
      entry.mesh.rotation.y += visualSpin * spinDir;
      if (entry.cloudMesh) {
        entry.cloudMesh.rotation.y += visualSpin * spinDir * 1.18;
      }
    }

    if (this.asteroidBelt && this.isPlaying) {
      this.asteroidBelt.rotation.y += dt * 0.008 * Math.min(4, this.speedDaysPerSec / 10);
    }
  }

  _updateLabels() {
    if (!this.showLabels || this.paused) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const worldPos = new THREE.Vector3();
    const projected = new THREE.Vector3();

    for (const [id, entry] of this.bodyEntries.entries()) {
      const el = this.labelEls.get(id);
      if (!el) continue;

      entry.pivot.getWorldPosition(worldPos);
      const dist = this.camera.position.distanceTo(worldPos);

      // Show moon labels only when zoomed near their parent planet
      if (entry.isMoon && dist > 48 && this.selectedId !== entry.body.parentId && this.selectedId !== id) {
        el.style.display = 'none';
        continue;
      }

      // Offset slightly above globe
      worldPos.y += entry.radius * 1.15;
      projected.copy(worldPos).project(this.camera);

      if (projected.z > 1 || projected.z < -1) {
        el.style.display = 'none';
        continue;
      }

      const x = (projected.x * 0.5 + 0.5) * w;
      const y = (-projected.y * 0.5 + 0.5) * h;

      if (x < -40 || x > w + 40 || y < -20 || y > h + 20) {
        el.style.display = 'none';
        continue;
      }

      el.style.display = 'block';
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    }
  }

  _animate() {
    this._raf = requestAnimationFrame(() => this._animate());
    if (this.paused) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    if (this.sunMaterial) {
      this.sunMaterial.uniforms.uTime.value = this.elapsed;
    }

    this._updateOrbits(dt);

    // Follow moving planet smoothly so it never drifts away from camera!
    if (this.selectedId && !this.camTransition) {
      const entry = this.bodyEntries.get(this.selectedId);
      if (entry) {
        const curWorld = new THREE.Vector3();
        entry.pivot.getWorldPosition(curWorld);
        if (this.hasPrevTarget) {
          const delta = curWorld.clone().sub(this.prevTargetWorldPos);
          this.camera.position.add(delta);
          this.controls.target.add(delta);
        }
        this.prevTargetWorldPos.copy(curWorld);
        this.hasPrevTarget = true;
      }
    }

    if (this.camTransition) {
      const tr = this.camTransition;
      tr.t = Math.min(1, tr.t + dt / tr.duration);
      const ease = 1 - Math.pow(1 - tr.t, 3);

      // Track moving planet destination dynamically during flight
      if (this.selectedId) {
        const entry = this.bodyEntries.get(this.selectedId);
        if (entry) {
          const curWorld = new THREE.Vector3();
          entry.pivot.getWorldPosition(curWorld);
          const diff = curWorld.clone().sub(tr.toTarget);
          tr.toTarget.add(diff);
          tr.toPos.add(diff);
        }
      }

      this.camera.position.lerpVectors(tr.fromPos, tr.toPos, ease);
      this.controls.target.lerpVectors(tr.fromTarget, tr.toTarget, ease);
      if (tr.t >= 1) {
        this.camTransition = null;
        if (this.selectedId) {
          const entry = this.bodyEntries.get(this.selectedId);
          if (entry) entry.pivot.getWorldPosition(this.prevTargetWorldPos);
          this.hasPrevTarget = true;
        }
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._updateLabels();

    // Update date display at low cost
    if (this.cb.onTick) this.cb.onTick(this.simDays);
  }
}
