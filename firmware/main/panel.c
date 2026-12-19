#include "panel.h"
#include "meter.h"
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
#include "mic_esp.h"
static mic_gate gate;
static bool backend;
static bool sound_enabled = true;
#endif
#include "lvgl.h"
static lv_obj_t *sound_button, *sound_label, *wifi_button, *wifi_label;
static const char *(*wifi_status)(void);
static void (*wifi_pair)(void);
void panel_wifi(const char *(*status)(void), void (*pair)(void)) {
  wifi_status = status;
  wifi_pair = pair;
}
#if !defined(ESP_PLATFORM) && !defined(KITBOX_FAKE_PANEL)
static bool sound_enabled = true;
#endif
#include <math.h>
#include <stdio.h>
#include <string.h>

#define BG 0x080f12
#define MINT 0x7de4c8
static lv_obj_t *header, *link_dot, *title, *detail, *button, *caption, *canvas;
static void (*send_line)(const char *);
static char token[9], state = '-';
static uint32_t updated, announced, tint = MINT;
static bool seen, info;
static unsigned age;
static char summary[74];
static bool observer, attention, pressed_observer;
static char activity = '-';
static unsigned tool_count;
static char observer_card[17], pressed_card[17];
static char dismissed[128][17];
static unsigned dismiss_slot;
static bool profile_panel, profile_overflow;
static char profile_link, profile_tracking;
static unsigned profile_active, candidate_count;
typedef struct { char kind; char token[17]; } profile_card;
static profile_card candidates[16];
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
static uint32_t last_cue;
static bool played_cue;
static char heard_card[17];
static char presented[128][17];
static unsigned presented_slot;
static bool first_presentation(const char *id) {
  if (!id[0]) return false;
  for (unsigned i = 0; i < sizeof presented / sizeof presented[0]; i++)
    if (!strcmp(presented[i], id)) return false;
  memcpy(presented[presented_slot], id, sizeof presented[0]);
  presented_slot = (presented_slot + 1) % (sizeof presented / sizeof presented[0]);
  return true;
}
#endif

static bool visible_card(const char *id) {
  if (!id[0]) return false;
  for (unsigned i = 0; i < sizeof dismissed / sizeof dismissed[0]; i++)
    if (!strcmp(dismissed[i], id)) return false;
  return true;
}
static bool show_card(void) { return visible_card(observer_card); }
static void select_candidate(void) {
  observer_card[0] = 0;
  attention = false;
  state = profile_active > 0 && profile_active <= 4096 ? 'W' : 'U';
  for (unsigned i = 0; i < candidate_count; i++) {
    if (!visible_card(candidates[i].token)) continue;
    memcpy(observer_card, candidates[i].token, sizeof observer_card);
    attention = candidates[i].kind == 'A';
    state = attention ? 'W' : candidates[i].kind;
    break;
  }
}
static lv_obj_t *diagnostics, *identity;
int panel_view(void) { return info; }

