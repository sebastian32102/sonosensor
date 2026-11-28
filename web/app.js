import { FS, PROFILES, LiveSession, send, receive, signalSeconds } from "./sonomodem.js?v=20261127c";
import { codificar, decodificar, Seguimiento, SENSORES } from "./telemetria.js?v=20261127c";
import { inclinacion, magnitud, temperaturaSimulada, humedadSimulada } from "./sensores.js?v=20261127c";

const $ = (id) => document.getElementById(id);

const PROFILE_LABELS = { robust: "Robusto", normal: "Normal", fast: "Rápido" };
// Colores de los dispositivos: legibles sobre fondo claro y oscuro, con texto blanco encima.
const COLORS = ["#1f5fbf", "#b86e00", "#1a7f50", "#b0306a", "#6a4fc2", "#00788a"];
const MAX_LECTURAS = 2000;
const VENTANA_GRAFICA = 10 * 60 * 1000;
const MAX_LIVE_SECONDS = 30;
const encoder = new TextEncoder();
const numero = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });

// --- Pestañas ----------------------------------------------------------------

const tabs = {
  settings: [$("tab-settings"), $("view-settings")],
  panel: [$("tab-panel"), $("view-panel")],
  sensor: [$("tab-sensor"), $("view-sensor")],
};
const tabOrder = Object.keys(tabs);

function showTab(name) {
  for (const [key, [tab, view]] of Object.entries(tabs)) {
    const active = key === name;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    view.hidden = !active;
  }
  if (name === "panel") dibujarGraficas();
}

for (const [name, [tab]] of Object.entries(tabs)) {
  tab.addEventListener("click", () => showTab(name));
  tab.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const next = tabOrder[(tabOrder.indexOf(name) + step + tabOrder.length) % tabOrder.length];
    showTab(next);
    tabs[next][0].focus();
  });
}

// --- Ajustes ----------------------------------------------------------------

const volumeInput = $("volume");
const keyInput = $("key");
const replayCheck = $("replay-guard");
let profile = "robust";

volumeInput.addEventListener("input", () => {
  $("volume-value").textContent = `${volumeInput.value} %`;
});

for (const name of Object.keys(PROFILES)) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "profile";
  input.value = name;
  input.checked = name === profile;
  input.addEventListener("change", () => {
    profile = name;
  });
  const detail = document.createElement("span");
  detail.className = "proto-detail";
  detail.textContent = `lectura de 4 medidas: ${numero.format(signalSeconds(16, name))} s`;
  label.append(input, PROFILE_LABELS[name], detail);
  $("protocols").append(label);
}

function keyBytes() {
  return keyInput.value.length ? encoder.encode(keyInput.value) : null;
}

function volume() {
  return Number(volumeInput.value) / 100;
}

function storage(key, value) {
  try {
    if (value === undefined) return window.localStorage.getItem(key);
    window.localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento (modo privado): se usa el valor por defecto.
  }
  return null;
}

// --- Panel: lecturas recibidas ----------------------------------------------

const lecturas = [];
let seguimiento = new Seguimiento();
const dispositivos = new Map();
const graficas = new Map();
const logList = $("log");

function formatoValor(m) {
  return `${numero.format(m.valor)} ${SENSORES[m.sensor][1]}${m.simulado ? "*" : ""}`;
}

function hora(date) {
  return date.toLocaleTimeString("es-CO", { hour12: false });
}

function colorDe(dispositivo) {
  if (!dispositivos.has(dispositivo)) {
    dispositivos.set(dispositivo, { color: COLORS[dispositivos.size % COLORS.length], ultima: null, valores: [] });
  }
  return dispositivos.get(dispositivo).color;
}

function anotar(text, kind = "") {
  const li = document.createElement("li");
  const meta = document.createElement("span");
  meta.className = "meta-line";
  meta.textContent = `${hora(new Date())} | `;
  const body = document.createElement("span");
  body.textContent = text;
  if (kind) body.className = kind;
  li.append(meta, body);
  logList.append(li);
  while (logList.children.length > 200) logList.firstElementChild.remove();
  logList.scrollTop = logList.scrollHeight;
  $("log-card").hidden = false;
}

