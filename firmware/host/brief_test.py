"""Drive one public test card and the Seen event through a PTY, not a physical board."""
import os, pathlib, pty, select, subprocess, time, tty

root=pathlib.Path(__file__).resolve().parents[2]
exe=pathlib.Path(os.environ['OUT'])/'panel'
master,slave=pty.openpty()
tty.setraw(slave)
device=os.ttyname(slave)
if not device.startswith('/dev/pts/'):
    raise RuntimeError('test requires a Unix pseudo-terminal')
script='''
import {startPanel} from './firmware/host/serial.mjs';
const brief={lines:['Both firmware builds passed.','Your board is still untouched.'],expires:Date.now()+7000};
const status=startPanel(process.argv[1],()=>({state:'finished',seconds:2}),()=>brief);
setInterval(()=>{if(status().status==='seen'){ console.log('seen'); process.exit(0) }},30);
setTimeout(()=>process.exit(1),8500);
'''
proc=subprocess.Popen(['node','--input-type=module','-e',script,device],cwd=root,stdout=subprocess.PIPE)
try:
    with subprocess.Popen([exe],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE) as display:
        assert display.stdout is not None
        hello=display.stdout.readline()
        assert hello==b'KB1 READY\n'
        assert display.stdout.readline()==b'KB3 READY\n'
        assert display.stdout.readline()==b'KB4 READY\n'
        data=b''
        for _ in range(5):
            os.write(master,hello)
            if select.select([master],[],[],.4)[0]:
                data+=os.read(master,256)
            if b'\n' in data:break
        frame=data.splitlines()[0]
        assert frame.startswith(b'KB2 ') and frame.endswith(b' Both firmware builds passed.|Your board is still untouched.')
        result,pixels=display.communicate(frame+b'\nframe\ntap\ntap\n',timeout=4)
        assert len(pixels)==480*480*2 and result==b'KB1 SEEN '+frame.split()[1]+b'\n'
        os.write(master,result)
        assert proc.communicate(timeout=3)[0]==b'seen\n' and proc.returncode==0
        print('KB2 brief over virtual serial -> LVGL -> two taps -> one matching Seen receipt')
finally:
    if proc.poll() is None:proc.terminate()
    proc.wait(timeout=3);os.close(master);os.close(slave)
