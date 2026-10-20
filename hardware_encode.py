"""Select an encoder only after a real encode at the requested dimensions succeeds."""
import subprocess
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=32)
def select_encoder(family, width, height, rate, bitrate):
    candidates = []
    for device in sorted(Path('/dev/dri').glob('renderD*')):
        candidates.append(dict(name=f'{family}_vaapi', label='GPU · VAAPI',
                               inputs=['-vaapi_device', str(device)],
                               filter=',format=nv12,hwupload', options=[]))
    candidates.append(dict(name=f'{family}_nvenc', label='GPU · NVIDIA NVENC',
                           inputs=[], filter='', options=['-preset', 'p4']))
    for candidate in candidates:
        command = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin',
                   *candidate['inputs'], '-f', 'lavfi', '-i', f'color=black:s={width}x{height}:r={rate}',
                   '-frames:v', '2', '-an', '-vf', 'format=yuv420p' + candidate['filter'],
                   '-c:v', candidate['name'], *candidate['options'], '-b:v', str(bitrate), '-f', 'null', '-']
        try:
            subprocess.run(command, check=True, capture_output=True, timeout=20)
            return {**candidate, 'hardware': True}
        except (OSError, subprocess.SubprocessError):
            continue
    return dict(name='libx265' if family == 'hevc' else 'libx264', label='CPU',
                inputs=[], filter='', options=['-preset', 'veryfast'], hardware=False)
