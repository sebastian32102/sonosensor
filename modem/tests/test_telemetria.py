import numpy as np
import pytest

from sonomodem import receive, send
from telemetria import Medida, Seguimiento, codificar, decodificar

# Mismo vector que web/test/telemetria.mjs y que el firmware: los tres deben dar estos bytes.
VECTOR = (7, 513, [Medida(1, 23.45), Medida(2, 61.2, True), Medida(5, -12.34)])
VECTOR_HEX = "01070201" "010929" "8217e8" "05fb2e"


def test_vector_comun():
    assert codificar(*VECTOR).hex() == VECTOR_HEX


def test_ida_y_vuelta():
    lectura = decodificar(bytes.fromhex(VECTOR_HEX))
    assert lectura.dispositivo == 7 and lectura.secuencia == 513
    assert [(m.sensor, m.valor, m.simulado) for m in lectura.medidas] == [
        (1, 23.45, False), (2, 61.2, True), (5, -12.34, False)]
    assert lectura.medidas[0].nombre == "temperatura" and lectura.medidas[0].unidad == "°C"


def test_recorta_fuera_de_rango():
    lectura = decodificar(codificar(1, 0, [Medida(4, 500.0), Medida(4, -500.0)]))
    assert [m.valor for m in lectura.medidas] == [327.67, -327.68]


def test_redondeo_igual_que_js():
    # 12,5 y -12,5 se redondean al par (12 y -12), como hace telemetria.js.
    data = codificar(1, 0, [Medida(1, 0.125), Medida(1, -0.125), Medida(1, 0.135)])
    assert [m.valor for m in decodificar(data).medidas] == [0.12, -0.12, 0.14]


@pytest.mark.parametrize("args", [
    (256, 0, [Medida(1, 1)]),
    (0, 70000, [Medida(1, 1)]),
    (0, 0, []),
    (0, 0, [Medida(1, 1)] * 15),
    (0, 0, [Medida(99, 1)]),
])
def test_rechaza_entradas_invalidas(args):
    with pytest.raises(ValueError):
        codificar(*args)


@pytest.mark.parametrize("data", [b"", b"\x01\x00\x00\x00", b"\x02\x00\x00\x00\x01\x00\x00",
                                  b"\x01\x00\x00\x00\x09\x00\x00", b"\x01\x00\x00\x00\x01\x00"])
def test_rechaza_datos_invalidos(data):
    with pytest.raises(ValueError):
        decodificar(data)


def test_seguimiento_cuenta_perdidas_repetidas_y_reinicios():
    s = Seguimiento()
    estados = [s.registrar(3, n) for n in (10, 11, 14, 14, 15, 2)]
    assert estados == ["nueva", "nueva", "nueva", "repetida", "nueva", "reinicio"]
    assert (s.recibidas[3], s.perdidas[3], s.repetidas[3], s.reinicios[3]) == (5, 2, 1, 1)
    assert s.entrega(3) == pytest.approx(5 / 7)
    assert s.entrega(99) is None


def test_seguimiento_pasa_de_65535_a_0_sin_perdidas():
    s = Seguimiento()
    for n in (65534, 65535, 0, 1):
        s.registrar(1, n)
    assert (s.recibidas[1], s.perdidas[1], s.reinicios[1]) == (4, 0, 0)


@pytest.mark.parametrize("perfil", ["robust", "normal", "fast"])
@pytest.mark.parametrize("clave", [None, b"clave del aula"])
def test_lectura_por_el_modem(perfil, clave):
    data = codificar(*VECTOR)
    signal = send(data, clave, perfil)
    rng = np.random.default_rng(1)
    signal = np.concatenate([np.zeros(3000), signal, np.zeros(2000)]).astype(np.float32)
    signal = signal + rng.normal(0, 0.01, len(signal)).astype(np.float32)
    assert decodificar(receive(signal, clave)) == decodificar(data)
