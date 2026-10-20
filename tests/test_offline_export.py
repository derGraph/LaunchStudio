import io
import json
import shutil
import struct
import subprocess
import tempfile
import time
import unittest
import zlib
from pathlib import Path
from offline_export import OfflineExports


def png(width, height, red, alpha=255):
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    rows = b''.join(b'\0' + bytes([red, 0, 0, alpha]) * width for _ in range(height))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>2I5B', width, height, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'FFmpeg required')
class OfflineExportTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.exports = OfflineExports(self.root)
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=blue:s=128x96:r=30000/1001',
                        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '0.4',
                        '-c:v', 'libx265', '-x265-params', 'pools=1:log-level=error',
                        '-colorspace', 'bt709', '-color_trc', 'bt709', '-color_primaries', 'bt709',
                        '-c:a', 'aac', str(self.root / 'source.mp4')], check=True, capture_output=True, timeout=30)

    def tearDown(self):
        for token in list(self.exports.jobs):
            self.exports.cancel(token)
        self.temp.cleanup()

    def test_offline_export_keeps_every_frame_even_when_rendering_is_slow(self):
        job = self.exports.start('source.mp4')
        self.assertEqual(job['rate'], '30000/1001')
        self.assertEqual(job['codec'], 'HEVC')
        for index in range(job['frames']):
            time.sleep(.04)  # Slower than playback: must not lose a frame.
            self.exports.frame(job['id'], index, png(128, 96, index * 15))
        result = self.exports.finish(job['id'])
        output = self.root / '.export-cache' / Path(result['url']).name
        metadata = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-show_frames', '-of', 'json', str(output)]))
        video = next(s for s in metadata['streams'] if s['codec_type'] == 'video')
        self.assertEqual((video['width'], video['height'], video['codec_name']), (128, 96, 'hevc'))
        self.assertEqual(video['r_frame_rate'], '30000/1001')
        self.assertEqual(video['color_space'], 'bt709')
        self.assertEqual(video['pix_fmt'], 'yuv420p')
        self.assertEqual(int(video['nb_frames']), job['frames'])
        self.assertTrue(any(s['codec_name'] == 'aac' for s in metadata['streams']))
        frames = [f for f in metadata['frames'] if f['media_type'] == 'video']
        for index, frame in enumerate(frames):
            self.assertAlmostEqual(float(frame['best_effort_timestamp_time']), index * 1001 / 30000, places=5)
        pixels = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(output), '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'])
        self.assertEqual(len(pixels), job['frames'] * 3)
        for index in range(job['frames']):
            self.assertLess(abs(pixels[index * 3] - index * 15), 8)

    def test_transparent_and_translucent_overlays_preserve_source_pixels(self):
        job = self.exports.start('source.mp4')
        for index in range(job['frames']):
            self.exports.frame(job['id'], index, png(128, 96, 200, [0, 128, 255][index % 3]))
        result = self.exports.finish(job['id'])
        output = self.root / '.export-cache' / Path(result['url']).name
        pixels = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(output), '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'])
        for index in range(job['frames']):
            expected = [(0, 0, 255), (100, 0, 127), (200, 0, 0)][index % 3]
            for channel in range(3):
                self.assertLess(abs(pixels[index * 3 + channel] - expected[channel]), 10)

    def test_custom_settings_encode_selected_codec_rate_and_audio(self):
        settings = {'codec': 'h264', 'encoder': 'cpu', 'frameRate': '25', 'bitrate': 800000}
        job = self.exports.start('source.mp4', muted=True, settings=settings)
        self.assertEqual((job['codec'], job['rate'], job['bitrate'], job['hardware']), ('H.264', '25', 800000, False))
        for index in range(job['frames']):
            self.exports.frame(job['id'], index, png(128, 96, 100))
        result = self.exports.finish(job['id'])
        output = self.root / '.export-cache' / Path(result['url']).name
        streams = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-of', 'json', str(output)]))['streams']
        self.assertEqual(len(streams), 1)
        self.assertEqual(streams[0]['codec_name'], 'h264')
        self.assertEqual(streams[0]['r_frame_rate'], '25/1')
        self.assertEqual(int(streams[0]['nb_frames']), job['frames'])
        self.assertEqual((streams[0]['width'], streams[0]['height']), (128, 96))

    def test_source_info_and_cancelled_dialog_import_cleanup(self):
        info = self.exports.info('source.mp4')
        self.assertEqual(info['codec'], 'hevc')
        self.assertEqual(info['rate'], '30000/1001')
        self.assertGreater(info['duration'], 0)
        self.assertTrue(info['hasAudio'])
        self.assertGreater(info['audioBitrate'], 0)
        source = (self.root / 'source.mp4').read_bytes()
        imported = self.exports.upload('source.mp4', io.BytesIO(source), len(source))
        path = self.exports.imports[imported['name']]
        self.exports.discard(imported['name'])
        self.assertFalse(path.exists())
        self.assertTrue((self.root / 'source.mp4').exists())

    def test_invalid_export_settings_are_rejected_before_encoding(self):
        for settings in [[], {'codec': 'bogus'}, {'encoder': 'bogus'}, {'frameRate': '0'}, {'bitrate': -1}, {'bitrate': True}, {'bitrate': 201000000}]:
            with self.subTest(settings=settings), self.assertRaises(ValueError):
                self.exports.start('source.mp4', settings=settings)
        self.assertFalse(self.exports.jobs)

    def test_import_cancel_and_out_of_order_frames(self):
        source = (self.root / 'source.mp4').read_bytes()
        imported = self.exports.upload('source.mp4', io.BytesIO(source), len(source))
        job = self.exports.start(imported['name'])
        with self.assertRaises(ValueError):
            self.exports.frame(job['id'], 1, png(128, 96, 10))
        self.exports.cancel(job['id'])
        self.assertFalse(self.exports.jobs)
        self.assertFalse(self.exports.imports)
        self.assertFalse((self.root / '.export-cache' / (job['id'] + '.mp4')).exists())

    def test_missing_frames_and_unsafe_paths_are_rejected(self):
        with self.assertRaises(ValueError):
            self.exports.start('../source.mp4')
        job = self.exports.start('source.mp4')
        with self.assertRaises(ValueError):
            self.exports.finish(job['id'])
        self.assertFalse(self.exports.jobs)
