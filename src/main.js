import { BODIES, MOONS, getBodyById } from './data/planets.js';
import { SolarEngine } from './three/solarEngine.js';
import { SurfaceEngine } from './three/surfaceEngine.js';
import { GalaxyEngine } from './three/galaxyEngine.js';
import { soundEngine } from './utils/audio.js';

// Grab DOM refs
const sceneCanvas = document.getElementById('scene-canvas');
const surfaceCanvas = document.getElementById('surface-canvas');
const galaxyCanvas = document.getElementById('galaxy-canvas');
const fxOverlay = document.getElementById('fx-overlay');
const labelsLayer = document.getElementById('labels-layer');
const topBar = document.getElementById('top-bar');
const bottomDock = document.getElementById('bottom-dock');
const spaceHint = document.getElementById('space-hint');
const trueScaleBanner = document.getElementById('true-scale-banner');

const infoPanel = document.getElementById('info-panel');
const infoTypeBadge = document.getElementById('info-type-badge');
const infoName = document.getElementById('info-name');
const infoTagline = document.getElementById('info-tagline');
const infoStats = document.getElementById('info-stats');
const infoAtmoBar = document.getElementById('info-atmo-bar');
const infoAtmoLegend = document.getElementById('info-atmo-legend');
const infoSurfaceNote = document.getElementById('info-surface-note');
const infoWeightCalc = document.getElementById('info-weight-calc');
const infoRealityNote = document.getElementById('info-reality-note');
const infoMoonsSection = document.getElementById('info-moons-section');
const infoMoonsList = document.getElementById('info-moons-list');

const keplerHypBox = document.getElementById('kepler-hyp-box');
const keplerHypDesc = document.getElementById('kepler-hyp-desc');
const cutawayLegend = document.getElementById('cutaway-legend');
const cutawayLayersList = document.getElementById('cutaway-layers-list');

const btnScaleExplore = document.getElementById('btn-scale-explore');
const btnScaleTrue = document.getElementById('btn-scale-true');
const btnToggleOrbits = document.getElementById('btn-toggle-orbits');
const btnToggleLabels = document.getElementById('btn-toggle-labels');
const btnToggleAudio = document.getElementById('btn-toggle-audio');
const btnOpenGalaxy = document.getElementById('btn-open-galaxy');
const btnOverview = document.getElementById('btn-overview');
const btnCloseInfo = document.getElementById('btn-close-info');
const btnLand = document.getElementById('btn-land');
const btnLandText = document.getElementById('btn-land-text');
const btnCutaway = document.getElementById('btn-cutaway');
const btnPlayPause = document.getElementById('btn-play-pause');
const speedSlider = document.getElementById('speed-slider');
const speedLabel = document.getElementById('speed-label');
const simDateDisplay = document.getElementById('sim-date-display');
const planetRail = document.getElementById('planet-rail');

// Surface HUD
const surfaceHud = document.getElementById('surface-hud');
const surfaceModeBadge = document.getElementById('surface-mode-badge');
const surfaceTitle = document.getElementById('surface-title');
const surfaceSubtitle = document.getElementById('surface-subtitle');
const btnSurfaceDay = document.getElementById('btn-surface-day');
const btnSurfaceSunset = document.getElementById('btn-surface-sunset');
const btnSurfaceNight = document.getElementById('btn-surface-night');
const btnCamThird = document.getElementById('btn-cam-third');
const btnCamFirst = document.getElementById('btn-cam-first');
const surfaceReticle = document.getElementById('surface-reticle');
const btnExitSurface = document.getElementById('btn-exit-surface');

const teleAltLabel = document.getElementById('tele-alt-label');
const teleAlt = document.getElementById('tele-alt');
const teleGrav = document.getElementById('tele-grav');
const teleTemp = document.getElementById('tele-temp');
const telePress = document.getElementById('tele-press');
const teleWind = document.getElementById('tele-wind');
const teleSun = document.getElementById('tele-sun');
const phaseBox = document.getElementById('phase-box');
const telePhase = document.getElementById('tele-phase');
const teleDensity = document.getElementById('tele-density');
const teleHullPct = document.getElementById('tele-hull-pct');
const teleHullBar = document.getElementById('tele-hull-bar');
const surfaceSurvivalText = document.getElementById('surface-survival-text');

