// Run the real worker loop with deterministic one-slot mailboxes and RX.
#include <assert.h>
#include <string.h>
#include <stdint.h>
#include <stdbool.h>
#include <setjmp.h>
#include <stdatomic.h>
#include "mic_esp.h"
typedef unsigned TickType_t;
typedef int QueueHandle_t;
#define portMAX_DELAY 1000
#define pdMS_TO_TICKS(x) (x)
#define ESP_OK 0
static unsigned tick, reads, stops, replies, error;
static unsigned sounds;
static bool receiving;
static int rx;
static jmp_buf done;
static unsigned xTaskGetTickCount(void){return tick;}
static void vTaskDelay(unsigned ms){tick+=ms;}
static void vTaskDelete(void *unused){(void)unused;longjmp(done,1);}
static int xQueuePeek(int,void *,unsigned);
static void xQueueOverwrite(int,const void *);
static bool start_rx(void);
static bool stop_rx(void);
bool speaker_play(sound_cue cue, bool (*cancelled)(void));
static int i2s_channel_read(int,void *,size_t,size_t *,unsigned);
#define KITBOX_FAKE_RX
#include "../main/mic_esp.c"
static request latest;
static report last;
static int xQueuePeek(int q,void *out,unsigned timeout){
 assert(q==commands);if(timeout && replies>=2)longjmp(done,1);
 memcpy(out,&latest,sizeof latest);return 1;
}
static void xQueueOverwrite(int q,const void *ptr){
 assert(q==results);last=*(const report*)ptr;replies++;
 if(last.state==LOCAL)latest=(request){2,false,tick};
}
static bool start_rx(void){receiving=true;if(error==5)latest=(request){2,false,tick};return error!=1;}
static bool stop_rx(void){stops++;receiving=false;memset(pcm,0,sizeof pcm);meter_reset(&dsp);return error!=4;}
bool speaker_play(sound_cue cue, bool (*cancelled)(void)){assert(!receiving && cue==SOUND_REPLY && !cancelled());sounds++;return error!=8;}
static int i2s_channel_read(int ch,void *buf,size_t n,size_t *count,unsigned timeout){
 (void)ch;assert(timeout<=80);reads++;memset(buf,42,n);*count=error==2?n-2:n;
 if(error==6)latest=(request){2,false,tick};
 if(error==7)tick+=501;
 return error==3?-1:0;
}
int main(void){
 commands=1;results=2;
 for(error=0;error<=7;error++){
  tick=reads=stops=replies=blocks=0;latest=(request){1,true,0};
  if(!setjmp(done))worker(NULL);
  assert(!receiving && stops && pcm[0]==0 && !dsp.level);
  assert(last.state==((error==0||error==5||error==6)?OFF:FAULT));
  assert(blocks==(error==0||error==4));assert(reads==(error==1||error==5?0:1));
 }
 for(error=0;error<=8;error+=8){
  tick=reads=stops=replies=blocks=sounds=0;latest=(request){1,false,0};
  atomic_store(&sound_pending,SOUND_REPLY);
  if(!setjmp(done))worker(NULL);
  assert(sounds==1 && !receiving && !atomic_load(&sound_pending));
  assert(last.state==(error==8?FAULT:OFF));
 }
 error=0;tick=reads=stops=replies=blocks=sounds=0;
 latest=(request){1,true,0};atomic_store(&sound_pending,SOUND_REPLY);
 if(!setjmp(done))worker(NULL);
 assert(!sounds && !atomic_load(&sound_pending));
}