// Registra una lectura recibida; perfil es el protocolo con el que llegó.
function registrarLectura(bytes, perfil) {
  let lectura;
  try {
    lectura = decodificar(bytes);
  } catch (error) {
    anotar(`Mensaje recibido que no es una lectura (${error.message})`, "error-text");
    return;
  }
  const estado = seguimiento.registrar(lectura.dispositivo, lectura.secuencia);
  if (estado === "repetida") {
    anotar(`Disp. ${lectura.dispositivo} #${lectura.secuencia} repetida, se ignora`, "meta-line");
    return;
  }
  const time = new Date();
  lecturas.push({ time, perfil, ...lectura });
  if (lecturas.length > MAX_LECTURAS) lecturas.shift();
  colorDe(lectura.dispositivo);
  const d = dispositivos.get(lectura.dispositivo);
  d.ultima = time;
  d.valores = lectura.medidas;
  const reinicio = estado === "reinicio" ? " (el sensor reinició la cuenta)" : "";
  anotar(
    `Disp. ${lectura.dispositivo} #${lectura.secuencia} | ${PROFILE_LABELS[perfil] ?? perfil} | ${lectura.medidas.map(formatoValor).join(" · ")}${reinicio}`,
    "recv"
  );
  actualizarPanel();
}

function actualizarPanel() {
  const hay = lecturas.length > 0;
  $("panel-hint").hidden = hay;
  $("panel-actions").hidden = !hay;
  pintarDispositivos();
  dibujarGraficas();
}

function pintarDispositivos() {
  const box = $("devices");
  box.replaceChildren();
  for (const [id, d] of [...dispositivos].sort((a, b) => a[0] - b[0])) {
    const card = document.createElement("article");
    card.className = "device";
    card.style.setProperty("--device-color", d.color);
    const badge = document.createElement("span");
    badge.className = "device-id";
    badge.textContent = id;
    const title = document.createElement("h3");
    title.textContent = `Dispositivo ${id}`;
    const values = document.createElement("p");
    values.className = "values";
    values.textContent = d.valores.map((m) => `${SENSORES[m.sensor][3]} ${formatoValor(m)}`).join(" · ");
    const s = seguimiento.estado.get(id);
    const entrega = seguimiento.entrega(id);
    const hace = d.ultima ? Math.round((Date.now() - d.ultima) / 1000) : null;
    const stats = document.createElement("p");
    stats.className = "stats";
    stats.textContent =
      `${s.recibidas} recibida${s.recibidas === 1 ? "" : "s"} · ${s.perdidas} perdida${s.perdidas === 1 ? "" : "s"} · entrega ${Math.round(entrega * 100)} %` +
      (hace === null ? "" : ` · hace ${hace} s`);
    card.append(badge, title, values, stats);
    box.append(card);
  }
}

setInterval(() => {
  if (dispositivos.size) pintarDispositivos();
}, 1000);

function graficaPara(sensor) {
  let g = graficas.get(sensor);
  if (!g) {
    const box = document.createElement("section");
    box.className = "chart";
    const title = document.createElement("h3");
    title.textContent = `${SENSORES[sensor][3]} (${SENSORES[sensor][1]})`;
    const last = document.createElement("p");
    last.className = "latest";
    const canvas = document.createElement("canvas");
    canvas.setAttribute("role", "img");
    box.append(title, last, canvas);
    // Las gráficas quedan en el orden de los ids de sensor.
    const after = [...graficas.keys()].filter((k) => k > sensor).sort((a, b) => a - b)[0];
    if (after === undefined) $("charts").append(box);
    else $("charts").insertBefore(box, graficas.get(after).box);
    g = { box, canvas, last };
    graficas.set(sensor, g);
  }
  return g;
}

