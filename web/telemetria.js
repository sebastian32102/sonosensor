// Formato binario de una lectura de telemetría (igual que telemetria/registro.py):
//   formato (1) | dispositivo (1) | secuencia (2, big-endian) | n x [sensor (1) | valor (2)]
// El valor es un entero con signo de 16 bits: la medida por la escala del sensor. El bit
// alto del byte de sensor marca una medida simulada.

export const FORMATO = 1;
export const CABECERA = 4;
export const SIMULADO = 0x80;
export const MAX_LECTURAS = 14;

// id: [nombre, unidad, escala, etiqueta]
export const SENSORES = {
  1: ["temperatura", "°C", 100, "Temperatura"],
  2: ["humedad", "%", 100, "Humedad"],
  3: ["luz", "%", 100, "Luz"],
  4: ["aceleracion", "m/s²", 100, "Aceleración"],
  5: ["cabeceo", "°", 100, "Cabeceo"],
  6: ["alabeo", "°", 100, "Alabeo"],
  7: ["bateria", "%", 100, "Batería"],
};

export function codificar(dispositivo, secuencia, medidas) {
  if (!Number.isInteger(dispositivo) || dispositivo < 0 || dispositivo > 255) {
    throw new Error("dispositivo fuera de rango (0-255)");
  }
  if (!Number.isInteger(secuencia) || secuencia < 0 || secuencia > 0xffff) {
    throw new Error("secuencia fuera de rango (0-65535)");
  }
  if (medidas.length < 1 || medidas.length > MAX_LECTURAS) {
    throw new Error(`entre 1 y ${MAX_LECTURAS} medidas por lectura`);
  }
  const out = new Uint8Array(CABECERA + 3 * medidas.length);
  out.set([FORMATO, dispositivo, secuencia >> 8, secuencia & 0xff]);
  medidas.forEach(({ sensor, valor, simulado = false }, i) => {
    if (!SENSORES[sensor]) throw new Error(`sensor desconocido: ${sensor}`);
    // Math.round redondea los .5 negativos hacia arriba; Python, al par. Para que ambos
    // den lo mismo se redondea aquí igual que round() de Python.
    const bruto = Math.max(-32768, Math.min(32767, roundHalfEven(valor * SENSORES[sensor][2])));
    const at = CABECERA + 3 * i;
    out[at] = sensor | (simulado ? SIMULADO : 0);
    out[at + 1] = (bruto >> 8) & 0xff;
    out[at + 2] = bruto & 0xff;
  });
  return out;
}

function roundHalfEven(x) {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

export function decodificar(data) {
  if (data.length < CABECERA + 3 || (data.length - CABECERA) % 3) {
    throw new Error("longitud inválida para una lectura");
  }
  if (data[0] !== FORMATO) throw new Error(`formato desconocido: ${data[0]}`);
  const medidas = [];
  for (let i = CABECERA; i < data.length; i += 3) {
    const sensor = data[i] & ~SIMULADO & 0xff;
    if (!SENSORES[sensor]) throw new Error(`sensor desconocido: ${sensor}`);
    let bruto = (data[i + 1] << 8) | data[i + 2];
    if (bruto & 0x8000) bruto -= 0x10000;
    medidas.push({ sensor, valor: bruto / SENSORES[sensor][2], simulado: Boolean(data[i] & SIMULADO) });
  }
  return { dispositivo: data[1], secuencia: (data[2] << 8) | data[3], medidas };
}

// Un salto mayor que este entre dos secuencias se toma como un reinicio del emisor.
export const MAX_SALTO = 1000;

// Cuenta lecturas recibidas, perdidas, repetidas y reinicios de cada dispositivo.
export class Seguimiento {
  constructor() {
    this.estado = new Map();
  }

  // Devuelve "nueva", "repetida" o "reinicio".
  registrar(dispositivo, secuencia) {
    let d = this.estado.get(dispositivo);
    if (!d) {
      d = { ultima: null, recibidas: 0, perdidas: 0, repetidas: 0, reinicios: 0 };
      this.estado.set(dispositivo, d);
    }
    let resultado = "nueva";
    if (d.ultima !== null) {
      const salto = (secuencia - d.ultima) & 0xffff;
      if (salto === 0) {
        d.repetidas += 1;
        return "repetida";
      }
      if (salto <= MAX_SALTO) {
        d.perdidas += salto - 1;
      } else {
        d.reinicios += 1;
        resultado = "reinicio";
      }
    }
    d.ultima = secuencia;
    d.recibidas += 1;
    return resultado;
  }

  // Fracción de lecturas que llegaron desde la primera recibida.
  entrega(dispositivo) {
    const d = this.estado.get(dispositivo);
    if (!d || d.recibidas + d.perdidas === 0) return null;
    return d.recibidas / (d.recibidas + d.perdidas);
  }
}
