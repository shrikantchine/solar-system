import * as THREE from 'three';
import { clamp, fbm3D, ridgedFbm3D, smoothstep, mixColor, hexToRgb, mulberry32 } from '../utils/noise.js';

// Evaluates equirectangular pixel (u, v) on unit sphere so textures NEVER have a seam!
function uvToSphere(u, v) {
  const phi = u * Math.PI * 2;
  const theta = v * Math.PI;
  const sinT = Math.sin(theta);
  return [sinT * Math.cos(phi), Math.cos(theta), sinT * Math.sin(phi)];
}

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function createTextureFromCanvas(canvas, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Fast crater field helper on sphere unit vectors
function makeCraters(count, seed, minR = 0.05, maxR = 0.22) {
  const rng = mulberry32(seed);
  const craters = [];
  for (let i = 0; i < count; i++) {
    const z = rng() * 2 - 1;
    const phi = rng() * Math.PI * 2;
    const rxy = Math.sqrt(Math.max(0, 1 - z * z));
    craters.push({
      x: rxy * Math.cos(phi),
      y: z,
      z: rxy * Math.sin(phi),
      r: minR + Math.pow(rng(), 2.2) * (maxR - minR),
      depth: 0.4 + rng() * 0.6,
    });
  }
  return craters;
}

function evalCraters(sx, sy, sz, craters) {
  let h = 0;
  for (let i = 0; i < craters.length; i++) {
    const c = craters[i];
    const dx = sx - c.x;
    const dy = sy - c.y;
    const dz = sz - c.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const r = c.r;
    if (d2 < r * r * 1.9) {
      const d = Math.sqrt(d2) / r;
      if (d < 0.78) {
        h -= (1 - (d / 0.78) * (d / 0.78)) * 0.5 * c.depth;
      } else if (d < 1.35) {
        const t = (d - 0.78) / 0.57;
        h += Math.sin(t * Math.PI) * 0.26 * c.depth;
      }
    }
  }
  return h;
}

const textureCache = new Map();

export function getPlanetTextures(id, variant = 'default') {
  const key = `${id}:${variant}`;
  if (textureCache.has(key)) return textureCache.get(key);

  let result;
  if (id === 'earth') result = genEarth();
  else if (id === 'mars') result = genMars();
  else if (id === 'mercury') result = genCratered('mercury', 512, 256, '#968f88', '#5e5852', '#c8c0b8', 11, 70);
  else if (id === 'moon') result = genMoon();
  else if (id === 'venus') result = genVenus();
  else if (id === 'jupiter') result = genJupiter();
  else if (id === 'saturn') result = genSaturn();
  else if (id === 'uranus') result = genIceGiant('uranus', '#88dce2', '#64bfc8', '#b0f0f2', 41, false);
  else if (id === 'neptune') result = genIceGiant('neptune', '#3263d4', '#1d41a3', '#8cc2ff', 53, true);
  else if (id === 'pluto') result = genPluto();
  else if (id === 'phobos') result = genCratered('phobos', 256, 128, '#7a695c', '#4a3d34', '#9e8b7c', 77, 45);
  else if (id === 'io') result = genIo();
  else if (id === 'europa') result = genEuropa();
  else if (id === 'ganymede') result = genCratered('ganymede', 384, 192, '#a3998d', '#5c554d', '#cfc7bc', 91, 55);
  else if (id === 'titan') result = genTitan();
  else if (id === 'kepler22b') result = genKepler22b(variant === 'default' ? 'ocean' : variant);
  else result = genCratered(id, 256, 128, '#888888', '#555555', '#bbbbbb', 19, 30);

  textureCache.set(key, result);
  return result;
}

function genEarth() {
  const w = 768;
  const h = 384;
  const colC = makeCanvas(w, h);
  const bumpC = makeCanvas(w, h);
  const roughC = makeCanvas(w, h);
  const nightC = makeCanvas(w, h);
  const cloudC = makeCanvas(w, h);

  const cCtx = colC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');
  const nCtx = nightC.getContext('2d');
  const clCtx = cloudC.getContext('2d');

  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);
  const nImg = nCtx.createImageData(w, h);
  const clImg = clCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = Math.abs(v - 0.5) * 2; // 0 equator, 1 pole
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;

      const cont = fbm3D(sx * 2.15 + 0.6, sy * 2.15 - 0.2, sz * 2.15 + 0.3, 6, 101);
      const detail = fbm3D(sx * 7.5, sy * 7.5, sz * 7.5, 4, 202);
      const elev = cont * 0.8 + detail * 0.2;
      const polarIce = smoothstep(0.76, 0.89, lat + (detail - 0.5) * 0.14);

      let rgb;
      let bump = 128;
      let rough = 220;
      let nightR = 0, nightG = 0, nightB = 0;

      if (elev < 0.515) {
        // Oceans
        const depth = clamp((0.515 - elev) / 0.28, 0, 1);
        rgb = mixColor([28, 128, 178], [7, 32, 82], Math.pow(depth, 0.72));
        rough = 72; // glossy specular reflection!
        bump = 110;
      } else {
        const landH = clamp((elev - 0.515) / 0.34, 0, 1);
        const moisture = fbm3D(sx * 3.4 - 2.1, sy * 3.4 + 1.1, sz * 3.4, 4, 303);
        const desertMask = smoothstep(0.14, 0.35, lat) * (1 - smoothstep(0.45, 0.62, lat)) * smoothstep(0.32, 0.56, 1 - moisture);
        const forest = mixColor([48, 108, 52], [28, 74, 38], detail);
        const desert = mixColor([198, 172, 118], [164, 122, 74], detail);
        const mtn = mixColor([122, 112, 102], [238, 242, 248], smoothstep(0.62, 0.9, landH));
        rgb = mixColor(forest, desert, desertMask);
        rgb = mixColor(rgb, mtn, smoothstep(0.42, 0.78, landH));
        bump = Math.round(132 + landH * 115);
        rough = 228;

        // Subtle warm coastal city lights cluster on low-mid lands
        if (landH < 0.24 && lat < 0.68) {
          const city = fbm3D(sx * 24, sy * 24, sz * 24, 3, 555);
          if (city > 0.69) {
            const intensity = smoothstep(0.69, 0.85, city);
            nightR = Math.round(255 * intensity);
            nightG = Math.round(205 * intensity);
            nightB = Math.round(125 * intensity);
          }
        }
      }

      if (polarIce > 0.01) {
        rgb = mixColor(rgb, [235, 242, 250], polarIce);
        rough = Math.round(rough * (1 - polarIce) + 195 * polarIce);
        bump = Math.round(bump * (1 - polarIce) + 150 * polarIce);
        nightR *= 1 - polarIce;
        nightG *= 1 - polarIce;
        nightB *= 1 - polarIce;
      }

      cImg.data[idx] = rgb[0];
      cImg.data[idx + 1] = rgb[1];
      cImg.data[idx + 2] = rgb[2];
      cImg.data[idx + 3] = 255;

      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bump;
      bImg.data[idx + 3] = 255;

      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      nImg.data[idx] = nightR;
      nImg.data[idx + 1] = nightG;
      nImg.data[idx + 2] = nightB;
      nImg.data[idx + 3] = 255;

      // Cloud swirls
      const warp = fbm3D(sx * 2.5, sy * 2.5, sz * 2.5, 3, 808) * 0.65;
      const cl = fbm3D(sx * 4.2 + warp, sy * 4.2 - warp * 0.5, sz * 4.2 + warp, 5, 909);
      const alpha = Math.round(smoothstep(0.49, 0.78, cl) * 230);
      clImg.data[idx] = 246;
      clImg.data[idx + 1] = 250;
      clImg.data[idx + 2] = 255;
      clImg.data[idx + 3] = alpha;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);
  clCtx.putImageData(clImg, 0, 0);

  return {
    map: createTextureFromCanvas(colC, true),
    bumpMap: createTextureFromCanvas(bumpC, false),
    roughnessMap: createTextureFromCanvas(roughC, false),
    emissiveMap: createTextureFromCanvas(nightC, true),
    cloudMap: createTextureFromCanvas(cloudC, true),
    bumpScale: 0.045,
  };
}

