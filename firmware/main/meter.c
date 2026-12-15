#include "meter.h"
#include <math.h>
#include <string.h>
#define TAU 6.28318530718f
void meter_reset(meter_t *m) { memset(m, 0, sizeof *m); }
// Bin edges in multiples of 31.25 Hz at 16 kHz. Exclude DC.
int meter_bin(int k) {
  static const int edges[BANDS] = {2,  3,  4,  6,  8,  11,  15,  20,
                                   27, 36, 48, 64, 88, 120, 176, 256};
  for (int j = 0; j < BANDS; j++)
    if (k < edges[j])
      return j;
  return -1;
}
static uint8_t smooth(uint8_t old, float target) {
  target = fminf(255, fmaxf(0, target));
  return (uint8_t)(old + (target - old) * (target > old ? .72f : .17f));
}
uint8_t meter_step(meter_t *m, const int16_t *pcm, size_t n) {
  if (!pcm || n != FFT_N) {
    meter_reset(m);
    return 0;
  }
  int32_t sum = 0;
  int64_t energy = 0;
  for (unsigned i = 0; i < n; i++)
    sum += pcm[i];
  int32_t mean = sum / FFT_N;
  // Hann window, bit-reversed input and in-place radix-2 butterflies.
  for (unsigned i = 0, j = 0; i < n; i++) {
    int32_t x = pcm[i] - mean;
    energy += (int64_t)x * x;
    m->re[j] = x * (.5f - .5f * cosf(TAU * i / (FFT_N - 1)));
    m->im[j] = 0;
    unsigned bit = FFT_N >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
  }
  m->level =
      smooth(m->level, (sqrtf((float)energy / FFT_N) - 180) * 255 / 3820);
  for (unsigned span = 2; span <= n; span *= 2) {
    float cr = cosf(TAU / span), ci = -sinf(TAU / span);
    for (unsigned i = 0; i < n; i += span) {
      float wr = 1, wi = 0;
      for (unsigned j = i; j < i + span / 2; j++) {
        unsigned k = j + span / 2;
        float a = wr * m->re[k] - wi * m->im[k],
              b = wi * m->re[k] + wr * m->im[k];
        m->re[k] = m->re[j] - a;
        m->im[k] = m->im[j] - b;
        m->re[j] += a;
        m->im[j] += b;
        float tmp = wr * cr - wi * ci;
        wi = wr * ci + wi * cr;
        wr = tmp;
      }
    }
  }
  float peaks[BANDS] = {0};
  for (int i = 1; i < FFT_N / 2; i++) {
    int b = meter_bin(i);
    float p = m->re[i] * m->re[i] + m->im[i] * m->im[i];
    if (p > peaks[b])
      peaks[b] = p;
  }
  for (int j = 0; j < BANDS; j++) {
    float amplitude = 4 * sqrtf(peaks[j]) / FFT_N;
    m->band[j] = smooth(m->band[j], 55 * logf(fmaxf(1, amplitude / 60)));
  }
  // Preserve only the display envelope, not transform data.
  memset(m->re, 0, sizeof m->re);
  memset(m->im, 0, sizeof m->im);
  return m->level;
}