function dibujarGraficas() {
  if (tabs.panel[1].hidden) return;
  const now = Date.now();
  const desde = now - VENTANA_GRAFICA;
  const porSensor = new Map();
  for (const l of lecturas) {
    if (l.time < desde) continue;
    for (const m of l.medidas) {
      if (!porSensor.has(m.sensor)) porSensor.set(m.sensor, new Map());
      const series = porSensor.get(m.sensor);
      if (!series.has(l.dispositivo)) series.set(l.dispositivo, []);
      series.get(l.dispositivo).push({ t: +l.time, v: m.valor, simulado: m.simulado });
    }
  }
  for (const [sensor, series] of porSensor) {
    const g = graficaPara(sensor);
    dibujar(g.canvas, series, Math.max(desde, Math.min(...[...series.values()].map((s) => s[0].t))), now);
    const ultimos = [...series].map(([id, s]) => {
      const p = s[s.length - 1];
      return `${id}: ${formatoValor({ sensor, valor: p.v, simulado: p.simulado })}`;
    });
    g.last.textContent = ultimos.join(" · ");
    g.canvas.setAttribute("aria-label", `${SENSORES[sensor][3]} en los últimos minutos. Último valor por dispositivo: ${ultimos.join(", ")}`);
  }
}

function dibujar(canvas, series, t0, t1) {
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const values = [...series.values()].flat().map((p) => p.v);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi - lo < 1e-9) {
    lo -= 1;
    hi += 1;
  }
  const pad = (hi - lo) * 0.12;
  lo -= pad;
  hi += pad;
  const left = 44;
  const right = 8;
  const top = 8;
  const bottom = 18;
  const span = Math.max(t1 - t0, 1000);
  const x = (t) => left + ((t - t0) / span) * (width - left - right);
  const y = (v) => top + ((hi - v) / (hi - lo)) * (height - top - bottom);

  ctx.font = "11px Segoe UI, Roboto, sans-serif";
  const css = getComputedStyle(document.documentElement);
  ctx.fillStyle = css.getPropertyValue("--muted").trim();
  ctx.strokeStyle = css.getPropertyValue("--grid").trim();
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const v = lo + ((hi - lo) * i) / 3;
    const yy = Math.round(y(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(left, yy);
    ctx.lineTo(width - right, yy);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(numero.format(Number(v.toFixed(1))), left - 6, yy);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(new Date(t0).toLocaleTimeString("es-CO", { hour12: false }), left, height - 4);
  ctx.textAlign = "right";
  ctx.fillText("ahora", width - right, height - 4);

  for (const [id, points] of series) {
    const color = dispositivos.get(id)?.color ?? "#2fb391";
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(points.some((p) => p.simulado) ? [5, 4] : []);
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(x(p.t), y(p.v)) : ctx.moveTo(x(p.t), y(p.v))));
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of points) {
      ctx.beginPath();
      ctx.arc(x(p.t), y(p.v), 2.5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

window.addEventListener("resize", () => dibujarGraficas());
setInterval(() => dibujarGraficas(), 5000);

$("export").addEventListener("click", () => {
  const rows = [["hora", "dispositivo", "secuencia", "protocolo", "sensor", "valor", "unidad", "simulado"]];
  for (const l of lecturas) {
    for (const m of l.medidas) {
      rows.push([l.time.toISOString(), l.dispositivo, l.secuencia, l.perfil, SENSORES[m.sensor][0], m.valor, SENSORES[m.sensor][1], m.simulado ? 1 : 0]);
    }
  }
  const blob = new Blob(["﻿" + rows.map((r) => r.join(",")).join("\r\n")], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "telemetria.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

$("clear").addEventListener("click", () => {
  lecturas.length = 0;
  seguimiento = new Seguimiento();
  dispositivos.clear();
  graficas.clear();
  $("charts").replaceChildren();
  $("devices").replaceChildren();
  logList.replaceChildren();
  $("log-card").hidden = true;
  actualizarPanel();
});

// --- Panel: micrófono --------------------------------------------------------

const rxStatus = $("rx-status");
const rxProgress = $("rx-progress");
const listenButton = $("listen");
let listening = false;
let starting = false;
let liveReceiver = null;
let micContext = null;
let micStream = null;
let sourceNode = null;
let processorNode = null;
let silentGain = null;

function setStatus(element, text, kind = "") {
  element.textContent = text;
  element.dataset.kind = kind;
}

function idleRx() {
  setStatus(rxStatus, listening ? "Escuchando lecturas…" : "Micrófono apagado");
}

function createLiveReceiver(rate) {
  let supportsModuleWorker = false;
  let worker = null;
  if (window.Worker) {
    worker = new Worker("receptor.js?v=20261127c", {
      get type() {
        supportsModuleWorker = true;
        return "module";
      },
    });
  }
  if (!supportsModuleWorker) {
    if (worker) worker.terminate();
    const session = new LiveSession(rate, handleReceiverEvent, { maxSeconds: MAX_LIVE_SECONDS });
    return { feed: (s, k, r) => session.feed(s, k, r), reset: () => session.reset(), stop: () => session.reset() };
  }
  worker.onmessage = ({ data }) => handleReceiverEvent(data);
  worker.onerror = (event) => anotar(`Error del receptor: ${event.message}`, "error-text");
  worker.postMessage({ type: "start", captureRate: rate, maxSeconds: MAX_LIVE_SECONDS });
  return {
    feed: (samples, key, replay) => worker.postMessage({ type: "audio", samples, key, replayCheck: replay }, [samples.buffer]),
    reset: () => worker.postMessage({ type: "reset" }),
    stop: () => worker.terminate(),
  };
}

// En el móvil, si la pantalla se apaga el navegador corta el micrófono o pausa el envío.
let wakeLock = null;

async function keepScreenOn() {
  if (wakeLock || !navigator.wakeLock || document.visibilityState !== "visible") return;
  if (!listening && !emitiendo) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => {
      wakeLock = null;
    });
  } catch {
    wakeLock = null;
  }
}

function releaseScreen() {
  if (listening || emitiendo) return;
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") keepScreenOn();
});

function stopListening() {
  listening = false;
  if (processorNode) {
    if (processorNode.port) processorNode.port.onmessage = null;
    else processorNode.onaudioprocess = null;
    processorNode.disconnect();
    processorNode = null;
  }
  for (const node of [sourceNode, silentGain]) if (node) node.disconnect();
  sourceNode = null;
  silentGain = null;
  if (micStream) for (const track of micStream.getTracks()) track.stop();
  micStream = null;
  if (micContext) micContext.close().catch(() => {});
  micContext = null;
  if (liveReceiver) liveReceiver.stop();
  liveReceiver = null;
  rxProgress.hidden = true;
  listenButton.textContent = "Activar micrófono";
  listenButton.classList.replace("stop", "primary");
  $("dot-panel").className = "dot";
  releaseScreen();
  idleRx();
}

async function startListening() {
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setStatus(rxStatus, "El micrófono necesita HTTPS o localhost.", "error");
    return;
  }
  if (emitiendo) detenerEnvio();
  setStatus(rxStatus, "Solicitando permiso de micrófono…");
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
  } catch (error) {
    const denied = error && error.name === "NotAllowedError";
    setStatus(rxStatus, denied ? "Permiso de micrófono denegado." : "No se pudo abrir el micrófono.", "error");
    return;
  }
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("este navegador no admite Web Audio");
    try {
      micContext = new AudioContextClass({ sampleRate: FS });
      sourceNode = micContext.createMediaStreamSource(micStream);
    } catch {
      if (micContext) micContext.close().catch(() => {});
      micContext = new AudioContextClass();
      sourceNode = micContext.createMediaStreamSource(micStream);
    }
    liveReceiver = createLiveReceiver(micContext.sampleRate);
    if (micContext.state === "suspended") await micContext.resume();
    const onAudio = (samples) => {
      if (listening) liveReceiver.feed(samples, keyBytes(), replayCheck.checked);
    };
    if (micContext.audioWorklet && window.AudioWorkletNode) {
      try {
        await micContext.audioWorklet.addModule("captura.js?v=20261127c");
        processorNode = new AudioWorkletNode(micContext, "captura", { outputChannelCount: [1] });
        processorNode.port.onmessage = (event) => onAudio(event.data);
      } catch {
        processorNode = null;
      }
    }
    if (!processorNode) {
      processorNode = micContext.createScriptProcessor(4096, 1, 1);
      processorNode.onaudioprocess = (event) => onAudio(Float32Array.from(event.inputBuffer.getChannelData(0)));
    }
    silentGain = micContext.createGain();
    silentGain.gain.value = 0;
    sourceNode.connect(processorNode);
    processorNode.connect(silentGain);
    silentGain.connect(micContext.destination);
    listening = true;
    keepScreenOn();
    listenButton.textContent = "Apagar micrófono";
    listenButton.classList.replace("primary", "stop");
    $("dot-panel").className = "dot on";
    idleRx();
  } catch (error) {
    stopListening();
    setStatus(rxStatus, `No se pudo iniciar la escucha: ${error.message}`, "error");
  }
}

