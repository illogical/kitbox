"""Build the same LVGL panel for an isolated in-browser framebuffer."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import os, subprocess as sp, hashlib

here=Path(__file__).resolve().parent
lv=Path(os.environ['LVGL_DIR']).resolve()
out=Path(os.environ['OUT']).resolve()
zig=Path(os.environ['ZIG']).resolve()
os.environ['ZIG_GLOBAL_CACHE_DIR']=str(out/'zig-cache')
rev='85aa60d18b3d5e5588d7b247abf90198f07c8a63'
if sp.check_output(['git','-C',lv,'rev-parse','HEAD'],text=True).strip()!=rev or sp.check_output(['git','-C',lv,'status','--porcelain']):
    raise SystemExit('A clean LVGL 9.5.0 checkout is required')
if sp.check_output([zig,'version'],text=True).strip()!='0.14.1':
    raise SystemExit('Expected Zig 0.14.1')
inc=zig.parent/'lib/libc/include'
flags=['--target=wasm32-wasip1','-nostdinc','-isystem',str(zig.parent/'lib/include'),
       '-std=gnu11','-Oz','-ffunction-sections','-fdata-sections','-DNDEBUG',
       '-isystem',str(inc/'wasm-wasi-musl'),'-isystem',str(inc/'generic-musl'),
       '-DLV_CONF_SKIP','-DLV_COLOR_DEPTH=16','-DLV_USE_STDLIB_MALLOC=1',
       '-DLV_FONT_MONTSERRAT_18=1','-DLV_FONT_MONTSERRAT_24=1','-DLV_FONT_MONTSERRAT_36=1',
       '-I'+str(lv),'-I'+str(here.parent/'main')]
key=hashlib.sha256((rev+repr(flags)+sp.check_output(['clang','--version'],text=True)).encode()).hexdigest()[:16]
obj=out/('wasm-'+key);obj.mkdir(parents=True,exist_ok=True)
lib=obj/'lvgl.a'
def compile_one(src, extra=()):
    dst=obj/('__'.join(src.relative_to(lv).parts)+'.o' if src.is_relative_to(lv) else src.name+'.o')
    sp.run(['clang',*flags,*extra,'-c',src,'-o',dst],check=True)
    return dst
if not lib.exists():
    with ThreadPoolExecutor(6) as pool:
        objects=list(pool.map(compile_one,sorted((lv/'src').rglob('*.c'))))
    sp.run(['llvm-ar','rcs',obj/'tmp.a',*objects],check=True)
    (obj/'tmp.a').replace(lib)
target=out/'panel.wasm'
sp.run([zig,'cc','-target','wasm32-wasi','-Oz','-mexec-model=reactor','-Wl,--strip-all',
        compile_one(here/'web.c'),compile_one(here.parent/'main/panel.c', ('-DKITBOX_FAKE_PANEL',)),
        compile_one(here.parent/'main/meter.c'),lib,'-o',target],check=True)
print(target,target.stat().st_size,hashlib.sha256(target.read_bytes()).hexdigest())
