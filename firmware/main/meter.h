#pragma once
#include <stddef.h>
#include <stdint.h>
#define BANDS 16
#define FFT_N 512
typedef struct {
  uint8_t level, band[BANDS];
  float re[FFT_N], im[FFT_N];
} meter_t;
void meter_reset(meter_t *m);
int meter_bin(int bin);
uint8_t meter_step(meter_t *m, const int16_t *pcm, size_t count);