const descentToast = document.getElementById('descent-toast');
const toastDepthTag = document.getElementById('toast-depth-tag');
const toastTitle = document.getElementById('toast-title');
const toastBody = document.getElementById('toast-body');
const depthScrubberPanel = document.getElementById('depth-scrubber-panel');
const depthSlider = document.getElementById('depth-slider');
const scrubberMarkers = document.getElementById('scrubber-markers');

const solidControls = document.getElementById('solid-controls');
const gasControls = document.getElementById('gas-controls');
const btnJump = document.getElementById('btn-jump');
const jumpResult = document.getElementById('jump-result');
const btnDropProbe = document.getElementById('btn-drop-probe');
const btnResetDrop = document.getElementById('btn-reset-drop');
const dropStatus = document.getElementById('drop-status');

// Galaxy HUD
const galaxyHud = document.getElementById('galaxy-hud');
const galaxyBadge = document.getElementById('galaxy-badge');
const galaxyTitle = document.getElementById('galaxy-title');
const galaxySubtitle = document.getElementById('galaxy-subtitle');
const btnGalFull = document.getElementById('btn-gal-full');
const btnGalEdge = document.getElementById('btn-gal-edge');
const btnGalBh = document.getElementById('btn-gal-bh');
const btnGalHelical = document.getElementById('btn-gal-helical');
const btnExitGalaxy = document.getElementById('btn-exit-galaxy');
const galBobVal = document.getElementById('gal-bob-val');
const galStoryText = document.getElementById('gal-story-text');
const galFunFact = document.getElementById('gal-fun-fact');
const btnGalPlay = document.getElementById('btn-gal-play');
const galTimeDisplay = document.getElementById('gal-time-display');
const galSpeedSlider = document.getElementById('gal-speed-slider');
const galSpeedLabel = document.getElementById('gal-speed-label');

let selectedBodyId = null;
let keplerModel = 'ocean';
let cutawayOn = false;
let toastTimeout = null;
const epochMs = new Date('2026-12-25T00:00:00Z').getTime();

// Build bottom quick-jump planet rail
for (const body of BODIES) {
  const btn = document.createElement('button');
  btn.className = 'rail-btn' + (body.isExoplanet ? ' exo' : '');
  btn.dataset.id = body.id;
  btn.innerHTML = `
    <span class="rail-orb" style="background:radial-gradient(circle at 32% 32%, #ffffffaa, ${body.color} 55%, #00000088)"></span>
    <span class="rail-name">${body.isExoplanet ? 'Kepler-22b*' : body.name}</span>
  `;
  btn.addEventListener('click', () => selectBody(body.id));
  planetRail.appendChild(btn);
}

// Initialize 3D engines
const solarEngine = new SolarEngine(sceneCanvas, labelsLayer, {
  onSelectBody: (id) => selectBody(id),
  onTick: (simDays) => {
    const d = new Date(epochMs + simDays * 86400000);
    simDateDisplay.textContent = d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  },
});

const surfaceEngine = new SurfaceEngine(surfaceCanvas, fxOverlay, {
  onTelemetry: (t) => updateSurfaceTelemetry(t),
  onJumpResult: (heightM, airSec, g) => {
    const earthRatio = heightM / 0.52;
    jumpResult.textContent = `${heightM.toFixed(2)} m high (${earthRatio.toFixed(1)}× Earth!) • ${airSec.toFixed(2)}s airtime`;
  },
  onMilestone: (layer) => showDescentToast(layer),
});

const galaxyEngine = new GalaxyEngine(galaxyCanvas, {
  onTelemetry: (t) => {
    galTimeDisplay.textContent = `${t.simMyr.toFixed(1)} Myr • ${t.cosmicYears.toFixed(2)} Galactic Years`;
    galBobVal.textContent = `${t.planeOffsetLy >= 0 ? '+' : ''}${Math.round(t.planeOffsetLy)} ly`;
  },
});

