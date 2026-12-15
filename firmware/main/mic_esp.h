#pragma once
#include "meter.h"
#include "mic_gate.h"
// LVGL owner: these calls never access the codec or wait on IO.
bool mic_worker_init(void);
void mic_poll(mic_gate *gate, meter_t *view, uint32_t now);
unsigned mic_blocks(void);
void mic_button_sound(const mic_gate *gate);
void mic_cancel_sound(void);
