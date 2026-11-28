"""Prueba por aire: simula un sensor que emite lecturas seguidas y graba lo que oye el micro.

Por cada perfil y ganancia reproduce una sesion continua de LECTURAS lecturas, una cada
INTERVALO segundos, y la graba entera. Guarda cada sesion como float32 crudo a 48 kHz y un
manifiesto con las lecturas esperadas; decodificar_sesion.mjs las pasa por el receptor de la
web. El volumen del sistema lo fija quien ejecuta; aqui solo cambia la ganancia digital.

Uso, desde modem/: python aire/sesion_aire.py SALIDA ENTRADA CARPETA
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np
import sounddevice as sd

from sonomodem import PROFILES, send
from sonomodem.modem import FS
from telemetria import Medida, codificar

OUT, INP, FOLDER = int(sys.argv[1]), int(sys.argv[2]), Path(sys.argv[3])
GAINS = [1.0, 0.25, 0.06]
LECTURAS = 10
INTERVALO = 5.0

FOLDER.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(20261127)
with open(FOLDER / "manifiesto.csv", "w", encoding="utf-8") as manifest:
    manifest.write("archivo,perfil,ganancia,dispositivo,secuencia,inicio_s,fin_s,lectura_hex\n")
    for p, profile in enumerate(PROFILES):
        for g, gain in enumerate(GAINS):
            dispositivo = 10 * (p + 1) + g
            name = f"{profile}_{gain}.f32"
            total = int(FS * (INTERVALO * LECTURAS + 2))
            x = np.zeros(total, dtype=np.float32)
            for seq in range(LECTURAS):
                medidas = [Medida(1, float(rng.uniform(18, 30))), Medida(2, float(rng.uniform(30, 80))),
                           Medida(5, float(rng.uniform(-45, 45))), Medida(7, float(rng.uniform(10, 100)))]
                data = codificar(dispositivo, seq, medidas)
                sig = send(data, None, profile) * gain
                start = int(FS * (1 + seq * INTERVALO))
                x[start:start + len(sig)] += sig
                manifest.write(f"{name},{profile},{gain},{dispositivo},{seq},{start / FS:.3f},"
                               f"{(start + len(sig)) / FS:.3f},{data.hex()}\n")
            y = sd.playrec(x.reshape(-1, 1), samplerate=FS, channels=1, device=(INP, OUT), dtype="float32")
            sd.wait()
            y[:, 0].astype(np.float32).tofile(FOLDER / name)
            manifest.flush()
            print(name, f"pico {float(np.abs(y).max()):.4f}", flush=True)