listenButton.addEventListener("click", async () => {
  if (starting) return;
  if (listening) {
    stopListening();
    return;
  }
  starting = true;
  listenButton.disabled = true;
  try {
    await startListening();
  } finally {
    starting = false;
    listenButton.disabled = false;
  }
});

function handleReceiverEvent(event) {
  if (!listening) return;
  if (event.error) anotar(`Error al decodificar: ${event.error}`, "error-text");
  for (const result of event.results) {
    if (result.message !== null) registrarLectura(result.message, result.profile);
    else if (result.rejected !== null) {
      anotar(result.rejected === "repetido" ? "Descartada: lectura repetida (posible grabación reenviada)" : "Descartada: lectura antigua o con la hora mal puesta", "error-text");
    } else if (result.failed) {
      anotar("Señal recibida pero no decodificada (prueba Robusto, más volumen o acerca los equipos)", "error-text");
    }
  }
  if (event.state === "recording") {
    setStatus(rxStatus, `Recibiendo… ${Math.round(event.progress * 100)} %`, "busy");
    rxProgress.value = event.progress;
    rxProgress.hidden = false;
  } else {
    rxProgress.hidden = true;
    idleRx();
  }
}

// --- Sensor: medir y emitir ----------------------------------------------------

const txStatus = $("tx-status");
const txProgress = $("tx-progress");
const startButton = $("start");
const deviceInput = $("device-id");
const intervalSelect = $("interval");
const casillas = { tilt: $("s-tilt"), accel: $("s-accel"), battery: $("s-battery"), temp: $("s-temp"), hum: $("s-hum") };

