// Prueba de PC del nucleo del firmware (sono_tx.cpp), sin ESP32. Comprueba SHA-256 con un
// vector conocido, imprime la lectura del vector comun y escribe la senal como WAV de 16
// bits para decodificarla con el modem de Python o con la web:
//   c++ -std=c++17 -O2 -I ../esp32_telemetria prueba_tx.cpp ../esp32_telemetria/sono_tx.cpp -o prueba_tx
//   ./prueba_tx lectura.wav
//   python ../../modem/verificar_wav.py lectura.wav
#include <cstdio>
#include <cstring>
#include <vector>

#include "sono_tx.h"

static void hex(const uint8_t* d, size_t n) {
  for (size_t i = 0; i < n; i++) std::printf("%02x", d[i]);
  std::printf("\n");
}

static void write_u32(std::FILE* f, uint32_t v) {
  uint8_t b[4] = {uint8_t(v), uint8_t(v >> 8), uint8_t(v >> 16), uint8_t(v >> 24)};
  std::fwrite(b, 1, 4, f);
}

static void write_u16(std::FILE* f, uint16_t v) {
  uint8_t b[2] = {uint8_t(v), uint8_t(v >> 8)};
  std::fwrite(b, 1, 2, f);
}

int main(int argc, char** argv) {
  // SHA-256("abc") = ba7816bf...
  uint8_t digest[32];
  sono::sha256(reinterpret_cast<const uint8_t*>("abc"), 3, digest);
  std::printf("sha256(abc) = ");
  hex(digest, 32);

  const sono::Medida medidas[3] = {{1, 23.45, false}, {2, 61.2, true}, {5, -12.34, false}};
  uint8_t lectura[16];
  size_t n = sono::codificar_lectura(7, 513, medidas, 3, lectura);
  std::printf("lectura = ");
  hex(lectura, n);  // debe ser 01070201010929 8217e8 05fb2e

  uint8_t packed[sono::MAX_PACKED];
  size_t total = sono::pack_message(lectura, n, sono::Profile::Fast, 1, packed);
  std::printf("empaquetado (%zu bytes) = ", total);
  hex(packed, total);

  const char* path = argc > 1 ? argv[1] : "lectura.wav";
  sono::Modulator mod(packed, total, sono::Profile::Fast);
  std::vector<int16_t> pcm;
  float buf[512];
  while (size_t k = mod.next(buf, 512)) {
    for (size_t i = 0; i < k; i++) pcm.push_back(static_cast<int16_t>(buf[i] * 32767.0f));
  }
  std::FILE* f = std::fopen(path, "wb");
  if (!f) return 1;
  uint32_t bytes = static_cast<uint32_t>(pcm.size() * 2);
  std::fwrite("RIFF", 1, 4, f);
  write_u32(f, 36 + bytes);
  std::fwrite("WAVEfmt ", 1, 8, f);
  write_u32(f, 16);
  write_u16(f, 1);
  write_u16(f, 1);
  write_u32(f, sono::FS);
  write_u32(f, sono::FS * 2);
  write_u16(f, 2);
  write_u16(f, 16);
  std::fwrite("data", 1, 4, f);
  write_u32(f, bytes);
  std::fwrite(pcm.data(), 2, pcm.size(), f);
  std::fclose(f);
  std::printf("escrito %s: %zu muestras\n", path, pcm.size());
  return 0;
}
