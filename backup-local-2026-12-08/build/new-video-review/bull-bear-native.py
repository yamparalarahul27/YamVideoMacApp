import subprocess,json,pathlib
root=pathlib.Path('/Users/yamparalarahul/Desktop/Yamparala Media/2026-10-25 Weekly Build Update/Files');out=root/'Bullish-demo'/'bull-and-bear-paper.png'
pieces=json.load(open('build/new-video-review/bullish-video-map.json'));parts=['[0:v]fps=30,format=yuv420p[base]','[1:v]split='+str(len(pieces))+''.join(f'[v{i}]'for i in range(len(pieces)))];last='base'
for i,(lo,hi,ss,se)in enumerate(pieces):
 parts.append(f'[v{i}]trim=duration={hi-lo},setpts=PTS-STARTPTS+{ss}/TB,scale=1504:846:flags=lanczos,setsar=1[d{i}]');parts.append(f'[{last}][d{i}]overlay=x=376:y=112:eof_action=pass:enable=\'between(t,{ss},{se})\'[o{i}]');last=f'o{i}'
subprocess.run(['ffmpeg','-v','error','-y','-i',str(root/'Sage-background.mp4'),'-loop','1','-i',str(out),'-filter_complex',';'.join(parts),'-map',f'[{last}]','-t','396','-an','-c:v','libx264','-preset','ultrafast','-crf','18','-pix_fmt','yuv420p',str(root/'Sage-bull-bear-public.mp4')],check=True);print('Public sentiment motion ready')
