#include "lvgl.h"
#include "mic_esp.h"
#include "panel.h"
#include <assert.h>
#include <string.h>

static uint16_t pixels[480 * 40];
static lv_indev_data_t pointer_state;
static unsigned sounds, cancels, receipts;
static sound_cue last_sound;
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
void mic_play_sound(const mic_gate *gate, sound_cue cue) {
  if (gate->state == OFF) { sounds++; last_sound = cue; }
}
void mic_set_muted(bool muted) { if (muted) cancels++; }
void mic_poll(mic_gate *gate, meter_t *view, uint32_t now) {
  (void)view;
  if (gate->state == STARTING || gate->state == LOCAL)
    mic_update(gate, gate->id, LOCAL, now);
  if (gate->state == STOPPING) mic_update(gate, gate->id, OFF, now);
}
int main(void) {
  lv_init();
  lv_point_t version_size;
  lv_text_get_size(&version_size, "KITBOX  0.5", &lv_font_montserrat_18,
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
  assert(!panel_view() && sounds == 2);
  tap(100, 430);
  assert(panel_meter_mode() && sounds == 2);
  tap(380, 40);
  tap(350, 230);
  tap(350, 430);
  assert(!panel_view() && sounds == 2);
  tap(100, 430);
  assert(!panel_meter_mode() && sounds == 3 && last_sound == SOUND_CLICK);
  assert(panel_input("KB3 W 0 M 2 0 0000000000000000 0"));
  lv_obj_t *action = lv_obj_get_child(lv_screen_active(), -1);
  assert(lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN));
  tap(350, 430);
  assert(sounds == 3 && receipts == 1);
  const char *prompt = "KB3 W 1 S 0 1 1234567812345678 1";
  assert(panel_input(prompt));
  assert(!lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN));
  assert(sounds == 4 && last_sound == SOUND_ATTENTION);
  assert(panel_input(prompt));
  tap(350, 430);
  assert(sounds == 5 && receipts == 1);
  assert(lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN));
  advance(4200);
  assert(panel_input(prompt));
  tap(350, 430);
  assert(sounds == 5 && receipts == 1);
  assert(panel_input("KB3 W 0 - 0 0 0000000000000000 0"));
  tap(380, 40);
  tap(350, 230);
  assert(cancels == 2);
  tap(350, 430);
  const char *reply = "KB3 R 0 - 0 0 2222222212345678 1";
  assert(panel_input(reply));
  assert(sounds == 6);
  tap(380, 40);
  tap(350, 230);
  tap(350, 430);
  assert(panel_input(reply));
  // Back offers a click while unmuted. The already-displayed reply stays silent.
  assert(sounds == 8 && last_sound == SOUND_CLICK);
  assert(panel_input("KB3 W 0 - 0 0 0000000000000000 0"));
  tap(100, 430);
  assert(panel_meter_mode());
  assert(panel_input("KB3 R 0 - 0 0 3333333312345678 1"));
  assert(sounds == 8 && panel_meter_mode());
  tap(100, 430);
  assert(!panel_meter_mode() && sounds == 9);
  assert(panel_input("KB3 W 0 - 0 0 0000000000000000 0"));
  assert(panel_input("KB3 R 0 - 0 0 4444444412345678 1"));
  assert(sounds == 10 && last_sound == SOUND_REPLY);
  assert(receipts == 1);
  pointer_state.point.x = 350; pointer_state.point.y = 430;
  pointer_state.state = LV_INDEV_STATE_PRESSED; advance(80);
  assert(panel_input("KB3 F 0 - 0 0 5555555512345678 1"));
  assert(sounds == 11 && last_sound == SOUND_ERROR);
  assert(panel_input("KB3 F 0 - 0 0 5555555512345678 1"));
  assert(sounds == 11);
  pointer_state.state = LV_INDEV_STATE_RELEASED; advance(80);
  assert(!lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN));
  tap(350, 430);
  assert(lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN) && receipts == 1);
  assert(panel_input("KB4 A L 2 7 - 0 0 0 A1111111111111111A2222222222222222"));
  assert(!lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN));
  tap(350, 430);
  assert(!lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN));
  assert(panel_input("KB4 A L 2 8 - 0 0 0 A1111111111111111A2222222222222222"));
  tap(350, 430);
  assert(lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN) && receipts == 1);
  assert(!panel_input("KB4 A L 2 8 - 0 0 0 A1111111111111111A1111111111111111"));
  assert(panel_input("KB4 A L 0 0 - 0 0 0 F3333333333333333R4444444444444444"));
  tap(350, 430);
  assert(!lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN));
  tap(350, 430);
  assert(lv_obj_has_flag(action, LV_OBJ_FLAG_HIDDEN) && receipts == 1);
}
