"""Genera los WAV de prueba que leen las pruebas de la web: senales emitidas por Python.

Uso, desde modem/: python generar_fixtures.py
"""
from pathlib import Path

from sonomodem import cli, send
from telemetria import Medida, codificar

OUT = Path(__file__).resolve().parents[1] / "web" / "test" / "fixtures"
LECTURA = codificar(7, 513, [Medida(1, 23.45), Medida(2, 61.2, True), Medida(5, -12.34)])

CASOS = [
    # web/test/roundtrip.mjs: mensajes del modem, con clave "clave" y sin clave.
    ("py_robust.wav", b"hola sonosensor robust", b"clave", "robust"),
    ("py_normal.wav", b"hola sonosensor normal", b"clave", "normal"),
    ("py_fast.wav", b"hola sonosensor fast", b"clave", "fast"),
    ("py_nokey.wav", b"mensaje sin clave", None, "normal"),
    # web/test/telemetria.mjs: una lectura de telemetria.
    ("py_lectura_fast.wav", LECTURA, None, "fast"),
    ("py_lectura_clave.wav", LECTURA, b"clave del aula", "robust"),
]

for nombre, datos, clave, perfil in CASOS:
    cli._write_wav(str(OUT / nombre), send(datos, clave, perfil))
    print("escrito", nombre)
