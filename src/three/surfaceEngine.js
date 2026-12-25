import * as THREE from 'three';
import { getPlanetTextures, getRingTexture, getGlowTexture } from './textures.js';
import { createAstronaut } from './astronaut.js';
import { fbm3D, clamp, mixColor, hexToRgb, mulberry32 } from '../utils/noise.js';
import { soundEngine } from '../utils/audio.js';

function createSkyDome(topHex, horizonHex) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTopColor: { value: new THREE.Color(topHex) },
      uHorizonColor: { value: new THREE.Color(horizonHex) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      varying vec3 vLocalPos;
      void main() {
        float h = clamp(vLocalPos.y, 0.0, 1.0);
        float curve = pow(h, 0.55);
        vec3 col = mix(uHorizonColor, uTopColor, curve);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(420, 32, 24), mat);
}

function rgbArrayToColor(arr) {
  return new THREE.Color(arr[0] / 255, arr[1] / 255, arr[2] / 255);
}

function formatPressure(bar) {
  if (bar === 0 || bar < 1e-7) return '< 10⁻⁹ bar';
  if (bar < 0.001) return `${(bar * 1000).toFixed(3)} mbar`;
  if (bar < 100) return `${bar.toFixed(bar < 1 ? 3 : 1)} bar`;
  if (bar < 1e6) return `${Math.round(bar).toLocaleString()} bar`;
  return `${(bar / 1e6).toFixed(2)} Mbar`;
}

export class SurfaceEngine {
  constructor(canvas, fxOverlay, callbacks) {
    this.canvas = canvas;
    this.fxOverlay = fxOverlay;
    this.cb = callbacks;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 1000);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.active = false;
    this.body = null;
    this.keplerModel = 'ocean';
    this.isGasMode = false;
    this.timeOfDay = 'day'; // 'day' | 'sunset' | 'night'

    // Camera mode & orbit look state
    this.cameraMode = 'third'; // 'third' (astronaut visible!) | 'first' (helmet POV)
    this.orbitYaw = 0.25;
    this.orbitPitch = 0.24;
    this.orbitDist = 6.2;
    this.yaw = 0;
    this.pitch = 0.08;
    this.dragging = false;
    this.lastPtr = { x: 0, y: 0 };
    this.keys = new Set();

    // Solid surface player physics
    this.eyeHeight = 1.65;
    this.playerPos = new THREE.Vector3(0, 0, 0);
    this.astronautHeading = Math.PI; // faces forward away from camera initially
    this.isWalking = false;
    this.jumpVelY = 0;
    this.jumpY = 0;
    this.isJumping = false;
    this.jumpPeak = 0;
    this.jumpStartTime = 0;
    this.astronaut = null;

    // Gas giant descent state
    this.depthNorm = 0; // 0 (cloud tops) -> 1 (deep core)
    this.isDropping = false;
    this.fallSpeedMs = 0;
    this.lastMilestoneIdx = -1;
    this.lightningTimer = 0;
    this.lightningFlash = 0;

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    this.clock = new THREE.Clock();
    this.elapsed = 0;

