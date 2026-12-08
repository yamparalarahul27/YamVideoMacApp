import subprocess,json,pathlib
root=pathlib.Path('/Users/yamparalarahul/Desktop/Yamparala Media/2026-10-25 Weekly Build Update/Files'); src='/Users/yamparalarahul/Desktop/Bullish-Beerish.mp4'
# Retain the original animated sentiment buttons; exclude all Bitcoin/BTC text and projections.
out=root/'Bullish-demo'/'sentiment-public.mp4'
f='[1:v]crop=2120:164:20:172,scale=1240:96[buttons];[0:v][buttons]overlay=20:236:shortest=1[v]'
subprocess.run(['ffmpeg','-v','error','-y','-loop','1','-i',str(root/'YamDrive-live'/'sentiment-public-background.png'),'-i',src,'-filter_complex',f,'-map','[v]','-t','14.5','-r','30','-an','-c:v','libx264','-preset','fast','-crf','18',str(out)],check=True)
subprocess.run(['ffmpeg','-v','error','-y','-i',str(out),'-frames:v','1',str(root/'Bullish-demo'/'intro-public.png')],check=True)
pieces=json.load(open('build/new-video-review/bullish-video-map.json'));parts=['[0:v]fps=30,format=yuv420p[base]','[1:v]split='+str(len(pieces))+''.join(f'[v{i}]'for i in range(len(pieces)))];last='base'
for i,(lo,hi,ss,se)in enumerate(pieces):
 parts.append(f'[v{i}]trim=start={lo+2}:end={hi+2},setpts=PTS-STARTPTS+{ss}/TB,scale=1504:846:flags=lanczos,setsar=1[d{i}]');parts.append(f'[{last}][d{i}]overlay=x=376:y=112:eof_action=pass:enable=\'between(t,{ss},{se})\'[o{i}]');last=f'o{i}'
subprocess.run(['ffmpeg','-v','error','-y','-i',str(root/'Sage-background.mp4'),'-i',str(out),'-filter_complex',';'.join(parts),'-map',f'[{last}]','-t','396','-an','-c:v','libx264','-preset','ultrafast','-crf','18','-pix_fmt','yuv420p',str(root/'Sage-public.mp4')],check=True);print('Public sentiment motion ready')
