import { readFileSync } from "node:fs";
import { send, receive, wavDecode, FS } from "../sonomodem.js";
import { codificar, decodificar, Seguimiento } from "../telemetria.js";
import { inclinacion, magnitud, temperaturaSimulada } from "../sensores.js";

let passed = 0;
let failed = 0;

function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const encoder = new TextEncoder();

// Mismo vector que tests/test_telemetria.py y que el firmware.
const VECTOR = [7, 513, [{ sensor: 1, valor: 23.45 }, { sensor: 2, valor: 61.2, simulado: true }, { sensor: 5, valor: -12.34 }]];
const VECTOR_HEX = "01070201" + "010929" + "8217e8" + "05fb2e";

check("vector común con Python", hex(codificar(...VECTOR)) === VECTOR_HEX, hex(codificar(...VECTOR)));

{
  const l = decodificar(codificar(...VECTOR));
  const ok =
    l.dispositivo === 7 &&
    l.secuencia === 513 &&
    JSON.stringify(l.medidas) ===
      JSON.stringify([
        { sensor: 1, valor: 23.45, simulado: false },
        { sensor: 2, valor: 61.2, simulado: true },
        { sensor: 5, valor: -12.34, simulado: false },
      ]);
  check("ida y vuelta de una lectura", ok, JSON.stringify(l));
}

{
  const l = decodificar(codificar(1, 0, [{ sensor: 4, valor: 500 }, { sensor: 4, valor: -500 }]));
  check("recorta valores fuera de rango", l.medidas[0].valor === 327.67 && l.medidas[1].valor === -327.68);
}

{
  const l = decodificar(codificar(1, 0, [{ sensor: 1, valor: 0.125 }, { sensor: 1, valor: -0.125 }, { sensor: 1, valor: 0.135 }]));
  const valores = l.medidas.map((m) => m.valor);
  check("redondea igual que Python", JSON.stringify(valores) === "[0.12,-0.12,0.14]", JSON.stringify(valores));
}

for (const [name, args] of [
  ["rechaza dispositivo fuera de rango", [256, 0, [{ sensor: 1, valor: 1 }]]],
  ["rechaza secuencia fuera de rango", [0, 70000, [{ sensor: 1, valor: 1 }]]],
  ["rechaza lectura vacía", [0, 0, []]],
  ["rechaza más de 14 medidas", [0, 0, Array(15).fill({ sensor: 1, valor: 1 })]],
  ["rechaza sensor desconocido", [0, 0, [{ sensor: 99, valor: 1 }]]],
]) {
  let threw = false;
  try {
    codificar(...args);
  } catch {
    threw = true;
  }
  check(name, threw);
}

for (const [name, data] of [
  ["rechaza datos vacíos", []],
  ["rechaza lectura sin medidas", [1, 0, 0, 0]],
  ["rechaza formato desconocido", [2, 0, 0, 0, 1, 0, 0]],
  ["rechaza sensor desconocido al leer", [1, 0, 0, 0, 9, 0, 0]],
  ["rechaza longitud incompleta", [1, 0, 0, 0, 1, 0]],
]) {
  let threw = false;
  try {
    decodificar(Uint8Array.from(data));
  } catch {
    threw = true;
  }
  check(name, threw);
}

{
  const s = new Seguimiento();
  const estados = [10, 11, 14, 14, 15, 2].map((n) => s.registrar(3, n));
  const d = s.estado.get(3);
  check(
    "seguimiento: perdidas, repetidas y reinicios",
    JSON.stringify(estados) === JSON.stringify(["nueva", "nueva", "nueva", "repetida", "nueva", "reinicio"]) &&
      d.recibidas === 5 && d.perdidas === 2 && d.repetidas === 1 && d.reinicios === 1 &&
      Math.abs(s.entrega(3) - 5 / 7) < 1e-12 && s.entrega(99) === null,
    JSON.stringify(d)
  );
}

{
  const s = new Seguimiento();
  for (const n of [65534, 65535, 0, 1]) s.registrar(1, n);
  const d = s.estado.get(1);
  check("seguimiento: de 65535 a 0 sin pérdidas", d.recibidas === 4 && d.perdidas === 0 && d.reinicios === 0);
}

for (const profile of ["robust", "normal", "fast"]) {
  for (const keyText of [null, "clave del aula"]) {
    const key = keyText === null ? null : encoder.encode(keyText);
    const data = codificar(...VECTOR);
    const signal = await send(data, key, profile);
    const padded = new Float32Array(3000 + signal.length + 2000);
    padded.set(signal, 3000);
    const back = await receive(padded, key);
    check(`lectura por el módem: ${profile} ${keyText ? "con" : "sin"} clave`, back !== null && hex(back) === VECTOR_HEX);
  }
}

for (const [file, keyText] of [["py_lectura_fast.wav", null], ["py_lectura_clave.wav", "clave del aula"]]) {
  const bytes = new Uint8Array(readFileSync(new URL(`./fixtures/${file}`, import.meta.url)));
  const back = await receive(wavDecode(bytes), keyText === null ? null : encoder.encode(keyText));
  check(`lee la lectura emitida por Python: ${file}`, back !== null && hex(back) === VECTOR_HEX);
}

{
  const plano = inclinacion({ x: 0, y: 0, z: 9.81 });
  const vertical = inclinacion({ x: 0, y: 9.81, z: 0 });
  const deLado = inclinacion({ x: -9.81, y: 0, z: 0 });
  check(
    "inclinación desde la gravedad",
    Math.abs(plano.cabeceo) < 1e-9 && Math.abs(plano.alabeo) < 1e-9 &&
      Math.abs(vertical.alabeo - 90) < 1e-9 && Math.abs(deLado.cabeceo - 90) < 1e-9
  );
  check("magnitud de la aceleración", Math.abs(magnitud({ x: 3, y: 4, z: 12 }) - 13) < 1e-12);
  check("temperatura simulada entre 21 y 27 °C", [0, 150, 300, 450].every((t) => {
    const v = temperaturaSimulada(t);
    return v >= 21 && v <= 27;
  }));
}

console.log("");
console.log(`Resumen: ${passed} PASS, ${failed} FAIL`);
process.exit(failed === 0 ? 0 : 1);