const GALAXY_STORIES = {
  galaxy: {
    badge: 'Barred Spiral Galaxy • 105,700 Light-Years',
    title: 'Milky Way Galaxy',
    sub: '100–400 billion stars rotating around Sagittarius A* supermassive black hole',
    story: 'Watch the glowing cyan marker in the Orion Spur! Our entire Solar System rides along the spinning spiral arms at 828,000 km/h (230 km/s), taking ~230 million Earth years to complete one lap.',
    fact: '<strong>Mind-Blowing Fact:</strong> Earth is 4.5 billion years old — that means it has only completed <strong>~20 Galactic Years</strong> around the Milky Way! Last time we were at this exact spot, early dinosaurs were roaming Earth.',
  },
  edge: {
    badge: 'Side Profile • Thin Galactic Disk (~1,000 ly thick)',
    title: 'Milky Way — Edge-On',
    sub: 'Our Solar System gently bobs up & down through the disk like a horse on a carousel',
    story: 'From the side, the Milky Way is thinner than a pancake compared to its width! Every ~65 million years, our Solar System weaves slightly above and below the bright star-packed plane (exaggerated slightly here so you can watch it bob!).',
    fact: '<strong>Galactic Carousel:</strong> We cross directly through the dense middle plane of the Milky Way roughly every 32–35 million years, moving ~230 light-years above and below it.',
  },
  blackhole: {
    badge: 'Supermassive Black Hole • 4.3 Million Solar Masses',
    title: 'Sagittarius A* (Sgr A*)',
    sub: 'Gravity anchor in the heart of our galaxy, 26,670 light-years away',
    story: 'Not even light can escape the pitch-black Event Horizon! Around it swirls blazing plasma bent over and under the shadow by extreme curved spacetime. The tiny bright dots racing past are real-inspired “S-stars” whipped around at thousands of km/s!',
    fact: '<strong>Did You Know?</strong> The real star S2 slingshots past Sgr A* at <strong>7,600 km/s</strong> — roughly 2.5% the speed of light! It was photographed indirectly by the Event Horizon Telescope in 2022.',
  },
  helical: {
    badge: 'True 3D Motion • 60° Galactic Tilt',
    title: 'Sun & Earth Helical Corkscrew',
    sub: 'Earth doesn’t just go in circles — it spirals forward through the Milky Way!',
    story: 'Because the Solar System is tilted ~60° relative to our path around the galaxy, as the Sun streaks forward (cyan arrow = 230 km/s), Earth and the other planets trace out a giant glowing 3D corkscrew helix behind it!',
    fact: '<strong>Every Second You Move:</strong> You’re spinning with Earth (~0.46 km/s), orbiting the Sun (30 km/s), AND hurtling around the Milky Way (230 km/s) — over <strong>828,000 km/h</strong> even while sitting still!',
  },
};

function setGalaxyView(mode) {
  soundEngine.playClick();
  const s = GALAXY_STORIES[mode];
  galaxyBadge.textContent = s.badge;
  galaxyTitle.textContent = s.title;
  galaxySubtitle.textContent = s.sub;
  galStoryText.textContent = s.story;
  galFunFact.innerHTML = s.fact;
  [btnGalFull, btnGalEdge, btnGalBh, btnGalHelical].forEach((b) => b.classList.remove('active'));
  if (mode === 'galaxy') btnGalFull.classList.add('active');
  if (mode === 'edge') btnGalEdge.classList.add('active');
  if (mode === 'blackhole') btnGalBh.classList.add('active');
  if (mode === 'helical') btnGalHelical.classList.add('active');
  galaxyEngine.setViewMode(mode);
}

function enterGalaxyMode() {
  soundEngine.playClick();
  if (surfaceEngine.active) exitSurfaceMode();
  solarEngine.paused = true;
  labelsLayer.style.display = 'none';
  topBar.classList.add('hidden');
  bottomDock.classList.add('hidden');
  infoPanel.classList.add('hidden');
  spaceHint.classList.add('hidden');
  trueScaleBanner.classList.add('hidden');

  galaxyHud.classList.remove('hidden');
  galaxyEngine.enter();
  setGalaxyView('galaxy');
}

