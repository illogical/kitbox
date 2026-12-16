#pragma once
#include "meter.h"
#include "speaker_esp.h"
#include "mic_gate.h"
// LVGL owner: these calls never access the codec or wait on IO.
bool mic_worker_init(void);
void mic_poll(mic_gate *gate, meter_t *view, uint32_t now);
unsigned mic_blocks(void);
void mic_play_sound(const mic_gate *gate, sound_cue cue);
void mic_set_muted(bool muted);
