#include "panel.h"
#include "meter.h"
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
#include "mic_esp.h"
static mic_gate gate;
static bool backend;
static bool sound_enabled = true;
#endif
#include "lvgl.h"
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
static lv_obj_t *sound_button, *sound_label;
#endif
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

static meter_t meter;
static bool sim, enabled;
static lv_obj_t *mic_label, *mic_button, *scale;
static uint32_t sampled;
int panel_meter_mode(void) { return enabled; }
int panel_level(void) { return meter.level; }
void panel_simulate(void) { sim = true; }
static void set_meter(bool on) {
  enabled = on;
  meter_reset(&meter);
  sampled = lv_tick_get();
  lv_label_set_text(mic_label, sim ? "PREVIEW" : "MIC OFF");
  lv_obj_set_style_bg_color(mic_button,
                            lv_color_hex(enabled ? 0x17453c : 0x203336), 0);
  lv_obj_set_style_text_color(mic_label,
                              lv_color_hex(enabled ? MINT : 0xffaba2), 0);
}
void panel_samples(const int16_t *pcm) {
  if (!sim || state == '-' || lv_tick_elaps(updated) >= 4000) return;
  if (!enabled) set_meter(true);
  meter_step(&meter, pcm, FFT_N);
  sampled = lv_tick_get();
}
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
static void sync_device(bool linked) {
  if (!backend)
    return;
  uint32_t now = lv_tick_get();
  mic_watch(&gate, linked, now);
  mic_poll(&gate, &meter, now);
  bool live = gate.state == LOCAL;
  if (enabled != live) {
    enabled = live;
    if (!live)
      meter_reset(&meter);
  }
  const char *labels[] = {"MIC OFF", "STARTING", "MIC ON", "STOPPING",
                          "AUDIO FAULT"};
  if (strcmp(lv_label_get_text(mic_label), labels[gate.state])) {
    lv_label_set_text(mic_label, labels[gate.state]);
    lv_obj_set_style_bg_color(mic_button, lv_color_hex(live ? 0x17453c : 0x203336), 0);
    lv_obj_set_style_text_color(mic_label, lv_color_hex(live ? MINT : 0xffaba2),
                                0);
  }
  if (info)
    lv_label_set_text_fmt(diagnostics,
                          "DISPLAY   480 x 480  /  RGB565\n\n%s    /    %u "
                          "blocks\n\nINPUT   Touch  /  KB1 + KB2",
                          labels[gate.state], mic_blocks());
}
#endif
static void stop_local(void) {
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  sync_device(false);
#else
  set_meter(false);
#endif
}
static void toggle(lv_event_t *e) {
  (void)e;
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  const bool linked = state != '-' && lv_tick_elaps(updated) < 4000;
  if (backend) {
    mic_tap(&gate, linked, lv_tick_get());
    sync_device(linked);
    if (sound_enabled)
      mic_button_sound(&gate);
  }
#endif
}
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
    lv_label_set_text(detail, state == '-' ? "No heartbeat  /  Waiting for host"
                                           : "Host heartbeat received");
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
  lv_label_set_text(header, state == '-' ? "KIT   /   OFFLINE" : "KIT");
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
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
    lv_obj_remove_flag(sound_button, LV_OBJ_FLAG_HIDDEN);
