// Local audio only. No audio transport, persistent data or remote start.
#include "mic_esp.h"
#ifndef KITBOX_FAKE_RX
#include "speaker_esp.h"
#include "bsp/esp-bsp.h"
#include "driver/i2s_std.h"
#include "es7210_adc.h"
#include "esp_codec_dev_defaults.h"
#include "esp_err.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#endif
#include <stdatomic.h>
#include <string.h>

typedef struct {
  uint32_t id;
  bool active;
  TickType_t tick;
} request;
typedef struct {
  uint32_t id;
  mic_state state;
  uint8_t level, band[BANDS];
  TickType_t tick;
} report;
static QueueHandle_t commands, results;
static atomic_uint blocks;
enum { PLAYING_SOUND = SOUND_ATTENTION + 1 };
static atomic_int sound_pending;
static atomic_bool muted;
static int16_t pcm[FFT_N];
static meter_t dsp;
#ifndef KITBOX_FAKE_RX
static i2s_chan_handle_t rx;
static const audio_codec_ctrl_if_t *ctrl;
static const audio_codec_if_t *adc;
static bool receiving;
static bool start_rx(void) {
  i2s_chan_config_t cfg =
      I2S_CHANNEL_DEFAULT_CONFIG(CONFIG_BSP_I2S_NUM, I2S_ROLE_MASTER);
  cfg.dma_frame_num = 128;
  cfg.dma_desc_num = 6;
  if (i2s_new_channel(&cfg, NULL, &rx) != ESP_OK)
    return false;
  i2s_std_config_t std = {.clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(16000),
                          .slot_cfg = I2S_STD_PHILIP_SLOT_DEFAULT_CONFIG(
                              I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO),
                          .gpio_cfg = {.mclk = BSP_I2S_MCLK,
                                       .bclk = BSP_I2S_SCLK,
                                       .ws = BSP_I2S_LCLK,
                                       .din = BSP_I2S_DSIN,
                                       .dout = I2S_GPIO_UNUSED}};
  std.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;
  if (i2s_channel_init_std_mode(rx, &std) != ESP_OK ||
      i2s_channel_enable(rx) != ESP_OK)
    return false;
  receiving = true;
  audio_codec_i2c_cfg_t bus = {.port = BSP_I2C_NUM,
                               .addr = ES7210_CODEC_DEFAULT_ADDR,
                               .bus_handle = bsp_i2c_get_handle()};
  if (!bus.bus_handle)
    return false;
  ctrl = audio_codec_new_i2c_ctrl(&bus);
  if (!ctrl)
    return false;
  es7210_codec_cfg_t codec = {
      .ctrl_if = ctrl, .mic_selected = ES7210_SEL_MIC1 | ES7210_SEL_MIC2};
  adc = es7210_codec_new(&codec);
  if (!adc)
    return false;
  esp_codec_dev_sample_info_t fs = {
      .sample_rate = 16000, .bits_per_sample = 16, .channel = 2};
  return adc->set_fs(adc, &fs) == 0 && adc->enable(adc, true) == 0 && adc->set_mic_gain(adc, 30.f) == 0;
}
static bool stop_rx(void) {
  bool ok = true;
  if (receiving) {
    ok = i2s_channel_disable(rx) == ESP_OK;
    receiving = !ok;
  }
  if (adc) {
    if (adc->enable(adc, false) != 0)
      ok = false;
    if (audio_codec_delete_codec_if(adc) != 0)
      ok = false;
    adc = NULL;
  }
  if (ctrl) {
    // Verify the ES7210 stop sequence, including failed partial starts.
    uint8_t value = 0;
    if (ctrl->read_reg(ctrl, 6, 1, &value, 1) != 0 || value != 7) {
      // The codec constructor can fail before enable(true). Mirror the pinned
      // ES7210 driver's stop sequence even if no codec handle was returned.
      static const uint8_t powerdown[][2] = {{0x47,255},{0x48,255},{0x49,255},
        {0x4a,255},{0x4b,255},{0x4c,255},{0x40,0xc0},{1,0x7f},{6,7}};
      for (unsigned i=0;i<sizeof powerdown / sizeof powerdown[0];i++) {
        value=powerdown[i][1];
        if (ctrl->write_reg(ctrl,powerdown[i][0],1,&value,1)!=0) ok=false;
      }
      if (ctrl->read_reg(ctrl,6,1,&value,1)!=0 || value!=7) ok=false;
    }
    if (audio_codec_delete_ctrl_if(ctrl) != 0)
      ok = false;
    ctrl = NULL;
  }
  if (rx) {
    if (i2s_del_channel(rx) != ESP_OK)
      ok = false;
    else
      rx = NULL;
  }
  memset(pcm, 0, sizeof pcm);
  meter_reset(&dsp);
  return ok;
}
#endif
static bool fresh(request r) {
  return r.active &&
         (TickType_t)(xTaskGetTickCount() - r.tick) < pdMS_TO_TICKS(500);
}
static bool sound_cancelled(void) {
  request latest;
  return atomic_load(&muted) ||
         (xQueuePeek(commands, &latest, 0) && latest.active);
}
static void worker(void *arg) {
  (void)arg;
  request cmd;
  uint32_t current = 0;
  for (;;) {
    if (!xQueuePeek(commands, &cmd, portMAX_DELAY))
      continue;
    report s = {.id = cmd.id};
    bool fault = false;
    if (receiving && (!fresh(cmd) || current != cmd.id)) {
      fault = !stop_rx() || cmd.active;
    }
    if (cmd.active)
      atomic_store(&sound_pending, SOUND_NONE);
    else if (!fault && !receiving) {
      int cue = atomic_load(&sound_pending);
      if (cue != SOUND_NONE &&
          atomic_compare_exchange_strong(&sound_pending, &cue, PLAYING_SOUND)) {
        if (!sound_cancelled())
          fault = !speaker_play((sound_cue)cue, sound_cancelled);
        atomic_store(&sound_pending, SOUND_NONE);
      }
    }
    if (!fault && cmd.active) {
      if (!receiving) {
        current = cmd.id;
        fault = !fresh(cmd) || !start_rx();
      }
      request latest = {0};
      if (!fault && xQueuePeek(commands, &latest, 0) && latest.id != current)
        continue;
      if (!fault && !fresh(latest))
        fault = true;
      size_t bytes = 0;
      if (!fault &&
          (i2s_channel_read(rx, pcm, sizeof pcm, &bytes, 80) != ESP_OK ||
           bytes != sizeof pcm))
        fault = true;
      // A stop can arrive during the blocking read. Never process that block.
      if (!fault) {
        if (!xQueuePeek(commands, &latest, 0) || latest.id != current || !fresh(latest)) {
          memset(pcm, 0, sizeof pcm);
          continue; // Top of loop performs teardown before another read.
        }
        atomic_fetch_add(&blocks, 1);
        s.level = meter_step(&dsp, pcm, FFT_N);
        memset(pcm, 0, sizeof pcm);
        memcpy(s.band, dsp.band, BANDS);
        s.state = LOCAL;
      }
    }
    if (fault) {
      stop_rx();
      s.state = FAULT;
    }
    s.tick = xTaskGetTickCount();
    xQueueOverwrite(results, &s);
    if (fault) {
      vTaskDelete(NULL);
      return;
    }
    if (!cmd.active)
      vTaskDelay(pdMS_TO_TICKS(20));
  }
}
#ifndef KITBOX_FAKE_RX
bool mic_worker_init(void) {
  commands = xQueueCreate(1, sizeof(request));
  results = xQueueCreate(1, sizeof(report));
  return commands && results &&
         xTaskCreate(worker, "mic_meter", 6144, NULL, 4, NULL) == pdPASS;
}
unsigned mic_blocks(void) { return atomic_load(&blocks); }
void mic_play_sound(const mic_gate *g, sound_cue cue) {
  if (g->state != OFF || atomic_load(&muted))
    return;
  int empty = SOUND_NONE;
  atomic_compare_exchange_strong(&sound_pending, &empty, cue);
}
void mic_set_muted(bool off) {
  atomic_store(&muted, off);
  if (off) {
    int cue = atomic_load(&sound_pending);
    if (cue != PLAYING_SOUND)
      atomic_compare_exchange_strong(&sound_pending, &cue, SOUND_NONE);
  }
}
void mic_poll(mic_gate *g, meter_t *view, uint32_t now) {
  request cmd = {g->id, g->state == STARTING || g->state == LOCAL,
                 xTaskGetTickCount()};
  xQueueOverwrite(commands, &cmd);
  report s;
  if (xQueueReceive(results, &s, 0) &&
      (s.state != LOCAL ||
       (TickType_t)(xTaskGetTickCount() - s.tick) < pdMS_TO_TICKS(150))) {
    mic_update(g, s.id, s.state, now);
    if (g->state == LOCAL && s.state == LOCAL && g->id == s.id) {
      view->level = s.level;
      memcpy(view->band, s.band, BANDS);
    }
  }
}
#endif
