import json,subprocess,wave
import numpy as np
from pathlib import Path
root=Path('build/new-video-review');sr=48000
with wave.open(str(root/'voice-original-48k.wav'),'rb') as f:
 original=np.frombuffer(f.readframes(f.getnframes()),dtype='<i2').astype(np.float32)/32768
p=subprocess.run(['ffmpeg','-v','error','-i',str(root/'voice-enhanced/voice-original-48k.wav'),'-ac','1','-ar',str(sr),'-f','f32le','-'],capture_output=True,check=True)
audio=np.frombuffer(p.stdout,dtype='<f4').copy()
audio=audio[:len(original)]
if len(audio)<len(original):audio=np.pad(audio,(0,len(original)-len(audio)))
words=json.load(open(root/'main-voice-words.json'))['result']['words']
spans=[]
for w in words:
 length=len(w['text'].strip('.,!?'))
 end=min(w['end'],w['start']+max(.45,min(1.2,length*.10)))
 a=max(0,w['start']-.14);b=min(len(audio)/sr,end+.20)
 if spans and a<=spans[-1][1]+.10:spans[-1]=(spans[-1][0],max(b,spans[-1][1]))
 else:spans.append((a,b))
mask=np.full(len(audio),.12,dtype=np.float32);fade=int(.055*sr)
for a,b in spans:
 lo=max(0,int(a*sr));hi=min(len(audio),int(b*sr));mask[lo:hi]=1
 left=max(0,lo-fade);right=min(len(audio),hi+fade)
 if lo>left:mask[left:lo]=np.maximum(mask[left:lo],np.linspace(.12,1,lo-left,dtype=np.float32))
 if right>hi:mask[hi:right]=np.maximum(mask[hi:right],np.linspace(1,.12,right-hi,dtype=np.float32))
clean=audio*mask
if np.max(np.abs(clean))>.98:clean*=.98/np.max(np.abs(clean))
out=root/'voice-focused.wav'
with wave.open(str(out),'wb') as f:
 f.setnchannels(1);f.setsampwidth(2);f.setframerate(sr);f.writeframes((np.clip(clean,-1,1)*32767).astype('<i2').tobytes())
quiet=mask<.13;talk=mask>.99
for label,idx in [('between words',quiet),('speech regions',talk)]:
 before=np.sqrt(np.mean(original[idx]**2));after=np.sqrt(np.mean(clean[idx]**2));print(label,'RMS change dB',round(float(20*np.log10(max(after,1e-9)/max(before,1e-9))),1))
print('Duration:',len(clean)/sr,'seconds; max level:',float(np.max(np.abs(clean))))
