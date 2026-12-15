#include "panel.h"
#include "lvgl.h"
#include <math.h>
#include <stdio.h>
#include <string.h>

#define BG 0x080f12
#define MINT 0x7de4c8
static lv_obj_t *header, *title, *detail, *button, *caption, *canvas;
static void (*send_line)(const char *);
static char token[9], state = '-';
static uint32_t updated, announced, tint = MINT;
static bool seen, info;
static unsigned age;
static char summary[74];
static lv_obj_t *diagnostics, *identity;
int panel_view(void) { return info; }

static float phase;
static lv_obj_t *text(const char *value, int x, int y, const lv_font_t *font,
                      uint32_t color) {
  lv_obj_t *label = lv_label_create(lv_screen_active());
  lv_obj_set_style_text_font(label, font, 0);
  lv_obj_set_style_text_color(label, lv_color_hex(color), 0);
  lv_obj_set_pos(label, x, y);
  lv_label_set_text(label, value);
  return label;
}
static void face(unsigned seconds) {
  age = seconds;
  lv_obj_clear_flag(button, LV_OBJ_FLAG_HIDDEN);
  if (info) {
    lv_label_set_text(header, "KIT   /   SYSTEM");
    lv_label_set_text(title, "Panel check");
    lv_label_set_text(detail, state == '-'
                                  ? "No heartbeat  /  Waiting for host"
                                  : "Heartbeat received  /  Audio off");
    lv_label_set_text(caption, "Back");
    return;
  }
  const char *headline = "Waiting for Kit", *note = "Connect the USB bridge";
  tint = MINT;
  if (state == 'W') {
    headline = "Kit is working";
    note = "In progress";
    tint = 0x8cbffe;
  }
  if (state == 'R') {
    headline = "Reply ready";
    note = "Open your chat";
    tint = 0x9de2a3;
  }
  if (state == 'U') {
    headline = "Status unknown";
    note = "Waiting for fresh activity";
    tint = 0xacbac1;
  }
  lv_label_set_text(header, state == '-' ? "KIT   /   OFFLINE"
                            : summary[0] ? "KIT   /   BRIEF"
                                         : "KIT   /   LINK");
  lv_obj_set_style_text_color(header, lv_color_hex(tint), 0);
  if (summary[0]) {
    headline = "From Kit";
    tint = 0x7de4c8;
  }
  lv_label_set_text(title, headline);
  if (summary[0])
    lv_label_set_text(detail, summary);
  else if (state == 'W' || state == 'R')
    lv_label_set_text_fmt(detail, "%s   %u:%02u %s", note, seconds / 60,
                          seconds % 60, state == 'W' ? "elapsed" : "ago");
  else
    lv_label_set_text(detail, note);
  lv_label_set_text(caption, seen ? "Tapped" : "Seen");
  if (state == 'W' || state == 'R')
    lv_obj_remove_flag(button, LV_OBJ_FLAG_HIDDEN);
  else
    lv_obj_add_flag(button, LV_OBJ_FLAG_HIDDEN);
}
static void set_info(bool open) {
  info = open;
  if (info) {
    if (canvas)
      lv_obj_add_flag(canvas, LV_OBJ_FLAG_HIDDEN);
    lv_obj_remove_flag(diagnostics, LV_OBJ_FLAG_HIDDEN);
  } else {
    if (canvas)
      lv_obj_remove_flag(canvas, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(diagnostics, LV_OBJ_FLAG_HIDDEN);
  }
  face(age);
}
static void show_info(lv_event_t *event) {
  (void)event;
  set_info(!info);
}
static void tapped(lv_event_t *event) {
  (void)event;
  if (info) {
    set_info(false);
    return;
  }
  if (seen)
    return;
  if ((state != 'W' && state != 'R') || lv_tick_elaps(updated) >= 4000)
    return;
  char msg[32];
  snprintf(msg, sizeof msg, "KB1 SEEN %s", token);
  send_line(msg);
  seen = true;
  lv_label_set_text(caption, "Tapped");
}
// KB2 is an intentional, two-line, display-only reply card. Never parse
// commands.
static bool fits(const char *s) {
  if (!*s || strlen(s) > 36)
    return false;
  lv_point_t size;
  lv_text_get_size(&size, s, &lv_font_montserrat_18, 0, 0, LV_COORD_MAX,
                   LV_TEXT_FLAG_NONE);
  return size.x <= 420;
}
int panel_input(const char *line) {
  size_t n = strlen(line);
  bool card = !strncmp(line, "KB2 ", 4);
  if (n < 16 || n >= 112 || (!card && strncmp(line, "KB1 ", 4)) ||
      strspn(line + 4, "0123456789abcdef") != 8 ||
      !strncmp(line + 4, "00000000", 8) || line[12] != ' ' ||
      !strchr("WRU", line[13]) || line[14] != ' ')
    return 0;
  size_t digits = strspn(line + 15, "0123456789");
  if (!digits || digits > 5)
    return 0;
  unsigned sec = 0;
  for (size_t i = 15; i < 15 + digits; i++)
    sec = 10 * sec + (unsigned)(line[i] - '0');
  const char *rest = line + 15 + digits;
  char next[74] = {0};
  if (card) {
    if (line[13] != 'R' || *rest != ' ' || strlen(rest + 1) >= sizeof next)
      return 0;
    strcpy(next, rest + 1);
    for (char *p = next; *p; p++)
      if (*p < 32 || *p > 126)
        return 0;
    char *bar = strchr(next, '|');
    if (!bar || strchr(bar + 1, '|'))
      return 0;
    *bar = 0;
    if (!fits(next) || !fits(bar + 1))
      return 0;
    *bar = '\n';
  } else if (*rest)
    return 0;
  if (memcmp(token, line + 4, 8) || state != line[13] || strcmp(summary, next))
    seen = false;
  memcpy(summary, next, sizeof summary);
  memcpy(token, line + 4, 8);
  state = line[13];
  updated = lv_tick_get();
  face(sec);
  return 1;
}
static void refresh(lv_timer_t *timer) {
  (void)timer;
  if (lv_tick_elaps(announced) >= 1000) {
    send_line("KB1 READY");
    announced = lv_tick_get();
  }
  if (state != '-' && lv_tick_elaps(updated) >= 4000) {
    state = '-';
    summary[0] = 0;
    seen = false;
    face(0);
  }
  if (!canvas || info)
    return;
  phase += state == 'W' ? .18f : .045f;
  if (phase > 6.283185f)
    phase -= 6.283185f;
  lv_canvas_fill_bg(canvas, lv_color_hex(BG), LV_OPA_COVER);
  for (int col = 0; col < 67; col++) {
    float x = (col - 33) / 33.f, weight = 1 - x * x;
    for (int row = -8; row <= 8; row++) {
      int y = 90 + row * 6 +
              (int)(weight * (state == 'W' ? 34 : 16) *
                    cosf(5 * x + .19f * row - phase));
      lv_color_t c = lv_color_mix(lv_color_hex(tint), lv_color_hex(BG),
                                  (uint8_t)(35 + weight * 195));
      for (int a = 0; a < 2; a++)
        for (int b = 0; b < 2; b++)
          lv_canvas_set_px(canvas, 2 + col * 6 + a, y + b, c, LV_OPA_COVER);
    }
  }
  lv_obj_invalidate(canvas);
}
void panel_init(void (*emit)(const char *)) {
  send_line = emit;
  lv_obj_t *screen = lv_screen_active();
  lv_obj_set_style_bg_color(screen, lv_color_hex(BG), 0);
  lv_obj_remove_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
  header = text("", 29, 24, &lv_font_montserrat_24, MINT);
  identity = text("KITBOX  0.2", 325, 28, &lv_font_montserrat_18, 0xb0c5c9);
  canvas = lv_canvas_create(screen);
  lv_draw_buf_t *pixels =
      lv_draw_buf_create(402, 180, LV_COLOR_FORMAT_RGB565, LV_STRIDE_AUTO);
  LV_ASSERT_MALLOC(pixels);
  if (pixels) {
    lv_canvas_set_draw_buf(canvas, pixels);
    lv_obj_set_pos(canvas, 39, 74);
  } else {
    lv_obj_delete(canvas);
    canvas = NULL;
  }
  lv_obj_add_flag(identity, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_set_ext_click_area(identity, 12);
  lv_obj_add_event_cb(identity, show_info, LV_EVENT_CLICKED, NULL);
  if (canvas) {
    lv_obj_add_flag(canvas, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(canvas, show_info, LV_EVENT_CLICKED, NULL);
  }
  diagnostics = text("DISPLAY    480 x 480  /  RGB565\n\nRENDER    LVGL "
                     "9.5\n\nINPUT         Touch  /  KB1 + KB2",
                     30, 92, &lv_font_montserrat_18, 0x99dace);
  lv_obj_add_flag(diagnostics, LV_OBJ_FLAG_HIDDEN);
  title = text("", 28, 268, &lv_font_montserrat_36, 0xf0f4ef);
  detail = text("", 30, 322, &lv_font_montserrat_18, 0xbecfd5);
  text("MIC OFF", 30, 422, &lv_font_montserrat_18, 0xffaba2);
  button = lv_button_create(screen);
  lv_obj_set_size(button, 202, 64);
  lv_obj_set_pos(button, 250, 399);
  lv_obj_set_style_bg_color(button, lv_color_hex(0x203336), 0);
  caption = lv_label_create(button);
  lv_obj_set_style_text_font(caption, &lv_font_montserrat_24, 0);
  lv_obj_set_style_text_color(caption, lv_color_hex(MINT), 0);
  lv_obj_center(caption);
  lv_obj_add_event_cb(button, tapped, LV_EVENT_CLICKED, NULL);
  face(0);
  lv_timer_create(refresh, 80, NULL);
}