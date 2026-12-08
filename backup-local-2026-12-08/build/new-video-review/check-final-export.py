from pathlib import Path
import subprocess,json,re
root=Path('/Users/yamparalarahul/Desktop/Yamparala Media/2026-10-25 Weekly Build Update');out=root/'Edited/Public-Upload';video=next(out.glob('*.mp4'));frames=Path('build/new-video-review/final-export-frames');frames.mkdir(exist_ok=True)
probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(video)]));Path('build/new-video-review/final-probe.json').write_text(json.dumps(probe));print('Video:',video.name,'Duration:',probe['format']['duration']);print('Streams:',[(x['codec_type'],x['codec_name'],x.get('width'),x.get('height'),x.get('avg_frame_rate')) for x in probe['streams']],flush=True)
subprocess.run(['ffmpeg','-v','error','-y','-i',str(video),'-vf','fps=1/2','-q:v','2',str(frames/'frame-%04d.jpg')],check=True)
for t in [131,165,184,258.5,265]:subprocess.run(['ffmpeg','-v','error','-y','-ss',str(t),'-i',str(video),'-frames:v','1',str(frames/f'check-{t}.png')],check=True)
r=subprocess.run(['swift','build/new-video-review/ocr-assets.swift']+[str(x) for x in sorted(frames.glob('*'))],capture_output=True,text=True,check=True);Path('build/new-video-review/final-export-ocr.txt').write_text(r.stdout)
pat=r'\b(?:equicom\w*|crpko|crypto\w*|crypko|bitcoin|btc)\b';matches=[]
for block in r.stdout.split('FILE: '):
 hits=re.findall(pat,block,re.I)
 if hits:matches.append({'frame':block.splitlines()[0],'hits':hits})
print('Scanned frames:',len(list(frames.glob('*'))),'Restricted-term matches:',matches,flush=True)
srt=next(out.glob('*.srt'));print('Caption restricted-term matches:',re.findall(pat,srt.read_text(),re.I),flush=True)
Path('build/new-video-review/final-qa.json').write_text(json.dumps({'video':str(video),'frameCount':len(list(frames.glob('*'))),'matches':matches,'captionMatches':re.findall(pat,srt.read_text(),re.I),'duration':probe['format']['duration']}))
