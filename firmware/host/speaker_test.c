#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

enum { NONE, LATCH_READ, LATCH_WRITE, AMP_DIR, NEW_TX, INIT_TX, ENABLE_TX, CTRL, GPIO, CODEC, FORMAT, VOLUME,
       CODEC_ON, AMP_ON, WRITE, AMP_OFF, DISABLE_TX, STALL };
static int fail, amp, tx_allocated, tx_enabled, ctrl_allocated, gpio_allocated,
    codec_allocated, amp_off_attempts, amp_dir;
static uint32_t output_latch;
static size_t played;
static unsigned tick;
static uint8_t wav[40000];
static const uint8_t *sound_start = wav, *sound_end;

typedef int *i2s_chan_handle_t;
typedef unsigned TickType_t;
typedef struct expander *esp_io_expander_handle_t;
struct expander {
  int (*read_output_reg)(esp_io_expander_handle_t, uint32_t *);
  int (*write_output_reg)(esp_io_expander_handle_t, uint32_t);
};
typedef struct { int dma_frame_num, dma_desc_num; bool auto_clear; } i2s_chan_config_t;
typedef struct { int mclk, bclk, ws, din, dout; } pins_t;
typedef struct { int clk_cfg, slot_cfg; pins_t gpio_cfg; } i2s_std_config_t;
typedef struct { int port, addr; void *bus_handle; } audio_codec_i2c_cfg_t;
typedef struct { int unused; } audio_codec_ctrl_if_t;
typedef struct { int unused; } audio_codec_gpio_if_t;
typedef struct { int sample_rate, bits_per_sample, channel; } esp_codec_dev_sample_info_t;
typedef struct audio_codec_if {
  int (*set_fs)(const struct audio_codec_if *, esp_codec_dev_sample_info_t *);
  int (*set_vol)(const struct audio_codec_if *, float);
  int (*enable)(const struct audio_codec_if *, bool);
} audio_codec_if_t;
typedef struct {
  const audio_codec_ctrl_if_t *ctrl_if;
  const audio_codec_gpio_if_t *gpio_if;
  int codec_mode, pa_pin;
  bool use_mclk;
  struct { float pa_voltage, codec_dac_voltage; } hw_gain;
} es8311_codec_cfg_t;

#define ESP_OK 0
#define CONFIG_BSP_I2S_NUM 1
#define I2S_ROLE_MASTER 1
#define I2S_DATA_BIT_WIDTH_16BIT 16
#define I2S_SLOT_MODE_MONO 1
#define I2S_GPIO_UNUSED -1
#define BSP_I2S_MCLK 5
#define BSP_I2S_SCLK 16
#define BSP_I2S_LCLK 7
#define BSP_I2S_DOUT 6
#define BSP_I2C_NUM 0
#define BSP_POWER_AMP_IO 8
#define IO_EXPANDER_OUTPUT 1
#define ES8311_CODEC_DEFAULT_ADDR 0x30
#define ESP_CODEC_DEV_WORK_MODE_DAC 1
#define GPIO_NUM_NC -1
#define I2S_CHANNEL_DEFAULT_CONFIG(port, role) ((i2s_chan_config_t){0})
#define I2S_STD_CLK_DEFAULT_CONFIG(rate) (rate)
#define I2S_STD_PHILIP_SLOT_DEFAULT_CONFIG(bits, mode) (bits)
#define pdMS_TO_TICKS(ms) (ms)
#define ESP_LOGE(tag, message) ((void)0)