function genMars() {
  const w = 640;
  const h = 320;
  const colC = makeCanvas(w, h);
  const bumpC = makeCanvas(w, h);
  const cCtx = colC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const craters = makeCraters(50, 444, 0.04, 0.16);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = Math.abs(v - 0.5) * 2;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;

      const base = fbm3D(sx * 2.8, sy * 2.8, sz * 2.8, 5, 17);
      const fine = fbm3D(sx * 10, sy * 10, sz * 10, 3, 29);
      const cr = evalCraters(sx, sy, sz, craters);

      // Subtle Valles Marineris equatorial gash
      const marineris = Math.exp(-Math.pow((v - 0.54) / 0.022, 2)) * Math.exp(-Math.pow((u - 0.42) / 0.1, 2)) * -0.45;
      const hVal = clamp(base * 0.72 + fine * 0.28 + cr * 0.45 + marineris, 0, 1);

      let rgb = mixColor([118, 56, 36], [214, 128, 76], hVal);
      rgb = mixColor(rgb, [82, 40, 28], smoothstep(0.62, 0.9, fbm3D(sx * 3.5 + 1.2, sy * 3.5, sz * 3.5, 4, 88)) * 0.55);

      const iceCap = smoothstep(0.86, 0.94, lat + (fine - 0.5) * 0.08);
      rgb = mixColor(rgb, [238, 228, 220], iceCap);

      cImg.data[idx] = rgb[0];
      cImg.data[idx + 1] = rgb[1];
      cImg.data[idx + 2] = rgb[2];
      cImg.data[idx + 3] = 255;

      const b = Math.round(clamp(hVal, 0, 1) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = b;
      bImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: createTextureFromCanvas(colC, true),
    bumpMap: createTextureFromCanvas(bumpC, false),
    bumpScale: 0.055,
  };
}

