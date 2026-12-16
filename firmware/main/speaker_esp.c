#include "speaker_esp.h"
#ifndef KITBOX_FAKE_SPEAKER
#include "bsp/esp-bsp.h"
#include "driver/i2s_std.h"
#include "es8311_codec.h"
#include "esp_codec_dev_defaults.h"
#include "esp_io_expander.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif
#include <stdint.h>
#include <string.h>

#ifndef KITBOX_FAKE_SPEAKER
extern const uint8_t sound_start[] asm("_binary_speaker_demo_wav_start");
extern const uint8_t sound_end[] asm("_binary_speaker_demo_wav_end");
extern const uint8_t click_start[] asm("_binary_button_click_wav_start");
extern const uint8_t click_end[] asm("_binary_button_click_wav_end");
extern const uint8_t attention_start[] asm("_binary_attention_wav_start");
extern const uint8_t attention_end[] asm("_binary_attention_wav_end");
extern const uint8_t error_start[] asm("_binary_error_wav_start");
extern const uint8_t error_end[] asm("_binary_error_wav_end");
#endif

static bool valid_sound(const uint8_t *data, size_t size) {
  static const uint8_t format[] = {
      1, 0, 1, 0, 0x44, 0xac, 0, 0, 0x88, 0x58, 1, 0, 2, 0, 16, 0};
  if (size < 44 || memcmp(data, "RIFF", 4) ||
      memcmp(data + 8, "WAVEfmt ", 8) ||
      memcmp(data + 20, format, sizeof format) ||
      memcmp(data + 36, "data", 4))
    return false;
  uint32_t bytes = (uint32_t)data[40] |
                   (uint32_t)data[41] << 8 |
                   (uint32_t)data[42] << 16 |
                   (uint32_t)data[43] << 24;
  return bytes > 0 && !(bytes & 1) && bytes == size - 44;
}

bool speaker_play(sound_cue cue, bool (*cancelled)(void)) {
  i2s_chan_handle_t tx = NULL;
  const audio_codec_ctrl_if_t *ctrl = NULL;
  const audio_codec_gpio_if_t *gpio = NULL;
  const audio_codec_if_t *codec = NULL;
  esp_io_expander_handle_t expander = NULL;
  bool enabled = false, ok = false;
  const uint8_t *data = sound_start, *end = sound_end;
#ifndef KITBOX_FAKE_SPEAKER
  if (cue == SOUND_CLICK) {
    data = click_start;
    end = click_end;
  } else if (cue == SOUND_ATTENTION) {
    data = attention_start;
    end = attention_end;
  } else if (cue == SOUND_ERROR) {
    data = error_start;
    end = error_end;
  }
#else
  (void)cue;
#endif
  size_t size = (uintptr_t)end - (uintptr_t)data;
  if (cancelled && cancelled())
    return true;
  if (!valid_sound(data, size))
    goto cleanup;

  expander = bsp_io_expander_init();
  uint32_t output;
  // Preload the TCA9554 latch low before enabling its output to avoid a pulse.
  if (!expander ||
      expander->read_output_reg(expander, &output) != ESP_OK ||
      expander->write_output_reg(expander, output & ~BSP_POWER_AMP_IO) != ESP_OK ||
      esp_io_expander_set_dir(expander, BSP_POWER_AMP_IO, IO_EXPANDER_OUTPUT) != ESP_OK ||
      esp_io_expander_set_level(expander, BSP_POWER_AMP_IO, 0) != ESP_OK)
    goto cleanup;

  i2s_chan_config_t cfg =
      I2S_CHANNEL_DEFAULT_CONFIG(CONFIG_BSP_I2S_NUM, I2S_ROLE_MASTER);
  cfg.dma_frame_num = 128;
  cfg.dma_desc_num = 6;
  cfg.auto_clear = true;
  if (i2s_new_channel(&cfg, &tx, NULL) != ESP_OK)
    goto cleanup;
  i2s_std_config_t std = {
      .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(44100),
      .slot_cfg = I2S_STD_PHILIP_SLOT_DEFAULT_CONFIG(
          I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO),
      .gpio_cfg = {.mclk = BSP_I2S_MCLK, .bclk = BSP_I2S_SCLK,
                   .ws = BSP_I2S_LCLK, .din = I2S_GPIO_UNUSED,
                   .dout = BSP_I2S_DOUT}};
  if (i2s_channel_init_std_mode(tx, &std) != ESP_OK ||
      i2s_channel_enable(tx) != ESP_OK)
    goto cleanup;
  enabled = true;

  audio_codec_i2c_cfg_t bus = {.port = BSP_I2C_NUM,
                               .addr = ES8311_CODEC_DEFAULT_ADDR,
                               .bus_handle = bsp_i2c_get_handle()};
  if (!bus.bus_handle)
    goto cleanup;
  ctrl = audio_codec_new_i2c_ctrl(&bus);
  gpio = audio_codec_new_gpio();
  if (!ctrl || !gpio)
    goto cleanup;
  es8311_codec_cfg_t codec_cfg = {
      .ctrl_if = ctrl, .gpio_if = gpio,
      .codec_mode = ESP_CODEC_DEV_WORK_MODE_DAC, .pa_pin = GPIO_NUM_NC,
      .use_mclk = true, .hw_gain = {.pa_voltage = 5.0, .codec_dac_voltage = 3.3}};
  codec = es8311_codec_new(&codec_cfg);
  if (!codec)
    goto cleanup;
  esp_codec_dev_sample_info_t fs = {
      .sample_rate = 44100, .bits_per_sample = 16, .channel = 1};
  if (codec->set_fs(codec, &fs) != 0 || codec->set_vol(codec, -18.f) != 0 ||
      codec->enable(codec, true) != 0)
    goto cleanup;
  if (cancelled && cancelled()) {
    ok = true;
    goto cleanup;
  }
  if (esp_io_expander_set_level(expander, BSP_POWER_AMP_IO, 1) != ESP_OK)
    goto cleanup;

  TickType_t started = xTaskGetTickCount();
  for (size_t offset = 44; offset < size;) {
    size_t bytes = size - offset, written = 0;
    if ((TickType_t)(xTaskGetTickCount() - started) >= pdMS_TO_TICKS(1500))
      goto cleanup;
    if (cancelled && cancelled()) {
      ok = true;
      goto cleanup;
    }
    if (bytes > 512)
      bytes = 512;
    if (i2s_channel_write(tx, data + offset, bytes, &written, 80) != ESP_OK ||
        written != bytes)
      goto cleanup;
    offset += written;
  }
  vTaskDelay(pdMS_TO_TICKS(40));
  ok = true;

cleanup:
  if (expander && esp_io_expander_set_level(expander, BSP_POWER_AMP_IO, 0) != ESP_OK)
    ok = false;
  if (codec) {
    if (codec->enable(codec, false) != 0)
      ok = false;
    if (audio_codec_delete_codec_if(codec) != 0)
      ok = false;
  }
  if (ctrl && audio_codec_delete_ctrl_if(ctrl) != 0)
    ok = false;
  if (gpio && audio_codec_delete_gpio_if(gpio) != 0)
    ok = false;
  if (enabled && i2s_channel_disable(tx) != ESP_OK)
    ok = false;
  if (tx && i2s_del_channel(tx) != ESP_OK)
    ok = false;
  if (!ok)
    ESP_LOGE("speaker", "Speaker test failed; audio worker stopped");
  return ok;
}