deviceInput.value = storage("dispositivo") ?? String(1 + Math.floor(Math.random() * 254));
deviceInput.addEventListener("change", () => storage("dispositivo", deviceInput.value));

let emitiendo = false;
let secuencia = 0;
let temporizador = null;
let playbackContext = null;
let gravedad = null;
let bateria = null;
const inicio = Date.now();

window.addEventListener("devicemotion", (event) => {
  const g = event.accelerationIncludingGravity;
  if (g && g.x !== null && g.y !== null && g.z !== null) gravedad = { x: g.x, y: g.y, z: g.z };
});

if (navigator.getBattery) {
  navigator.getBattery().then((b) => {
    bateria = b;
  }).catch(() => {});
}

function soporte() {
  const faltan = [];
  if (!gravedad) faltan.push("acelerómetro");
  if (!bateria) faltan.push("batería");
  $("sensor-support").textContent = faltan.length
    ? `Este equipo no da datos de: ${faltan.join(" y ")}. Esas medidas no se envían; las simuladas sí.`
    : "Acelerómetro y batería disponibles.";
}
setTimeout(soporte, 1500);

function medir() {
  const medidas = [];
  const t = (Date.now() - inicio) / 1000;
  if (casillas.temp.checked) medidas.push({ sensor: 1, valor: temperaturaSimulada(t), simulado: true });
  if (casillas.hum.checked) medidas.push({ sensor: 2, valor: humedadSimulada(t), simulado: true });
  if (gravedad && casillas.accel.checked) medidas.push({ sensor: 4, valor: magnitud(gravedad) });
  if (gravedad && casillas.tilt.checked) {
    const { cabeceo, alabeo } = inclinacion(gravedad);
    medidas.push({ sensor: 5, valor: cabeceo }, { sensor: 6, valor: alabeo });
  }
  if (bateria && casillas.battery.checked) medidas.push({ sensor: 7, valor: bateria.level * 100 });
  return medidas;
}

