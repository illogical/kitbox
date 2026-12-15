#include "lvgl.h"
#include "mic_esp.h"
#include "panel.h"
#include <assert.h>
#include <string.h>

static uint16_t pixels[480 * 40];
static lv_indev_data_t pointer_state;
static unsigned sounds, cancels, receipts;
static void flush(lv_display_t *d, const lv_area_t *area, uint8_t *data) {
  (void)area; (void)data; lv_display_flush_ready(d);
}
static void pointer(lv_indev_t *d, lv_indev_data_t *out) {
  (void)d; *out = pointer_state;
}
static void advance(unsigned ms) {
  for (unsigned i = 0; i < ms; i += 5) {
    lv_tick_inc(5); lv_timer_handler();
  }
}
static void tap(int x, int y) {
  pointer_state.point.x = x; pointer_state.point.y = y;
  pointer_state.state = LV_INDEV_STATE_PRESSED; advance(80);
  pointer_state.state = LV_INDEV_STATE_RELEASED; advance(80);
}
static void emit(const char *line) {
  if (!strncmp(line, "KB1 SEEN ", 9)) receipts++;
}
bool mic_worker_init(void) { return true; }
unsigned mic_blocks(void) { return 0; }
void mic_button_sound(const mic_gate *gate) { if (gate->state == OFF) sounds++; }
void mic_cancel_sound(void) { cancels++; }
void mic_poll(mic_gate *gate, meter_t *view, uint32_t now) {
  (void)view;
  if (gate->state == STARTING || gate->state == LOCAL)
    mic_update(gate, gate->id, LOCAL, now);
  if (gate->state == STOPPING) mic_update(gate, gate->id, OFF, now);
}
int main(void) {
  lv_init();
  lv_point_t version_size;
  lv_text_get_size(&version_size, "KITBOX  0.3T", &lv_font_montserrat_18,
                   0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
  assert(version_size.x <= 155);
  lv_display_t *d = lv_display_create(480, 480);
  lv_display_set_flush_cb(d, flush);
  lv_display_set_buffers(d, pixels, NULL, sizeof pixels, LV_DISPLAY_RENDER_MODE_PARTIAL);
  lv_indev_t *in = lv_indev_create();
  lv_indev_set_type(in, LV_INDEV_TYPE_POINTER);
  lv_indev_set_read_cb(in, pointer);
  panel_init(emit);
  assert(panel_input("KB1 12345678 W 0"));
  advance(100);
  tap(350, 430);
  assert(sounds == 1 && receipts == 1);
  tap(380, 40);
  assert(panel_view());
  tap(350, 230);
  assert(cancels == 1);
  tap(350, 430);
  assert(!panel_view() && sounds == 1);
  tap(100, 430);
  assert(panel_meter_mode() && sounds == 1);
  tap(380, 40);
  tap(350, 230);
  tap(350, 430);
  assert(!panel_view() && sounds == 1);
  tap(100, 430);
  assert(!panel_meter_mode() && sounds == 2);
}
