<p align="center"><img src="web/icono.svg" alt="" width="72"></p>

# SonoSensor: telemetría por sonido

SonoSensor envía lecturas de sensores entre dispositivos cercanos usando solo el altavoz y el micrófono. Un equipo hace de **sensor**: mide y emite una lectura cada pocos segundos. Otro hace de **panel**: escucha, decodifica y grafica las lecturas en vivo, y cuenta las que se pierden.

La transmisión usa un módem acústico propio (`modem/sonomodem` y `web/sonomodem.js`): MFSK a 48 kHz con 3 bytes por símbolo y corrección Reed-Solomon, inspirado en ggwave.

## Contenido

| Carpeta | Qué hay |
|---|---|
| `web/` | La aplicación: página estática sin dependencias. Modos Panel, Sensor y Ajustes. |
| `modem/` | El módem en Python (`sonomodem/`), el formato de las lecturas (`telemetria/`), las pruebas, la simulación (`bench_telemetria.py`) y la prueba por aire (`aire/`). |
| `firmware/` | Emisor para ESP32 con amplificador I2S (`esp32_telemetria/`) y una prueba de PC de su núcleo (`prueba_pc/`). |
| `docs/` | Artículo en formato IEEE, informe de pruebas y documento de funcionamiento interno, en PDF y con su fuente HTML. |

## Usar la web

Se publica con GitHub Pages: en el repositorio, *Settings → Pages → Source: GitHub Actions*. Desde entonces, cada cambio en `main` corre las pruebas y publica `web/` en `https://<usuario>.github.io/<repositorio>/`. Para probarla en local:

```bash
cd web
python -m http.server 8790
```

Abre `http://localhost:8790`. El micrófono y los sensores del móvil solo funcionan en `localhost` o con `https`; entre dos móviles, usa la dirección publicada.

1. En el equipo que mide: **Sensor**, elige número de dispositivo, intervalo y medidas, y pulsa **Iniciar envío**.
2. En el panel: **Panel → Activar micrófono**. Cada lectura aparece en su tarjeta y en las gráficas; **Exportar CSV** descarga los datos.
3. Sin un segundo equipo: **Ajustes → Simular lecturas** pasa lecturas con ruido por el receptor.

Medidas disponibles en el navegador: inclinación y aceleración (acelerómetro del móvil), batería (Chrome en Android y escritorio), y temperatura y humedad **simuladas**, que viajan marcadas como tales y se muestran con `*`.

## Formato de una lectura

```
formato (1) | dispositivo (1) | secuencia (2) | n × [sensor (1) | valor (2)]
```

`valor` es la medida × 100 en un entero de 16 bits con signo. El bit alto del byte de sensor marca una medida simulada. Una lectura con 4 medidas ocupa 16 bytes. El panel detecta lecturas perdidas por los saltos en `secuencia`. Sensores: 1 temperatura, 2 humedad, 3 luz, 4 aceleración, 5 cabeceo, 6 alabeo, 7 batería.

## Pruebas

```bash
cd modem
pip install -r requirements.txt
python -m pytest -q
cd ../web
node test/telemetria.mjs
node test/roundtrip.mjs
node test/stream.mjs
```

`test_telemetria.py` y `telemetria.mjs` comprueban el formato con el mismo vector de bytes, que también usa el firmware, y la ida y vuelta por el módem. Las demás pruebas cubren el módem: Reed-Solomon, tramas, cifrado, receptor en flujo e interoperabilidad entre Python y JavaScript.

## Mediciones

- **Simulación** (`python bench_telemetria.py`): entrega de lecturas frente a ruido blanco, y duración de cada lectura. Resultados en `modem/resultados/`.
- **Por aire** (`python aire/sesion_aire.py SALIDA ENTRADA CARPETA`, y después `node aire/decodificar_sesion.mjs CARPETA`): un sensor simulado emite sesiones de lecturas seguidas por el altavoz y el receptor de la web las decodifica de la grabación. Los índices de dispositivo de audio se listan con `python -c "import sounddevice as sd; print(sd.query_devices())"`.

Las cifras y su análisis están en `docs/`.

## ESP32

`firmware/esp32_telemetria/` es un sketch de Arduino para un ESP32 con un amplificador I2S MAX98357A y un altavoz: emite una lectura cada 10 s, con un DHT22 y una fotorresistencia opcionales. El cableado y la configuración están al comienzo del `.ino`. Necesita el core de Arduino para ESP32 3.x.

**Estado:** el firmware no se ha compilado ni probado en hardware. Su núcleo (`sono_tx.cpp`) es C++ portable; `firmware/prueba_pc/prueba_tx.cpp` lo prueba en un PC y genera un WAV que `modem/verificar_wav.py` decodifica, pero en el equipo de desarrollo no había compilador de C++ para ejecutarla.

## Límites

- Sin clave, las lecturas viajan en claro: cualquiera cerca puede oírlas o imitarlas. Con clave se cifran y se autentican (el ESP32 aún no admite clave).
- Es comunicación en un solo sentido y sin confirmación: el sensor no sabe si el panel recibió la lectura.
- Varios sensores que emiten a la vez se interfieren, y el sensor no escucha antes de emitir. Para que dos sensores no queden sincronizados chocando siempre, cada intervalo varía al azar ±10 %; aun así, cuando dos envíos coinciden se pierden. No se midió con varios sensores reales.
- Todas las pruebas por aire se hicieron con un portátil en una sala.

## Uso de inteligencia artificial

En el desarrollo del código se usó un asistente de programación basado en inteligencia artificial.

## Licencia

MIT (ver `LICENSE`). Autor: Sebastián Theran Gonzales (CUC). El módem se inspira en ggwave de Georgi Gerganov (MIT), tomado como referencia sin copiar su código.
