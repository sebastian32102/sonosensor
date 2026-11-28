"""Formato binario de una lectura de telemetria y seguimiento de lecturas perdidas.

Una lectura ocupa 4 + 3*n bytes y viaja como un mensaje del modem (sonomodem):

    formato (1) | dispositivo (1) | secuencia (2, big-endian) | n x [sensor (1) | valor (2)]

El valor es un entero con signo de 16 bits: la medida multiplicada por la escala del
sensor (100 en todos, dos decimales). El bit alto del byte de sensor marca una medida
simulada, para que el panel nunca la muestre como real.
"""

from __future__ import annotations

from dataclasses import dataclass

FORMATO = 1
CABECERA = 4
SIMULADO = 0x80
MAX_LECTURAS = 14  # 4 + 3*14 = 46 bytes: cabe en un solo fragmento de 48

# id: (nombre, unidad, escala)
SENSORES: dict[int, tuple[str, str, int]] = {
    1: ("temperatura", "°C", 100),
    2: ("humedad", "%", 100),
    3: ("luz", "%", 100),
    4: ("aceleracion", "m/s²", 100),
    5: ("cabeceo", "°", 100),
    6: ("alabeo", "°", 100),
    7: ("bateria", "%", 100),
}


@dataclass(frozen=True)
class Medida:
    sensor: int
    valor: float
    simulado: bool = False

    @property
    def nombre(self) -> str:
        return SENSORES[self.sensor][0]

    @property
    def unidad(self) -> str:
        return SENSORES[self.sensor][1]


@dataclass(frozen=True)
class Lectura:
    dispositivo: int
    secuencia: int
    medidas: tuple[Medida, ...]


def codificar(dispositivo: int, secuencia: int, medidas) -> bytes:
    """Empaqueta una lectura. Los valores fuera de rango se recortan al de 16 bits."""
    if not 0 <= dispositivo <= 255:
        raise ValueError("dispositivo fuera de rango (0-255)")
    if not 0 <= secuencia <= 0xFFFF:
        raise ValueError("secuencia fuera de rango (0-65535)")
    medidas = list(medidas)
    if not 1 <= len(medidas) <= MAX_LECTURAS:
        raise ValueError(f"entre 1 y {MAX_LECTURAS} medidas por lectura")
    out = bytearray([FORMATO, dispositivo, secuencia >> 8, secuencia & 0xFF])
    for m in medidas:
        if m.sensor not in SENSORES:
            raise ValueError(f"sensor desconocido: {m.sensor}")
        escala = SENSORES[m.sensor][2]
        bruto = max(-32768, min(32767, round(m.valor * escala)))
        out.append(m.sensor | (SIMULADO if m.simulado else 0))
        out += (bruto & 0xFFFF).to_bytes(2, "big")
    return bytes(out)


def decodificar(data: bytes) -> Lectura:
    """Lee una lectura; lanza ValueError si el formato o algun sensor no son validos."""
    data = bytes(data)
    if len(data) < CABECERA + 3 or (len(data) - CABECERA) % 3:
        raise ValueError("longitud invalida para una lectura")
    if data[0] != FORMATO:
        raise ValueError(f"formato desconocido: {data[0]}")
    medidas = []
    for i in range(CABECERA, len(data), 3):
        sensor = data[i] & ~SIMULADO & 0xFF
        if sensor not in SENSORES:
            raise ValueError(f"sensor desconocido: {sensor}")
        bruto = int.from_bytes(data[i + 1:i + 3], "big", signed=True)
        medidas.append(Medida(sensor, bruto / SENSORES[sensor][2], bool(data[i] & SIMULADO)))
    return Lectura(data[1], (data[2] << 8) | data[3], tuple(medidas))


# Un salto mayor que este entre dos secuencias se toma como un reinicio del emisor (que
# vuelve a contar desde 0), no como lecturas perdidas.
MAX_SALTO = 1000


class Seguimiento:
    """Cuenta lecturas recibidas, perdidas, repetidas y reinicios de cada dispositivo."""

    def __init__(self) -> None:
        self.ultima: dict[int, int] = {}
        self.recibidas: dict[int, int] = {}
        self.perdidas: dict[int, int] = {}
        self.repetidas: dict[int, int] = {}
        self.reinicios: dict[int, int] = {}

    def registrar(self, dispositivo: int, secuencia: int) -> str:
        """Devuelve 'nueva', 'repetida' o 'reinicio'."""
        for d in (self.recibidas, self.perdidas, self.repetidas, self.reinicios):
            d.setdefault(dispositivo, 0)
        previa = self.ultima.get(dispositivo)
        if previa is None:
            estado = "nueva"
        else:
            salto = (secuencia - previa) & 0xFFFF
            if salto == 0:
                self.repetidas[dispositivo] += 1
                return "repetida"
            if salto <= MAX_SALTO:
                self.perdidas[dispositivo] += salto - 1
                estado = "nueva"
            else:
                self.reinicios[dispositivo] += 1
                estado = "reinicio"
        self.ultima[dispositivo] = secuencia
        self.recibidas[dispositivo] += 1
        return estado

    def entrega(self, dispositivo: int) -> float | None:
        """Fraccion de lecturas que llegaron desde la primera recibida."""
        total = self.recibidas.get(dispositivo, 0) + self.perdidas.get(dispositivo, 0)
        return None if total == 0 else self.recibidas[dispositivo] / total
