// Headless LVGL hardware substitute: 480x480 RGB565 panel and pointer.
#include "lvgl.h"
#include "panel.h"
#include <stdio.h>
#include <string.h>
static uint16_t screen[480][480], scratch[480 * 40];
static bool pressed;
static void flush(lv_display_t *display, const lv_area_t *area, uint8_t *data) {
  size_t bytes = (area->x2 - area->x1 + 1) * 2;
  for (int y = area->y1; y <= area->y2; y++, data += bytes)
    memcpy(&screen[y][area->x1], data, bytes);
  lv_display_flush_ready(display);
}
static void pointer(lv_indev_t *device, lv_indev_data_t *sample) {
  (void)device;
  sample->point.x = 350;
  sample->point.y = 430;
  sample->state = pressed ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
}
static void tick(int ms) {
  for (int i = 0; i < ms; i += 5) {
    lv_tick_inc(5);
    lv_timer_handler();
  }
}
static void emit(const char *s) {
  puts(s);
  fflush(stdout);
}
int main(void) {
  lv_init();
  lv_display_t *d = lv_display_create(480, 480);
  lv_display_set_flush_cb(d, flush);
  lv_display_set_buffers(d, scratch, NULL, sizeof scratch,
                         LV_DISPLAY_RENDER_MODE_PARTIAL);
  lv_indev_t *in = lv_indev_create();
  lv_indev_set_type(in, LV_INDEV_TYPE_POINTER);
  lv_indev_set_read_cb(in, pointer);
  panel_init(emit);
  tick(1100);
  char line[KITBOX_PANEL_LINE];
  while (fgets(line, sizeof line, stdin)) {
    line[strcspn(line, "\r\n")] = 0;
    if (!strcmp(line, "tap")) {
      pressed = true;
      tick(100);
      pressed = false;
      tick(100);
    } else if (!strcmp(line, "timeout"))
      tick(4300);
    else if (!strcmp(line, "frame")) {
      tick(100);
      fwrite(screen, 1, sizeof screen, stderr);
      fflush(stderr);
    } else {
      panel_input(line);
      tick(100);
    }
  }
  return 0;
}
