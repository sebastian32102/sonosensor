// Cálculos a partir de los sensores del móvil y señales simuladas para equipos sin sensores.

// Inclinación en grados a partir de la gravedad que mide el acelerómetro (m/s²): cabeceo
// alrededor del eje x del móvil y alabeo alrededor del eje y. Con el móvil plano y la
// pantalla hacia arriba ambos son 0.
export function inclinacion({ x, y, z }) {
  const grados = 180 / Math.PI;
  return {
    cabeceo: Math.atan2(-x, Math.hypot(y, z)) * grados,
    alabeo: Math.atan2(y, z) * grados,
  };
}

export function magnitud({ x, y, z }) {
  return Math.hypot(x, y, z);
}

// Señales simuladas, lentas y suaves, para probar el panel sin hardware. Siempre se envían
// marcadas como simuladas.
export function temperaturaSimulada(segundos) {
  return 24 + 3 * Math.sin((2 * Math.PI * segundos) / 600);
}

export function humedadSimulada(segundos) {
  return 55 + 8 * Math.sin((2 * Math.PI * segundos) / 900 + 1);
}
