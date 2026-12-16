#pragma once
#include <stdbool.h>

typedef enum { SOUND_NONE, SOUND_CLICK, SOUND_REPLY, SOUND_ATTENTION, SOUND_ERROR } sound_cue;
// Called only by the audio worker after microphone RX has stopped.
bool speaker_play(sound_cue cue, bool (*cancelled)(void));