function exitGalaxyMode() {
  soundEngine.playClick();
  galaxyEngine.exit();
  galaxyHud.classList.add('hidden');

  solarEngine.paused = false;
  labelsLayer.style.display = solarEngine.showLabels ? 'block' : 'none';
  topBar.classList.remove('hidden');
  bottomDock.classList.remove('hidden');
  spaceHint.classList.remove('hidden');
  if (selectedBodyId) infoPanel.classList.remove('hidden');
  trueScaleBanner.classList.toggle('hidden', solarEngine.scaleMode !== 'true');
}

function updateActiveRail(id) {
  document.querySelectorAll('.rail-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.id === id);
  });
}

function selectBody(id) {
  const body = getBodyById(id);
  if (!body) return;
  soundEngine.playClick();
  selectedBodyId = id;
  cutawayOn = false;
  btnCutaway.classList.remove('active');
  cutawayLegend.classList.add('hidden');

  solarEngine.focusBody(id);
  updateActiveRail(body.parentId || id);
  btnOverview.classList.remove('hidden');
  renderInfoPanel(body);
}

function renderInfoPanel(body) {
  infoPanel.classList.remove('hidden');
  infoTypeBadge.textContent = body.type;
  infoTypeBadge.className = 'badge ' + (body.badgeClass || '');
  infoName.textContent = body.name;
  infoTagline.textContent = body.tagline;

  const isKeplerGas = body.id === 'kepler22b' && keplerModel === 'gas';
  if (isKeplerGas) {
    btnLandText.textContent = 'Fall Into Kepler-22b!';
  } else {
    btnLandText.textContent = body.surface.landingLabel || 'Land on Surface';
  }

  // Kepler-22b hypothesis picker
  if (body.id === 'kepler22b') {
    keplerHypBox.classList.remove('hidden');
    keplerHypDesc.textContent = body.keplerModels[keplerModel].desc;
  } else {
    keplerHypBox.classList.add('hidden');
  }

  // Key scientific stats
  const gravG = body.id === 'kepler22b' ? body.keplerModels[keplerModel].gravMs2 / 9.81 : body.gravityMs2 / 9.81;
  const gravMs2 = body.id === 'kepler22b' ? body.keplerModels[keplerModel].gravMs2 : body.gravityMs2;
  const earthRad = (body.radiusKm / 6371).toFixed(body.radiusKm < 100 ? 4 : 2);
  const yearStr = body.isStar
    ? '~230M yrs (galactic)'
    : body.orbitPeriodDays >= 730
    ? `${(body.orbitPeriodDays / 365.25).toFixed(1)} yrs`
    : `${body.orbitPeriodDays.toFixed(1)} days`;
  const dayStr =
    Math.abs(body.rotationHours) >= 48
      ? `${(Math.abs(body.rotationHours) / 24).toFixed(1)} d${body.rotationHours < 0 ? ' (retrograde)' : ''}`
      : `${Math.abs(body.rotationHours).toFixed(1)} h${body.rotationHours < 0 ? ' (retrograde)' : ''}`;

  const cards = [
    { label: 'Radius', val: `${body.radiusKm.toLocaleString()} km`, sub: `${earthRad}× Earth` },
    { label: 'Surface Gravity', val: `${gravMs2.toFixed(gravMs2 < 1 ? 3 : 2)} m/s²`, sub: `${gravG.toFixed(2)} g` },
    { label: 'Orbit Period', val: yearStr, sub: body.distanceAU ? `${body.distanceAU} AU` : `${body.distanceMkm} M km` },
    { label: 'Day Length', val: dayStr, sub: `Tilt ${body.axialTiltDeg}°` },
    { label: 'Temperature', val: body.tempDisplay, sub: 'Realistic range' },
    { label: 'Pressure', val: body.pressureDisplay, sub: `Winds: ${body.windDisplay}` },
  ];

  infoStats.innerHTML = cards
    .map(
      (c) => `
      <div class="stat-card">
        <div class="stat-label">${c.label}</div>
        <div class="stat-val">${c.val}</div>
        <div class="stat-sub">${c.sub}</div>
      </div>`
    )
    .join('');

  // Atmosphere stacked bar + legend
  infoAtmoBar.innerHTML = body.atmosphere
    .map((a) => `<div class="atmo-seg" style="width:${a.pct}%;background:${a.color}"></div>`)
    .join('');
  infoAtmoLegend.innerHTML = body.atmosphere
    .map(
      (a) => `<span class="atmo-item"><span class="atmo-swatch" style="background:${a.color}"></span>${a.gas} ${a.pct}%</span>`
    )
    .join('');

  infoSurfaceNote.textContent = body.surfaceNote;

  // Weight & jump comparison for a 40 kg kid (approx 9–12 yr old!)
  const kidWeight = 40;
  const weightHere = kidWeight * gravG;
  const jumpM = (3.2 * 3.2) / (2 * Math.max(0.05, gravMs2));
  const jumpDisplay = body.surface.isGasGiant || isKeplerGas ? 'No floor to push off!' : `${Math.min(jumpM, 999).toFixed(2)} m high`;
  infoWeightCalc.innerHTML = `<strong>Kid Physics Check (40 kg / 88 lb):</strong><br/>Weight here: <strong>${
    weightHere < 1 ? (weightHere * 1000).toFixed(0) + ' g' : weightHere.toFixed(1) + ' kg'
  }</strong> • Jump height: <strong>${jumpDisplay}</strong>`;

  infoRealityNote.textContent = body.realityNote;

  // Interior cutaway legend
  cutawayLayersList.innerHTML = (body.interior || [])
    .slice()
    .reverse()
    .map(
      (l) => `
      <div class="layer-row">
        <span class="layer-swatch" style="background:${l.color}"></span>
        <div>
          <strong>${l.name}</strong>
          <div class="layer-sub">${l.desc}</div>
        </div>
      </div>`
    )
    .join('');

  // Moons chips
  if (body.moons && body.moons.length) {
    infoMoonsSection.classList.remove('hidden');
    infoMoonsList.innerHTML = '';
    for (const mId of body.moons) {
      const m = getBodyById(mId);
      if (!m) continue;
      const chip = document.createElement('button');
      chip.className = 'moon-chip';
      chip.textContent = `● ${m.name}`;
      chip.addEventListener('click', () => selectBody(m.id));
      infoMoonsList.appendChild(chip);
    }
  } else {
    infoMoonsSection.classList.add('hidden');
  }
}

