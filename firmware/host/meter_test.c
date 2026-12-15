#include "meter.h"
#include <assert.h>
#include <math.h>
int main(void) {
  meter_t m = {0};
  int16_t x[512] = {0};
  assert(!meter_step(&m, x, 512));
  for (int i = 0; i < 512; i++)
    x[i] = 900;
  assert(!meter_step(&m, x, 512));
  for (int i = 0; i < 512; i++)
    x[i] = i % 2 ? INT16_MAX : INT16_MIN;
  assert(meter_step(&m, x, 512) > 100);
  meter_reset(&m);
  for (int k = 4; k <= 128; k *= 2) {
    for (int i = 0; i < 512; i++)
      x[i] = (int16_t)(6000 * sin(6.283185307 * k * i / 512));
    assert(meter_step(&m, x, 512) > 100);
    int peak = 0;
    for (int j = 1; j < BANDS; j++)
      if (m.band[j] > m.band[peak])
        peak = j;
    assert(m.band[peak] > 100 && meter_bin(k) == peak);
    meter_reset(&m);
    assert(!m.level && !m.band[peak]);
  }
  return 0;
}