async function ensurePlaybackContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error("este navegador no admite Web Audio");
  if (!playbackContext) {
    try {
      playbackContext = new AudioContextClass({ sampleRate: FS });
    } catch {
      playbackContext = new AudioContextClass();
    }
  }
  if (playbackContext.state === "suspended") await playbackContext.resume();
  return playbackContext;
}

async function enviarLectura() {
  temporizador = null;
  if (!emitiendo) return;
  const comienzo = Date.now();
  const dispositivo = Math.max(0, Math.min(255, Math.trunc(Number(deviceInput.value)) || 0));
  const medidas = medir();
  if (medidas.length === 0) {
    setStatus(txStatus, "Nada que enviar: marca al menos una medida disponible.", "error");
  } else {
    try {
      const datos = codificar(dispositivo, secuencia, medidas);
      const signal = await send(datos, keyBytes(), profile);
      const gain = volume();
      if (gain !== 1) for (let i = 0; i < signal.length; i++) signal[i] *= gain;
      const context = await ensurePlaybackContext();
      const buffer = context.createBuffer(1, signal.length, FS);
      buffer.getChannelData(0).set(signal);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const seconds = signal.length / FS;
      const ended = new Promise((resolve) => {
        source.onended = resolve;
      });
      const start = context.currentTime;
      source.start();
      setStatus(txStatus, `Enviando lectura #${secuencia} (${numero.format(seconds)} s)`, "send");
      txProgress.hidden = false;
      const tick = () => {
        if (txProgress.hidden) return;
        txProgress.value = Math.min(1, (context.currentTime - start) / seconds);
        requestAnimationFrame(tick);
      };
      tick();
      mostrarEnviada(dispositivo, medidas, datos, seconds);
      secuencia = (secuencia + 1) & 0xffff;
      await ended;
    } catch (error) {
      setStatus(txStatus, `No se pudo enviar: ${error.message}`, "error");
    }
    txProgress.hidden = true;
  }
  if (!emitiendo) return;
  // El intervalo varía al azar ±10 % para que dos sensores no queden sincronizados chocando siempre.
  const intervalo = Number(intervalSelect.value) * 1000 * (0.9 + 0.2 * Math.random());
  const espera = Math.max(500, intervalo - (Date.now() - comienzo));
  if (txStatus.dataset.kind !== "error") setStatus(txStatus, `Próxima lectura en ${Math.round(espera / 1000)} s`);
  temporizador = setTimeout(enviarLectura, espera);
}

function mostrarEnviada(dispositivo, medidas, datos, seconds) {
  const box = $("last-sent");
  box.hidden = false;
  box.replaceChildren();
  const line = document.createElement("div");
  line.textContent = `Dispositivo ${dispositivo}, lectura #${secuencia}: ${medidas.map((m) => `${SENSORES[m.sensor][3]} ${formatoValor({ ...m, simulado: Boolean(m.simulado) })}`).join(" · ")}`;
  const bytes = document.createElement("code");
  bytes.textContent = `${datos.length} bytes en ${numero.format(seconds)} s: ${Array.from(datos, (b) => b.toString(16).padStart(2, "0")).join(" ")}`;
  box.append(line, bytes);
}

