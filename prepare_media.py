#!/usr/bin/env python3
"""Create local H.264 preview copies, keeping originals and clip timing."""
import argparse
import shutil
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('files', nargs='*', type=Path, help='Defaults to MP4 files beside this script')
args = parser.parse_args()
if not shutil.which('ffmpeg'):
    parser.error('ffmpeg must be installed to create compatible preview copies.')
root = Path(__file__).resolve().parent
for source in args.files or sorted(root.glob('*.mp4')):
    if source.name.endswith('.browser.mp4'):
        continue
    output = source.with_name(source.stem + '.browser.mp4')
    if output.exists():
        print(f'Already prepared: {output.name}', flush=True)
        continue
    temporary = output.with_name(output.stem + '.partial.mp4')
    print(f'Preparing {source.name} → {output.name}', flush=True)
    try:
        subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-nostdin', '-n',
                        '-i', str(source), '-map', '0:v:0', '-map', '0:a?',
                        '-vf', 'scale=720:1280:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30',
                        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
                        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', str(temporary)], check=True)
        temporary.rename(output)
    except (subprocess.CalledProcessError, KeyboardInterrupt):
        temporary.unlink(missing_ok=True)
        raise
