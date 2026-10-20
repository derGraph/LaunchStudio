import json
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from http.server import ThreadingHTTPServer
from server import Handler
from pathlib import Path
from unittest.mock import patch


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f'http://127.0.0.1:{cls.server.server_port}'

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_app_and_modules(self):
        for path in ['/', '/app.js', '/data.js', '/plugins.js', '/style.css', '/media.js', '/chart.js', '/rendering.js']:
            with urlopen(self.url + path) as r:
                self.assertEqual(r.status, 200)
                self.assertGreater(len(r.read()), 50)

    def test_offline_export_endpoints(self):
        with patch('server.EXPORTS') as exports:
            exports.start.return_value = {'id': 'job', 'frames': 12}
            exports.frame.return_value = {'frames': 1}
            exports.finish.return_value = {'url': '/export-media/result.mp4'}
            exports.cancel.return_value = {'cancelled': True}
            exports.upload.return_value = {'name': 'imported.mp4'}
            for route, body in [('start', {'name': 'source.mp4', 'muted': True}), ('finish', {'id': 'job'}), ('cancel', {'id': 'job'})]:
                with urlopen(Request(self.url + '/api/render/' + route, data=json.dumps(body).encode())) as response:
                    self.assertEqual(response.status, 200)
            exports.start.assert_called_once_with('source.mp4', True, None)
            with urlopen(Request(self.url + '/api/render/frame', data=b'png-data', headers={'X-Export-ID': 'job', 'X-Frame-Index': '0'})) as response:
                self.assertEqual(json.load(response), {'frames': 1})
            exports.frame.assert_called_once_with('job', 0, b'png-data')
            with urlopen(Request(self.url + '/api/render/upload', data=b'video', headers={'X-Video-Name': 'source.mp4'})) as response:
                self.assertEqual(json.load(response), {'name': 'imported.mp4'})

    def test_export_settings_are_forwarded_and_source_info_is_available(self):
        settings = {'codec': 'h264', 'bitrate': 8000000, 'encoder': 'cpu', 'frameRate': '25'}
        with patch('server.EXPORTS') as exports:
            exports.start.return_value = {'id': 'job'}
            exports.info.return_value = {'duration': 60, 'bitrate': 8000000, 'audioBitrate': 192000}
            exports.discard.return_value = {'discarded': True}
            for route, body in [('info', {'name': 'source.mp4'}), ('start', {'name': 'source.mp4', 'settings': settings}), ('discard', {'name': 'import.mp4'})]:
                with urlopen(Request(self.url + '/api/render/' + route, data=json.dumps(body).encode())) as response:
                    self.assertEqual(response.status, 200)
            exports.start.assert_called_once_with('source.mp4', False, settings)
            exports.info.assert_called_once_with('source.mp4')
            exports.discard.assert_called_once_with('import.mp4')

    def test_media_inventory(self):
        with urlopen(self.url + '/api/media') as r:
            media = json.load(r)
            self.assertIsInstance(media, list)
            self.assertTrue(all(set(m) == {'name', 'url'} for m in media))

    @unittest.skipUnless(Path('DEMO4_fast.mp4').is_file(), 'Local video fixture unavailable')
    def test_video_seeking(self):
        for value, start in [('bytes=10-29', 10), ('bytes=-20', None)]:
            with urlopen(Request(self.url + '/media/DEMO4_fast.mp4', headers={'Range': value})) as r:
                self.assertEqual(r.status, 206)
                self.assertEqual(len(r.read()), 20)
                self.assertIn('bytes ', r.headers['Content-Range'])
        with self.assertRaises(HTTPError) as error:
            urlopen(Request(self.url + '/media/DEMO4_fast.mp4', headers={'Range': 'bytes=99999999999-'}))
        self.assertEqual(error.exception.code, 416)

    def test_directory_traversal(self):
        for path in ['/media/../server.py', '/media/%2e%2e/server.py', '/%2e%2e/server.py', '/media/.git/HEAD']:
            with self.assertRaises(HTTPError) as error:
                urlopen(self.url + path)
            self.assertEqual(error.exception.code, 404)

    def test_head_requests_do_not_expose_workspace_files(self):
        with urlopen(Request(self.url + '/app.js', method='HEAD')) as r:
            self.assertEqual(r.read(), b'')
            self.assertGreater(int(r.headers['Content-Length']), 100)
        with self.assertRaises(HTTPError) as error:
            urlopen(Request(self.url + '/media/.git/HEAD', method='HEAD'))
        self.assertEqual(error.exception.code, 404)

    def test_export_source_endpoint(self):
        result = {'name': 'clip.mp4', 'url': '/media/clip.mp4', 'width': 3840, 'height': 2160, 'fps': 60}
        with patch('server.prepare_export', return_value=result) as prepare:
            request = Request(self.url + '/api/export-source', data=b'{"name":"clip.mp4"}', headers={'Content-Type':'application/json'})
            with urlopen(request) as response:
                self.assertEqual(json.load(response), result)
            self.assertEqual(prepare.call_args.args[1], 'clip.mp4')
        for path in ['/export-media/../server.py', '/export-media/not-a-cache-key.mp4']:
            with self.assertRaises(HTTPError) as error:
                urlopen(self.url + path)
            self.assertEqual(error.exception.code, 404)

    def test_export_rejects_invalid_requests(self):
        for body in [b'{}', b'[]', b'{"name":"../private.mp4"}', b'not json']:
            with self.assertRaises(HTTPError) as error:
                urlopen(Request(self.url + '/api/export-source', data=body))
            self.assertEqual(error.exception.code, 400)


if __name__ == '__main__':
    unittest.main()
