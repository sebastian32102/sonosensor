// Pasa las sesiones grabadas por sesion_aire.py por el receptor en flujo de la web, en trozos
// de 4096 muestras como el panel, y cuenta lecturas recibidas, perdidas y erroneas.
// Uso, desde modem/: node aire/decodificar_sesion.mjs CARPETA > resultados/aire_sesiones.csv
import { readFileSync } from "node:fs";
import { StreamReceiver, FS } from "../../web/sonomodem.js";
import { decodificar, Seguimiento } from "../../web/telemetria.js";

const folder = process.argv[2];
const rows = readFileSync(`${folder}/manifiesto.csv`, "utf8").trim().split(/\r?\n/).slice(1).map((r) => r.split(","));
const sesiones = new Map();
for (const [file, perfil, ganancia, dispositivo, secuencia, inicio, fin, hex] of rows) {
  if (!sesiones.has(file)) sesiones.set(file, { perfil, ganancia, dispositivo: Number(dispositivo), esperadas: new Map() });
  sesiones.get(file).esperadas.set(Number(secuencia), { hex, fin: Number(fin) });
}

console.log("archivo,perfil,ganancia,enviadas,recibidas,perdidas,erroneas,latencia_media_s");
for (const [file, s] of sesiones) {
  const bytes = readFileSync(`${folder}/${file}`);
  const audio = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const receiver = new StreamReceiver();
  const seguimiento = new Seguimiento();
  let recibidas = 0;
  let erroneas = 0;
  const latencias = [];
  for (let off = 0; off < audio.length; off += 4096) {
    const event = await receiver.push(audio.slice(off, off + 4096));
    for (const r of event.results) {
      if (!r.message) continue;
      const hex = Buffer.from(r.message).toString("hex");
      let lectura = null;
      try {
        lectura = decodificar(r.message);
      } catch {
        lectura = null;
      }
      const esperada = lectura && s.esperadas.get(lectura.secuencia);
      if (!esperada || esperada.hex !== hex || lectura.dispositivo !== s.dispositivo) {
        erroneas++;
        continue;
      }
      if (seguimiento.registrar(lectura.dispositivo, lectura.secuencia) === "repetida") continue;
      recibidas++;
      latencias.push((off + 4096) / FS - esperada.fin);
    }
  }
  const media = latencias.length ? latencias.reduce((a, b) => a + b, 0) / latencias.length : "";
  const enviadas = s.esperadas.size;
  console.log([file, s.perfil, s.ganancia, enviadas, recibidas, enviadas - recibidas, erroneas, media === "" ? "" : media.toFixed(2)].join(","));
}
