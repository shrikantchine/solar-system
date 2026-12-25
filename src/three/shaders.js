import * as THREE from 'three';

// Animated boiling plasma photosphere shader for the Sun
export function createSunMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vPos;
      varying vec3 vViewDir;
      void main() {
        vPos = normalize(position);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vPos;
      varying vec3 vViewDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 p = vPos * 6.5;
        float n1 = fbm(p + vec3(uTime * 0.12, -uTime * 0.08, uTime * 0.06));
        float n2 = fbm(p * 2.1 - vec3(uTime * 0.18, uTime * 0.11, -uTime * 0.09) + n1 * 1.4);
        float gran = smoothstep(0.22, 0.85, n1 * 0.55 + n2 * 0.45);

        vec3 darkSpot = vec3(0.58, 0.14, 0.02);
        vec3 midOrange = vec3(0.98, 0.46, 0.08);
        vec3 brightYellow = vec3(1.0, 0.9, 0.56);
        vec3 whiteCore = vec3(1.0, 0.99, 0.9);

        vec3 col = mix(darkSpot, midOrange, smoothstep(0.15, 0.5, gran));
        col = mix(col, brightYellow, smoothstep(0.45, 0.82, gran));
        col = mix(col, whiteCore, smoothstep(0.8, 1.0, gran) * 0.7);

        // Solar limb darkening + hot rim edge glow
        float ndv = max(dot(vNormal, vViewDir), 0.0);
        float limb = pow(ndv, 0.35);
        float rim = pow(1.0 - ndv, 3.0);
        col = col * (0.68 + 0.48 * limb) + vec3(1.0, 0.45, 0.08) * rim * 0.95;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// Physically inspired Fresnel atmosphere glow shell around planets
export function createAtmosphereMaterial(colorHex, intensity = 0.85, power = 3.6) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uIntensity: { value: intensity },
      uPower: { value: power },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uSunDir;
      uniform float uIntensity;
      uniform float uPower;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        float fresnel = pow(1.0 - max(dot(vWorldNormal, vViewDir), 0.0), uPower);
        float sunLight = smoothstep(-0.35, 0.65, dot(vWorldNormal, normalize(uSunDir)));
        float alpha = fresnel * uIntensity * (0.25 + 0.85 * sunLight);
        gl_FragColor = vec4(uColor * (0.65 + 0.65 * sunLight), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

// Custom planetary ring material with radial UV + planet shadow casting on the rings!
export function createRingMaterial(texture, planetPos, planetRadius) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTex: { value: texture },
      uPlanetPos: { value: planetPos.clone() },
      uPlanetRadius: { value: planetRadius },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex;
      uniform vec3 uPlanetPos;
      uniform float uPlanetRadius;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vec4 col = texture2D(uTex, vUv);
        if (col.a < 0.01) discard;

        // Cast planet's shadow onto the rings opposite the Sun (at origin 0,0,0)!
        vec3 toSun = normalize(-uPlanetPos);
        vec3 rel = vWorldPos - uPlanetPos;
        float proj = dot(rel, toSun);
        float shade = 1.0;
        if (proj < 0.0) {
          vec3 perp = rel - toSun * proj;
          float dist = length(perp);
          shade = smoothstep(uPlanetRadius * 0.92, uPlanetRadius * 1.08, dist);
          shade = 0.14 + 0.86 * shade;
        }

        gl_FragColor = vec4(col.rgb * shade, col.a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