    this._bindEvents();
    this._raf = requestAnimationFrame(() => this._animate());
  }

  enter(body, keplerModel = 'ocean') {
    this.body = body;
    this.keplerModel = keplerModel;
    this.active = true;
    this.timeOfDay = 'day';
    this.yaw = 0;
    this.pitch = body.surface.isGasGiant ? -0.15 : 0.1;
    this.orbitYaw = 0.22;
    this.orbitPitch = body.surface.isGasGiant ? 0.12 : 0.24;
    this.orbitDist = body.surface.isGasGiant ? 8.8 : 6.2;
    this.playerPos.set(0, 0, 0);
    this.astronautHeading = Math.PI;
    this.isWalking = false;
    this.jumpY = 0;
    this.jumpVelY = 0;
    this.isJumping = false;
    this.depthNorm = 0;
    this.isDropping = false;
    this.fallSpeedMs = 0;
    this.lastMilestoneIdx = -1;
    this.lightningFlash = 0;
    this.fxOverlay.style.background = 'transparent';
    this.fxOverlay.style.boxShadow = 'none';

    // Determine whether this session uses Gas Giant Free-Fall Descent or Solid Surface
    this.isGasMode = Boolean(body.surface.isGasGiant || (body.id === 'kepler22b' && keplerModel === 'gas'));

    this._clearWorld();
    if (this.isGasMode) {
      this._buildGasDescentWorld();
    } else {
      this._buildSolidWorld();
    }

    // Spawn articulated 3D Astronaut explorer!
    this.astronaut = createAstronaut();
    this.astronaut.root.visible = this.cameraMode === 'third';
    this.worldGroup.add(this.astronaut.root);

    this.canvas.classList.remove('hidden');
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this._emitTelemetry();
  }

  setCameraMode(mode) {
    this.cameraMode = mode;
    if (this.astronaut) {
      this.astronaut.root.visible = mode === 'third';
    }
  }

  exit() {
    this.active = false;
    this.isDropping = false;
    this.canvas.classList.add('hidden');
    this.fxOverlay.style.background = 'transparent';
    this.fxOverlay.style.boxShadow = 'none';
    soundEngine.updateAmbience(0, 0, false);
  }

  setTimeOfDay(tod) {
    this.timeOfDay = tod;
    if (!this.isGasMode) {
      this._applySkyAndLight();
    }
  }

  setDepthNorm(val) {
    this.depthNorm = clamp(val, 0, 1);
    this.isDropping = false;
    this._emitTelemetry();
  }

  startDrop() {
    if (!this.isGasMode) return;
    if (this.depthNorm > 0.98) this.depthNorm = 0;
    this.isDropping = !this.isDropping;
    soundEngine.playClick();
  }

  resetDrop() {
    if (!this.isGasMode) return;
    this.depthNorm = 0;
    this.isDropping = false;
    this.fallSpeedMs = 0;
    this.lastMilestoneIdx = -1;
    this.lightningFlash = 0;
    this.fxOverlay.style.boxShadow = 'none';
    this._emitTelemetry();
  }

  getActiveGravity() {
    if (this.body.id === 'kepler22b' && this.body.keplerModels?.[this.keplerModel]) {
      return this.body.keplerModels[this.keplerModel].gravMs2;
    }
    return this.body.gravityMs2 || 9.81;
  }

  triggerJump() {
    if (this.isGasMode || this.isJumping) return;
    const g = Math.max(0.05, this.getActiveGravity());
    // Realistic average standing human jump vertical launch speed ~3.2 m/s
    // (on Earth: 3.2^2 / (2*9.81) = 0.52 m!)
    const v0 = 3.2;
    this.jumpVelY = v0;
    this.isJumping = true;
    this.jumpPeak = (v0 * v0) / (2 * g);
    this.jumpStartTime = this.elapsed;
    const hangTime = (2 * v0) / g;
    soundEngine.playJump();
    if (this.cb.onJumpResult) {
      this.cb.onJumpResult(this.jumpPeak, hangTime, g);
    }
  }

  _clearWorld() {
    while (this.worldGroup.children.length > 0) {
      const obj = this.worldGroup.children[0];
      obj.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material && child.material.dispose && !child.material.map) {
          child.material.dispose();
        }
      });
      this.worldGroup.remove(obj);
    }
    this.skyDome = null;
    this.sunSprite = null;
    this.dirLight = null;
    this.hemiLight = null;
    this.starsMesh = null;
    this.dustMesh = null;
    this.waterMesh = null;
    this.terrainMesh = null;
    this.astronaut = null;
    this.cloudRings = [];
    this.streakParticles = null;
    this.overheadRings = null;
    this.gasLayers = null;
  }

  _buildStars(count = 2000) {
    const rng = mulberry32(777);
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = rng() * Math.PI * 2;
      const phi = rng() * Math.PI * 0.52;
      const r = 360;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: '#ffffff', size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0.9 });
    this.starsMesh = new THREE.Points(geo, mat);
    this.worldGroup.add(this.starsMesh);
  }

  _buildSolidWorld() {
    const s = this.body.surface;
    const isKeplerRocky = this.body.id === 'kepler22b' && this.keplerModel === 'rocky';
    const isOcean = Boolean(s.isOceanWorld && this.keplerModel === 'ocean');

    this.skyDome = createSkyDome(s.skyDayTop, s.skyDayHorizon);
    this.worldGroup.add(this.skyDome);

    this.scene.fog = new THREE.FogExp2(s.fogColor, s.fogDensity || 0.005);

    this._buildStars(2400);

    // Sun scaled to REAL angular diameter as seen from this planet!
    const sunTex = getGlowTexture('#ffffff', '#ffe5a3', 'rgba(255,160,40,0)');
    this.sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sunTex,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const scale = Math.max(4.5, (this.body.sunAngularScale || 1) * 28);
    this.sunSprite.scale.set(scale, scale, 1);
    this.worldGroup.add(this.sunSprite);

    // Iconic overhead worlds! (Earth from Moon, Jupiter from Io/Europa/Ganymede!)
    if (s.hasOverheadEarth) {
      const eTex = getPlanetTextures('earth');
      const earth = new THREE.Mesh(
        new THREE.SphereGeometry(28, 36, 28),
        new THREE.MeshStandardMaterial({ map: eTex.map, roughness: 0.7 })
      );
      earth.position.set(-75, 118, -195);
      this.worldGroup.add(earth);
    }

    if (s.hasOverheadJupiter) {
      const jTex = getPlanetTextures('jupiter');
      const jup = new THREE.Mesh(
        new THREE.SphereGeometry(72, 42, 32),
        new THREE.MeshStandardMaterial({ map: jTex.map, roughness: 0.85 })
      );
      jup.position.set(55, 120, -210);
      jup.rotation.z = 0.08;
      this.worldGroup.add(jup);
    }

    // Lighting
    this.dirLight = new THREE.DirectionalLight('#fff2dd', 2.4);
    this.hemiLight = new THREE.HemisphereLight('#a8c9f0', s.groundAccent || '#332211', 0.65);
    this.worldGroup.add(this.dirLight);
    this.worldGroup.add(this.hemiLight);

    // Procedural terrain mesh (skipped if pure global ocean Kepler-22b!)
    if (!isOcean) {
      const size = 280;
      const segs = 128;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs);
      geo.rotateX(-Math.PI / 2);

      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const baseRgb = hexToRgb(isKeplerRocky ? '#5e6b54' : s.groundBase);
      const accRgb = hexToRgb(isKeplerRocky ? '#3d3834' : s.groundAccent);
      const rng = mulberry32(this.body.id.length * 131 + 17);

      // Optional craters on airless worlds & Mars
      const craters = [];
      if (s.hasCraters) {
        for (let i = 0; i < 22; i++) {
          const ang = rng() * Math.PI * 2;
          const dist = 16 + rng() * 90;
          craters.push({ x: Math.cos(ang) * dist, z: Math.sin(ang) * dist, r: 6 + rng() * 16 });
        }
      }
      this.terrainCraters = craters;

      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const dist = Math.sqrt(x * x + z * z);

        // Keep center flat right where the user spawns
        const flatMask = clamp((dist - 4) / 14, 0, 1);
        const n = fbm3D(x * 0.025, 0, z * 0.025, 5, 42);
        const ridge = Math.pow(clamp((dist - 38) / 85, 0, 1), 1.6) * 26;
        let y = ((n - 0.45) * 9.5 + ridge * (0.4 + n * 0.9)) * flatMask;

        for (const c of craters) {
          const cd = Math.sqrt((x - c.x) ** 2 + (z - c.z) ** 2) / c.r;
          if (cd < 0.85) y -= (1 - (cd / 0.85) ** 2) * 1.8 * flatMask;
          else if (cd < 1.35) y += Math.sin(((cd - 0.85) / 0.5) * Math.PI) * 0.9 * flatMask;
        }

        pos.setY(i, y);

        const colT = clamp(n * 0.8 + (y / 25) * 0.4, 0, 1);
        const c = mixColor(accRgb, baseRgb, colT);
        colors[i * 3] = c[0] / 255;
        colors[i * 3 + 1] = c[1] / 255;
        colors[i * 3 + 2] = c[2] / 255;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const terrainMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.03,
      });
      this.terrainMesh = new THREE.Mesh(geo, terrainMat);
      this.worldGroup.add(this.terrainMesh);

      // Scattered boulders / rocks
      if (s.hasRocks) {
        const rockGeo = new THREE.DodecahedronGeometry(0.65, 0);
        const rockMat = new THREE.MeshStandardMaterial({ color: isKeplerRocky ? '#4c4641' : s.groundAccent, roughness: 0.95 });
        const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 85);
        const dummy = new THREE.Object3D();
        for (let i = 0; i < 85; i++) {
          const ang = rng() * Math.PI * 2;
          const d = 8 + rng() * 68;
          const rx = Math.cos(ang) * d;
          const rz = Math.sin(ang) * d;
          const sc = 0.35 + Math.pow(rng(), 1.9) * 2.4;
          dummy.position.set(rx, sc * 0.25 - 0.1, rz);
          dummy.scale.set(sc * (0.8 + rng() * 0.6), sc * (0.45 + rng() * 0.5), sc * (0.8 + rng() * 0.5));
          dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, 0);
          dummy.updateMatrix();
          rocks.setMatrixAt(i, dummy.matrix);
        }
        rocks.instanceMatrix.needsUpdate = true;
        this.worldGroup.add(rocks);
      }
    }

    // Water / Global Ocean plane (Earth + Kepler-22b Ocean World!)
    if (s.waterLevel !== undefined || isOcean) {
      const waterGeo = new THREE.PlaneGeometry(520, 520, 64, 64);
      waterGeo.rotateX(-Math.PI / 2);
      const waterMat = new THREE.MeshStandardMaterial({
        color: s.waterColor || '#177da8',
        roughness: 0.18,
        metalness: 0.22,
        transparent: true,
        opacity: isOcean ? 0.94 : 0.86,
      });
      this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
      this.waterMesh.position.y = isOcean ? 0.25 : s.waterLevel;
      this.worldGroup.add(this.waterMesh);
    }

    // Floating dust / haze motes
    if (s.hasDust || s.hasHaze || s.hasClouds) {
      const count = 420;
      const pts = new Float32Array(count * 3);
      const rng = mulberry32(313);
      for (let i = 0; i < count; i++) {
        pts[i * 3] = (rng() - 0.5) * 90;
        pts[i * 3 + 1] = rng() * 26;
        pts[i * 3 + 2] = (rng() - 0.5) * 90;
      }
      const dGeo = new THREE.BufferGeometry();
      dGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const dMat = new THREE.PointsMaterial({
        color: s.hasDust ? '#e0a070' : '#f2dfba',
        size: s.hasDust ? 0.35 : 0.55,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      this.dustMesh = new THREE.Points(dGeo, dMat);
      this.worldGroup.add(this.dustMesh);
    }

    this._applySkyAndLight();
  }

  _applySkyAndLight() {
    const s = this.body.surface;
    if (!this.skyDome || !this.dirLight || !this.sunSprite) return;

    let top = s.skyDayTop;
    let horizon = s.skyDayHorizon;
    let sunElev = 0.52;
    let lightInt = 2.4;
    let starOp = s.starsVisibleInDay ? 0.95 : 0.0;

    if (this.timeOfDay === 'sunset') {
      top = s.skySunsetTop || s.skyDayTop;
      horizon = s.skySunsetHorizon || s.skyDayHorizon;
      sunElev = 0.095;
      lightInt = 1.45;
      starOp = s.starsVisibleInDay ? 0.95 : 0.32;
    } else if (this.timeOfDay === 'night') {
      top = s.skyNightTop || '#02040a';
      horizon = s.skyNightHorizon || '#0a101d';
      sunElev = -0.35;
      lightInt = 0.25;
      starOp = 0.98;
    }

    this.skyDome.material.uniforms.uTopColor.value.set(top);
    this.skyDome.material.uniforms.uHorizonColor.value.set(horizon);
    this.scene.fog.color.set(horizon);
    if (this.starsMesh) this.starsMesh.material.opacity = starOp;

    const az = -0.35;
    const r = 290;
    const sx = Math.sin(az) * Math.cos(sunElev) * r;
    const sy = Math.sin(sunElev) * r;
    const sz = -Math.cos(az) * Math.cos(sunElev) * r;

    this.sunSprite.position.set(sx, sy, sz);
    this.sunSprite.visible = sunElev > -0.15;
    this.dirLight.position.set(sx, Math.max(20, sy), sz);
    this.dirLight.intensity = lightInt;
    this.hemiLight.intensity = this.timeOfDay === 'night' ? 0.2 : this.timeOfDay === 'sunset' ? 0.45 : 0.68;

    this._emitTelemetry();
  }

  _buildGasDescentWorld() {
    const s = this.body.surface;
    const layers = this.body.id === 'kepler22b' ? s.gasLayers : s.layers;
    this.gasLayers = layers;
    const first = layers[0];

    this.skyDome = createSkyDome(first.sky, first.fog);
    this.worldGroup.add(this.skyDome);
    this.scene.fog = new THREE.FogExp2(first.fog, 0.015);

    this.hemiLight = new THREE.HemisphereLight('#ffffff', '#332211', 0.9);
    this.worldGroup.add(this.hemiLight);

    // Towering Saturn rings visible straight overhead from the upper cloud tops!
    if (s.hasOverheadRings) {
      const rTex = getRingTexture(false);
      const rGeo = new THREE.RingGeometry(42, 165, 96);
      const pos = rGeo.attributes.position;
      const uv = rGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const dist = Math.sqrt(vx * vx + vy * vy);
        uv.setXY(i, (dist - 42) / 123, 0.5);
      }
      const rMat = new THREE.MeshBasicMaterial({ map: rTex, side: THREE.DoubleSide, transparent: true, opacity: 0.72 });
      this.overheadRings = new THREE.Mesh(rGeo, rMat);
      this.overheadRings.position.set(0, 75, -90);
      this.overheadRings.rotation.x = 1.05;
      this.overheadRings.rotation.z = 0.22;
      this.worldGroup.add(this.overheadRings);
    }

    // Small overhead Sun visible through upper haze
    const sunTex = getGlowTexture('#ffffff', '#ffe5a3', 'rgba(255,160,40,0)');
    this.sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: sunTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 })
    );
    const sc = Math.max(5, (this.body.sunAngularScale || 0.2) * 32);
    this.sunSprite.scale.set(sc, sc, 1);
    this.sunSprite.position.set(18, 125, -140);
    this.worldGroup.add(this.sunSprite);

    // Volumetric layered cloud decks rushing upward as you descend!
    this.cloudRings = [];
    const rng = mulberry32(4242);
    const ringCount = 18;
    const cloudTex = getGlowTexture('rgba(255,255,255,0.55)', 'rgba(235,215,190,0.22)', 'rgba(255,255,255,0)');

    for (let i = 0; i < ringCount; i++) {
      const layerGroup = new THREE.Group();
      const y = -65 + (i / ringCount) * 130;
      layerGroup.position.y = y;

      const puffCount = 14;
      for (let p = 0; p < puffCount; p++) {
        const ang = (p / puffCount) * Math.PI * 2 + rng() * 0.4;
        const rad = 14 + rng() * 34;
        const spr = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: cloudTex,
            color: new THREE.Color(first.fog),
            transparent: true,
            opacity: 0.35 + rng() * 0.25,
            depthWrite: false,
          })
        );
        const size = 24 + rng() * 26;
        spr.scale.set(size * 1.4, size * 0.55, 1);
        spr.position.set(Math.cos(ang) * rad, (rng() - 0.5) * 4, Math.sin(ang) * rad);
        layerGroup.add(spr);
      }

      this.worldGroup.add(layerGroup);
      this.cloudRings.push(layerGroup);
    }

    // Fast wind / ice-crystal / diamond-rain streaks rushing upward!
    const pCount = 750;
    const positions = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      positions[i * 3] = (rng() - 0.5) * 70;
      positions[i * 3 + 1] = (rng() - 0.5) * 90;
      positions[i * 3 + 2] = (rng() - 0.5) * 70;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 0.45,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.streakParticles = new THREE.Points(pGeo, pMat);
    this.worldGroup.add(this.streakParticles);
  }

  _sampleGasState(t) {
    const layers = this.gasLayers;
    const scaled = clamp(t, 0, 1) * (layers.length - 1);
    const i0 = Math.floor(scaled);
    const i1 = Math.min(layers.length - 1, i0 + 1);
    const f = scaled - i0;
    const a = layers[i0];
    const b = layers[i1];

    // Log interpolation for huge exponential pressure/depth ranges
    const depthKm = a.depthKm + (b.depthKm - a.depthKm) * f;
    const tempC = a.tempC + (b.tempC - a.tempC) * f;
    const pressBar = Math.exp(Math.log(Math.max(a.pressBar, 1e-6)) * (1 - f) + Math.log(Math.max(b.pressBar, 1e-6)) * f);
    const densityKgM3 = Math.exp(Math.log(Math.max(a.densityKgM3, 1e-7)) * (1 - f) + Math.log(Math.max(b.densityKgM3, 1e-7)) * f);
    const windKmh = a.windKmh + (b.windKmh - a.windKmh) * f;
    const gravG = a.gravG + (b.gravG - a.gravG) * f;

    const skyRgb = mixColor(hexToRgb(a.sky), hexToRgb(b.sky), f);
    const fogRgb = mixColor(hexToRgb(a.fog), hexToRgb(b.fog), f);

    return {
      idx: Math.round(scaled),
      layer: layers[Math.round(scaled)],
      depthKm,
      tempC,
      pressBar,
      densityKgM3,
      windKmh,
      gravG,
      phase: f < 0.5 ? a.phase : b.phase,
      skyRgb,
      fogRgb,
      lightning: Boolean(a.lightning || b.lightning),
    };
  }

  _emitTelemetry() {
    if (!this.active || !this.cb.onTelemetry) return;

    if (this.isGasMode) {
      const st = this._sampleGasState(this.depthNorm);
      // Probe hull integrity modeled realistically against Galileo's ~23 bar titanium survival limit!
      const hull = this.body.isStar
        ? Math.max(0, Math.round(100 - this.depthNorm * 100))
        : st.pressBar < 1
        ? 100
        : clamp(Math.round(100 - (Math.log10(st.pressBar) / Math.log10(28)) * 96), 0, 100);

      // Update sky, fog, cloud tint, overhead rings fade
      if (this.skyDome) {
        const skyCol = rgbArrayToColor(st.skyRgb);
        const fogCol = rgbArrayToColor(st.fogRgb);
        if (this.lightningFlash > 0) {
          skyCol.lerp(new THREE.Color('#dbeeff'), this.lightningFlash * 0.85);
          fogCol.lerp(new THREE.Color('#ffffff'), this.lightningFlash * 0.8);
        }
        this.skyDome.material.uniforms.uTopColor.value.copy(skyCol);
        this.skyDome.material.uniforms.uHorizonColor.value.copy(fogCol);
        this.scene.fog.color.copy(fogCol);
        this.scene.fog.density = 0.012 + Math.min(0.025, this.depthNorm * 0.022);

        for (const grp of this.cloudRings) {
          for (const spr of grp.children) {
            spr.material.color.copy(fogCol);
          }
        }
      }
      if (this.overheadRings) {
        this.overheadRings.material.opacity = clamp(0.75 - this.depthNorm * 3.8, 0, 0.75);
      }
      if (this.sunSprite) {
        this.sunSprite.material.opacity = clamp(0.85 - this.depthNorm * 3.2, 0, 0.85);
      }

      // Vignette pressure squeeze feedback
      const crush = clamp((100 - hull) / 100, 0, 1);
      this.fxOverlay.style.boxShadow =
        crush > 0.15 ? `inset 0 0 ${40 + crush * 140}px rgba(255, ${Math.round(110 - crush * 90)}, 40, ${(crush * 0.65).toFixed(2)})` : 'none';

      // Trigger milestone toast when entering a new atmospheric layer!
      if (st.idx !== this.lastMilestoneIdx) {
        this.lastMilestoneIdx = st.idx;
        if (this.cb.onMilestone) this.cb.onMilestone(st.layer);
      }

      // Update Web Audio ambience
      soundEngine.updateAmbience(clamp(st.windKmh / 1600, 0, 1), this.depthNorm, true);

      this.cb.onTelemetry({
        isGasMode: true,
        depthNorm: this.depthNorm,
        altText: `${Math.round(st.depthKm).toLocaleString()} km deep`,
        gravText: `${st.gravG.toFixed(2)} g`,
        tempText: `${st.tempC >= 1000 ? Math.round(st.tempC).toLocaleString() : Math.round(st.tempC)} °C`,
        pressText: formatPressure(st.pressBar),
        windText: `${Math.round(st.windKmh).toLocaleString()} km/h`,
        sunText: this.body.isStar ? 'Inside!' : `${(this.body.sunAngularScale || 1).toFixed(2)}× Earth`,
        phase: st.phase,
        densityText: `${st.densityKgM3 < 10 ? st.densityKgM3.toFixed(2) : Math.round(st.densityKgM3).toLocaleString()} kg/m³`,
        hullPct: hull,
        fallSpeedText: this.isDropping
          ? `Falling • ~${Math.round(this.fallSpeedMs)} m/s`
          : this.depthNorm > 0.96
          ? 'Crushed at deep core zone'
          : st.densityKgM3 > 100
          ? 'Buoyantly sinking in dense fluid'
          : 'Hovering / paused at layer',
      });
    } else {
      const s = this.body.surface;
      const g = this.getActiveGravity();
      const temp =
        this.timeOfDay === 'night'
          ? s.tempNightC
          : this.timeOfDay === 'sunset'
          ? Math.round((s.tempDayC + s.tempNightC) * 0.5)
          : s.tempDayC;
      const press =
        this.body.id === 'kepler22b' && this.body.keplerModels?.[this.keplerModel]
          ? this.body.keplerModels[this.keplerModel].pressBar
          : s.pressBar;

      soundEngine.updateAmbience(clamp((s.windKmh || 0) / 80, 0, 1), 0, true);

      this.cb.onTelemetry({
        isGasMode: false,
        altText: `${this.jumpY.toFixed(1)} m`,
        gravText: `${(g / 9.81).toFixed(2)} g`,
        tempText: `${temp} °C`,
        pressText: formatPressure(press),
        windText: `${s.windKmh || 0} km/h`,
        sunText: `${(this.body.sunAngularScale || 1).toFixed(2)}× Earth`,
      });
    }
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPtr = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.active || !this.dragging) return;
      const dx = e.clientX - this.lastPtr.x;
      const dy = e.clientY - this.lastPtr.y;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      if (this.cameraMode === 'third') {
        this.orbitYaw -= dx * 0.006;
        this.orbitPitch = clamp(this.orbitPitch + dy * 0.005, this.isGasMode ? -1.1 : -0.18, 1.15);
      } else {
        this.yaw -= dx * 0.0045;
        this.pitch = clamp(this.pitch - dy * 0.0045, -1.25, 1.38);
      }
    });

    this.canvas.addEventListener('wheel', (e) => {
      if (!this.active || this.cameraMode !== 'third') return;
      e.preventDefault();
      this.orbitDist = clamp(this.orbitDist + e.deltaY * 0.008, 3.0, 16.0);
    }, { passive: false });

    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });

    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      this.keys.add(e.code);
      if (e.code === 'Space' && !this.isGasMode) {
        e.preventDefault();
        this.triggerJump();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
  }

  _animate() {
    this._raf = requestAnimationFrame(() => this._animate());
    if (!this.active) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    if (this.isGasMode) {
      // Advance free-fall descent smoothly (faster near thin cloud tops, slower in thick supercritical fluid!)
      const st = this._sampleGasState(this.depthNorm);
      if (this.isDropping && this.depthNorm < 1) {
        const dragSlow = clamp(1 - Math.log10(Math.max(1, st.densityKgM3)) * 0.2, 0.22, 1);
        const rate = 0.032 * dragSlow;
        this.depthNorm = clamp(this.depthNorm + rate * dt, 0, 1);
        this.fallSpeedMs = (35 + st.gravG * 42) * dragSlow;
        if (this.depthNorm >= 1) this.isDropping = false;
      } else {
        this.fallSpeedMs = 0;
      }

      // Rush cloud decks & wind streaks upward past camera!
      const visualFlow = (this.isDropping ? 22 : 5.5) * (0.4 + clamp(st.windKmh / 1000, 0, 1.4));
      for (const grp of this.cloudRings) {
        grp.position.y += visualFlow * dt * 0.65;
        grp.rotation.y += dt * (0.04 + st.windKmh * 0.0001);
        if (grp.position.y > 65) grp.position.y = -65;
      }

      if (this.streakParticles) {
        const pos = this.streakParticles.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) + visualFlow * dt * 1.45;
          let x = pos.getX(i) + (st.windKmh / 120) * dt;
          if (y > 45) y = -45;
          if (x > 35) x = -35;
          pos.setY(i, y);
          pos.setX(i, x);
        }
        pos.needsUpdate = true;
      }

      // Occasional dramatic lightning flash in storm layers!
      if (st.lightning) {
        this.lightningTimer -= dt;
        if (this.lightningTimer <= 0) {
          this.lightningFlash = 1.0;
          this.lightningTimer = 2.4 + Math.random() * 4.0;
          soundEngine.playThunder();
        }
      }
      if (this.lightningFlash > 0) {
        this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
      }

      // Subtle atmospheric turbulence shake
      const shake = (this.isDropping ? 0.08 : 0.02) * clamp(st.windKmh / 600, 0.2, 2.0);
      const sx = (Math.random() - 0.5) * shake;
      const sy = (Math.random() - 0.5) * shake;

      if (this.astronaut) {
        this.astronaut.root.position.set(0, 0, 0);
        this.astronaut.root.rotation.set(0, 0, 0);
        this.astronaut.update(this.elapsed, {
          isGasMode: true,
          depthNorm: this.depthNorm,
          isDropping: this.isDropping,
          gravG: st.gravG,
        });
      }

      if (this.cameraMode === 'third') {
        const focusY = this.depthNorm < 0.3 ? 1.75 : 1.05;
        const cx = Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
        const cy = focusY + Math.sin(this.orbitPitch) * this.orbitDist;
        const cz = Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
        this.camera.position.set(cx + sx, cy + sy, cz);
        this.camera.lookAt(0, focusY, 0);
      } else {
        this.camera.position.set(sx, sy, 0);
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.set(this.pitch, this.yaw, 0);
      }

      this._emitTelemetry();
    } else {
      // Solid world WASD movement relative to active camera view!
      const moveSpeed = 7.5 * dt;
      const lookYaw = this.cameraMode === 'third' ? this.orbitYaw : this.yaw;
      const forward = new THREE.Vector3(-Math.sin(lookYaw), 0, -Math.cos(lookYaw));
      const right = new THREE.Vector3(Math.cos(lookYaw), 0, -Math.sin(lookYaw));
      const moveVec = new THREE.Vector3();
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveVec.add(forward);
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveVec.sub(forward);
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveVec.add(right);
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveVec.sub(right);

      this.isWalking = moveVec.lengthSq() > 0.001;
      if (this.isWalking) {
        moveVec.normalize();
        this.playerPos.addScaledVector(moveVec, moveSpeed);
        const targetHeading = Math.atan2(moveVec.x, moveVec.z);
        // Smooth shortest-angle turn toward walk direction
        let diff = targetHeading - this.astronautHeading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.astronautHeading += diff * Math.min(1, dt * 10);
      }

      this.playerPos.x = clamp(this.playerPos.x, -42, 42);
      this.playerPos.z = clamp(this.playerPos.z, -42, 42);

      // Keep astronaut grounded cleanly on terrain hills (or bobbing on Kepler-22b global ocean!)
      const isK22Ocean = Boolean(this.body.surface.isOceanWorld && this.keplerModel === 'ocean');
      let groundY = 0;
      if (isK22Ocean) {
        groundY = 0.28 + Math.sin(this.elapsed * 1.4) * 0.16 + Math.sin(this.playerPos.x * 0.09 + this.elapsed * 1.7) * 0.34;
      } else if (this.terrainMesh) {
        const dist = Math.sqrt(this.playerPos.x * this.playerPos.x + this.playerPos.z * this.playerPos.z);
        const flatMask = clamp((dist - 4) / 14, 0, 1);
        const n = fbm3D(this.playerPos.x * 0.025, 0, this.playerPos.z * 0.025, 5, 42);
        const ridge = Math.pow(clamp((dist - 38) / 85, 0, 1), 1.6) * 26;
        groundY = ((n - 0.45) * 9.5 + ridge * (0.4 + n * 0.9)) * flatMask;
        if (this.terrainCraters) {
          for (const c of this.terrainCraters) {
            const cd = Math.sqrt((this.playerPos.x - c.x) ** 2 + (this.playerPos.z - c.z) ** 2) / c.r;
            if (cd < 0.85) groundY -= (1 - (cd / 0.85) ** 2) * 1.8 * flatMask;
            else if (cd < 1.35) groundY += Math.sin(((cd - 0.85) / 0.5) * Math.PI) * 0.9 * flatMask;
          }
        }
      }

      if (this.isJumping) {
        const g = Math.max(0.05, this.getActiveGravity());
        this.jumpVelY -= g * dt;
        this.jumpY += this.jumpVelY * dt;
        if (this.jumpY <= 0) {
          this.jumpY = 0;
          this.jumpVelY = 0;
          this.isJumping = false;
        }
        this._emitTelemetry();
      }

      // Gentle ocean wave animation (vertex swell on Kepler-22b global ocean!)
      if (this.waterMesh) {
        this.waterMesh.position.y = (isK22Ocean ? 0.25 : this.body.surface.waterLevel) + Math.sin(this.elapsed * 1.4) * 0.14;
        const wp = this.waterMesh.geometry.attributes.position;
        if (wp) {
          for (let i = 0; i < wp.count; i++) {
            const wx = wp.getX(i);
            const wz = wp.getZ(i);
            const amp = isK22Ocean ? 0.42 : 0.14;
            wp.setY(i, Math.sin(wx * 0.09 + this.elapsed * 1.7) * amp + Math.cos(wz * 0.11 + this.elapsed * 1.3) * amp * 0.7);
          }
          wp.needsUpdate = true;
        }
      }

      // Drifting dust motes
      if (this.dustMesh) {
        this.dustMesh.rotation.y += dt * 0.035;
      }

      // Update articulated 3D astronaut character!
      if (this.astronaut) {
        this.astronaut.root.position.set(this.playerPos.x, groundY, this.playerPos.z);
        this.astronaut.root.rotation.y = this.astronautHeading;
        this.astronaut.update(this.elapsed, {
          isGasMode: false,
          isOcean: isK22Ocean,
          isWalking: this.isWalking && !this.isJumping,
          isJumping: this.isJumping,
          jumpY: this.jumpY,
          gravG: this.getActiveGravity() / 9.81,
        });
      }

      if (this.cameraMode === 'third') {
        const targetY = groundY + 1.35 + this.jumpY * 0.55;
        const cx = this.playerPos.x + Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
        const cy = Math.max(groundY + 0.55, targetY + Math.sin(this.orbitPitch) * this.orbitDist);
        const cz = this.playerPos.z + Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
        this.camera.position.set(cx, cy, cz);
        this.camera.lookAt(this.playerPos.x, targetY, this.playerPos.z);
      } else {
        const baseEye = groundY + this.eyeHeight;
        this.camera.position.set(this.playerPos.x, baseEye + this.jumpY, this.playerPos.z);
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.set(this.pitch, this.yaw, 0);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
