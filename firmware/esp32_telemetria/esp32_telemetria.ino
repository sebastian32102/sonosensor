// SonoSensor para ESP32: mide y emite una lectura por sonido cada INTERVALO_MS.
//
// Hardware: ESP32 con un amplificador I2S MAX98357A y un altavoz de 4-8 ohmios.
//   MAX98357A BCLK -> GPIO 26, LRC -> GPIO 25, DIN -> GPIO 22, VIN -> 5 V, GND -> GND.
// Opcional: sensor DHT22 (datos -> GPIO 4) y fotorresistencia en divisor con 10 kohm (GPIO 34).
// Requiere el core de Arduino para ESP32 version 3.x (usa ESP_I2S.h). Con USAR_DHT22, la
// biblioteca "DHT sensor library" de Adafruit.
//
// Emite el formato v1 del modem (sin clave): el panel de SonoSensor debe tener la
// clave vacia para aceptar estas lecturas.

#include <Arduino.h>
#include <ESP_I2S.h>

#include "sono_tx.h"

// --- Configuracion ------------------------------------------------------------------
#define USAR_DHT22 0   // 1 con un DHT22 conectado; 0 envia temperatura y humedad simuladas
#define USAR_LUZ 0     // 1 con la fotorresistencia en PIN_LUZ

constexpr uint8_t DISPOSITIVO = 42;          // numero que vera el panel (0-255)
constexpr uint32_t INTERVALO_MS = 10000;     // una lectura cada 10 s
constexpr sono::Profile PERFIL = sono::Profile::Robust;
constexpr float VOLUMEN = 0.8f;              // 0-1; bajalo si el altavoz distorsiona

constexpr int PIN_BCLK = 26;
constexpr int PIN_LRC = 25;
constexpr int PIN_DIN = 22;
constexpr int PIN_DHT = 4;
constexpr int PIN_LUZ = 34;

#if USAR_DHT22
#include <DHT.h>
DHT dht(PIN_DHT, DHT22);
#endif

I2SClass i2s;
uint16_t secuencia = 0;
uint8_t mensaje_id = 0;

void emitir(const uint8_t* datos, size_t n) {
  static uint8_t empaquetado[sono::MAX_PACKED];
  size_t total = sono::pack_message(datos, n, PERFIL, mensaje_id++, empaquetado);
  if (total == 0) return;
  sono::Modulator mod(empaquetado, total, PERFIL);
  static float bloque[256];
  static int16_t pcm[256];
  while (size_t k = mod.next(bloque, 256)) {
    for (size_t i = 0; i < k; i++) pcm[i] = static_cast<int16_t>(bloque[i] * VOLUMEN * 32767.0f);
    i2s.write(reinterpret_cast<uint8_t*>(pcm), k * sizeof(int16_t));
  }
  // Silencio al final: deja a cero los bufferes del DMA para que no repitan el ultimo trozo.
  memset(pcm, 0, sizeof pcm);
  for (int i = 0; i < 40; i++) i2s.write(reinterpret_cast<uint8_t*>(pcm), sizeof pcm);
}

void setup() {
  Serial.begin(115200);
  i2s.setPins(PIN_BCLK, PIN_LRC, PIN_DIN);
  if (!i2s.begin(I2S_MODE_STD, sono::FS, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO)) {
    Serial.println("No se pudo iniciar I2S");
    while (true) delay(1000);
  }
#if USAR_DHT22
  dht.begin();
#endif
  mensaje_id = static_cast<uint8_t>(esp_random()) | 1;
  Serial.printf("SonoSensor ESP32: dispositivo %u, una lectura cada %lu ms\n", DISPOSITIVO, INTERVALO_MS);
}

void loop() {
  uint32_t inicio = millis();
  sono::Medida medidas[4];
  size_t n = 0;
#if USAR_DHT22
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t)) medidas[n++] = {1, t, false};
  if (!isnan(h)) medidas[n++] = {2, h, false};
#else
  // Mismas senales simuladas que la web (sensores.js), marcadas como simuladas.
  double s = inicio / 1000.0;
  medidas[n++] = {1, 24.0 + 3.0 * sin(2.0 * PI * s / 600.0), true};
  medidas[n++] = {2, 55.0 + 8.0 * sin(2.0 * PI * s / 900.0 + 1.0), true};
#endif
#if USAR_LUZ
  medidas[n++] = {3, analogRead(PIN_LUZ) * 100.0 / 4095.0, false};
#endif
  if (n > 0) {
    uint8_t datos[4 + 3 * 4];
    size_t len = sono::codificar_lectura(DISPOSITIVO, secuencia, medidas, n, datos);
    Serial.printf("Lectura #%u:", secuencia);
    for (size_t i = 0; i < len; i++) Serial.printf(" %02x", datos[i]);
    Serial.println();
    emitir(datos, len);
    secuencia++;
  }
  // El intervalo varia al azar +-10 % para que dos sensores no queden sincronizados chocando siempre.
  uint32_t intervalo = INTERVALO_MS * 9 / 10 + esp_random() % (INTERVALO_MS / 5 + 1);
  uint32_t usado = millis() - inicio;
  if (usado < intervalo) delay(intervalo - usado);
}