function genMoon() {
  const w = 512;
  const h = 256;
  const colC = makeCanvas(w, h);
  const bumpC = makeCanvas(w, h);
  const cCtx = colC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const craters = makeCraters(95, 707, 0.03, 0.18);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const maria = fbm3D(sx * 2.2, sy * 2.2, sz * 2.2, 4, 313);
      const rough = fbm3D(sx * 9, sy * 9, sz * 9, 4, 419);
      const cr = evalCraters(sx, sy, sz, craters);
      const isMaria = smoothstep(0.46, 0.54, maria);
      const val = clamp(mixColor([96, 96, 100], [182, 180, 176], isMaria)[0] / 255 + (rough - 0.5) * 0.16 + cr * 0.35, 0.18, 0.96);
      const rgb = [Math.round(val * 242), Math.round(val * 240), Math.round(val * 236)];
      cImg.data[idx] = rgb[0];
      cImg.data[idx + 1] = rgb[1];
      cImg.data[idx + 2] = rgb[2];
      cImg.data[idx + 3] = 255;
      const b = Math.round(clamp(0.5 + cr * 0.8 + (rough - 0.5) * 0.35, 0, 1) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = b;
      bImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: createTextureFromCanvas(colC, true),
    bumpMap: createTextureFromCanvas(bumpC, false),
    bumpScale: 0.06,
  };
}

function genCratered(name, w, h, lightHex, darkHex, rimHex, seed, craterCount) {
  const colC = makeCanvas(w, h);
  const bumpC = makeCanvas(w, h);
  const cCtx = colC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const light = hexToRgb(lightHex);
  const dark = hexToRgb(darkHex);
  const rim = hexToRgb(rimHex);
  const craters = makeCraters(craterCount, seed * 13 + 7, 0.035, 0.19);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const n = fbm3D(sx * 3.5, sy * 3.5, sz * 3.5, 5, seed);
      const cr = evalCraters(sx, sy, sz, craters);
      let rgb = mixColor(dark, light, clamp(n + cr * 0.4, 0, 1));
      if (cr > 0.06) rgb = mixColor(rgb, rim, clamp(cr * 1.8, 0, 0.7));
      cImg.data[idx] = rgb[0];
      cImg.data[idx + 1] = rgb[1];
      cImg.data[idx + 2] = rgb[2];
      cImg.data[idx + 3] = 255;
      const b = Math.round(clamp(0.5 + (n - 0.5) * 0.4 + cr * 0.9, 0, 1) * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = b;
      bImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: createTextureFromCanvas(colC, true),
    bumpMap: createTextureFromCanvas(bumpC, false),
    bumpScale: 0.05,
  };
}

function genVenus() {
  const w = 512;
  const h = 256;
  const colC = makeCanvas(w, h);
  const ctx = colC.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const swirl = fbm3D(sx * 2.4, sy * 4.5, sz * 2.4, 5, 61);
      const band = Math.sin((v * 8.5 + swirl * 1.9) * Math.PI) * 0.5 + 0.5;
      const rgb = mixColor([184, 128, 72], [244, 214, 162], band * 0.65 + swirl * 0.35);
      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { map: createTextureFromCanvas(colC, true) };
}

