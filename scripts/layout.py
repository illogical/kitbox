"""Offline only: verify two saved captures and simulate a bounded change in RAM.
No serial dependencies, image export, or device operations. This does not prove bootability.
"""
import argparse
from pathlib import Path
import struct
from hashlib import sha256, md5
import json

CAPACITY=16*1024*1024
SLOT=0x100000
SLOT_BYTES=0x500000
TABLE_HASH='b83a54378181ce4410a9dd5a6754d7903e8c27c0d8372704b83f1de0cb196a80'

def require(condition,message):
    if not condition:
        raise ValueError(message)

def parse_table(data):
    rows=[]
    for i in range(0,len(data),32):
        block=data[i:i+32]
        require(len(block)==32,'truncated table')
        if block[:2]==b'\xeb\xeb':
            require(rows and md5(data[:i]).digest()==block[16:32],'bad table checksum')
            return rows
        magic,t,s,off,n,label,flags=struct.unpack('<HBBII16sI',block)
        require(magic==0x50aa and 0<n and off+n<=CAPACITY and off%4096==0,'bad partition')
        require(not rows or rows[-1][3]+rows[-1][4]<=off,'overlap or out-of-order')
        rows.append((label.rstrip(b'\0').decode('ascii'),t,s,off,n,flags))
    raise ValueError('no checksum')

def image_end(data):
    require(len(data)>=24 and data[0]==0xe9 and 1<=data[1]<=16 and data[12:14]==b'\x09\0' and data[23]==1,'not a hashed ESP32-S3 image')
    pos=24
    for _ in range(data[1]):
        require(pos+8<=len(data),'short segment header')
        pos+=8+int.from_bytes(data[pos+4:pos+8],'little')
    end=(pos+16)&~15
    require(end+32<=len(data) and sha256(data[:end]).digest()==data[end:end+32],'bad image hash')
    return end+32

def rehearse(original,offset,payload):
    size=(len(payload)+4095)&~4095
    require(len(original)==CAPACITY and offset==SLOT and 0<size<=SLOT_BYTES,'outside factory slot')
    candidate=bytearray(original)
    stop=offset+size
    candidate[offset:stop]=payload.ljust(size,b'\xff')
    require(candidate[:offset]==original[:offset] and candidate[stop:]==original[stop:],'outside changed')
    require(candidate[offset:offset+len(payload)]==payload,'copy mismatch')
    candidate[offset:stop]=original[offset:stop]
    require(candidate==original,'RAM reversal failed')
    return size

def read(path,max_size):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size<=max_size,'expected regular file')
    return path.read_bytes()

def check(captures,build):
    original=read(captures/'factory-a.bin',CAPACITY)
    require(len(original)==CAPACITY and original==read(captures/'factory-b.bin',CAPACITY),'different captures')
    table=original[0x8000:0x8c00]
    require(sha256(table).hexdigest()==TABLE_HASH,'unrecognized factory table')
    for name,t,_,off,n,_ in parse_table(table):
        if t==0:
            length=image_end(original[off:off+n]);print(name,'valid image bytes:',length)
    print('Original bootloader valid bytes:',image_end(original[:0x8000]))
    erased=original[0xf000:0x11000]==b'\xff'*8192
    require(erased,'unexpected boot selection; stop for review')
    print('Full 8192-byte saved OTA data region erased. Live selection NOT verified.')
    require(table==read(build/'partition_table/partition-table.bin',3072),'partition table differs')
    print('Partition table matches all 3072 bytes.')
    args=json.loads(read(build/'flasher_args.json',65536))
    off=int(args['app']['offset'],16)
    require(args['app']['file']=='kitbox_panel.bin' and args['flash_files'].get(hex(off))=='kitbox_panel.bin','unexpected app mapping')
    app=read(build/'kitbox_panel.bin',SLOT_BYTES)
    require(image_end(app)==len(app) and app[80:112].rstrip(b'\0')==b'kitbox_panel','unexpected app')
    length=rehearse(original,off,app)
    print(f'RAM rehearsal only: [{off:#x}, {off+length:#x}), {length//4096} sectors. Outside unchanged; full reversal verified.')
    print('This would replace the factory application. NO permission to write. Full generated deployment also unsafe.')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('captures',type=Path);parser.add_argument('build',type=Path)
    args=parser.parse_args();check(args.captures,args.build)
