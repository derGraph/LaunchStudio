"""Offline composition: every supplied overlay frame is encoded, never screen-recorded."""
import hashlib
import json
import math
import os
import subprocess
import threading
import uuid
from fractions import Fraction
from pathlib import Path
from hardware_encode import select_encoder


class OfflineExports:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.jobs = {}
        self.imports = {}
        self.lock = threading.Lock()

    def upload(self, name, stream, length):
        suffix = Path(name).suffix.lower()
        if suffix not in ('.mp4', '.mov', '.webm') or not 0 < length <= 20 * 1024**3:
            raise ValueError('Invalid original video upload.')
        cache = self.root / '.export-cache'
        cache.mkdir(exist_ok=True)
        token = uuid.uuid4().hex + suffix
        path = cache / ('import-' + token)
        try:
            with path.open('wb') as output:
                remaining = length
                while remaining:
                    chunk = stream.read(min(1024 * 1024, remaining))
                    if not chunk:
                        raise ValueError('Incomplete original upload.')
                    output.write(chunk)
                    remaining -= len(chunk)
        except Exception:
            path.unlink(missing_ok=True)
            raise
        self.imports[token] = path
        return {'name': token}

    def _inspect(self, name):
        if not isinstance(name, str) or Path(name).name != name or Path(name).suffix.lower() not in ('.mp4', '.mov', '.webm'):
            raise ValueError('Choose an original workspace video.')
        imported = self.imports.get(name)
        source = imported or (self.root / name).resolve()
        if not source.is_relative_to(self.root) or not source.is_file() or name.endswith('.browser.mp4'):
            raise ValueError('The original video is missing.')
        result = subprocess.run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(source)], check=True, capture_output=True, text=True, timeout=30)
        metadata = json.loads(result.stdout)
        return source, imported, metadata

    def info(self, name):
        _, _, metadata = self._inspect(name)
        v = next(s for s in metadata['streams'] if s['codec_type'] == 'video')
        audio = [s for s in metadata['streams'] if s['codec_type'] == 'audio']
        width, height = v['width'], v['height']
        rotation = next((s.get('rotation', 0) for s in v.get('side_data_list', []) if 'rotation' in s), 0)
        if abs(rotation) % 180 == 90:
            width, height = height, width
        return dict(codec=v['codec_name'], width=width, height=height,
                    rate=v['r_frame_rate'], duration=float(v.get('duration') or metadata['format']['duration']),
                    bitrate=max(1_000_000, int(v.get('bit_rate') or metadata['format'].get('bit_rate') or 20_000_000)),
                    audioBitrate=sum(int(a.get('bit_rate') or 192000) for a in audio), hasAudio=bool(audio))

    def discard(self, name):
        if any(job['name'] == name for job in self.jobs.values()):
            raise ValueError('This source is in use by an export.')
        source = self.imports.pop(name, None)
        if source:
            source.unlink(missing_ok=True)
        return {'discarded': True}

    def start(self, name, muted=False, settings=None):
        settings = {} if settings is None else settings
        if not isinstance(settings, dict):
            raise ValueError('Invalid export settings.')
        if settings.get('codec', 'source') not in ('source', 'hevc', 'h264') or settings.get('encoder', 'auto') not in ('auto', 'cpu'):
            raise ValueError('Invalid export codec or encoder.')
        if settings.get('frameRate', 'source') not in ('source', '24', '25', '30000/1001', '30', '50', '60000/1001', '60'):
            raise ValueError('Invalid export frame rate.')
        chosen_bitrate = settings.get('bitrate')
        if chosen_bitrate is not None and (type(chosen_bitrate) is not int or not 100_000 <= chosen_bitrate <= 200_000_000):
            raise ValueError('Video bitrate must be between 0.1 and 200 Mbps.')
        source, imported, metadata = self._inspect(name)
        v = next(s for s in metadata['streams'] if s['codec_type'] == 'video')
        rate = Fraction(v['r_frame_rate'] if settings.get('frameRate', 'source') == 'source' else settings['frameRate'])
        if not 1 <= rate <= 240:
            raise ValueError('Unsupported source frame rate.')
        duration = float(v.get('duration') or metadata['format']['duration'])
        frames = math.ceil(duration * float(rate) - 1e-6)
        width, height = v['width'], v['height']
        rotation = next((s.get('rotation', 0) for s in v.get('side_data_list', []) if 'rotation' in s), 0)
        if abs(rotation) % 180 == 90:
            width, height = height, width
        available = len(os.sched_getaffinity(0)) if hasattr(os, 'sched_getaffinity') else (os.cpu_count() or 2)
        workers = max(1, min(8, available - 1))
        family = 'hevc' if v['codec_name'] == 'hevc' else 'h264'
        bitrate = max(1_000_000, int(v.get('bit_rate') or metadata['format'].get('bit_rate') or 20_000_000))
        if settings.get('codec', 'source') != 'source':
            family = settings['codec']
        if chosen_bitrate is not None:
            bitrate = chosen_bitrate
        encoder = (dict(name='libx265' if family == 'hevc' else 'libx264', label='CPU', inputs=[], filter='', options=['-preset', 'veryfast'], hardware=False)
                   if settings.get('encoder') == 'cpu' else select_encoder(family, width, height, str(rate), bitrate))
        codec = encoder['name']
        token = hashlib.sha256(uuid.uuid4().bytes).hexdigest()
        cache = self.root / '.export-cache'
        cache.mkdir(exist_ok=True)
        output = cache / f'{token}.mp4'
        log = (cache / f'{token}.log').open('wb')
        command = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', *encoder['inputs'], '-i', str(source),
                   '-f', 'image2pipe', '-framerate', str(rate), '-vcodec', 'png', '-i', 'pipe:0',
                   '-filter_complex_threads', str(min(4, workers)), '-filter_complex',
                   f'[0:v]setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=1,fps={rate},scale=iw:ih:out_range=tv,format=yuv420p[base];[base][1:v]overlay=eof_action=repeat:repeatlast=1:format=yuv420{encoder["filter"]}[out]',
                   '-map', '[out]']
        if not muted:
            command += ['-map', '0:a?']
        command += ['-c:v', codec, *encoder['options'], '-b:v', str(bitrate), '-color_range', 'tv',
                    '-r', str(rate), '-fps_mode', 'cfr', '-frames:v', str(frames), '-c:a', 'copy']
        if family == 'hevc':
            command += ['-tag:v', 'hvc1']
        if codec == 'libx265':
            command += ['-x265-params', f'pools={workers}:frame-threads={min(4, workers)}:log-level=error']
        for field, flag in [('color_space', '-colorspace'), ('color_transfer', '-color_trc'), ('color_primaries', '-color_primaries')]:
            if v.get(field) and v[field] != 'unknown':
                command += [flag, v[field]]
        command += ['-t', str(frames / float(rate)), '-movflags', '+faststart', str(output)]
        with self.lock:
            if len(self.jobs) >= 2:
                log.close()
                raise ValueError('An export is already active. Cancel it before starting another.')
            try:
                process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=log)
            except Exception:
                log.close()
                raise
            self.jobs[token] = dict(process=process, log=log, output=output, count=0, frames=frames, lock=threading.Lock(), imported=imported, name=name)
        return dict(id=token, width=width, height=height, frameRate=float(rate), rate=str(rate), frames=frames,
                    codec='HEVC' if family == 'hevc' else 'H.264', bitrate=bitrate, encoder=encoder['label'], hardware=encoder['hardware'])

    def frame(self, token, index, data):
        job = self.jobs.get(token)
        if not job:
            raise ValueError('Export session not found.')
        with job['lock']:
            if index != job['count'] or index >= job['frames'] or not data.startswith(b'\x89PNG\r\n\x1a\n'):
                raise ValueError('Invalid or out-of-order export frame.')
            job['process'].stdin.write(data)
            job['process'].stdin.flush()
            job['count'] += 1
        return {'frames': job['count']}

    def finish(self, token):
        job = self.jobs.get(token)
        if not job:
            raise ValueError('Export session not found.')
        try:
            with job['lock']:
                if job['count'] != job['frames']:
                    raise ValueError('Export is incomplete; no video was saved.')
                job['process'].stdin.close()
                if job['process'].wait(timeout=3600):
                    raise ValueError('FFmpeg encoding failed. See the export log in .export-cache.')
                return {'url': f'/export-media/{token}.mp4'}
        finally:
            self.cancel(token, keep=job['process'].returncode == 0)

    def cancel(self, token, keep=False):
        with self.lock:
            job = self.jobs.pop(token, None)
        if job:
            if job['process'].poll() is None:
                job['process'].kill()
                job['process'].wait()
            try:
                job['process'].stdin.close()
            except BrokenPipeError:
                pass
            job['log'].close()
            if job['imported']:
                job['imported'].unlink(missing_ok=True)
                self.imports.pop(job['name'], None)
            if not keep:
                job['output'].unlink(missing_ok=True)
        return {'cancelled': True}
