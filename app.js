import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const ui = {
  modeText: document.getElementById("modeText"),
  feedText: document.getElementById("feedText"),
  rateText: document.getElementById("rateText"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  toggleFeedBtn: document.getElementById("toggleFeedBtn"),
  resumeRandomBtn: document.getElementById("resumeRandomBtn"),
  rateSlider: document.getElementById("rateSlider"),
  locationValue: document.getElementById("locationValue"),
  locationSub: document.getElementById("locationSub"),
  timeValue: document.getElementById("timeValue"),
  dateSub: document.getElementById("dateSub"),
  secureValue: document.getElementById("secureValue"),
  secureSub: document.getElementById("secureSub"),
  hdopValue: document.getElementById("hdopValue"),
  hdopSub: document.getElementById("hdopSub"),
  satsTrackedValue: document.getElementById("satsTrackedValue"),
  satsViewSub: document.getElementById("satsViewSub"),
  altValue: document.getElementById("altValue"),
  geoidSub: document.getElementById("geoidSub"),
  talkerValue: document.getElementById("talkerValue"),
  typeSub: document.getElementById("typeSub"),
  checksumValue: document.getElementById("checksumValue"),
  checksumSub: document.getElementById("checksumSub"),
  ggaSentence: document.getElementById("ggaSentence"),
  zdaSentence: document.getElementById("zdaSentence"),
  gsvSentence: document.getElementById("gsvSentence"),
  burstOutput: document.getElementById("burstOutput"),
  rawStream: document.getElementById("rawStream"),
  selectedLocationText: document.getElementById("selectedLocationText"),
  globeViewport: document.getElementById("globeViewport")
};

const TALKERS = ["GN", "GP", "GA", "GL", "BD"];
const GEOID_SEPARATION = -17.1;
const THEME_STORAGE_KEY = "nmea_visualizer_theme";

const state = {
  feedRunning: true,
  mode: "random",
  pinnedLocation: null,
  intervalMs: Number(ui.rateSlider.value),
  timerId: null,
  simulatedUtc: new Date(),
  randomAnchor: { lat: 0, lon: 0 },
  latest: {
    lat: null,
    lon: null,
    altitude: null,
    hdop: null,
    satsTracked: null,
    satsInView: null,
    talker: null,
    secure: null,
    secureReason: "",
    checksumValid: true,
    timestampText: "--",
    dateText: "--"
  },
  lastSentences: {
    GGA: "Waiting for feed...",
    ZDA: "Waiting for feed...",
    GSV: "Waiting for feed..."
  },
  theme: "dark",
  gsvSatellites: [],
  rawLines: []
};

initializeTheme();
let globeRuntime = initGlobe(ui.globeViewport);
applyTheme(state.theme);
wireUi();
startFeedLoop();
animateScene();

function wireUi() {
  ui.themeToggleBtn.addEventListener("click", () => {
    const nextTheme = state.theme === "light" ? "dark" : "light";
    applyTheme(nextTheme);
  });

  ui.toggleFeedBtn.addEventListener("click", () => {
    state.feedRunning = !state.feedRunning;
    ui.feedText.textContent = state.feedRunning ? "Running" : "Paused";
    ui.toggleFeedBtn.textContent = state.feedRunning ? "Pause Feed" : "Resume Feed";
    if (state.feedRunning) {
      startFeedLoop();
    } else {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  });

  ui.resumeRandomBtn.addEventListener("click", () => {
    state.mode = "random";
    state.pinnedLocation = null;
    ui.modeText.textContent = "Random World Feed";
    ui.selectedLocationText.textContent = "Selected location: none";
    globeRuntime.selectedMarker.visible = false;
    pushInfoLine("System switched to random global feed mode.");
  });

  ui.rateSlider.addEventListener("input", () => {
    state.intervalMs = Number(ui.rateSlider.value);
    ui.rateText.textContent = String(state.intervalMs);
    if (state.feedRunning) {
      startFeedLoop();
    }
  });
}

function initializeTheme() {
  let storedTheme = null;
  try {
    storedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    storedTheme = null;
  }

  if (storedTheme === "dark" || storedTheme === "light") {
    state.theme = storedTheme;
  } else {
    const prefersLight = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
    state.theme = prefersLight ? "light" : "dark";
  }

  document.documentElement.setAttribute("data-theme", state.theme);
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  ui.themeToggleBtn.textContent = theme === "light" ? "Use Dark Mode" : "Use Light Mode";

  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures in restricted browser contexts.
  }

  if (!globeRuntime) {
    return;
  }

  if (theme === "light") {
    globeRuntime.ambient.intensity = 0.85;
    globeRuntime.sunlight.intensity = 1.25;
    globeRuntime.rim.intensity = 0.42;
    globeRuntime.atmosphere.material.opacity = 0.08;
    globeRuntime.grid.material.opacity = 0.3;
    globeRuntime.renderer.setClearColor(0xe9f4ff, 0.06);
  } else {
    globeRuntime.ambient.intensity = 0.65;
    globeRuntime.sunlight.intensity = 1.15;
    globeRuntime.rim.intensity = 0.6;
    globeRuntime.atmosphere.material.opacity = 0.11;
    globeRuntime.grid.material.opacity = 0.72;
    globeRuntime.renderer.setClearColor(0x000000, 0);
  }
}

function startFeedLoop() {
  clearInterval(state.timerId);
  runCycle();
  if (state.feedRunning) {
    state.timerId = setInterval(runCycle, state.intervalMs);
  }
}

function runCycle() {
  state.simulatedUtc = new Date(state.simulatedUtc.getTime() + 1000);

  const point = state.mode === "pinned" && state.pinnedLocation
    ? { lat: state.pinnedLocation.lat, lon: state.pinnedLocation.lon }
    : nextRandomPoint();

  const burst = buildNmeaBurst(point, state.simulatedUtc, state.mode);
  processBurst(burst);
  updateReceiverMarker(point.lat, point.lon, burst.secure);
}

function nextRandomPoint() {
  if (Math.random() < 0.35) {
    state.randomAnchor = {
      lat: randomRange(-78, 78),
      lon: randomRange(-180, 180)
    };
  } else {
    state.randomAnchor = {
      lat: clamp(state.randomAnchor.lat + randomRange(-8.5, 8.5), -78, 78),
      lon: wrapLongitude(state.randomAnchor.lon + randomRange(-18, 18))
    };
  }
  return state.randomAnchor;
}

function buildNmeaBurst(point, utcDate, mode) {
  const talker = randomChoice(TALKERS);
  const hdop = Number(randomRange(0.6, 5.9).toFixed(1));
  const fixQuality = hdop > 5.2 ? 0 : 1;
  const satsTracked = fixQuality === 0 ? randomInt(0, 3) : randomInt(5, 18);
  const satsInView = Math.max(satsTracked, randomInt(8, 24));
  const altitude = estimateAltitude(point.lat, point.lon);

  const spoofRisk = mode === "random" ? 0.065 : 0.025;
  const spoofDetected = Math.random() < spoofRisk;
  const secure = fixQuality > 0 && hdop <= 2.5 && !spoofDetected;

  const timeToken = formatUtcTime(utcDate);
  const gga = generateGGA({
    talker,
    timeToken,
    lat: point.lat,
    lon: point.lon,
    fixQuality,
    satsTracked,
    hdop,
    altitude,
    geoidSeparation: GEOID_SEPARATION
  });
  const zda = generateZDA({ talker, utcDate, timeToken });
  const gsv = generateGSV({ talker, satsInView });

  return {
    sentences: [zda, gga, ...gsv],
    secure,
    secureReason: secure
      ? "No spoof pattern and healthy geometry"
      : spoofDetected
        ? "Signal anomaly detected"
        : "Weak geometry or invalid fix",
    talker,
    satsInView,
    satsTracked,
    hdop,
    altitude,
    lat: point.lat,
    lon: point.lon
  };
}

function processBurst(burst) {
  ui.burstOutput.textContent = burst.sentences.join("\n");

  let allChecksumsValid = true;
  state.gsvSatellites = [];

  for (const sentence of burst.sentences) {
    const decoded = decodeSentence(sentence);
    if (!decoded) {
      continue;
    }

    allChecksumsValid = allChecksumsValid && decoded.checksumValid;
    state.lastSentences[decoded.type] = sentence;

    if (decoded.type === "ZDA") {
      applyZDA(decoded.fields);
    }

    if (decoded.type === "GGA") {
      applyGGA(decoded.talker, decoded.fields);
    }

    if (decoded.type === "GSV") {
      applyGSV(decoded.fields);
    }

    state.rawLines.push(sentence);
  }

  state.latest.secure = burst.secure && allChecksumsValid;
  state.latest.secureReason = allChecksumsValid
    ? burst.secureReason
    : "Checksum mismatch detected";
  state.latest.checksumValid = allChecksumsValid;

  while (state.rawLines.length > 160) {
    state.rawLines.shift();
  }

  render();
}

function applyZDA(fields) {
  const rawTime = fields[1] || "000000.00";
  const hh = rawTime.slice(0, 2);
  const mm = rawTime.slice(2, 4);
  const ss = rawTime.slice(4, 6);

  const dd = fields[2] || "--";
  const month = fields[3] || "--";
  const yyyy = fields[4] || "----";

  state.latest.timestampText = `${hh}:${mm}:${ss} UTC`;
  state.latest.dateText = `${yyyy}-${month}-${dd}`;
}

function applyGGA(talker, fields) {
  const lat = nmeaToDecimal(fields[2], fields[3]);
  const lon = nmeaToDecimal(fields[4], fields[5]);

  state.latest.lat = lat;
  state.latest.lon = lon;
  state.latest.hdop = Number(fields[8] || "0");
  state.latest.satsTracked = Number(fields[7] || "0");
  state.latest.altitude = Number(fields[9] || "0");
  state.latest.talker = talker;
}

function applyGSV(fields) {
  state.latest.satsInView = Number(fields[3] || "0");

  for (let i = 4; i < fields.length; i += 4) {
    const prn = fields[i];
    const snr = Number((fields[i + 3] || "0").split("*")[0]);
    if (!prn) {
      continue;
    }
    state.gsvSatellites.push({ prn, snr });
  }
}

function render() {
  const lat = state.latest.lat;
  const lon = state.latest.lon;

  ui.locationValue.textContent = Number.isFinite(lat) && Number.isFinite(lon)
    ? `${lat.toFixed(6)}, ${lon.toFixed(6)}`
    : "--";

  ui.locationSub.textContent = state.mode === "pinned"
    ? "Pinned point with tiny jitter"
    : "Random rapid feed across Earth";

  ui.timeValue.textContent = state.latest.timestampText;
  ui.dateSub.textContent = `Date ${state.latest.dateText}`;

  ui.hdopValue.textContent = Number.isFinite(state.latest.hdop) ? state.latest.hdop.toFixed(1) : "--";
  ui.hdopValue.className = "value";

  if (Number.isFinite(state.latest.hdop)) {
    if (state.latest.hdop <= 2.0) {
      ui.hdopValue.classList.add("good");
      ui.hdopSub.textContent = "Excellent geometry";
    } else if (state.latest.hdop <= 4.0) {
      ui.hdopValue.classList.add("warn");
      ui.hdopSub.textContent = "Moderate geometry";
    } else {
      ui.hdopValue.classList.add("bad");
      ui.hdopSub.textContent = "Poor geometry";
    }
  }

  ui.satsTrackedValue.textContent = Number.isFinite(state.latest.satsTracked)
    ? String(state.latest.satsTracked)
    : "--";
  ui.satsViewSub.textContent = Number.isFinite(state.latest.satsInView)
    ? `In view: ${state.latest.satsInView}`
    : "In view: --";

  ui.altValue.textContent = Number.isFinite(state.latest.altitude)
    ? `${state.latest.altitude.toFixed(1)} M`
    : "--";
  ui.geoidSub.textContent = `Geoid Separation: ${GEOID_SEPARATION.toFixed(1)} M`;

  ui.secureValue.textContent = state.latest.secure ? "SECURED" : "AT RISK";
  ui.secureValue.className = "value";
  ui.secureValue.classList.add(state.latest.secure ? "good" : "bad");
  ui.secureSub.textContent = state.latest.secureReason;

  ui.talkerValue.textContent = state.latest.talker
    ? `${state.latest.talker} / GGA, ZDA, GSV`
    : "--";
  ui.typeSub.textContent = `Top SNR: ${formatTopSatellites(state.gsvSatellites)}`;

  ui.checksumValue.textContent = state.latest.checksumValid ? "VALID" : "INVALID";
  ui.checksumValue.className = "value";
  ui.checksumValue.classList.add(state.latest.checksumValid ? "good" : "bad");
  ui.checksumSub.textContent = state.latest.checksumValid
    ? "All sentences passed XOR check"
    : "At least one sentence failed checksum";

  ui.ggaSentence.textContent = state.lastSentences.GGA;
  ui.zdaSentence.textContent = state.lastSentences.ZDA;
  ui.gsvSentence.textContent = state.lastSentences.GSV;
  ui.rawStream.textContent = state.rawLines.join("\n");

  ui.modeText.textContent = state.mode === "pinned" ? "Pinned Location" : "Random World Feed";
}

function formatTopSatellites(sats) {
  if (!sats.length) {
    return "No satellites decoded";
  }
  const top = [...sats]
    .sort((a, b) => b.snr - a.snr)
    .slice(0, 3)
    .map((sat) => `${sat.prn}:${sat.snr}`)
    .join(" | ");
  return top;
}

function decodeSentence(sentence) {
  if (!sentence.startsWith("$") || !sentence.includes("*")) {
    return null;
  }

  const star = sentence.lastIndexOf("*");
  const payload = sentence.slice(1, star);
  const checksumPart = sentence.slice(star + 1).trim().toUpperCase();
  const computed = checksum(payload);

  const fields = payload.split(",");
  const header = fields[0] || "";
  const talker = header.slice(0, 2);
  const type = header.slice(2, 5);

  return {
    talker,
    type,
    fields,
    checksumValid: checksumPart === computed
  };
}

function generateZDA({ talker, utcDate, timeToken }) {
  const dd = String(utcDate.getUTCDate()).padStart(2, "0");
  const mm = String(utcDate.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = String(utcDate.getUTCFullYear());
  const payload = `${talker}ZDA,${timeToken},${dd},${mm},${yyyy},00,00`;
  return wrapSentence(payload);
}

function generateGGA({
  talker,
  timeToken,
  lat,
  lon,
  fixQuality,
  satsTracked,
  hdop,
  altitude,
  geoidSeparation
}) {
  const latToken = decimalToNmea(lat, true);
  const lonToken = decimalToNmea(lon, false);
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";

  const payload = [
    `${talker}GGA`,
    timeToken,
    latToken,
    ns,
    lonToken,
    ew,
    String(fixQuality),
    String(satsTracked).padStart(2, "0"),
    hdop.toFixed(1),
    altitude.toFixed(1),
    "M",
    geoidSeparation.toFixed(1),
    "M",
    "",
    ""
  ].join(",");

  return wrapSentence(payload);
}

function generateGSV({ talker, satsInView }) {
  const messageCount = Math.ceil(satsInView / 4);
  const lines = [];

  let seed = randomInt(1, 32);

  for (let msg = 1; msg <= messageCount; msg += 1) {
    const chunk = Math.min(4, satsInView - (msg - 1) * 4);
    const fields = [
      `${talker}GSV`,
      String(messageCount),
      String(msg),
      String(satsInView).padStart(2, "0")
    ];

    for (let i = 0; i < chunk; i += 1) {
      const prn = ((seed + i + msg * 2) % 32) + 1;
      const elevation = randomInt(5, 89);
      const azimuth = randomInt(0, 359);
      const snr = randomInt(15, 52);

      fields.push(
        String(prn).padStart(2, "0"),
        String(elevation).padStart(2, "0"),
        String(azimuth).padStart(3, "0"),
        String(snr).padStart(2, "0")
      );
    }

    lines.push(wrapSentence(fields.join(",")));
    seed = (seed + 3) % 32;
  }

  return lines;
}

function wrapSentence(payload) {
  return `$${payload}*${checksum(payload)}`;
}

function checksum(payload) {
  let value = 0;
  for (let i = 0; i < payload.length; i += 1) {
    value ^= payload.charCodeAt(i);
  }
  return value.toString(16).toUpperCase().padStart(2, "0");
}

function formatUtcTime(date) {
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  const cs = String(Math.floor(date.getUTCMilliseconds() / 10)).padStart(2, "0");
  return `${hh}${mm}${ss}.${cs}`;
}

function decimalToNmea(value, isLat) {
  const abs = Math.abs(value);
  const degreeDigits = isLat ? 2 : 3;
  const degrees = Math.floor(abs);
  const minutes = (abs - degrees) * 60;
  const minuteString = minutes.toFixed(4).padStart(7, "0");
  return `${String(degrees).padStart(degreeDigits, "0")}${minuteString}`;
}

function nmeaToDecimal(token, hemi) {
  if (!token) {
    return Number.NaN;
  }
  const degreeDigits = hemi === "N" || hemi === "S" ? 2 : 3;
  const degrees = Number(token.slice(0, degreeDigits));
  const minutes = Number(token.slice(degreeDigits));
  let value = degrees + minutes / 60;
  if (hemi === "S" || hemi === "W") {
    value *= -1;
  }
  return value;
}

function estimateAltitude(lat, lon) {
  const waveA = 820 * Math.sin(THREE.MathUtils.degToRad(lat * 1.5));
  const waveB = 520 * Math.cos(THREE.MathUtils.degToRad(lon * 0.9));
  const waveC = 140 * Math.sin(THREE.MathUtils.degToRad((lat - lon) * 0.4));
  return Number((waveA + waveB + waveC + 220).toFixed(1));
}

function randomChoice(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function wrapLongitude(value) {
  let lon = value;
  while (lon > 180) {
    lon -= 360;
  }
  while (lon < -180) {
    lon += 360;
  }
  return lon;
}

function pushInfoLine(text) {
  state.rawLines.push(`# ${text}`);
  while (state.rawLines.length > 160) {
    state.rawLines.shift();
  }
  ui.rawStream.textContent = state.rawLines.join("\n");
}

function initGlobe(container) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
  camera.position.set(0, 3.2, 5.7);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 3.2;
  controls.maxDistance = 9;

  const ambient = new THREE.AmbientLight(0x9ecbff, 0.65);
  scene.add(ambient);

  const sunlight = new THREE.DirectionalLight(0xffffff, 1.15);
  sunlight.position.set(5, 4, 3);
  scene.add(sunlight);

  const rim = new THREE.DirectionalLight(0x66ddff, 0.6);
  rim.position.set(-4, -2, -3);
  scene.add(rim);

  const grid = new THREE.GridHelper(14, 30, 0x36598f, 0x1c3358);
  grid.position.y = -2.65;
  grid.material.transparent = true;
  grid.material.opacity = 0.72;
  scene.add(grid);

  const textureLoader = new THREE.TextureLoader();
  const earthMap = textureLoader.load("https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg");
  const earthBump = textureLoader.load("https://unpkg.com/three-globe/example/img/earth-topology.png");

  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(2, 96, 96),
    new THREE.MeshStandardMaterial({
      map: earthMap,
      bumpMap: earthBump,
      bumpScale: 0.05,
      roughness: 0.95,
      metalness: 0.0
    })
  );
  scene.add(earth);

  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(2.08, 64, 64),
    new THREE.MeshBasicMaterial({
      color: 0x7cd7ff,
      transparent: true,
      opacity: 0.11,
      side: THREE.BackSide
    })
  );
  scene.add(atmosphere);

  const receiverMarker = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 24, 24),
    new THREE.MeshStandardMaterial({ color: 0x57f4a1 })
  );
  scene.add(receiverMarker);

  const selectedMarker = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.02, 10, 30),
    new THREE.MeshBasicMaterial({ color: 0xffcc62 })
  );
  selectedMarker.visible = false;
  scene.add(selectedMarker);

  const trailGroup = new THREE.Group();
  scene.add(trailGroup);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  renderer.domElement.addEventListener("pointerdown", (event) => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObject(earth)[0];
    if (!hit) {
      return;
    }

    const hitLatLon = vectorToLatLon(hit.point);
    state.mode = "pinned";
    state.pinnedLocation = hitLatLon;
    ui.selectedLocationText.textContent = `Selected location: ${hitLatLon.lat.toFixed(5)}, ${hitLatLon.lon.toFixed(5)}`;
    ui.modeText.textContent = "Pinned Location";
    pushInfoLine(`Pinned feed at lat ${hitLatLon.lat.toFixed(5)}, lon ${hitLatLon.lon.toFixed(5)}.`);

    const markerPos = latLonToVector(hitLatLon.lat, hitLatLon.lon, 2.12);
    selectedMarker.position.copy(markerPos);

    const normal = markerPos.clone().normalize();
    selectedMarker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    selectedMarker.visible = true;

    runCycle();
  });

  const runtime = {
    scene,
    camera,
    renderer,
    controls,
    ambient,
    sunlight,
    rim,
    grid,
    earth,
    atmosphere,
    receiverMarker,
    selectedMarker,
    trailGroup,
    trailMeshes: []
  };

  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    runtime.camera.aspect = width / height;
    runtime.camera.updateProjectionMatrix();
    runtime.renderer.setSize(width, height);
  }

  resize();
  window.addEventListener("resize", resize);

  return runtime;
}

