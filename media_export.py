"""Resolve original footage and prepare full-size browser-decodable sources."""
import hashlib
import json
import subprocess
import threading
from pathlib import Path
from urllib.parse import quote

_prepare_lock = threading.Lock()


def probe_video(path):
    result = subprocess.run(
        ['ffprobe', '-v', 'error', '-select_streams', 'v:0',
         '-show_entries', 'stream=codec_name,width,height,r_frame_rate,avg_frame_rate:stream_side_data=rotation',
         '-of', 'json', str(path)], check=True, capture_output=True, text=True, timeout=30)
    streams = json.loads(result.stdout).get('streams', [])
    if not streams:
        raise ValueError('The original file contains no video stream.')
    stream = streams[0]
    width, height = stream['width'], stream['height']
    rotation = next((s.get('rotation', 0) for s in stream.get('side_data_list', []) if 'rotation' in s), 0)
    if abs(rotation) % 180 == 90:
        width, height = height, width
    rate = (stream.get('r_frame_rate') or stream.get('avg_frame_rate', '30/1')).split('/')
    fps = float(rate[0]) / float(rate[1]) if len(rate) == 2 and float(rate[1]) else 30
    return {'width': width, 'height': height, 'fps': fps or 30, 'codec': stream['codec_name']}


def prepare_export(root, name):
    root = Path(root).resolve()
    if not isinstance(name, str) or Path(name).name != name or Path(name).suffix.lower() not in ('.mp4', '.mov', '.webm'):
        raise ValueError('Choose a video in the workspace.')
    if name.endswith('.browser.mp4'):
        name = name.removesuffix('.browser.mp4') + '.mp4'
    source = (root / name).resolve()
    if not source.is_relative_to(root) or not source.is_file():
        raise ValueError('The original video is missing. Restore it to the workspace before exporting.')
    info = probe_video(source)
    if info['codec'] in ('h264', 'vp8', 'vp9', 'av1'):
        return {**info, 'url': '/media/' + quote(source.name), 'name': source.name}
    # A full-resolution compatibility copy is decoded from the original, never the preview.
    stat = source.stat()
    key = hashlib.sha256(f'{source.name}:{stat.st_size}:{stat.st_mtime_ns}:h264-v1'.encode()).hexdigest()
    cache = root / '.export-cache'
    output = cache / f'{key}.mp4'
    with _prepare_lock:
        cache.mkdir(exist_ok=True)
        if not output.exists():
            temporary = cache / f'{key}.partial.mp4'
            try:
                subprocess.run(
                    ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
                     '-i', str(source), '-map', '0:v:0', '-map', '0:a?',
                     '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
                     '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
                     '-movflags', '+faststart', str(temporary)],
                    check=True, capture_output=True, timeout=3600)
                temporary.replace(output)
            finally:
                temporary.unlink(missing_ok=True)
    return {**info, 'url': f'/export-media/{key}.mp4', 'name': source.name}