function genJupiter() {
  const w = 768;
  const h = 384;
  const colC = makeCanvas(w, h);
  const ctx = colC.getContext('2d');
  const img = ctx.createImageData(w, h);

  const palette = [
    [138, 118, 96],
    [228, 206, 174],
    [186, 118, 76],
    [240, 224, 198],
    [164, 96, 62],
    [216, 192, 160],
    [148, 86, 56],
    [232, 214, 188],
    [176, 134, 98],
    [118, 108, 96],
  ];

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;

      const turb = fbm3D(sx * 3.8, sy * 11.0, sz * 3.8, 5, 131);
      const eddy = fbm3D(sx * 9.0 + turb * 0.5, sy * 18.0, sz * 9.0, 3, 137);
      const warpedV = clamp(v + (turb - 0.5) * 0.055 + (eddy - 0.5) * 0.018, 0, 0.999);

      const pos = warpedV * (palette.length - 1);
      const i0 = Math.floor(pos);
      const i1 = Math.min(palette.length - 1, i0 + 1);
      let rgb = mixColor(palette[i0], palette[i1], pos - i0);
      rgb = mixColor(rgb, [242, 232, 212], (eddy - 0.5) * 0.25);

      // Iconic Great Red Spot!
      const du = (u - 0.62) * 1.0;
      const dv = (v - 0.64) * 2.15;
      const d = Math.sqrt(du * du + dv * dv);
      if (d < 0.068) {
        const spot = smoothstep(0.068, 0.015, d);
        const swirlR = Math.sin(d * 145 + Math.atan2(dv, du) * 2.0 + turb * 4.0) * 0.5 + 0.5;
        const spotCol = mixColor([168, 62, 42], [224, 118, 72], swirlR);
        rgb = mixColor(rgb, spotCol, spot * 0.94);
      }

      // Polar darkening with subtle bluish-gray storm haze
      const polar = smoothstep(0.76, 0.98, Math.abs(v - 0.5) * 2);
      rgb = mixColor(rgb, [108, 102, 98], polar * 0.65);

      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { map: createTextureFromCanvas(colC, true) };
}

function genSaturn() {
  const w = 640;
  const h = 320;
  const colC = makeCanvas(w, h);
  const ctx = colC.getContext('2d');
  const img = ctx.createImageData(w, h);

  const palette = [
    [152, 144, 118],
    [214, 194, 152],
    [194, 168, 122],
    [234, 218, 180],
    [186, 158, 110],
    [224, 206, 164],
    [198, 174, 128],
    [146, 138, 112],
  ];

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const turb = fbm3D(sx * 3.0, sy * 10.0, sz * 3.0, 4, 211);
      const wv = clamp(v + (turb - 0.5) * 0.025, 0, 0.999);
      const pos = wv * (palette.length - 1);
      const i0 = Math.floor(pos);
      const i1 = Math.min(palette.length - 1, i0 + 1);
      const rgb = mixColor(palette[i0], palette[i1], pos - i0);
      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { map: createTextureFromCanvas(colC, true) };
}

function genIceGiant(name, baseHex, bandHex, streakHex, seed, withStreaks) {
  const w = 512;
  const h = 256;
  const colC = makeCanvas(w, h);
  const ctx = colC.getContext('2d');
  const img = ctx.createImageData(w, h);
  const base = hexToRgb(baseHex);
  const band = hexToRgb(bandHex);
  const streak = hexToRgb(streakHex);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const n = fbm3D(sx * 2.5, sy * 7.0, sz * 2.5, 4, seed);
      const b = Math.sin((v * (withStreaks ? 9 : 4.5) + n * 0.45) * Math.PI) * 0.5 + 0.5;
      let rgb = mixColor(band, base, b * 0.72 + n * 0.28);

      if (withStreaks) {
        const cirrus = fbm3D(sx * 12, sy * 36, sz * 12, 3, seed + 23);
        const mask = smoothstep(0.68, 0.85, cirrus) * 0.55;
        rgb = mixColor(rgb, streak, mask);

        // Subtle Great Dark Spot on Neptune
        const du = u - 0.35;
        const dv = (v - 0.6) * 2.2;
        const d = Math.sqrt(du * du + dv * dv);
        if (d < 0.055) {
          rgb = mixColor(rgb, [16, 36, 112], smoothstep(0.055, 0.01, d) * 0.78);
        }
      }

      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { map: createTextureFromCanvas(colC, true) };
}

