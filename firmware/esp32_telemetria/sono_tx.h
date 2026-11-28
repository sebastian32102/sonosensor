// Emisor del modem de SonoSensor en C++ portable (sin dependencias de Arduino): empaqueta un mensaje
// igual que packMessage de web/sonomodem.js (formato v1, sin clave) y genera la senal
// MFSK muestra a muestra. Lo usan el sketch del ESP32 y la prueba de PC (firmware/prueba_pc).
#pragma once

#include <cstddef>
#include <cstdint>

namespace sono {

constexpr int FS = 48000;
constexpr int SYMBOL = 1024;
constexpr int BASE_BIN = 40;
constexpr int N_TONES = 16;
constexpr int BYTES_PER_SYMBOL = 3;
constexpr int N_GROUPS = 2 * BYTES_PER_SYMBOL;
constexpr int CHIRP_LEN = FS * 150 / 1000;
constexpr double CHIRP_F0 = 1500.0;
constexpr double CHIRP_F1 = 6000.0;
constexpr int GUARD = 384;
constexpr int SYMBOL_RAMP = 64;
constexpr float TONE_AMP = 0.16f;

// Mayor mensaje que acepta este emisor: un solo fragmento de 48 bytes.
constexpr size_t MAX_MESSAGE = 48;
// Bytes empaquetados de un mensaje de MAX_MESSAGE con el perfil de mas paridad, con margen.
constexpr size_t MAX_PACKED = 128;

enum class Profile : uint8_t { Robust = 0, Normal = 1, Fast = 2 };

// Empaqueta msg (hasta MAX_MESSAGE bytes) con el identificador msg_id. Devuelve los bytes
// escritos en out (capacidad MAX_PACKED) o 0 si el mensaje no cabe.
size_t pack_message(const uint8_t* msg, size_t len, Profile profile, uint8_t msg_id, uint8_t* out);

// Tramas por simbolo del perfil (6 en Robust, 3 en los demas).
int frames_for(Profile profile);

// Genera la senal de unos bytes empaquetados por bloques. Uso:
//   Modulator m(packed, n, profile);
//   while (size_t k = m.next(buffer, capacidad)) enviar(buffer, k);
// Las muestras van en [-1, 1].
class Modulator {
 public:
  Modulator(const uint8_t* data, size_t len, Profile profile);
  size_t total_samples() const { return total_; }
  size_t next(float* out, size_t capacity);

 private:
  float sample(size_t n) const;
  const uint8_t* data_;
  size_t len_;
  int lead_;
  int period_;
  size_t symbols_;
  size_t total_;
  size_t pos_ = 0;
};

// Lectura de telemetria (igual que web/telemetria.js): 4 + 3*n bytes en out.
struct Medida {
  uint8_t sensor;
  double valor;
  bool simulado;
};
size_t codificar_lectura(uint8_t dispositivo, uint16_t secuencia, const Medida* medidas, size_t n, uint8_t* out);

// Expuestas para las pruebas de PC.
void sha256(const uint8_t* data, size_t len, uint8_t out[32]);
void rs_encode(const uint8_t* data, size_t len, int nparity, uint8_t* out);

}  // namespace sono
