import unittest
import sdk

class Safety(unittest.TestCase):
    def test_only_private_workdir(self):
        args=sdk.container('/cache/job/work')
        self.assertEqual(args.count('-v'),1)
        self.assertIn('/cache/job/work:/work:rw',args)
        self.assertTrue({'--rm','--pull=never','--cap-drop=all','--network=none','--security-opt=no-new-privileges'} <= set(args))
        self.assertFalse(any(a.startswith(('--device','--privileged','--publish','--env-file')) for a in args))
    def test_panel_stage_excludes_host_and_backups(self):
        import tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as d:
            work=sdk.stage_panel(Path(d))/'work'
            self.assertEqual({str(p.relative_to(work)) for p in work.rglob('*') if p.is_file()},
                {'CMakeLists.txt','sdkconfig.defaults','main/CMakeLists.txt','main/idf_component.yml','main/main.c','main/panel.c','main/panel.h','main/meter.c','main/meter.h','main/mic_gate.h','main/mic_esp.h','main/mic_esp.c','main/speaker_esp.h','main/speaker_esp.c','main/wifi_esp.c','main/wifi_esp.h','main/wifi_pair.h','main/wifi_sm.h','main/kb_link.h','main/speaker-demo.wav','main/button-click.wav','main/attention.wav','main/error.wav','partitions.csv'})
    def test_source_integrity(self):
        self.assertEqual(sdk.blob(b''),'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
        self.assertNotEqual(sdk.blob(b'changed'),sdk.blob(b''))
    def test_offline(self):
        args=sdk.container('/cache/test/work',build=True,offline=True)
        self.assertIn('--network=none',args)
        self.assertEqual(args.count('-v'),1)
    def test_compile_only(self):
        args=sdk.container('/cache/job/work',build=True)
        self.assertIn('idf.py build',args[-1]); self.assertNotIn('flash',args[-1])
        self.assertIn('--pull=never',args)
        self.assertIn('@sha256:',sdk.IMAGE)
if __name__=='__main__': unittest.main()
