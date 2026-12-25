import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mulberry32 } from '../utils/noise.js';
import { getGlowTexture } from './textures.js';

// Soft glowing star shader for crisp circular color-tinted stars
function createStarPointsMaterial(baseSize = 1.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uBaseSize: { value: baseSize },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      varying vec3 vColor;
      uniform float uPixelRatio;
      uniform float uBaseSize;
      void main() {
        vColor = aColor;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp((aSize * uBaseSize * uPixelRatio * 260.0) / max(-mvPosition.z, 4.0), 1.1, 22.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 5.2);
        float halo = pow(1.0 - d, 2.2) * 0.48;
        float alpha = clamp(core + halo, 0.0, 1.0);
        gl_FragColor = vec4(vColor * (1.0 + core * 0.55), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

// Accretion disk shader for Sagittarius A* (swirling relativistic plasma + Doppler brightening!)
function createAccretionDiskMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPos;
      void main() {
        vUv = uv;
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        float r = length(vPos.xz);
        float t = clamp((r - 2.15) / 6.6, 0.0, 1.0);
        if (r < 2.05 || r > 8.9) discard;

        float angle = atan(vPos.z, vPos.x);
        // Inner orbits spin dramatically faster than outer orbits (Keplerian shear!)
        float swirl = angle + uTime * (1.8 / max(0.35, t + 0.25)) + t * 7.5;
        float n1 = noise(vec2(r * 2.2, sin(swirl) * 2.2 + cos(swirl) * 1.4));
        float n2 = noise(vec2(r * 4.5 - uTime * 0.4, cos(swirl * 2.0) * 3.0));
        float streaks = 0.55 + 0.45 * sin(swirl * 3.0 + n1 * 4.0) * (0.5 + 0.5 * n2);

        // Relativistic Doppler-like beaming (left approaching side glows hotter/brighter!)
        float doppler = 0.72 + 0.48 * sin(angle + 0.8);

        vec3 innerWhite = vec3(1.0, 0.96, 0.84);
        vec3 midGold = vec3(1.0, 0.62, 0.16);
        vec3 outerAmber = vec3(0.68, 0.16, 0.04);

        vec3 col = mix(innerWhite, midGold, smoothstep(0.0, 0.38, t));
        col = mix(col, outerAmber, smoothstep(0.35, 0.95, t));
        col *= streaks * doppler * 1.25;

        float edgeFade = smoothstep(2.05, 2.55, r) * (1.0 - smoothstep(6.8, 8.9, r));
        gl_FragColor = vec4(col, edgeFade * (0.65 + 0.35 * streaks));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// Vertical gravitational-lensing halo material (warps light over & under the black hole shadow!)
function createLensingHaloMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vPos;
      void main() {
        float r = length(vPos.xy);
        float t = clamp((r - 2.08) / 2.9, 0.0, 1.0);
        if (r < 2.05 || r > 5.05) discard;
        float ang = atan(vPos.y, vPos.x);
        // Stronger glowing arches directly above & below the black hole shadow (lensed backside of disk!)
        float arch = 0.25 + 0.75 * pow(abs(sin(ang)), 1.3);
        float ripple = 0.78 + 0.22 * sin(ang * 4.0 + uTime * 2.2 - t * 6.0);
        vec3 innerWhite = vec3(1.0, 0.94, 0.8);
        vec3 outerOrange = vec3(0.95, 0.45, 0.08);
        vec3 col = mix(innerWhite, outerOrange, smoothstep(0.0, 0.75, t)) * arch * ripple * 1.15;
        float alpha = smoothstep(2.05, 2.32, r) * (1.0 - smoothstep(2.6, 5.0, r)) * arch * 0.88;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// Helical Corkscrew Sub-Scene: zooms in to show the Sun racing at 230 km/s through the Orion Spur
// while Earth & planets spiral around it at a dramatic ~60° tilt!
function createHelicalVisualizer() {
  const group = new THREE.Group();

  // Moving Sun head
  const sunCore = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 28, 20),
    new THREE.MeshBasicMaterial({ color: '#fff3cc' })
  );
  group.add(sunCore);

  const sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getGlowTexture('rgba(255,248,210,1)', 'rgba(255,175,60,0.6)', 'rgba(255,90,0,0)'),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    })
  );
  sunGlow.scale.set(9.5, 9.5, 1);
  group.add(sunGlow);

  // Direction arrow showing Galactic Velocity (230 km/s along +Z!)
  const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1.4), 7.5, 0x59d2ff, 1.6, 0.9);
  group.add(arrow);

  // Thin ecliptic plane disc tilted 60° to the Sun's direction of travel (+Z)!
  const eclipticGroup = new THREE.Group();
  eclipticGroup.rotation.x = THREE.MathUtils.degToRad(60);
  group.add(eclipticGroup);

  const ringMat = new THREE.MeshBasicMaterial({
    color: '#59d2ff',
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const eclipticDisc = new THREE.Mesh(new THREE.RingGeometry(0.1, 8.6, 64), ringMat);
  eclipticDisc.rotation.x = -Math.PI / 2;
  eclipticGroup.add(eclipticDisc);

  // Planet configs inside helical demo
  const planets = [
    { name: 'Mercury', r: 2.3, size: 0.22, color: '#b5aca2', speed: 4.1, trailLen: 260 },
    { name: 'Venus', r: 3.4, size: 0.34, color: '#e6b87d', speed: 2.6, trailLen: 260 },
    { name: 'Earth', r: 4.8, size: 0.42, color: '#4ea4ff', speed: 1.85, trailLen: 340, isEarth: true },
    { name: 'Mars', r: 6.3, size: 0.28, color: '#d96e43', speed: 1.32, trailLen: 260 },
    { name: 'Jupiter', r: 8.4, size: 0.65, color: '#d8ab7c', speed: 0.78, trailLen: 260 },
  ];

  // Glowing golden trail left behind the Sun!
  const sunTrailCount = 240;
  const sunTrailPos = new Float32Array(sunTrailCount * 3);
  for (let i = 0; i < sunTrailCount; i++) {
    sunTrailPos[i * 3 + 2] = -i * 0.18;
  }
  const sunTrailGeo = new THREE.BufferGeometry();
  sunTrailGeo.setAttribute('position', new THREE.BufferAttribute(sunTrailPos, 3));
  const sunTrail = new THREE.Line(
    sunTrailGeo,
    new THREE.LineBasicMaterial({ color: '#ffcb6b', transparent: true, opacity: 0.72 })
  );
  group.add(sunTrail);

  // Build planet meshes + helical corkscrew trails
  const pEntries = planets.map((p) => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(p.size, 18, 14),
      new THREE.MeshBasicMaterial({ color: p.color })
    );
    group.add(mesh);

    if (p.isEarth) {
      const eHalo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getGlowTexture('rgba(150,220,255,0.95)', 'rgba(60,150,255,0.35)', 'rgba(0,0,0,0)'),
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        })
      );
      eHalo.scale.set(2.4, 2.4, 1);
      mesh.add(eHalo);
    }

    const trailPts = new Float32Array(p.trailLen * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPts, 3));
    const trailColors = new Float32Array(p.trailLen * 3);
    const c = new THREE.Color(p.color);
    for (let i = 0; i < p.trailLen; i++) {
      const fade = Math.pow(1 - i / p.trailLen, 0.75);
      trailColors[i * 3] = c.r * fade;
      trailColors[i * 3 + 1] = c.g * fade;
      trailColors[i * 3 + 2] = c.b * fade;
    }
    trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));

    const trail = new THREE.Line(
      trailGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: p.isEarth ? 0.98 : 0.62,
        blending: THREE.AdditiveBlending,
      })
    );
    group.add(trail);

    // Thin circular ring on tilted ecliptic showing current orbit radius
    const orbPts = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      orbPts.push(new THREE.Vector3(Math.cos(a) * p.r, 0, Math.sin(a) * p.r));
    }
    const orbLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(orbPts),
      new THREE.LineBasicMaterial({ color: p.color, transparent: true, opacity: p.isEarth ? 0.48 : 0.16 })
    );
    eclipticGroup.add(orbLine);

    return { ...p, mesh, trailGeo, trailPts };
  });

  // Passing interstellar dust streaks flying past the moving Solar System (-Z)
  const rng = mulberry32(5512);
  const dCount = 320;
  const dPos = new Float32Array(dCount * 3);
  for (let i = 0; i < dCount; i++) {
    dPos[i * 3] = (rng() - 0.5) * 44;
    dPos[i * 3 + 1] = (rng() - 0.5) * 32;
    dPos[i * 3 + 2] = (rng() - 0.5) * 65 - 12;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  const dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({ color: '#9fc8ff', size: 0.25, transparent: true, opacity: 0.42, depthWrite: false })
  );
  group.add(dust);

  const tiltQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(60), 0, 0));
  const tmpV = new THREE.Vector3();

  function update(simTime, dt, isPlaying) {
    const flowSpeed = 7.2; // visual forward speed of the Sun (+Z) leaving corkscrew wake behind (-Z)
    for (const p of pEntries) {
      const angNow = simTime * p.speed;
      // Current position right in the tilted ecliptic plane
      tmpV.set(Math.cos(angNow) * p.r, 0, Math.sin(angNow) * p.r).applyQuaternion(tiltQuat);
      p.mesh.position.copy(tmpV);

      // Compute full gorgeous 3D corkscrew helix trailing smoothly behind the Sun!
      for (let i = 0; i < p.trailLen; i++) {
        const backSec = i * 0.022;
        const a = (simTime - backSec) * p.speed;
        tmpV.set(Math.cos(a) * p.r, 0, Math.sin(a) * p.r).applyQuaternion(tiltQuat);
        p.trailPts[i * 3] = tmpV.x;
        p.trailPts[i * 3 + 1] = tmpV.y;
        p.trailPts[i * 3 + 2] = tmpV.z - backSec * flowSpeed;
      }
      p.trailGeo.attributes.position.needsUpdate = true;
    }

    if (isPlaying) {
      const dp = dust.geometry.attributes.position;
      for (let i = 0; i < dp.count; i++) {
        let z = dp.getZ(i) - dt * 11.0;
        if (z < -48) z = 22;
        dp.setZ(i, z);
      }
      dp.needsUpdate = true;
    }
  }

  return { group, update };
}