static meter_t meter;
static bool enabled;
static lv_obj_t *mic_label, *mic_button;
int panel_meter_mode(void) { return enabled; }
int panel_level(void) { return meter.level; }
static void set_meter(bool on) {
  enabled = on;
  meter_reset(&meter);
  lv_label_set_text(mic_label, "MIC OFF");
  lv_obj_set_style_bg_color(mic_button,
                            lv_color_hex(enabled ? 0x17453c : 0x203336), 0);
  lv_obj_set_style_text_color(mic_label,
                              lv_color_hex(enabled ? MINT : 0xffaba2), 0);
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
                          "blocks\n\nINPUT   Touch  /  USB",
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
static void play_click(void) {
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  if (backend && sound_enabled)
    mic_play_sound(&gate, SOUND_CLICK);
#endif
}
static void toggle(lv_event_t *e) {
  (void)e;
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  const bool linked = state != '-' && lv_tick_elaps(updated) < 4000;
  if (backend) {
    mic_tap(&gate, linked, lv_tick_get());
    sync_device(linked);
    play_click();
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
  lv_obj_add_flag(link_dot, LV_OBJ_FLAG_HIDDEN);
  if (info) {
    lv_label_set_text(header, "KIT   /   SYSTEM");
    lv_label_set_text(title, "Settings");
    if (profile_panel) {
      char active[16] = "unknown";
      if (state != '-' && profile_active <= 4096) snprintf(active, sizeof active, "%u", profile_active);
      lv_label_set_text_fmt(detail, "Bridge: %s    Hermes: %s\nTracking: %s    Observed: %s%s",
        state == '-' ? "Offline" : "Connected",
        state == '-' || profile_link == 'N' ? "Unavailable" : profile_link == 'S' ? "Some connected" : "Connected",
        state == '-' ? "Unavailable" : profile_tracking == 'C' ? "Current" :
          profile_tracking == 'I' ? "Initializing" : "Limited", active,
        state != '-' && profile_overflow ? "\nSome notices omitted" : "");
    } else lv_label_set_text(detail, state == '-' ? "No heartbeat  /  Waiting for host"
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
  if (summary[0]) {
    headline = "From Kit";
    tint = 0x7de4c8;
  }
  bool visible = show_card();
  char count_text[40];
  if (observer && state == 'W') {
    switch (activity) {
    case 'F': note = "Reading a file"; break;
    case 'S': note = "Searching files"; break;
    case 'B': note = "Using the web"; break;
    case 'R': note = "Running a tool"; break;
    case 'E': note = "Editing a file"; break;
    case 'G': note = "Using a tool"; break;
    case 'M':
      snprintf(count_text, sizeof count_text, "%u tools active", tool_count);
      note = count_text;
      break;
    }
    if (attention && visible) {
      headline = "Needs attention";
      note = "Check Hermes";
      tint = 0xffcd91;
    }
  } else if (observer && visible && (state == 'I' || state == 'F')) {
    headline = state == 'I' ? "Interrupted" : "Turn failed";
    note = "Check Hermes";
    tint = 0xffaba2;
  } else if (observer && !visible && strchr("RIF", state)) {
    headline = "Waiting for Kit";
    note = "Waiting for fresh activity";
  }
  if (profile_panel) {
    // Healthy is just the dot; only exceptions spell out the reason.
    const bool healthy = state != '-' && profile_link != 'N' && profile_tracking == 'C';
    lv_label_set_text(header, state == '-' ? "KIT / OFFLINE" : profile_link == 'N' ? "KIT / NO HERMES" :
                              healthy ? "KIT" : "KIT / LIMITED");
    if (state == '-') { headline = "Offline"; note = "Reconnecting..."; }
    else if (state == 'U') {
      headline = profile_link == 'N' ? "Waiting for Hermes" : "Standing by";
      note = profile_link == 'N' ? "Bridge connected" :
        profile_tracking == 'C' ? "Hermes connected" : "Tracking new activity";
    } else if (state == 'W' && !attention && profile_active > 1) {
      snprintf(count_text, sizeof count_text, "%u activities in progress", profile_active);
      note = count_text;
    }
    uint32_t link_color = state == '-' ? 0xacbac1 : profile_link == 'N' ? 0xffaba2 :
      profile_tracking != 'C' ? 0xffcd91 : MINT;
    lv_obj_set_style_bg_color(link_dot, lv_color_hex(link_color), 0);
    lv_obj_set_style_text_color(header, lv_color_hex(link_color), 0);
    lv_obj_update_layout(header);
    lv_obj_align_to(link_dot, header, LV_ALIGN_OUT_RIGHT_MID, 12, 1);
    lv_obj_clear_flag(link_dot, LV_OBJ_FLAG_HIDDEN);
  } else lv_obj_set_style_text_color(header, lv_color_hex(tint), 0);
  lv_label_set_text(title, headline);
  if (summary[0])
    lv_label_set_text(detail, summary);
  else if ((state == 'W' && !(attention && visible)) ||
           (!profile_panel && state == 'R' && (!observer || visible)))
    lv_label_set_text_fmt(detail, "%s   %u:%02u %s", note, seconds / 60,
                          seconds % 60, state == 'W' ? "elapsed" : "ago");
  else
    lv_label_set_text(detail, note);
  lv_label_set_text(caption, observer ? "Dismiss" : seen ? "Tapped" : "Seen");
  if (observer ? visible : (state == 'W' || state == 'R'))
    lv_obj_remove_flag(button, LV_OBJ_FLAG_HIDDEN);
  else
    lv_obj_add_flag(button, LV_OBJ_FLAG_HIDDEN);
}
static void set_info(bool open) {
  info = open;
  if (info) {
    lv_obj_remove_flag(sound_button, LV_OBJ_FLAG_HIDDEN);
    if (canvas)
      lv_obj_add_flag(canvas, LV_OBJ_FLAG_HIDDEN);
    lv_obj_remove_flag(diagnostics, LV_OBJ_FLAG_HIDDEN);
  } else {
    lv_obj_add_flag(sound_button, LV_OBJ_FLAG_HIDDEN);
    if (canvas)
      lv_obj_remove_flag(canvas, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(diagnostics, LV_OBJ_FLAG_HIDDEN);
  }
  face(age);
}
static void show_info(lv_event_t *event) {
  (void)event;
  set_info(!info);
  play_click();
}
static void pressed(lv_event_t *event) {
  (void)event;
  pressed_observer = observer && !info;
  memcpy(pressed_card, observer_card, sizeof pressed_card);
}
static void tapped(lv_event_t *event) {
  (void)event;
  if ((observer || pressed_observer) && !info) {
    if (observer && pressed_observer && lv_tick_elaps(updated) < 4000 && show_card() &&
        !strcmp(pressed_card, observer_card)) {
      memcpy(dismissed[dismiss_slot], observer_card, sizeof observer_card);
      dismiss_slot = (dismiss_slot + 1) % (sizeof dismissed / sizeof dismissed[0]);
      if (profile_panel) {
        select_candidate();
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
        first_presentation(observer_card);
#endif
      }
      face(age);
      play_click();
    }
    return;
  }
  if (info) {
    set_info(false);
    play_click();
    return;
  }
  if (seen)
    return;
  if ((state != 'W' && state != 'R') || lv_tick_elaps(updated) >= 4000)
    return;
  char msg[32];
  snprintf(msg, sizeof msg, "KB1 SEEN %s", token);
  send_line(msg);
  play_click();
  seen = true;
  lv_label_set_text(caption, "Tapped");
}
static void toggle_sound(lv_event_t *event) {
  (void)event;
  sound_enabled = !sound_enabled;
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  mic_set_muted(!sound_enabled);
#endif
  play_click();
  lv_label_set_text(sound_label, sound_enabled ? "Mute sound" : "Unmute sound");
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
static int observer_input(const char *line) {
  char code, kind, id[17];
  unsigned seconds, count, alert, cue;
  char canonical[64];
  if (strlen(line) >= sizeof canonical ||
      sscanf(line, "KB3 %c %5u %c %3u %1u %16[0-9a-f] %1u",
             &code, &seconds, &kind, &count, &alert, id, &cue) != 7)
    return 0;
  snprintf(canonical, sizeof canonical, "KB3 %c %u %c %u %u %s %u",
           code, seconds, kind, count, alert, id, cue);
  if (strcmp(line, canonical) || !strchr("WRIFU", code) ||
      !strchr("-FSBREGM", kind) || strlen(id) != 16 || alert > 1 || cue > 1 ||
      (kind == 'M' ? (count < 2 || count > 128) : count != 0) ||
      (code != 'W' && (kind != '-' || alert)) ||
      (cue && !alert && code != 'R' && code != 'F'))
    return 0;
  bool card = alert || strchr("RIF", code);
  if (card == !strcmp(id, "0000000000000000")) return 0;
  bool linked = state != '-' && lv_tick_elaps(updated) < 4000;
  if (state != '-' && !linked) stop_local();
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  bool fresh = linked && observer && strcmp(observer_card, id);
#endif
  observer = true;
  profile_panel = false;
  attention = alert;
  activity = kind;
  tool_count = count;
  if (card) memcpy(observer_card, id, sizeof observer_card);
  else observer_card[0] = 0;
  summary[0] = 0;
  state = code;
  updated = lv_tick_get();
  face(seconds);
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  if (fresh && cue && strcmp(heard_card, observer_card) && show_card() && backend && sound_enabled && gate.state == OFF &&
      (code == 'F' || !played_cue || lv_tick_elaps(last_cue) >= 4000)) {
    sound_cue sound = alert ? SOUND_ATTENTION : code == 'F' ? SOUND_ERROR : SOUND_REPLY;
    mic_play_sound(&gate, sound);
    memcpy(heard_card, observer_card, sizeof heard_card);
    last_cue = updated;
    played_cue = true;
  }
#endif
  return 1;
}
static int profile_input(const char *line) {
  char link, tracking, category, prefix[64];
  unsigned active, seconds, tools, overflow, cue;
  int offset = 0;
  if (strlen(line) >= KITBOX_PANEL_LINE ||
      sscanf(line, "KB4 %c %c %4u %5u %c %3u %1u %1u %n", &link, &tracking,
             &active, &seconds, &category, &tools, &overflow, &cue, &offset) != 8 || !offset ||
      !strchr("NAS", link) || !strchr("ILC", tracking) || active > 4097 ||
      !strchr("-FSBREGM", category) || (active != 1 && category != '-') ||
      (category == 'M' ? (tools < 2 || tools > 128) : tools != 0) ||
      overflow > 1 || cue > 1 || (link == 'N' && (active != 4097 || tracking != 'I')))
    return 0;
  snprintf(prefix, sizeof prefix, "KB4 %c %c %u %u %c %u %u %u ",
           link, tracking, active, seconds, category, tools, overflow, cue);
  if ((size_t)offset != strlen(prefix) || strncmp(line, prefix, offset)) return 0;
  const char *ids = line + offset;
  size_t len = strlen(ids);
  bool empty = !strcmp(ids, "-");
  if (!empty && (!len || len % 17 || len / 17 > 16 || link == 'N')) return 0;
  profile_card incoming[16] = {0};
  unsigned count = empty ? 0 : (unsigned)(len / 17);
  for (unsigned i = 0; i < count; i++, ids += 17) {
    if (!strchr("ARFI", *ids) || (active > 0 && active <= 4096 && *ids != 'A') ||
        strspn(ids + 1, "0123456789abcdef") < 16 || !strncmp(ids + 1, "0000000000000000", 16)) return 0;
    incoming[i].kind = *ids;
    memcpy(incoming[i].token, ids + 1, 16);
    for (unsigned j = 0; j < i; j++)
      if (!strcmp(incoming[j].token, incoming[i].token)) return 0;
  }
  if (cue && (!count || incoming[0].kind == 'I')) return 0;
  bool linked = state != '-' && lv_tick_elaps(updated) < 4000;
  if (state != '-' && !linked) stop_local();
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  bool fresh = linked && profile_panel && count && strcmp(observer_card, incoming[0].token);
#endif
  profile_panel = observer = true;
  profile_link = link;
  profile_tracking = tracking;
  profile_active = active;
  profile_overflow = overflow;
  candidate_count = count;
  memcpy(candidates, incoming, sizeof candidates);
  summary[0] = 0;
  activity = category;
  tool_count = tools;
  select_candidate();
  updated = lv_tick_get();
  face(seconds);
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  bool first = first_presentation(observer_card);
  if (first && fresh && cue && !strcmp(observer_card, incoming[0].token) &&
      backend && sound_enabled && gate.state == OFF && (state == 'F' || !played_cue || lv_tick_elaps(last_cue) >= 4000)) {
    mic_play_sound(&gate, attention ? SOUND_ATTENTION : state == 'F' ? SOUND_ERROR : SOUND_REPLY);
    last_cue = updated;
    played_cue = true;
  }
#endif
  return 1;
}
int panel_input(const char *line) {
  if (!strncmp(line, "KB4 ", 4)) return profile_input(line);
  if (!strncmp(line, "KB3 ", 4)) return observer_input(line);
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
  if (observer || memcmp(token, line + 4, 8) || state != line[13] || strcmp(summary, next))
    seen = false;
  observer = attention = false;
  profile_panel = false;
  observer_card[0] = 0;
  memcpy(summary, next, sizeof summary);
  memcpy(token, line + 4, 8);
  state = line[13];
  updated = lv_tick_get();
  face(sec);
  return 1;
}
static void pair_wifi(lv_event_t *event) {
  (void)event;
  if (wifi_pair)
    wifi_pair();
}
static void refresh(lv_timer_t *timer) {
  (void)timer;
  if (wifi_status) {
    bool visible = info;
    if (visible == lv_obj_has_flag(wifi_button, LV_OBJ_FLAG_HIDDEN)) {
      if (visible)
        lv_obj_remove_flag(wifi_button, LV_OBJ_FLAG_HIDDEN);
      else
        lv_obj_add_flag(wifi_button, LV_OBJ_FLAG_HIDDEN);
    }
    if (visible) {
      char text[24];
      snprintf(text, sizeof text, "Wi-Fi: %s", wifi_status());
      if (strcmp(lv_label_get_text(wifi_label), text))
        lv_label_set_text(wifi_label, text);
    }
  }
  if (lv_tick_elaps(announced) >= 1000) {
    send_line("KB1 READY");
    send_line("KB3 READY");
    send_line("KB4 READY");
#ifdef ESP_PLATFORM
    send_line("KB3 ERROR READY");
#endif
    announced = lv_tick_get();
  }
  if (state != '-' && lv_tick_elaps(updated) >= 4000) {
    stop_local();
    state = '-';
    observer_card[0] = 0;
    attention = false;
    summary[0] = 0;
    seen = false;
    face(0);
  }
#if defined(ESP_PLATFORM) || defined(KITBOX_FAKE_PANEL)
  sync_device(state != '-');
#endif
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
  link_dot = lv_obj_create(screen);
  lv_obj_remove_style_all(link_dot);
  lv_obj_remove_flag(link_dot, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_set_size(link_dot, 12, 12);
  lv_obj_set_pos(link_dot, 100, 32);
  lv_obj_set_style_radius(link_dot, LV_RADIUS_CIRCLE, 0);
  lv_obj_set_style_bg_opa(link_dot, LV_OPA_COVER, 0);
  identity = text("KITBOX  0.5", 325, 28, &lv_font_montserrat_18, 0xb0c5c9);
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
  diagnostics = text("DISPLAY    480 x 480  /  RGB565\n\nRENDER    LVGL "
                     "9.5\n\nINPUT         Touch  /  USB",
                     30, 92, &lv_font_montserrat_18, 0x99dace);
  lv_obj_add_flag(diagnostics, LV_OBJ_FLAG_HIDDEN);
  sound_button = lv_button_create(screen);
  lv_obj_set_pos(sound_button, 250, 208);
  lv_obj_set_size(sound_button, 202, 48);
  sound_label = lv_label_create(sound_button);
  lv_obj_set_style_text_font(sound_label, &lv_font_montserrat_18, 0);
  lv_label_set_text(sound_label, "Mute sound");
  lv_obj_center(sound_label);
  lv_obj_add_flag(sound_button, LV_OBJ_FLAG_HIDDEN);
  lv_obj_add_event_cb(sound_button, toggle_sound, LV_EVENT_CLICKED, NULL);
  wifi_button = lv_button_create(screen);
  lv_obj_set_pos(wifi_button, 28, 208);
  lv_obj_set_size(wifi_button, 202, 48);
  wifi_label = lv_label_create(wifi_button);
  lv_obj_set_style_text_font(wifi_label, &lv_font_montserrat_18, 0);
  lv_label_set_text(wifi_label, "Wi-Fi");
  lv_obj_center(wifi_label);
  lv_obj_add_flag(wifi_button, LV_OBJ_FLAG_HIDDEN);
  lv_obj_add_event_cb(wifi_button, pair_wifi, LV_EVENT_CLICKED, NULL);
  title = text("", 28, 268, &lv_font_montserrat_36, 0xf0f4ef);
  detail = text("", 30, 322, &lv_font_montserrat_18, 0xbecfd5);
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
  lv_obj_add_event_cb(button, pressed, LV_EVENT_PRESSED, NULL);
  lv_obj_add_event_cb(button, tapped, LV_EVENT_CLICKED, NULL);
  face(0);
  lv_timer_create(refresh, 50, NULL);
}