function genPluto() {
  const w = 512;
  const h = 256;
  const colC = makeCanvas(w, h);
  const bumpC = makeCanvas(w, h);
  const cCtx = colC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const n = fbm3D(sx * 3.0, sy * 3.0, sz * 3.0, 5, 613);
      let rgb = mixColor([118, 86, 68], [202, 178, 152], n);

      // Tombaugh Regio ("Heart" plain!)
      const hx = (u - 0.5) * 6.5;
      const hy = (v - 0.48) * -6.5;
      const heart = Math.pow(hx * hx + hy * hy - 0.55, 3) - hx * hx * Math.pow(hy + 0.15, 3);
      if (heart < 0.08) {
        const mask = smoothstep(0.08, -0.15, heart);
        rgb = mixColor(rgb, [236, 226, 212], mask * 0.9);
      }

      cImg.data[idx] = rgb[0];
      cImg.data[idx + 1] = rgb[1];
      cImg.data[idx + 2] = rgb[2];
      cImg.data[idx + 3] = 255;
      const b = Math.round(n * 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = b;
      bImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: createTextureFromCanvas(colC, true),
    bumpMap: createTextureFromCanvas(bumpC, false),
    bumpScale: 0.04,
  };
}

function genIo() {
  const w = 384;
  const h = 192;
  const colC = makeCanvas(w, h);
  const ctx = colC.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const n = fbm3D(sx * 4.5, sy * 4.5, sz * 4.5, 4, 733);
      const vol = ridgedFbm3D(sx * 6, sy * 6, sz * 6, 3, 739);
      let rgb = mixColor([204, 152, 42], [242, 226, 98], n);
      if (vol > 0.72) rgb = mixColor(rgb, [138, 52, 22], smoothstep(0.72, 0.88, vol));
      if (vol > 0.88) rgb = mixColor(rgb, [24, 18, 16], 0.85);
      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { map: createTextureFromCanvas(colC, true) };
}

function genEuropa() {
  const w = 384;
  const h = 192;
  const colC = makeCanvas(w, h);
  const ctx = colC.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const ice = fbm3D(sx * 3.5, sy * 3.5, sz * 3.5, 4, 811);
      const cracks = ridgedFbm3D(sx * 6.5, sy * 6.5, sz * 6.5, 4, 821);
      let rgb = mixColor([198, 206, 214], [238, 236, 230], ice);
      const lineMask = smoothstep(0.78, 0.93, cracks);
      rgb = mixColor(rgb, [156, 98, 66], lineMask * 0.85);
      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { map: createTextureFromCanvas(colC, true) };
}

function genTitan() {
  const w = 384;
  const h = 192;
  const colC = makeCanvas(w, h);
  const ctx = colC.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const n = fbm3D(sx * 2.2, sy * 3.8, sz * 2.2, 4, 911);
      const rgb = mixColor([184, 118, 46], [232, 178, 92], n * 0.5 + (1 - Math.abs(v - 0.5) * 2) * 0.5);
      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { map: createTextureFromCanvas(colC, true) };
}

