"""frames -> looping web video + poster.  python encode.py <framesdir> <film> [step]"""
import os, sys, subprocess, imageio_ffmpeg, cv2
D, f, step = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'films')
mid = f',minterpolate=fps=24:mi_mode=mci:mc_mode=aobmc:vsbmc=1' if step > 1 else ''
subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-y', '-v', 'error', '-framerate', str(24 / step), '-i', f'{D}/{f}_%04d.png', '-vf',
  f'null{mid},fade=in:0:14,fade=out:st=9.2:d=0.75,noise=alls=3:allf=t,format=yuv420p', '-t', '10', '-c:v', 'libx264', '-crf', '21', '-preset', 'slow', '-g', '48', '-movflags', '+faststart', '-an', f'{R}/{f}.mp4'], check=True)
im = cv2.imread(f'{D}/{f}_{ {"orbit":100,"lamp":120,"salt":100}[f]:04d}.png'); cv2.imwrite(f'{R}/{f}.jpg', im, [cv2.IMWRITE_JPEG_QUALITY, 88])
print(f, os.path.getsize(f'{R}/{f}.mp4') // 1024, 'KB')