function updateReceiverMarker(lat, lon, secure) {
  const markerPosition = latLonToVector(lat, lon, 2.03);
  globeRuntime.receiverMarker.position.copy(markerPosition);

  globeRuntime.receiverMarker.material.color.set(secure ? 0x57f4a1 : 0xff7280);

  const trace = new THREE.Mesh(
    new THREE.SphereGeometry(0.028, 10, 10),
    new THREE.MeshBasicMaterial({
      color: state.mode === "pinned" ? 0xffcc62 : 0x69b7ff,
      transparent: true,
      opacity: 0.75
    })
  );

  trace.position.copy(latLonToVector(lat, lon, 2.01));
  globeRuntime.trailGroup.add(trace);
  globeRuntime.trailMeshes.push(trace);

  while (globeRuntime.trailMeshes.length > 220) {
    const old = globeRuntime.trailMeshes.shift();
    globeRuntime.trailGroup.remove(old);
    old.geometry.dispose();
    old.material.dispose();
  }
}

function latLonToVector(lat, lon, radius) {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon + 180);

  return new THREE.Vector3(
    -(radius * Math.sin(phi) * Math.cos(theta)),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

function vectorToLatLon(vector) {
  const normal = vector.clone().normalize();
  const lat = 90 - THREE.MathUtils.radToDeg(Math.acos(normal.y));
  let lon = THREE.MathUtils.radToDeg(Math.atan2(normal.z, -normal.x)) - 180;

  if (lon < -180) {
    lon += 360;
  }
  if (lon > 180) {
    lon -= 360;
  }

  return {
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6))
  };
}

function animateScene() {
  requestAnimationFrame(animateScene);

  globeRuntime.earth.rotation.y += 0.0007;
  globeRuntime.controls.update();
  globeRuntime.renderer.render(globeRuntime.scene, globeRuntime.camera);
}