static int hardware;
static audio_codec_ctrl_if_t ctrl;
static audio_codec_gpio_if_t gpio;
static int set_fs(const audio_codec_if_t *c, esp_codec_dev_sample_info_t *fs) {
  (void)c; assert(fs->sample_rate == 44100 && fs->bits_per_sample == 16);
  return fail == FORMAT ? -1 : 0;
}
static int set_vol(const audio_codec_if_t *c, float db) {
  (void)c; assert(db == -18.f); return fail == VOLUME ? -1 : 0;
}
static int codec_enable(const audio_codec_if_t *c, bool on) {
  (void)c; return on && fail == CODEC_ON ? -1 : 0;
}
static audio_codec_if_t codec = {set_fs, set_vol, codec_enable};
static int read_output(esp_io_expander_handle_t e, uint32_t *value) {
  assert(e);
  if (fail == LATCH_READ) return -1;
  *value = output_latch; return 0;
}
static int write_output(esp_io_expander_handle_t e, uint32_t value) {
  assert(e && (value & ~BSP_POWER_AMP_IO) == (output_latch & ~BSP_POWER_AMP_IO));
  if (fail == LATCH_WRITE) return -1;
  output_latch = value;
  if (amp_dir) amp = !!(value & BSP_POWER_AMP_IO);
  return 0;
}
static struct expander expander = {read_output, write_output};
static esp_io_expander_handle_t bsp_io_expander_init(void) { return &expander; }
static int esp_io_expander_set_level(esp_io_expander_handle_t e, int pin, int on) {
  assert(e && pin == BSP_POWER_AMP_IO);
  if (!on) amp_off_attempts++;
  if (!amp_dir) return -1;
  if ((on && fail == AMP_ON) || (!on && amp && fail == AMP_OFF)) return -1;
  amp = on;
  if (on) output_latch |= pin; else output_latch &= ~pin;
  return 0;
}
static int esp_io_expander_set_dir(esp_io_expander_handle_t e, int pin, int dir) {
  assert(e && pin == BSP_POWER_AMP_IO && dir == IO_EXPANDER_OUTPUT);
  assert(!(output_latch & pin));
  if (fail == AMP_DIR) return -1;
  amp_dir = 1;
  return 0;
}
static int i2s_new_channel(i2s_chan_config_t *c, i2s_chan_handle_t *tx, void *rx) {
  (void)c; assert(!rx);
  if (fail == NEW_TX) return -1;
  tx_allocated = 1; *tx = &hardware; return 0;
}
static int i2s_channel_init_std_mode(i2s_chan_handle_t tx, i2s_std_config_t *c) {
  assert(tx && c->clk_cfg == 44100 && c->gpio_cfg.din == I2S_GPIO_UNUSED);
  return fail == INIT_TX ? -1 : 0;
}
static int i2s_channel_enable(i2s_chan_handle_t tx) {
  assert(tx); if (fail == ENABLE_TX) return -1; tx_enabled = 1; return 0;
}
static int i2s_channel_disable(i2s_chan_handle_t tx) {
  assert(tx && tx_enabled);
  tx_enabled = 0; return fail == DISABLE_TX ? -1 : 0;
}
static int i2s_del_channel(i2s_chan_handle_t tx) {
  assert(tx && tx_allocated); tx_allocated = 0; return 0;
}
static void *bsp_i2c_get_handle(void) { return &hardware; }
static const audio_codec_ctrl_if_t *audio_codec_new_i2c_ctrl(audio_codec_i2c_cfg_t *c) {
  assert(c->bus_handle); if (fail == CTRL) return NULL; ctrl_allocated = 1; return &ctrl;
}
static const audio_codec_gpio_if_t *audio_codec_new_gpio(void) {
  if (fail == GPIO) return NULL;
  gpio_allocated = 1; return &gpio;
}
static const audio_codec_if_t *es8311_codec_new(es8311_codec_cfg_t *c) {
  assert(c->ctrl_if && c->gpio_if && c->codec_mode == ESP_CODEC_DEV_WORK_MODE_DAC);
  if (fail == CODEC) return NULL;
  codec_allocated = 1; return &codec;
}
static int audio_codec_delete_codec_if(const audio_codec_if_t *c) {
  assert(c && codec_allocated); codec_allocated = 0; return 0;
}
static int audio_codec_delete_ctrl_if(const audio_codec_ctrl_if_t *c) {
  assert(c && ctrl_allocated); ctrl_allocated = 0; return 0;
}
static int audio_codec_delete_gpio_if(const audio_codec_gpio_if_t *g) {
  assert(g && gpio_allocated); gpio_allocated = 0; return 0;
}
static int i2s_channel_write(i2s_chan_handle_t tx, const void *buf, size_t size,
                             size_t *written, unsigned timeout) {
  assert(tx && amp && tx_enabled && size <= 512 && timeout == 80);
  assert(!memcmp(buf, wav + 44 + played, size));
  if (fail == WRITE) return -1;
  tick += fail == STALL ? 30 : 6;
  played += size; *written = size; return 0;
}
static void vTaskDelay(unsigned ms) { assert(ms == 40); }
static unsigned xTaskGetTickCount(void) { return tick; }

#define KITBOX_FAKE_SPEAKER
#include "../main/speaker_esp.c"

static bool first_buffer_played(void) { return played >= 512; }

int main(void) {
  FILE *file = fopen("sounds/speaker-demo.wav", "rb");
  assert(file);
  size_t size = fread(wav, 1, sizeof wav, file);
  assert(feof(file) && !fclose(file));
  sound_end = sound_start + size;
  for (fail = NONE; fail <= STALL; fail++) {
    amp = tx_allocated = tx_enabled = ctrl_allocated = gpio_allocated = 0;
    codec_allocated = amp_off_attempts = amp_dir = 0; played = tick = 0;
    output_latch = 0xff;
    assert(speaker_play(SOUND_REPLY, NULL) == (fail == NONE));
    assert(!tx_allocated && !ctrl_allocated && !gpio_allocated && !codec_allocated);
    assert(!amp || fail == AMP_OFF);
    assert(amp_off_attempts >= 1);
    if (fail == NONE) assert(played == size - 44 && !amp);
  }
  fail = NONE; played = tick = 0;
  assert(speaker_play(SOUND_REPLY, first_buffer_played));
  assert(played == 512 && !amp && !tx_allocated && !codec_allocated);
  wav[0] = 0;
  assert(!speaker_play(SOUND_REPLY, NULL) && !tx_allocated);
}