export class GalaxyEngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.cb = callbacks;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.2, 5000);
    this.camera.position.set(0, 128, 185);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 4.5;
    this.controls.maxDistance = 680;

    this.active = false;
    this.viewMode = 'galaxy'; // 'galaxy' | 'edge' | 'blackhole' | 'helical'
    this.isPlaying = true;
    this.speedMyrPerSec = 14; // Million years per second visually!
    this.simMyr = 0; // Elapsed Million Years (1 Galactic Year = 230 Myr!)
    this.helicalTime = 0;
    this.solarOrbitAngle = 0.72; // Start near front-right Orion Spur so clearly visible!
    this.solarRadius = 56; // 56 scene units = 26,670 light-years (full galaxy radius ~108 units = 52,850 ly!)

    this.camTransition = null;
    this.sunWorldPos = new THREE.Vector3();
    this.sunTrailPoints = [];

    this._buildBackgroundStars();
    this._buildMilkyWay();
    this._buildBlackHole();
    this._buildSolarSystemMarker();
    this._buildHelicalScene();
    this._bindEvents();

    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this._raf = requestAnimationFrame(() => this._animate());
  }

  _buildBackgroundStars() {
    const rng = mulberry32(404);
    const count = 2400;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 900 + rng() * 900;
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const b = 0.3 + rng() * 0.55;
      col[i * 3] = b * (0.85 + rng() * 0.15);
      col[i * 3 + 1] = b * (0.88 + rng() * 0.12);
      col[i * 3 + 2] = b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.bgStars = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 1.8, vertexColors: true, transparent: true, opacity: 0.72, sizeAttenuation: false, depthWrite: false })
    );
    this.scene.add(this.bgStars);
  }

  _buildMilkyWay() {
    this.galaxyGroup = new THREE.Group();
    this.scene.add(this.galaxyGroup);

    const rng = mulberry32(230000);
    const starCount = 42000;
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const sizes = new Float32Array(starCount);

    const arms = 4; // Major spiral arms (Scutum-Centaurus, Perseus, Sagittarius, Norma)
    const maxR = 112; // ~52,850 light-years radius

    const cCore = new THREE.Color('#ffe5ad');
    const cWarm = new THREE.Color('#f5b864');
    const cBlue = new THREE.Color('#6db4ff');
    const cCyan = new THREE.Color('#b8e4ff');
    const cNebula = new THREE.Color('#ff6996');
    const tmpC = new THREE.Color();

    for (let i = 0; i < starCount; i++) {
      let x = 0, y = 0, z = 0, size = 1.0;
      const pick = rng();

      if (pick < 0.17) {
        // Central Bar + Galactic Bulge (27,000 ly bar tilted ~27 deg!)
        const barLen = (rng() - 0.5) * 32;
        const barW = (rng() + rng() - 1) * 9.5;
        const bulgeY = (rng() + rng() - 1) * 6.8 * Math.exp(-Math.abs(barLen) / 19);
        const barAngle = 0.46;
        x = barLen * Math.cos(barAngle) - barW * Math.sin(barAngle);
        z = barLen * Math.sin(barAngle) + barW * Math.cos(barAngle);
        y = bulgeY;
        tmpC.copy(cCore).lerp(cWarm, Math.min(1, Math.abs(barLen) / 22));
        size = 0.9 + rng() * 1.6;
      } else if (pick < 0.88) {
        // Logarithmic Spiral Arms!
        const r = Math.pow(rng(), 0.78) * maxR + 6;
        const armIdx = Math.floor(rng() * arms);
        const armBase = (armIdx / arms) * Math.PI * 2;
        const spiralTwist = Math.log(1 + r * 0.15) * 2.55;
        const scatter = (rng() + rng() + rng() - 1.5) * (0.28 + (r / maxR) * 0.36);
        const angle = armBase + spiralTwist + scatter;

        x = Math.cos(angle) * r;
        z = Math.sin(angle) * r;
        // Razor-thin disk flares gently toward outer rim
        const diskThick = 1.2 + Math.exp(-r / 20) * 5.2 + (r / maxR) * 1.9;
        y = (rng() + rng() - 1) * diskThick;

        const radialT = r / maxR;
        const isNebulaKnot = rng() < 0.035 && Math.abs(scatter) < 0.16 && r > 18 && r < 95;
        if (isNebulaKnot) {
          tmpC.copy(cNebula);
          size = 2.8 + rng() * 2.6;
        } else if (Math.abs(scatter) < 0.18 && r > 16) {
          // Young hot blue/white stars illuminating the spiral arms
          tmpC.copy(cBlue).lerp(cCyan, rng());
          size = 0.8 + rng() * 1.5;
        } else {
          tmpC.copy(cWarm).lerp(cBlue, radialT * 0.55);
          size = 0.55 + rng() * 1.05;
        }
      } else {
        // Faint spherical Galactic Halo (ancient golden globular stars)
        const r = Math.pow(rng(), 0.65) * maxR * 1.1;
        const theta = rng() * Math.PI * 2;
        const phi = Math.acos(2 * rng() - 1);
        x = r * Math.sin(phi) * Math.cos(theta);
        y = r * Math.cos(phi) * 0.58;
        z = r * Math.sin(phi) * Math.sin(theta);
        tmpC.copy(cWarm).multiplyScalar(0.55);
        size = 0.5 + rng() * 0.7;
      }

      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      colors[i * 3] = tmpC.r;
      colors[i * 3 + 1] = tmpC.g;
      colors[i * 3 + 2] = tmpC.b;
      sizes[i] = size;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.galaxyStars = new THREE.Points(geo, createStarPointsMaterial(0.95));
    this.galaxyGroup.add(this.galaxyStars);

    // Subtle soft glowing galactic bulge haze
    const coreGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTexture('rgba(255,244,210,0.85)', 'rgba(255,175,78,0.34)', 'rgba(255,110,20,0)'),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      })
    );
    coreGlow.scale.set(58, 32, 1);
    this.galaxyGroup.add(coreGlow);

    // Soft blue spiral disk ambience glow
    const diskGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTexture('rgba(110,165,255,0.22)', 'rgba(65,110,210,0.08)', 'rgba(0,0,0,0)'),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      })
    );
    diskGlow.scale.set(220, 220, 1);
    diskGlow.position.y = -0.5;
    this.galaxyGroup.add(diskGlow);

    // Faint concentric light-year reference rings (25k, 50k ly)
    const addRefRing = (r, color, opacity) => {
      const pts = [];
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity })
      );
      this.scene.add(line);
      return line;
    };
    this.solarOrbitRing = addRefRing(this.solarRadius, '#59d2ff', 0.42);
    this.edgeRefRing = addRefRing(106, '#7a95c4', 0.14);
  }

  _buildBlackHole() {
    this.bhGroup = new THREE.Group();
    this.scene.add(this.bhGroup);

    // Pure zero-light Event Horizon shadow
    const horizon = new THREE.Mesh(
      new THREE.SphereGeometry(2.05, 42, 32),
      new THREE.MeshBasicMaterial({ color: '#000000' })
    );
    this.bhGroup.add(horizon);

    // Primary swirling equatorial accretion disk
    this.accretionMat = createAccretionDiskMaterial();
    const diskGeo = new THREE.RingGeometry(2.12, 8.9, 128, 12);
    diskGeo.rotateX(-Math.PI / 2);
    const disk = new THREE.Mesh(diskGeo, this.accretionMat);
    disk.rotation.z = 0.08;
    this.bhGroup.add(disk);

    // Gravitational Lensing Halo! (warped light arcing OVER and UNDER the event horizon!)
    this.lensMat = createLensingHaloMaterial();
    const lensGeo = new THREE.RingGeometry(2.08, 5.05, 96, 8);
    this.lensArc = new THREE.Mesh(lensGeo, this.lensMat);
    this.bhGroup.add(this.lensArc);

    // Crisp bright photon ring tightly hugging the shadow
    const photon = new THREE.Mesh(
      new THREE.TorusGeometry(2.14, 0.08, 12, 64),
      new THREE.MeshBasicMaterial({ color: '#ffe8b8', transparent: true, opacity: 0.92 })
    );
    this.photonRing = photon;
    this.bhGroup.add(photon);

    // Fast-orbiting S-stars (inspired by star S2 whipping around Sgr A*!)
    this.sStars = [];
    const rng = mulberry32(9001);
    for (let i = 0; i < 16; i++) {
      const a = 5.2 + rng() * 14.0;
      const e = 0.35 + rng() * 0.45;
      const inc = (rng() - 0.5) * Math.PI;
      const node = rng() * Math.PI * 2;
      const speed = 2.6 / Math.pow(a * 0.25, 1.5);
      const star = new THREE.Mesh(
        new THREE.SphereGeometry(0.14 + rng() * 0.14, 10, 8),
        new THREE.MeshBasicMaterial({ color: rng() < 0.5 ? '#c8e4ff' : '#ffe8b5' })
      );
      this.bhGroup.add(star);
      this.sStars.push({ star, a, e, inc, node, speed, phase: rng() * Math.PI * 2 });
    }
  }

  _buildSolarSystemMarker() {
    this.solarMarker = new THREE.Group();
    this.scene.add(this.solarMarker);

    // Crisp glowing beacon showing our Sun's position inside the Orion Spur!
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 20, 16),
      new THREE.MeshBasicMaterial({ color: '#ffffff' })
    );
    this.solarMarker.add(core);

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTexture('rgba(160,240,255,1)', 'rgba(89,210,255,0.55)', 'rgba(89,210,255,0)'),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      })
    );
    halo.scale.set(11, 11, 1);
    this.solarMarker.add(halo);

    // Pulsing locator ring around our Solar System
    this.locatorRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.25, 48),
      new THREE.MeshBasicMaterial({ color: '#59d2ff', side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    this.locatorRing.rotation.x = -Math.PI / 2;
    this.solarMarker.add(this.locatorRing);

    // Tiny orbital arrow showing our 230 km/s travel direction tangent to the Milky Way!
    this.velArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 0), 12, 0xffd166, 2.8, 1.5);
    this.solarMarker.add(this.velArrow);

    // Fading galactic trail wake behind the Solar System!
    this.sunTrailMax = 80;
    this.sunTrailArr = new Float32Array(this.sunTrailMax * 3);
    this.sunTrailGeo = new THREE.BufferGeometry();
    this.sunTrailGeo.setAttribute('position', new THREE.BufferAttribute(this.sunTrailArr, 3));
    this.sunTrailLine = new THREE.Line(
      this.sunTrailGeo,
      new THREE.LineBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.78 })
    );
    this.scene.add(this.sunTrailLine);

    // Label sprite ("YOU ARE HERE — Solar System")
    const lc = document.createElement('canvas');
    lc.width = 512;
    lc.height = 128;
    const ctx = lc.getContext('2d');
    ctx.fillStyle = 'rgba(6, 16, 34, 0.85)';
    ctx.strokeStyle = 'rgba(89, 210, 255, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(14, 18, 484, 92, 22);
    else ctx.rect(14, 18, 484, 92);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#59d2ff';
    ctx.font = 'bold 28px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OUR SOLAR SYSTEM', 256, 58);
    ctx.fillStyle = '#d7eaff';
    ctx.font = '600 22px -apple-system, sans-serif';
    ctx.fillText('Orion Spur • 26,670 ly from Sgr A*', 256, 92);

    const lTex = new THREE.CanvasTexture(lc);
    lTex.colorSpace = THREE.SRGBColorSpace;
    this.solarLabelSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: lTex, transparent: true, depthWrite: false })
    );
    this.solarLabelSprite.scale.set(34, 8.5, 1);
    this.solarLabelSprite.position.set(0, 9.5, 0);
    this.solarMarker.add(this.solarLabelSprite);

    // Subtle Sgr A* Black Hole label sprite
    const bc = document.createElement('canvas');
    bc.width = 384;
    bc.height = 96;
    const bctx = bc.getContext('2d');
    bctx.fillStyle = 'rgba(20, 10, 6, 0.82)';
    bctx.strokeStyle = 'rgba(245, 185, 81, 0.8)';
    bctx.lineWidth = 4;
    bctx.beginPath();
    if (bctx.roundRect) bctx.roundRect(12, 14, 360, 68, 18);
    else bctx.rect(12, 14, 360, 68);
    bctx.fill();
    bctx.stroke();
    bctx.fillStyle = '#ffd177';
    bctx.font = 'bold 25px -apple-system, sans-serif';
    bctx.textAlign = 'center';
    bctx.fillText('SAGITTARIUS A* (BLACK HOLE)', 192, 57);
    const bTex = new THREE.CanvasTexture(bc);
    bTex.colorSpace = THREE.SRGBColorSpace;
    this.bhLabelSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: bTex, transparent: true, depthWrite: false })
    );
    this.bhLabelSprite.scale.set(28, 7, 1);
    this.bhLabelSprite.position.set(0, 14, 0);
    this.bhGroup.add(this.bhLabelSprite);
  }

  _buildHelicalScene() {
    this.helical = createHelicalVisualizer();
    // Place helical visual cleanly at origin when toggled so OrbitControls focuses tightly on it
    this.helical.group.visible = false;
    this.scene.add(this.helical.group);
  }

  enter() {
    this.active = true;
    this.canvas.classList.remove('hidden');
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.setViewMode('galaxy', true);
    this._emitTelemetry();
  }

  exit() {
    this.active = false;
    this.canvas.classList.add('hidden');
  }

  setViewMode(mode, instant = false) {
    this.viewMode = mode;
    const isHelical = mode === 'helical';
    this.galaxyGroup.visible = !isHelical;
    this.bhGroup.visible = !isHelical;
    this.solarMarker.visible = !isHelical;
    this.solarOrbitRing.visible = !isHelical;
    this.edgeRefRing.visible = !isHelical;
    this.sunTrailLine.visible = !isHelical;
    this.helical.group.visible = isHelical;

    if (mode === 'galaxy') {
      this.bhLabelSprite.visible = true;
      this.solarLabelSprite.visible = true;
      this.controls.minDistance = 6;
      this.controls.maxDistance = 620;
      this._moveCam(new THREE.Vector3(0, 128, 196), new THREE.Vector3(0, 0, 0), instant);
    } else if (mode === 'edge') {
      this.bhLabelSprite.visible = true;
      this.solarLabelSprite.visible = true;
      this.controls.minDistance = 12;
      this.controls.maxDistance = 620;
      this._moveCam(new THREE.Vector3(0, 14, 228), new THREE.Vector3(0, 0, 0), instant);
    } else if (mode === 'blackhole') {
      this.bhLabelSprite.visible = false;
      this.solarLabelSprite.visible = false;
      this.controls.minDistance = 4.2;
      this.controls.maxDistance = 85;
      this._moveCam(new THREE.Vector3(10, 4.8, 18.5), new THREE.Vector3(0, 0, 0), instant);
    } else if (mode === 'helical') {
      this.controls.minDistance = 7;
      this.controls.maxDistance = 95;
      this._moveCam(new THREE.Vector3(24, 15, 22), new THREE.Vector3(0, -1, -9), instant);
    }

    this._emitTelemetry();
  }

  _moveCam(toPos, toTarget, instant) {
    if (instant) {
      this.camera.position.copy(toPos);
      this.controls.target.copy(toTarget);
      this.camTransition = null;
    } else {
      this.camTransition = {
        fromPos: this.camera.position.clone(),
        toPos: toPos.clone(),
        fromTarget: this.controls.target.clone(),
        toTarget: toTarget.clone(),
        t: 0,
        duration: 1.05,
      };
    }
  }

  _emitTelemetry() {
    if (!this.active || !this.cb.onTelemetry) return;
    const cosmicYears = this.simMyr / 230;
    // Real vertical oscillation across galactic plane (~65 Myr full period, amplitude ~230 ly!)
    const planeOffsetLy = Math.sin((this.simMyr / 65) * Math.PI * 2) * 230;
    this.cb.onTelemetry({
      viewMode: this.viewMode,
      simMyr: this.simMyr,
      cosmicYears,
      planeOffsetLy,
    });
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  _animate() {
    this._raf = requestAnimationFrame(() => this._animate());
    if (!this.active) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    if (this.viewMode === 'helical') {
      if (this.isPlaying) {
        this.helicalTime += dt;
      }
      this.helical.update(this.helicalTime, dt, this.isPlaying);
    } else {
      // Advance galactic time (1 Galactic Year = 230 Million Earth years!)
      if (this.isPlaying) {
        this.simMyr += this.speedMyrPerSec * dt;
      }

      const galYearRad = (this.simMyr / 230) * Math.PI * 2;
      // Rotate the entire Milky Way spiral smoothly around Sagittarius A*
      this.galaxyGroup.rotation.y = -galYearRad;

      // Update Solar System position + subtle vertical bobbing wave through the galactic plane!
      const bobY = Math.sin((this.simMyr / 65) * Math.PI * 2) * (this.viewMode === 'edge' ? 6.5 : 1.8);
      const sunAngle = -galYearRad + this.solarOrbitAngle;
      const sx = Math.cos(sunAngle) * this.solarRadius;
      const sz = Math.sin(sunAngle) * this.solarRadius;
      this.sunWorldPos.set(sx, bobY, sz);
      this.solarMarker.position.copy(this.sunWorldPos);

      // Rotate tangent velocity arrow forward along orbit direction
      const tx = Math.sin(sunAngle);
      const tz = -Math.cos(sunAngle);
      this.velArrow.setDirection(new THREE.Vector3(tx, 0, tz).normalize());

      // Pulse locator ring
      const pulse = 1 + Math.sin(this.elapsed * 3.2) * 0.14;
      this.locatorRing.scale.setScalar(pulse);

      // Draw crisp glowing arc trail trailing behind our Solar System!
      for (let i = 0; i < this.sunTrailMax; i++) {
        const backAng = sunAngle + (i / this.sunTrailMax) * 0.85;
        const backBob = Math.sin(((this.simMyr - (i / this.sunTrailMax) * 31) / 65) * Math.PI * 2) * (this.viewMode === 'edge' ? 6.5 : 1.8);
        this.sunTrailArr[i * 3] = Math.cos(backAng) * this.solarRadius;
        this.sunTrailArr[i * 3 + 1] = backBob;
        this.sunTrailArr[i * 3 + 2] = Math.sin(backAng) * this.solarRadius;
      }
      this.sunTrailGeo.attributes.position.needsUpdate = true;

      // Animate Sagittarius A* accretion disk & billboard lensing ring toward camera!
      this.accretionMat.uniforms.uTime.value = this.elapsed;
      this.lensMat.uniforms.uTime.value = this.elapsed;
      this.lensArc.quaternion.copy(this.camera.quaternion);
      this.photonRing.quaternion.copy(this.camera.quaternion);

      // Animate fast S-stars whipping tightly around the black hole
      for (const s of this.sStars) {
        const theta = s.phase + this.elapsed * s.speed;
        const r = (s.a * (1 - s.e * s.e)) / (1 + s.e * Math.cos(theta));
        let x = r * Math.cos(theta);
        let z = r * Math.sin(theta);
        const y = z * Math.sin(s.inc);
        z *= Math.cos(s.inc);
        const rx = x * Math.cos(s.node) - z * Math.sin(s.node);
        const rz = x * Math.sin(s.node) + z * Math.cos(s.node);
        s.star.position.set(rx, y, rz);
      }
    }

    if (this.camTransition) {
      const tr = this.camTransition;
      tr.t = Math.min(1, tr.t + dt / tr.duration);
      const ease = 1 - Math.pow(1 - tr.t, 3);
      this.camera.position.lerpVectors(tr.fromPos, tr.toPos, ease);
      this.controls.target.lerpVectors(tr.fromTarget, tr.toTarget, ease);
      if (tr.t >= 1) this.camTransition = null;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._emitTelemetry();
  }
}
