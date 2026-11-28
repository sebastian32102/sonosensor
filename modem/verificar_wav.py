"""Decodifica un WAV con una lectura (por ejemplo, el de la prueba de PC del firmware).

Uso, desde modem/: python verificar_wav.py ARCHIVO.wav [--esperado HEX] [--empaquetado HEX]

Con --empaquetado, compara ademas los bytes que imprime prueba_tx con los que genera el
modem de Python para la misma lectura e identificador.
"""
import argparse
import sys

from sonomodem import api, cli, frame
from telemetria import decodificar


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("wav")
    parser.add_argument("--esperado", default="01070201010929" "8217e8" "05fb2e")
    parser.add_argument("--empaquetado")
    args = parser.parse_args()

    ok = True
    if args.empaquetado:
        pid, chunk, parity = api.PROFILES["fast"]
        python = frame.pack_message(bytes.fromhex(args.esperado), None, pid, chunk, parity, msg_id=1)
        iguales = python.hex() == args.empaquetado.lower()
        print("empaquetado igual que Python:", iguales)
        ok &= iguales
    data = api.receive(cli._read_wav(args.wav))
    if data is None:
        print("no se pudo decodificar")
        return 1
    print("bytes:", data.hex(), "| igual al esperado:", data.hex() == args.esperado)
    print("lectura:", decodificar(data))
    ok &= data.hex() == args.esperado
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