function goOverview() {
  soundEngine.playClick();
  selectedBodyId = null;
  cutawayOn = false;
  btnCutaway.classList.remove('active');
  cutawayLegend.classList.add('hidden');
  infoPanel.classList.add('hidden');
  btnOverview.classList.add('hidden');
  updateActiveRail(null);
  solarEngine.goOverview();
}

function enterSurfaceMode() {
  if (!selectedBodyId) return;
  const body = getBodyById(selectedBodyId);
  if (!body) return;
  soundEngine.playClick();

  const isGas = Boolean(body.surface.isGasGiant || (body.id === 'kepler22b' && keplerModel === 'gas'));

  // Pause space renderer cleanly for crisp 60fps surface mode
  solarEngine.paused = true;
  labelsLayer.style.display = 'none';
  topBar.classList.add('hidden');
  bottomDock.classList.add('hidden');
  infoPanel.classList.add('hidden');
  spaceHint.classList.add('hidden');
  trueScaleBanner.classList.add('hidden');

  surfaceHud.classList.remove('hidden');
  surfaceModeBadge.textContent = isGas ? 'Atmospheric Free-Fall Descent' : 'First-Person Surface Explorer';
  surfaceModeBadge.className = 'badge ' + (isGas ? 'gas' : body.badgeClass || '');
  surfaceTitle.textContent = body.name;
  surfaceSubtitle.textContent =
    body.id === 'kepler22b' ? body.keplerModels[keplerModel].label : body.surface.subtitle;
  if (body.id === 'kepler22b') {
    surfaceSurvivalText.textContent =
      keplerModel === 'gas'
        ? 'No solid surface! Under the Mini-Neptune model, you fall straight through hydrogen-rich clouds into crushing supercritical water & high-pressure Ice VII.'
        : keplerModel === 'rocky'
        ? 'Heavy ~2.4× Earth gravity feels exhausting; thick atmospheric pressure and unknown gases require a heavy suit.'
        : 'Model-dependent! Here you float on an endless global ocean—zero dry continents anywhere to stand on.';
  } else {
    surfaceSurvivalText.textContent = body.surface.survivalText;
  }

  // Toggle Day/Sunset/Night buttons (hidden in gas descent)
  btnSurfaceDay.classList.toggle('hidden', isGas);
  btnSurfaceSunset.classList.toggle('hidden', isGas);
  btnSurfaceNight.classList.toggle('hidden', isGas);
  [btnSurfaceDay, btnSurfaceSunset, btnSurfaceNight].forEach((b) => b.classList.remove('active'));
  btnSurfaceDay.classList.add('active');

  phaseBox.classList.toggle('hidden', !isGas);
  depthScrubberPanel.classList.toggle('hidden', !isGas);
  solidControls.classList.toggle('hidden', isGas);
  gasControls.classList.toggle('hidden', !isGas);
  teleAltLabel.textContent = isGas ? 'Depth Below Clouds' : 'Jump Height';
  jumpResult.textContent = 'Press Jump! (or Space)';
  btnDropProbe.textContent = 'Drop Into Planet!';
  depthSlider.value = '0';

  // Populate clickable depth layer milestone markers along vertical scrubber
  if (isGas) {
    const layers = body.id === 'kepler22b' ? body.surface.gasLayers : body.surface.layers;
    scrubberMarkers.innerHTML = '';
    layers.forEach((l, i) => {
      const frac = layers.length > 1 ? i / (layers.length - 1) : 0;
      const tick = document.createElement('button');
      tick.className = 'scrubber-tick';
      tick.style.top = `${frac * 100}%`;
      tick.textContent = l.milestone ? `★ ${l.label.split(' ').slice(0, 2).join(' ')}` : l.label.split(' ').slice(0, 2).join(' ');
      tick.title = `${l.label} (${l.depthKm.toLocaleString()} km)`;
      tick.addEventListener('click', () => {
        soundEngine.playClick();
        surfaceEngine.setDepthNorm(frac);
        depthSlider.value = String(Math.round(frac * 1000));
      });
      scrubberMarkers.appendChild(tick);
    });
  }

  surfaceEngine.enter(body, keplerModel);

  // Default to clear third-person Astronaut View on every landing!
  surfaceEngine.setCameraMode('third');
  btnCamThird.classList.add('active');
  btnCamFirst.classList.remove('active');
  surfaceReticle.classList.add('hidden');

  // Show clear instant touchdown / no-surface toast!
  if (!isGas) {
    const isOcean = Boolean(body.surface.isOceanWorld && keplerModel === 'ocean');
    const gravMs2 = body.id === 'kepler22b' ? body.keplerModels[keplerModel].gravMs2 : body.gravityMs2;
    const tempVal = body.id === 'kepler22b' ? body.keplerModels[keplerModel].tempC : body.surface.tempDayC;
    showDescentToast({
      tagText: `${isOcean ? 'OCEAN SURFACE' : 'SURFACE'} • ${tempVal}°C`,
      label: isOcean ? `Floating on ${body.name}!` : `Touchdown on ${body.name}!`,
      note: isOcean
        ? 'No dry land exists under this model — your astronaut is floating on a rescue ring. Drag to orbit!'
        : `Your astronaut is standing on solid ground (${(gravMs2 / 9.81).toFixed(2)} g). Press Space or Jump! to test gravity, or W/A/S/D to walk!`,
    });
  }
}

