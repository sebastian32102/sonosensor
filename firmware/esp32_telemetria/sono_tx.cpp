#include "sono_tx.h"

#include <cmath>
#include <cstring>

namespace sono {

namespace {

// --- Reed-Solomon sobre GF(256), polinomio 0x11D (igual que rs.py y sonomodem.js) ---------

struct Gf {
  uint8_t exp[512];
  uint8_t log[256];
  Gf() {
    int x = 1;
    for (int i = 0; i < 255; i++) {
      exp[i] = static_cast<uint8_t>(x);
      log[x] = static_cast<uint8_t>(i);
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (int i = 255; i < 512; i++) exp[i] = exp[i - 255];
    log[0] = 0;
  }
  uint8_t mul(uint8_t a, uint8_t b) const {
    if (a == 0 || b == 0) return 0;
    return exp[log[a] + log[b]];
  }
};

const Gf& gf() {
  static const Gf table;
  return table;
}

// --- SHA-256 y HMAC con clave vacia -----------------------------------------------------

constexpr uint32_t K[64] = {
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};

inline uint32_t rotr(uint32_t x, int n) { return (x >> n) | (x << (32 - n)); }

struct Sha256 {
  uint32_t h[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
                   0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
  uint8_t block[64];
  size_t fill = 0;
  uint64_t bits = 0;

  void compress() {
    uint32_t w[64];
    for (int i = 0; i < 16; i++) {
      w[i] = (uint32_t(block[4 * i]) << 24) | (uint32_t(block[4 * i + 1]) << 16) |
             (uint32_t(block[4 * i + 2]) << 8) | uint32_t(block[4 * i + 3]);
    }
    for (int i = 16; i < 64; i++) {
      uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
      uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (int i = 0; i < 64; i++) {
      uint32_t s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      uint32_t ch = (e & f) ^ (~e & g);
      uint32_t t1 = hh + s1 + ch + K[i] + w[i];
      uint32_t s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
      uint32_t t2 = s0 + maj;
      hh = g;
      g = f;
      f = e;
      e = d + t1;
      d = c;
      c = b;
      b = a;
      a = t1 + t2;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d;
    h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }

  void update(const uint8_t* data, size_t len) {
    for (size_t i = 0; i < len; i++) {
      block[fill++] = data[i];
      bits += 8;
      if (fill == 64) {
        compress();
        fill = 0;
      }
    }
  }

  void finish(uint8_t out[32]) {
    uint64_t total = bits;
    uint8_t pad = 0x80;
    update(&pad, 1);
    uint8_t zero = 0;
    while (fill != 56) update(&zero, 1);
    for (int i = 7; i >= 0; i--) {
      uint8_t byte = static_cast<uint8_t>(total >> (8 * i));
      update(&byte, 1);
    }
    for (int i = 0; i < 8; i++) {
      out[4 * i] = static_cast<uint8_t>(h[i] >> 24);
      out[4 * i + 1] = static_cast<uint8_t>(h[i] >> 16);
      out[4 * i + 2] = static_cast<uint8_t>(h[i] >> 8);
      out[4 * i + 3] = static_cast<uint8_t>(h[i]);
    }
  }
};

// HMAC-SHA256 con clave vacia: la clave rellenada son 64 ceros, asi que los bloques de
// relleno son solo 0x36 y 0x5c.
void hmac_empty_key(const uint8_t* msg, size_t len, uint8_t out[32]) {
  uint8_t pad[64];
  uint8_t inner[32];
  Sha256 a;
  memset(pad, 0x36, sizeof pad);
  a.update(pad, 64);
  a.update(msg, len);
  a.finish(inner);
  Sha256 b;
  memset(pad, 0x5c, sizeof pad);
  b.update(pad, 64);
  b.update(inner, 32);
  b.finish(out);
}

// --- Forma de la senal ----------------------------------------------------------------

constexpr double PI = 3.14159265358979323846;

struct Tables {
  float sine[SYMBOL];
  float chirp[CHIRP_LEN];
  Tables() {
    for (int i = 0; i < SYMBOL; i++) sine[i] = static_cast<float>(std::sin(2.0 * PI * i / SYMBOL));
    const double duration = static_cast<double>(CHIRP_LEN) / FS;
    for (int i = 0; i < CHIRP_LEN; i++) {
      double t = static_cast<double>(i) / FS;
      double phase = 2.0 * PI * (CHIRP_F0 * t + (CHIRP_F1 - CHIRP_F0) * t * t / (2.0 * duration));
      chirp[i] = static_cast<float>(std::sin(phase));
    }
    const int ramp = FS / 100;
    for (int i = 0; i < ramp; i++) {
      double edge = 0.5 * (1.0 - std::cos(PI * i / (ramp - 1)));
      chirp[i] = static_cast<float>(chirp[i] * edge);
      chirp[CHIRP_LEN - 1 - i] = static_cast<float>(chirp[CHIRP_LEN - 1 - i] * edge);
    }
  }
};

const Tables& tables() {
  static const Tables t;
  return t;
}

struct ProfileInfo {
  uint8_t id;
  uint8_t chunk;
  uint8_t parity;
  int frames;
};

ProfileInfo info(Profile p) {
  switch (p) {
    case Profile::Robust: return {0, 48, 20, 6};
    case Profile::Normal: return {1, 48, 32, 3};
    default: return {2, 48, 20, 3};
  }
}

}  // namespace

void sha256(const uint8_t* data, size_t len, uint8_t out[32]) {
  Sha256 s;
  s.update(data, len);
  s.finish(out);
}

void rs_encode(const uint8_t* data, size_t len, int nparity, uint8_t* out) {
  const Gf& f = gf();
  // Polinomio generador: producto de (x - a^i) para i = 0..nparity-1.
  uint8_t gen[64] = {1};
  int gen_len = 1;
  for (int i = 0; i < nparity; i++) {
    uint8_t root = f.exp[i];
    uint8_t next[64] = {0};
    for (int j = 0; j < gen_len; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= f.mul(gen[j], root);
    }
    gen_len++;
    memcpy(gen, next, gen_len);
  }
  uint8_t work[255] = {0};
  memcpy(work, data, len);
  for (size_t i = 0; i < len; i++) {
    uint8_t coef = work[i];
    if (coef) {
      for (int j = 0; j < gen_len; j++) work[i + j] ^= f.mul(gen[j], coef);
    }
  }
  memmove(out, data, len);
  memcpy(out + len, work + len, nparity);
}

int frames_for(Profile profile) { return info(profile).frames; }

size_t pack_message(const uint8_t* msg, size_t len, Profile profile, uint8_t msg_id, uint8_t* out) {
  if (len > MAX_MESSAGE) return 0;
  const ProfileInfo p = info(profile);
  size_t n = 0;
  // Bloque de longitud: perfil y longitud con 6 bytes de paridad.
  const uint8_t header[3] = {static_cast<uint8_t>(0xb0 | p.id), static_cast<uint8_t>(len >> 8),
                             static_cast<uint8_t>(len & 0xff)};
  rs_encode(header, 3, 6, out);
  n += 9;
  // Un fragmento: cabecera de 6 bytes, carga y etiqueta HMAC de 4 bytes (formato v1).
  uint8_t plain[6 + MAX_MESSAGE + 4];
  const uint8_t head[6] = {0xa5, static_cast<uint8_t>((1 << 4) | p.id), msg_id, 0, 1, static_cast<uint8_t>(len)};
  memcpy(plain, head, 6);
  memcpy(plain + 6, msg, len);
  uint8_t tag[32];
  hmac_empty_key(plain, 6 + len, tag);
  memcpy(plain + 6 + len, tag, 4);
  rs_encode(plain, 6 + len + 4, p.parity, out + n);
  n += 6 + len + 4 + p.parity;
  // Relleno hasta simbolos enteros de 3 bytes.
  while (n % BYTES_PER_SYMBOL) out[n++] = 0;
  return n;
}

Modulator::Modulator(const uint8_t* data, size_t len, Profile profile)
    : data_(data), len_(len) {
  const int frames = frames_for(profile);
  lead_ = frames == 1 ? 256 : SYMBOL;
  period_ = lead_ + (frames > 1 ? frames - 1 : 1) * SYMBOL;
  symbols_ = (len + BYTES_PER_SYMBOL - 1) / BYTES_PER_SYMBOL;
  total_ = 2 * CHIRP_LEN + 2 * GUARD + symbols_ * period_;
}

float Modulator::sample(size_t n) const {
  const Tables& t = tables();
  if (n < static_cast<size_t>(CHIRP_LEN)) return t.chirp[n];
  if (n >= total_ - CHIRP_LEN) return t.chirp[total_ - 1 - n];  // chirp invertido
  size_t data_start = CHIRP_LEN + GUARD;
  if (n < data_start || n >= data_start + symbols_ * period_) return 0.0f;
  size_t rel = n - data_start;
  size_t s = rel / period_;
  int i = static_cast<int>(rel % period_);
  const int ramp = SYMBOL_RAMP < period_ / 2 ? SYMBOL_RAMP : period_ / 2;
  float env = 1.0f;
  if (i < ramp) env = static_cast<float>(0.5 * (1.0 - std::cos(PI * i / (ramp - 1))));
  else if (i >= period_ - ramp) env = static_cast<float>(0.5 * (1.0 - std::cos(PI * (period_ - 1 - i) / (ramp - 1))));
  float acc = 0.0f;
  for (int g = 0; g < N_GROUPS; g++) {
    size_t at = s * BYTES_PER_SYMBOL + (g >> 1);
    uint8_t value = at < len_ ? data_[at] : 0;
    int nibble = (g % 2 == 0) ? (value >> 4) : (value & 0x0f);
    int bin = BASE_BIN + N_TONES * g + nibble;
    // sin(2*pi*(i - lead)*bin/SYMBOL): la fase es un multiplo entero de 2*pi/SYMBOL.
    long idx = (static_cast<long>(i) - lead_) * bin;
    idx %= SYMBOL;
    if (idx < 0) idx += SYMBOL;
    acc += TONE_AMP * t.sine[idx];
  }
  return acc * env;
}

size_t Modulator::next(float* out, size_t capacity) {
  size_t k = 0;
  while (k < capacity && pos_ < total_) out[k++] = sample(pos_++);
  return k;
}

size_t codificar_lectura(uint8_t dispositivo, uint16_t secuencia, const Medida* medidas, size_t n, uint8_t* out) {
  out[0] = 1;
  out[1] = dispositivo;
  out[2] = static_cast<uint8_t>(secuencia >> 8);
  out[3] = static_cast<uint8_t>(secuencia & 0xff);
  for (size_t i = 0; i < n; i++) {
    // lrint redondea al par en los .5, igual que round() de Python.
    long bruto = std::lrint(medidas[i].valor * 100.0);
    if (bruto > 32767) bruto = 32767;
    if (bruto < -32768) bruto = -32768;
    uint16_t u = static_cast<uint16_t>(static_cast<int16_t>(bruto));
    out[4 + 3 * i] = static_cast<uint8_t>(medidas[i].sensor | (medidas[i].simulado ? 0x80 : 0));
    out[5 + 3 * i] = static_cast<uint8_t>(u >> 8);
    out[6 + 3 * i] = static_cast<uint8_t>(u & 0xff);
  }
  return 4 + 3 * n;
}

}  // namespace sono
