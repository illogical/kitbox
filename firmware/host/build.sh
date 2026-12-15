#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${LVGL_DIR:?point at a clean LVGL 9.5.0 checkout}" "${OUT:?use a private scratch directory}"
test "$(git -C "$LVGL_DIR" rev-parse HEAD)" = 85aa60d18b3d5e5588d7b247abf90198f07c8a63
mkdir -p "$OUT/obj"
flags=(-std=gnu11 -O1 -DLV_CONF_SKIP -DLV_COLOR_DEPTH=16 -DLV_USE_STDLIB_MALLOC=1 -DLV_FONT_MONTSERRAT_18=1 -DLV_FONT_MONTSERRAT_24=1 -DLV_FONT_MONTSERRAT_36=1 -I"$LVGL_DIR")
if [[ ! -e $OUT/lvgl.a ]]; then
 python3 - "$LVGL_DIR" "$OUT" "${flags[@]}" <<'PY'
import concurrent.futures,sys,subprocess,pathlib
src,out=map(pathlib.Path,sys.argv[1:3]);flags=sys.argv[3:]
def build(file):
    obj=out/'obj'/('__'.join(file.relative_to(src).parts)+'.o')
    subprocess.run(['cc',*flags,'-c',file,'-o',obj],check=True)
    return obj
with concurrent.futures.ThreadPoolExecutor(6) as pool:
    files=list(pool.map(build,(src/'src').rglob('*.c')))
subprocess.run(['ar','rcs',out/'lvgl.a',*files],check=True)
PY
fi
cc "${flags[@]}" -Wall -Wextra -Werror -Imain main/panel.c main/meter.c host/display.c "$OUT/lvgl.a" -lm -o "$OUT/panel"
cc "${flags[@]}" -DKITBOX_FAKE_PANEL -Wall -Wextra -Werror -Imain main/panel.c main/meter.c host/speaker_panel_test.c "$OUT/lvgl.a" -lm -o "$OUT/speaker-panel-test"
"$OUT/speaker-panel-test"