function exitSurfaceMode() {
  soundEngine.playClick();
  surfaceEngine.exit();
  surfaceHud.classList.add('hidden');
  descentToast.classList.add('hidden');

  solarEngine.paused = false;
  labelsLayer.style.display = solarEngine.showLabels ? 'block' : 'none';
  topBar.classList.remove('hidden');
  bottomDock.classList.remove('hidden');
  infoPanel.classList.remove('hidden');
  spaceHint.classList.remove('hidden');
  trueScaleBanner.classList.toggle('hidden', solarEngine.scaleMode !== 'true');
}

function updateSurfaceTelemetry(t) {
  teleAlt.textContent = t.altText;
  teleGrav.textContent = t.gravText;
  teleTemp.textContent = t.tempText;
  telePress.textContent = t.pressText;
  teleWind.textContent = t.windText;
  teleSun.textContent = t.sunText;

  if (t.isGasMode) {
    depthSlider.value = String(Math.round(t.depthNorm * 1000));
    telePhase.textContent = t.phase;
    teleDensity.textContent = t.densityText;
    teleHullPct.textContent = `${t.hullPct}%`;
    teleHullBar.style.width = `${t.hullPct}%`;
    teleHullBar.style.background =
      t.hullPct > 60
        ? 'linear-gradient(90deg, #5be0a0, #4dd2ff)'
        : t.hullPct > 25
        ? 'linear-gradient(90deg, #f5b951, #ff8833)'
        : 'linear-gradient(90deg, #ff5555, #aa1111)';
    dropStatus.textContent = t.fallSpeedText;
    btnDropProbe.textContent = surfaceEngine.isDropping ? 'Pause Descent' : t.depthNorm > 0.98 ? 'Restart Drop' : 'Drop Into Planet!';
  }
}