#endif
    if (canvas)
      lv_obj_add_flag(canvas, LV_OBJ_FLAG_HIDDEN);
    lv_obj_remove_flag(diagnostics, LV_OBJ_FLAG_HIDDEN);
  } else {
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
    lv_obj_add_flag(sound_button, LV_OBJ_FLAG_HIDDEN);
#endif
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
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  if (backend && sound_enabled)
    mic_button_sound(&gate);
#endif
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
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
static void toggle_sound(lv_event_t *event) {
  (void)event;
  sound_enabled = !sound_enabled;
  if (!sound_enabled)
    mic_cancel_sound();
  lv_label_set_text(sound_label, sound_enabled ? "SOUND ON" : "SOUND OFF");
}
#endif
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
  if (state != '-' && lv_tick_elaps(updated) >= 4000)
    stop_local();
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
    stop_local();
    state = '-';
    summary[0] = 0;
    seen = false;
    face(0);
  }
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  sync_device(state != '-');
#endif
  if (sim && enabled && lv_tick_elaps(sampled) >= 250)
    meter_reset(&meter);
  if (sim && enabled && lv_tick_elaps(sampled) >= 1200)
    set_meter(false);
  if (info)
    lv_obj_add_flag(scale, LV_OBJ_FLAG_HIDDEN);
  else if (enabled) {
    lv_obj_remove_flag(scale, LV_OBJ_FLAG_HIDDEN);
  } else
    lv_obj_add_flag(scale, LV_OBJ_FLAG_HIDDEN);
  if (!canvas || info)
    return;
  phase += state == 'W' ? .1125f : .028125f;
  if (phase > 6.283185f)
    phase -= 6.283185f;
  lv_canvas_fill_bg(canvas, lv_color_hex(BG), LV_OPA_COVER);
  if (enabled) {
    // A folded ribbon of dots. Smooth only between adjacent FFT bins;
    // no oscillator or decorative movement in the listening state.
    for (int col = 0; col <= 99; col++) {
      float u = col * (BANDS - 1) / 99.f;
      int j = (int)u;
      float f = u - j;
      f = f * f * (3 - 2 * f);
      float height = meter.band[j];
      if (j + 1 < BANDS) height += f * (meter.band[j+1] - height);
      int span = (int)(height * 73 / 255 + .5f);
      lv_color_t hue = lv_color_mix(lv_color_hex(MINT), lv_color_hex(0x689bff), col * 255 / 99);
      for (int y = -span; y <= span; ++y) {
        int dist = y < 0 ? -y : y;
        int depth = span - dist;
        if (depth > 1 && (depth % 5 > 1 || col % 2)) continue;
        lv_color_t dot = lv_color_mix(hue, lv_color_hex(BG), span < 2 ? 85 : depth < 2 ? 255 : 75 + dist * 135 / span);
        if (span > 5 && !depth) dot = lv_color_mix(lv_color_hex(0xe2fff7), hue, 135);
        for (int dx = 0; dx < (depth < 2 ? 3 : 2); dx++)
          lv_canvas_set_px(canvas, 2 + col * 4 + dx, 77 + y, dot, LV_OPA_COVER);
      }
    }
    lv_obj_invalidate(canvas);
    return;
  }
  for (int col = 0; col < 67; col++) {
    float x = (col - 33) / 33.f, weight = 1 - x * x;
    for (int row = -8; row <= 8; row++) {
      int y = 90 + row * 6 + (int)(weight * (state == 'W' ? 34 : 16) * cosf(5 * x + .19f * row - phase));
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
  identity = text("KITBOX  0.3T", 325, 28, &lv_font_montserrat_18, 0xb0c5c9);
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
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  sound_button = lv_button_create(screen);
  lv_obj_set_pos(sound_button, 250, 208);
  lv_obj_set_size(sound_button, 202, 48);
  sound_label = lv_label_create(sound_button);
  lv_obj_set_style_text_font(sound_label, &lv_font_montserrat_18, 0);
  lv_label_set_text(sound_label, "SOUND ON");
  lv_obj_center(sound_label);
  lv_obj_add_flag(sound_button, LV_OBJ_FLAG_HIDDEN);
  lv_obj_add_event_cb(sound_button, toggle_sound, LV_EVENT_CLICKED, NULL);
#endif
  title = text("", 28, 268, &lv_font_montserrat_36, 0xf0f4ef);
  detail = text("", 30, 322, &lv_font_montserrat_18, 0xbecfd5);
  scale = text("Bass                                                           Treble", 40, 231, &lv_font_montserrat_18, 0x9db4bc);
  lv_obj_add_flag(scale, LV_OBJ_FLAG_HIDDEN);
  mic_button = lv_button_create(screen);
  lv_obj_set_pos(mic_button, 28, 399);
  lv_obj_set_size(mic_button, 200, 64);
  mic_label = lv_label_create(mic_button);
  lv_obj_set_style_text_font(mic_label, &lv_font_montserrat_24, 0);
  lv_obj_center(mic_label);
  set_meter(false);
  lv_obj_add_event_cb(mic_button, toggle, LV_EVENT_CLICKED, NULL);
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  backend = mic_worker_init();
  if (!backend) {
    lv_label_set_text(mic_label, "MIC FAULT");
    lv_obj_add_state(mic_button, LV_STATE_DISABLED);
  }
#else
  lv_obj_remove_flag(mic_button, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_set_style_bg_opa(mic_button, LV_OPA_TRANSP, 0);
  lv_obj_set_style_shadow_width(mic_button, 0, 0);
#endif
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
  lv_timer_create(refresh, 50, NULL);
}