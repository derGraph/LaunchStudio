import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from media_export import prepare_export, probe_video


class ExportSourceTest(unittest.TestCase):
    def test_original_codec_is_used_without_resizing(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'clip.mp4').touch()
            (root / 'clip.browser.mp4').touch()
            with patch('media_export.probe_video', return_value={'width': 3840, 'height': 2160, 'fps': 60, 'codec': 'h264'}) as probe:
                result = prepare_export(root, 'clip.browser.mp4')
            self.assertEqual(probe.call_args.args[0], root / 'clip.mp4')
            self.assertEqual(result['url'], '/media/clip.mp4')
            self.assertEqual((result['width'], result['height']), (3840, 2160))

    def test_missing_original_and_path_traversal_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in ['../clip.mp4', '/clip.mp4', 'clip.browser.mp4', 'script.py']:
                with self.assertRaises(ValueError):
                    prepare_export(folder, name)

    def test_compatibility_copy_uses_original_without_scale_or_fps_filter_and_is_cached(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'clip.mp4').write_bytes(b'original')
            def encode(command, **kwargs):
                self.assertEqual(command[command.index('-i') + 1], str(root / 'clip.mp4'))
                self.assertNotIn('-vf', command)
                self.assertNotIn('-s', command)
                self.assertNotIn('-r', command)
                Path(command[-1]).write_bytes(b'encoded')
            info = {'width': 1520, 'height': 2704, 'fps': 59.94, 'codec': 'hevc'}
            with patch('media_export.probe_video', return_value=info), patch('media_export.subprocess.run', side_effect=encode) as run:
                first = prepare_export(root, 'clip.mp4')
                self.assertEqual(first, prepare_export(root, 'clip.mp4'))
                self.assertEqual(run.call_count, 1)
                (root / 'clip.mp4').write_bytes(b'changed original')
                self.assertNotEqual(first['url'], prepare_export(root, 'clip.mp4')['url'])
            self.assertEqual((first['width'], first['height']), (1520, 2704))

    def test_probe_honors_rotation(self):
        payload={'streams':[{'codec_name':'h264','width':1920,'height':1080,'avg_frame_rate':'60000/1001','side_data_list':[{'rotation':90}]}]}
        with patch('media_export.subprocess.run',return_value=subprocess.CompletedProcess([],0,json.dumps(payload))):
            info=probe_video('rotated.mp4')
        self.assertEqual((info['width'],info['height']),(1080,1920))
        self.assertAlmostEqual(info['fps'],60000/1001)


if __name__ == '__main__':
    unittest.main()
