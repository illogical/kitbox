"""Package the actual LVGL wasm framebuffer into one portable offline page."""
from pathlib import Path
import os,base64,html,hashlib
here=Path(__file__).resolve().parent
lv=Path(os.environ['LVGL_DIR'])
wasm=(Path(os.environ['OUT'])/'panel.wasm').read_bytes()
licenses=lv/'scripts/built_in_font/font_license'
notices=['LVGL 9.5.0 / Montserrat / Font Awesome']
for file in (lv/'LICENCE.txt',licenses/'Montserrat/OFL.txt',licenses/'FontAwesome5/LICENSE.txt'):
    notices.append(file.read_text())
page=(here/'panel.template.html').read_text()
page=page.replace('__PANEL_WASM__',base64.b64encode(wasm).decode()).replace('__NOTICES__',html.escape('\n\n'.join(notices)))
target=here.parents[1]/'build/kitbox-panel.html'
target.parent.mkdir(exist_ok=True)
target.write_text(page)
print(target, target.stat().st_size, hashlib.sha256(wasm).hexdigest())
