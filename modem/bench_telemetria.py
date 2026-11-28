"""Simulacion: entrega de lecturas frente a ruido blanco, y duracion de cada lectura.

Uso, desde modem/: python bench_telemetria.py
Escribe resultados/sim_entrega.csv y resultados/duracion.csv.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np

from sonomodem import PROFILES, receive, send
from sonomodem.modem import FS
from telemetria import Medida, codificar

SEED = 20261127
SNRS = list(range(-20, 1, 2))
TRIALS = 100
OUT = Path(__file__).resolve().parent / "resultados"


def add_awgn(signal: np.ndarray, snr_db: float, rng: np.random.Generator) -> np.ndarray:
    """Ruido blanco gaussiano con la SNR medida sobre toda la senal."""
    power = float(np.mean(signal.astype(np.float64) ** 2))
    noise = rng.normal(0.0, np.sqrt(power / 10.0 ** (snr_db / 10.0)), signal.shape)
    return (signal.astype(np.float64) + noise).astype(np.float32)


def lectura(rng: np.random.Generator, secuencia: int, n: int = 4) -> bytes:
    medidas = [Medida(1 + i % 7, float(rng.uniform(-50, 100))) for i in range(n)]
    return codificar(int(rng.integers(0, 256)), secuencia, medidas)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    rng = np.random.default_rng(SEED)
    with open(OUT / "duracion.csv", "w", encoding="utf-8") as f:
        f.write("perfil,medidas,bytes,segundos,lecturas_por_minuto_max\n")
        for profile in PROFILES:
            for n in (1, 2, 4, 8, 14):
                seconds = len(send(lectura(rng, 0, n), None, profile)) / FS
                f.write(f"{profile},{n},{4 + 3 * n},{seconds:.3f},{60 / seconds:.1f}\n")
    with open(OUT / "sim_entrega.csv", "w", encoding="utf-8") as f:
        f.write("perfil,snr_db,intentos,recibidas,erroneas\n")
        for profile in PROFILES:
            for snr in SNRS:
                ok = wrong = 0
                for k in range(TRIALS):
                    data = lectura(rng, k)
                    back = receive(add_awgn(send(data, None, profile), snr, rng), None)
                    if back == data:
                        ok += 1
                    elif back is not None:
                        wrong += 1
                f.write(f"{profile},{snr},{TRIALS},{ok},{wrong}\n")
                f.flush()
                print(profile, snr, ok, wrong, flush=True)


if __name__ == "__main__":
    main()
