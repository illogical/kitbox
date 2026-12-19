// WebAssembly uses the same RGB565 panel and pointer callbacks as the host
// build.
#include "lvgl.h"
#include "panel.h"
#include "mic_esp.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define EXPORT(name) __attribute__((export_name(name)))
static uint16_t frame[480][480], scratch[480 * 40];
static lv_indev_data_t point;
static char input[KITBOX_PANEL_LINE];
// Simulated Wi-Fi row so the lab shows the Settings button. No radio here.
static const char *wifi_text = "Unpaired";
static const char *wifi_status(void) { return wifi_text; }
static void wifi_pair(void) { wifi_text = "Pairing"; }
EXPORT("view") int view(void) { return panel_view(); }
static uint32_t receipt;
static void flush(lv_display_t *d, const lv_area_t *a, uint8_t *src) {
  size_t bytes = (a->x2 - a->x1 + 1) * 2;
  for (int y = a->y1; y <= a->y2; y++, src += bytes)
    memcpy(&frame[y][a->x1], src, bytes);
  lv_display_flush_ready(d);
}
static void pointer(lv_indev_t *d, lv_indev_data_t *p) {
  (void)d;
  p->point = point.point;
  p->state = point.state;
}
static void emit(const char *s) {
  if (!strncmp(s, "KB1 SEEN ", 9))
    receipt = strtoul(s + 9, NULL, 16);
}
EXPORT("advance") void advance(unsigned ms) {
  if (ms > 5000)
    ms = 5000;
  lv_tick_inc(ms);
  lv_timer_handler();
}
EXPORT("begin") uint16_t *begin(void) {
  lv_init();
  lv_display_t *d = lv_display_create(480, 480);
  lv_display_set_flush_cb(d, flush);
  lv_display_set_buffers(d, scratch, NULL, sizeof scratch,
                         LV_DISPLAY_RENDER_MODE_PARTIAL);
  lv_indev_t *in = lv_indev_create();
  lv_indev_set_type(in, LV_INDEV_TYPE_POINTER);
  lv_indev_set_read_cb(in, pointer);
  panel_init(emit);
  panel_wifi(wifi_status, wifi_pair);
  advance(90);
  advance(36);
  return &frame[0][0];
}
EXPORT("input") char *inbox(void) { return input; }
static int accepted;
EXPORT("cardValid") int valid(void) { return accepted; }
EXPORT("deliver") void deliver(void) {
  input[sizeof input - 1] = 0;
  accepted = panel_input(input);
}
EXPORT("touch") uint32_t touch(int x, int y) {
  if (x < 0 || y < 0 || x >= 480 || y >= 480)
    return 0;
  receipt = 0;
  point.point.x = x;
  point.point.y = y;
  point.state = LV_INDEV_STATE_PRESSED;
  advance(45);
  advance(40);
  point.state = LV_INDEV_STATE_RELEASED;
  advance(45);
  advance(40);
  return receipt;
}
EXPORT("mic") int mic(void) { return panel_meter_mode(); }
EXPORT("level") int level(void) { return panel_level(); }
static int16_t samples[FFT_N];
static bool block_ready, muted, capture;
static unsigned blocks;
static sound_cue pending_cue;

bool mic_worker_init(void) { return true; }
unsigned mic_blocks(void) { return blocks; }

void mic_poll(mic_gate *gate, meter_t *view, uint32_t now) {
  capture = gate->state == STARTING || gate->state == LOCAL;
  if (capture && block_ready) {
    mic_update(gate, gate->id, LOCAL, now);
    meter_step(view, samples, FFT_N);
    blocks++;
  } else if (gate->state == STOPPING) {
    mic_update(gate, gate->id, OFF, now);
  }
  if (capture && pending_cue != SOUND_CLICK)
    pending_cue = SOUND_NONE;
  if (block_ready) {
    memset(samples, 0, sizeof samples);
    block_ready = false;
  }
}

void mic_play_sound(const mic_gate *gate, sound_cue cue) {
  if (!muted && (gate->state == OFF || cue == SOUND_CLICK) && pending_cue == SOUND_NONE)
    pending_cue = cue;
}

void mic_set_muted(bool off) {
  muted = off;
  if (off)
    pending_cue = SOUND_NONE;
}

EXPORT("pcm") int16_t *pcm(void) { return samples; }
EXPORT("signal") void signal_block(void) {
  if (capture) block_ready = true;
  else memset(samples, 0, sizeof samples);
}
EXPORT("capturing") int capturing(void) { return capture; }
EXPORT("muted") int sound_muted(void) { return muted; }
EXPORT("soundCue") int sound_cue_take(void) {
  sound_cue cue = pending_cue;
  pending_cue = SOUND_NONE;
  return cue;
}
