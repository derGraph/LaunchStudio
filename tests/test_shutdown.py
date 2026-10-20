import signal
import subprocess
import sys
import unittest
from pathlib import Path
from urllib.request import urlopen


class ShutdownTest(unittest.TestCase):
    def test_ctrl_c_exits_cleanly_and_releases_the_port(self):
        root = Path(__file__).resolve().parent.parent
        process = subprocess.Popen(
            [sys.executable, '-u', 'server.py', '--port', '0'],
            cwd=root, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            line = process.stdout.readline().strip()
            self.assertIn('http://localhost:', line)
            url = line.split('→ ', 1)[1]
            with urlopen(url + '/api/media', timeout=5) as response:
                self.assertEqual(response.status, 200)
            process.send_signal(signal.SIGINT)
            output, errors = process.communicate(timeout=10)
            self.assertEqual(process.returncode, 0, errors)
            self.assertIn('Telemetry Studio stopped.', output)
            self.assertNotIn('Traceback', errors)
            self.assertNotIn('KeyboardInterrupt', errors)
            # A new instance must be able to bind the same port immediately.
            with subprocess.Popen(
                [sys.executable, '-u', 'server.py', '--port', url.rsplit(':', 1)[1]],
                cwd=root, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True
            ) as restarted:
                try:
                    self.assertIn(url, restarted.stdout.readline())
                    restarted.send_signal(signal.SIGINT)
                    restarted.communicate(timeout=10)
                    self.assertEqual(restarted.returncode, 0)
                finally:
                    if restarted.poll() is None:
                        restarted.kill()
        finally:
            if process.poll() is None:
                process.kill()
            process.communicate()