function showDescentToast(layer) {
  toastDepthTag.textContent = layer.tagText || `${Math.round(layer.depthKm).toLocaleString()} km • ${layer.tempC}°C`;
  toastTitle.textContent = layer.label;
  toastBody.textContent = layer.note;
  descentToast.classList.remove('hidden');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    descentToast.classList.add('hidden');
  }, 5500);
}

// Wire controls
btnOverview.addEventListener('click', goOverview);
btnCloseInfo.addEventListener('click', goOverview);
btnLand.addEventListener('click', enterSurfaceMode);
btnExitSurface.addEventListener('click', exitSurfaceMode);

btnCutaway.addEventListener('click', () => {
  soundEngine.playClick();
  cutawayOn = !cutawayOn;
  btnCutaway.classList.toggle('active', cutawayOn);
  cutawayLegend.classList.toggle('hidden', !cutawayOn);
  solarEngine.setCutaway(cutawayOn);
});

btnScaleExplore.addEventListener('click', () => {
  soundEngine.playClick();
  btnScaleExplore.classList.add('active');
  btnScaleTrue.classList.remove('active');
  trueScaleBanner.classList.add('hidden');
  solarEngine.setScaleMode('explore');
});

btnScaleTrue.addEventListener('click', () => {
  soundEngine.playClick();
  btnScaleTrue.classList.add('active');
  btnScaleExplore.classList.remove('active');
  trueScaleBanner.classList.remove('hidden');
  solarEngine.setScaleMode('true');
});

btnToggleOrbits.addEventListener('click', () => {
  soundEngine.playClick();
  const next = !solarEngine.showOrbits;
  solarEngine.setOrbitsVisible(next);
  btnToggleOrbits.classList.toggle('active', next);
});

btnToggleLabels.addEventListener('click', () => {
  soundEngine.playClick();
  const next = !solarEngine.showLabels;
  solarEngine.setLabelsVisible(next);
  btnToggleLabels.classList.toggle('active', next);
});

btnToggleAudio.addEventListener('click', () => {
  const on = soundEngine.toggle();
  btnToggleAudio.classList.toggle('active', on);
  btnToggleAudio.querySelector('.btn-label').textContent = on ? 'Sound On' : 'Sound Off';
});

btnPlayPause.addEventListener('click', () => {
  soundEngine.playClick();
  solarEngine.isPlaying = !solarEngine.isPlaying;
  btnPlayPause.textContent = solarEngine.isPlaying ? '❚❚' : '▶';
});

speedSlider.addEventListener('input', () => {
  // Exponential curve: 0.1 d/s -> 365 d/s
  const t = Number(speedSlider.value) / 100;
  const speed = t < 0.02 ? 0 : Math.pow(365, t * 1.12 - 0.12);
  solarEngine.speedDaysPerSec = speed;
  speedLabel.textContent = speed < 1 ? `${speed.toFixed(1)} d/s` : speed >= 100 ? `${Math.round(speed)} d/s` : `${speed.toFixed(0)} d/s`;
});
speedSlider.dispatchEvent(new Event('input'));

