"""Connect a headless native LVGL panel to a private preview via a pseudo-terminal only."""
import json, os, pathlib, pty, select, subprocess, time, tty, urllib.request
root=pathlib.Path(__file__).resolve().parents[2]
assert os.environ.get('HERMES_SESSION_ID') and os.environ.get('HERMES_HOME')
master,slave=pty.openpty()
tty.setraw(slave)
env=dict(os.environ,KITBOX_LINK_TEST='1',KITBOX_SESSION=os.environ['HERMES_SESSION_ID'],KITBOX_SERIAL=os.ttyname(slave))
assert env['KITBOX_SERIAL'].startswith('/dev/pts/')
server=subprocess.Popen(['node','server.mjs'],cwd=root,env=env,stdout=subprocess.PIPE)
url='http://127.0.0.1:18405/'
def status():
    with urllib.request.urlopen(url+'presence',timeout=2) as page:return json.load(page)['panel']
try:
    assert server.stdout.readline().decode().strip()==url
    time.sleep(.25)
    assert status()['status']=='offline'
    exe=pathlib.Path(os.environ['OUT'])/'panel'
    def panel(data):return subprocess.run([exe],input=data,capture_output=True,check=True,timeout=4).stdout
    hello=panel(b'');assert hello==b'KB1 READY\nKB3 READY\n'
    os.write(master,hello)
    assert select.select([master],[],[],3)[0], 'no frame'
    frame=os.read(master,128).splitlines()[0]+b'\n'
    assert frame.startswith(b'KB1 ') and frame.split()[2] in (b'R',b'W'), 'need live or recently finished chat'
    assert status()['status']=='linked'
    response=panel(frame+b'tap\n');assert b'KB1 SEEN ' in response
    os.write(master,response);time.sleep(.1)
    assert status()=={'transport':'virtual','status':'seen'}
    print('Real chat -> Node -> PTY -> LVGL pointer -> PTY -> /presence: virtual seen',flush=True)
    until=time.monotonic()+int(os.getenv('SHOW_SECONDS','0'))
    while time.monotonic()<until:
        os.write(master,hello);time.sleep(1)
    time.sleep(4.3);assert status()['status']=='offline';print('Heartbeat expiry: offline')
finally:
    server.terminate();server.wait(timeout=4);os.close(master);os.close(slave)