function genKepler22b(model) {
  const w = 640;
  const h = 320;
  const colC = makeCanvas(w, h);
  const cloudC = makeCanvas(w, h);
  const ctx = colC.getContext('2d');
  const clCtx = cloudC.getContext('2d');
  const img = ctx.createImageData(w, h);
  const clImg = clCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = Math.abs(v - 0.5) * 2;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const [sx, sy, sz] = uvToSphere(u, v);
      const idx = (y * w + x) * 4;
      const n = fbm3D(sx * 2.6, sy * 2.6, sz * 2.6, 5, 1021);
      const fine = fbm3D(sx * 8, sy * 8, sz * 8, 3, 1031);

      let rgb;
      if (model === 'ocean') {
        rgb = mixColor([10, 74, 128], [32, 188, 204], clamp(n * 0.8 + fine * 0.2, 0, 1));
        rgb = mixColor(rgb, [215, 240, 250], smoothstep(0.84, 0.96, lat) * 0.75);
      } else if (model === 'rocky') {
        const elev = n * 0.75 + fine * 0.25;
        if (elev < 0.44) rgb = mixColor([12, 62, 104], [24, 126, 152], elev / 0.44);
        else rgb = mixColor([78, 118, 68], [156, 118, 86], smoothstep(0.44, 0.85, elev));
        rgb = mixColor(rgb, [225, 232, 238], smoothstep(0.82, 0.94, lat));
      } else {
        // Mini-Neptune banded purple/cyan envelope
        const turb = fbm3D(sx * 3.5, sy * 10, sz * 3.5, 4, 1051);
        const band = Math.sin((v * 7.5 + turb * 1.1) * Math.PI) * 0.5 + 0.5;
        rgb = mixColor([48, 88, 168], [116, 206, 224], band * 0.7 + turb * 0.3);
        rgb = mixColor(rgb, [142, 110, 212], smoothstep(0.68, 0.92, turb) * 0.45);
      }

      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 255;

      const cl = fbm3D(sx * 4.5 + n * 0.5, sy * 4.5, sz * 4.5, 4, 1061);
      clImg.data[idx] = 235;
      clImg.data[idx + 1] = 248;
      clImg.data[idx + 2] = 255;
      clImg.data[idx + 3] = model === 'gas' ? 0 : Math.round(smoothstep(0.5, 0.82, cl) * 185);
    }
  }
  ctx.putImageData(img, 0, 0);
  clCtx.putImageData(clImg, 0, 0);
  return {
    map: createTextureFromCanvas(colC, true),
    cloudMap: createTextureFromCanvas(cloudC, true),
  };
}

// Radial ring texture for Saturn & Uranus (Cassini Division, Encke Gap, inner C ring!)
export function getRingTexture(faint = false) {
  const key = faint ? 'ring:uranus' : 'ring:saturn';
  if (textureCache.has(key)) return textureCache.get(key);

  const size = 512;
  const c = makeCanvas(size, 32);
  const ctx = c.getContext('2d');
  const rng = mulberry32(faint ? 99 : 42);

  for (let x = 0; x < size; x++) {
    const t = x / (size - 1); // 0 inner, 1 outer
    let alpha = 0;
    let rgb = [220, 204, 174];

    if (faint) {
      // Uranus narrow dark icy rings
      const bands = [0.2, 0.36, 0.52, 0.68, 0.85, 0.94];
      for (const b of bands) {
        alpha += Math.exp(-Math.pow((t - b) / 0.018, 2)) * 0.32;
      }
      rgb = [170, 212, 224];
    } else {
      const fine = 0.72 + Math.sin(t * 280) * 0.14 + Math.sin(t * 72) * 0.1 + (rng() - 0.5) * 0.12;
      // C ring (0.04–0.24 translucent)
      if (t > 0.04 && t < 0.24) {
        alpha = 0.24 * fine;
        rgb = [168, 152, 130];
      }
      // B ring (0.24–0.62 bright dense icy gold)
      else if (t >= 0.24 && t < 0.61) {
        alpha = 0.92 * fine;
        rgb = mixColor([228, 212, 182], [202, 176, 136], Math.sin(t * 45) * 0.5 + 0.5);
      }
      // Cassini Division gap (0.61–0.675!)
      else if (t >= 0.61 && t < 0.675) {
        alpha = 0.06;
        rgb = [90, 82, 72];
      }
      // A ring (0.675–0.94)
      else if (t >= 0.675 && t < 0.94) {
        alpha = 0.68 * fine;
        rgb = mixColor([212, 198, 174], [186, 172, 150], Math.sin(t * 90) * 0.5 + 0.5);
        // Encke gap!
        if (t > 0.875 && t < 0.892) alpha = 0.04;
      }
    }

    alpha = clamp(alpha, 0, 1);
    ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, 32);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

// Soft radial glow texture for Sun corona & stars
export function getGlowTexture(innerHex = '#ffffff', midHex = '#ffbe55', outerHex = 'rgba(255,90,0,0)') {
  const key = `glow:${innerHex}:${midHex}`;
  if (textureCache.has(key)) return textureCache.get(key);
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, innerHex);
  grad.addColorStop(0.28, midHex);
  grad.addColorStop(0.6, outerHex.includes('rgba') ? outerHex : outerHex);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(key, tex);
  return tex;
}
