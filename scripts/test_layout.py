import hashlib,struct,unittest
from layout import parse_table, rehearse, image_end, SLOT, SLOT_BYTES

class Layout(unittest.TestCase):
    def test_table(self):
        row=struct.pack('<HBBII16sI',0x50aa,0,0,SLOT,SLOT_BYTES,b'factory',0)
        t=row+b'\xeb\xeb'+b'\xff'*14+hashlib.md5(row).digest()
        self.assertEqual(parse_table(t)[0][3:5],(SLOT,SLOT_BYTES))
        for bad in (t[:-1],t[:-1]+bytes([t[-1]^1]),row):
            with self.assertRaises(ValueError):parse_table(bad)
    def test_range(self):
        a=b'x'*(16*1024*1024)
        for off,size in [(65536,1),(SLOT,SLOT_BYTES+1),(SLOT,0),(0x600000,4096)]:
            with self.assertRaises(ValueError):rehearse(a,off,b'b'*size)
        self.assertEqual(rehearse(a,SLOT,b'b'*4097),8192)
    def test_invalid_image(self):
        for data in [b'',b'\xe9'*256,b'\0'*65536]:
            with self.assertRaises(ValueError):image_end(data)
if __name__=='__main__':unittest.main()
