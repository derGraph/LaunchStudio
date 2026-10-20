import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch
from hardware_encode import select_encoder


class HardwareEncoderTest(unittest.TestCase):
    def setUp(self):
        select_encoder.cache_clear()

    def tearDown(self):
        select_encoder.cache_clear()

    def test_vaapi_requires_successful_full_size_encode_and_reuses_probe(self):
        with patch('hardware_encode.Path.glob', return_value=[Path('/dev/dri/renderD128')]), patch('hardware_encode.subprocess.run') as run:
            result = select_encoder('hevc', 1520, 2704, '30000/1001', 38000000)
            self.assertTrue(result['hardware'])
            self.assertEqual(result['name'], 'hevc_vaapi')
            command = run.call_args.args[0]
            self.assertIn('color=black:s=1520x2704:r=30000/1001', command)
            self.assertIn('format=yuv420p,format=nv12,hwupload', command)
            self.assertIn('38000000', command)
            select_encoder('hevc', 1520, 2704, '30000/1001', 38000000)
            self.assertEqual(run.call_count, 1)

    def test_failed_vaapi_tries_nvenc(self):
        with patch('hardware_encode.Path.glob', return_value=[Path('/dev/dri/renderD128')]), patch('hardware_encode.subprocess.run', side_effect=[subprocess.CalledProcessError(1, 'ffmpeg'), None]):
            result = select_encoder('hevc', 1520, 2704, '30000/1001', 38000000)
            self.assertEqual(result['name'], 'hevc_nvenc')
            self.assertTrue(result['hardware'])
            self.assertEqual(result['inputs'], [])
            self.assertEqual(result['filter'], '')

    def test_unavailable_hardware_falls_back_to_matching_cpu_codec(self):
        with patch('hardware_encode.Path.glob', return_value=[]), patch('hardware_encode.subprocess.run', side_effect=subprocess.CalledProcessError(1, 'ffmpeg')):
            for family, expected in [('hevc', 'libx265'), ('h264', 'libx264')]:
                result = select_encoder(family, 1520, 2704, '30000/1001', 38000000)
                self.assertEqual(result['name'], expected)
                self.assertFalse(result['hardware'])

    def test_probe_timeout_does_not_block_cpu_fallback(self):
        with patch('hardware_encode.Path.glob', return_value=[]), patch('hardware_encode.subprocess.run', side_effect=subprocess.TimeoutExpired('ffmpeg', 20)):
            self.assertFalse(select_encoder('hevc', 1520, 2704, '30000/1001', 38000000)['hardware'])