// Kepler-22b model hypothesis switcher
document.querySelectorAll('[data-hyp]').forEach((btn) => {
  btn.addEventListener('click', () => {
    soundEngine.playClick();
    keplerModel = btn.dataset.hyp;
    document.querySelectorAll('[data-hyp]').forEach((b) => b.classList.toggle('active', b === btn));
    solarEngine.setKeplerModel(keplerModel);
    const body = getBodyById('kepler22b');
    if (selectedBodyId === 'kepler22b') renderInfoPanel(body);
  });
});

// Surface controls
btnCamThird.addEventListener('click', () => {
  soundEngine.playClick();
  btnCamThird.classList.add('active');
  btnCamFirst.classList.remove('active');
  surfaceReticle.classList.add('hidden');
  surfaceEngine.setCameraMode('third');
});
btnCamFirst.addEventListener('click', () => {
  soundEngine.playClick();
  btnCamFirst.classList.add('active');
  btnCamThird.classList.remove('active');
  surfaceReticle.classList.remove('hidden');
  surfaceEngine.setCameraMode('first');
});

btnSurfaceDay.addEventListener('click', () => {
  [btnSurfaceDay, btnSurfaceSunset, btnSurfaceNight].forEach((b) => b.classList.remove('active'));
  btnSurfaceDay.classList.add('active');
  surfaceEngine.setTimeOfDay('day');
});
btnSurfaceSunset.addEventListener('click', () => {
  [btnSurfaceDay, btnSurfaceSunset, btnSurfaceNight].forEach((b) => b.classList.remove('active'));
  btnSurfaceSunset.classList.add('active');
  surfaceEngine.setTimeOfDay('sunset');
});
btnSurfaceNight.addEventListener('click', () => {
  [btnSurfaceDay, btnSurfaceSunset, btnSurfaceNight].forEach((b) => b.classList.remove('active'));
  btnSurfaceNight.classList.add('active');
  surfaceEngine.setTimeOfDay('night');
});

btnJump.addEventListener('click', () => surfaceEngine.triggerJump());
btnDropProbe.addEventListener('click', () => surfaceEngine.startDrop());
btnResetDrop.addEventListener('click', () => surfaceEngine.resetDrop());
depthSlider.addEventListener('input', () => {
  surfaceEngine.setDepthNorm(Number(depthSlider.value) / 1000);
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (galaxyEngine.active) {
      if (galaxyEngine.viewMode !== 'galaxy') setGalaxyView('galaxy');
      else exitGalaxyMode();
    } else if (surfaceEngine.active) exitSurfaceMode();
    else if (selectedBodyId) goOverview();
  } else if (e.code === 'Space' && !surfaceEngine.active) {
    e.preventDefault();
    if (galaxyEngine.active) btnGalPlay.click();
    else btnPlayPause.click();
  }
});

// Wire Galaxy Mode controls
btnOpenGalaxy.addEventListener('click', enterGalaxyMode);
btnExitGalaxy.addEventListener('click', exitGalaxyMode);
btnGalFull.addEventListener('click', () => setGalaxyView('galaxy'));
btnGalEdge.addEventListener('click', () => setGalaxyView('edge'));
btnGalBh.addEventListener('click', () => setGalaxyView('blackhole'));
btnGalHelical.addEventListener('click', () => setGalaxyView('helical'));

btnGalPlay.addEventListener('click', () => {
  soundEngine.playClick();
  galaxyEngine.isPlaying = !galaxyEngine.isPlaying;
  btnGalPlay.textContent = galaxyEngine.isPlaying ? '❚❚' : '▶';
});

galSpeedSlider.addEventListener('input', () => {
  const t = Number(galSpeedSlider.value) / 100;
  const speed = t < 0.02 ? 0 : Math.pow(120, t * 1.15 - 0.12);
  galaxyEngine.speedMyrPerSec = speed;
  galSpeedLabel.textContent = speed < 1 ? `${speed.toFixed(1)} Myr/s` : `${Math.round(speed)} Myr/s`;
});
galSpeedSlider.dispatchEvent(new Event('input'));