async function iniciarEnvio() {
  // En iOS el acelerómetro exige pedir permiso tras un toque del usuario.
  if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === "function") {
    try {
      await DeviceMotionEvent.requestPermission();
    } catch {
      // Sin permiso se envían solo las medidas disponibles.
    }
  }
  if (listening) stopListening();
  await ensurePlaybackContext();
  emitiendo = true;
  secuencia = 0;
  startButton.textContent = "Detener envío";
  startButton.classList.replace("primary", "stop");
  $("dot-sensor").className = "dot on";
  keepScreenOn();
  soporte();
  enviarLectura();
}

function detenerEnvio() {
  emitiendo = false;
  if (temporizador) clearTimeout(temporizador);
  temporizador = null;
  startButton.textContent = "Iniciar envío";
  startButton.classList.replace("stop", "primary");
  $("dot-sensor").className = "dot";
  txProgress.hidden = true;
  setStatus(txStatus, "Detenido");
  releaseScreen();
}

startButton.addEventListener("click", async () => {
  if (emitiendo) detenerEnvio();
  else {
    startButton.disabled = true;
    try {
      await iniciarEnvio();
    } catch (error) {
      detenerEnvio();
      setStatus(txStatus, `No se pudo iniciar: ${error.message}`, "error");
    } finally {
      startButton.disabled = false;
    }
  }
});

// --- Simulación sin micrófono ---------------------------------------------------

const simSnr = $("sim-snr");
const simResult = $("sim-result");
const simButton = $("simulate");

simSnr.addEventListener("input", () => {
  $("sim-snr-value").textContent = `${Number(simSnr.value) < 0 ? "−" : ""}${Math.abs(simSnr.value)} dB`;
});

let spareGaussian = null;

function gaussianRandom() {
  if (spareGaussian !== null) {
    const value = spareGaussian;
    spareGaussian = null;
    return value;
  }
  let u = 0;
  while (u === 0) u = Math.random();
  const v = Math.random();
  const r = Math.sqrt(-2 * Math.log(u));
  spareGaussian = r * Math.sin(2 * Math.PI * v);
  return r * Math.cos(2 * Math.PI * v);
}

simButton.addEventListener("click", async () => {
  simButton.disabled = true;
  const snr = Number(simSnr.value);
  const key = keyBytes();
  const secuencias = { 101: 0, 102: 0 };
  let recibidas = 0;
  const total = 20;
  try {
    for (let n = 0; n < total; n++) {
      const dispositivo = n % 2 ? 102 : 101;
      const t = n * 30 + (dispositivo === 102 ? 200 : 0);
      const datos = codificar(dispositivo, secuencias[dispositivo]++, [
        { sensor: 1, valor: temperaturaSimulada(t) + (dispositivo === 102 ? 1.5 : 0), simulado: true },
        { sensor: 2, valor: humedadSimulada(t), simulado: true },
      ]);
      const signal = await send(datos, key, profile);
      let power = 0;
      for (const s of signal) power += s * s;
      const sigma = Math.sqrt(power / signal.length / 10 ** (snr / 10));
      const noisy = new Float32Array(signal.length + 4000);
      noisy.set(signal, 2000);
      for (let i = 0; i < noisy.length; i++) noisy[i] += sigma * gaussianRandom();
      const back = await receive(noisy, key);
      if (back !== null) {
        recibidas++;
        registrarLectura(back, profile);
      }
      simResult.textContent = `Simuladas ${n + 1} de ${total}: ${recibidas} recibidas.`;
      await new Promise((r) => setTimeout(r, 0));
    }
    simResult.textContent = `Listo: ${recibidas} de ${total} lecturas recibidas con ${PROFILE_LABELS[profile]} a ${simSnr.value} dB. Mira el panel.`;
  } catch (error) {
    simResult.textContent = `No se pudo simular: ${error.message}`;
  } finally {
    simButton.disabled = false;
  }
});

showTab("panel");
idleRx();
