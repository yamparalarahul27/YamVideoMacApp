import json,pathlib,html
s=json.load(open('build/new-video-review/all-polish-state.json'))['result']; root=pathlib.Path('/Users/yamparalarahul/Desktop/Yamparala Media/2026-10-25 Weekly Build Update/Files/YamDrive-live'); specs=[]
labels={'Thumbnail maker':['Thumbnail'],'Paper graphics':['Paper'],'App fixes':['YamDraw','YamDrive'],'YamDraw sharing':['Sharing'],'Portfolio':['hirahul.xyz'],'Event QR page':['QR shirt','Event page'],'FluidVoice':['FluidVoice']}
for c in s['clips']:
 for g in c['graphics']['items']:
  p=g['props'];vs=p.get('visuals',[])
  if not vs:continue
  p['sidebarLabels']=True
  for i,v in enumerate(vs):
   if p['title'] in labels:v['shortLabel']=labels[p['title']][i]
   if p['title']=='YamDrive' or v.get('nativeVideo'):continue
   ratio=v.get('aspect',16/9)
   if 1.7<ratio<1.9:continue
   name='polished-'+g['id'][:8]+'-'+str(i)
   dest=root/(name+'.html'); img=pathlib.Path(v['image']); link=name+img.suffix
   target=root/link
   if not target.exists(): target.symlink_to(img)
   portrait=ratio<1
   title=v.get('shortLabel') or p['title']
   points=''.join('<li>'+html.escape(t['text'])+'</li>' for t in p.get('items',[]))
   # Keep the complete asset visible; a matching summary balances portrait and narrow UI captures.
   dest.write_text('''<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0;width:1280px;height:720px;overflow:hidden;background:#fbf8f1;font-family:Arial,sans-serif;color:#25352b}header{height:96px;padding:34px 40px 20px;font-size:28px;font-weight:650;letter-spacing:-.6px}.layout{height:580px;padding:0 40px 20px;display:grid;grid-template-columns:'''+('620px 1fr' if portrait else '820px 1fr')+''';gap:36px;align-items:center}.art{height:560px;display:flex;align-items:center;justify-content:center}.art img{max-width:100%;max-height:100%;object-fit:contain;border-radius:12px;box-shadow:0 8px 22px #25352b18}h2{font-size:30px;line-height:1.15;margin:0 0 25px}ul{padding:0;list-style:none;margin:0}li{font-size:22px;line-height:1.45;margin:0 0 24px;padding-left:22px;position:relative;color:#586659}li:before{content:'✓';position:absolute;left:0;font-size:17px;color:#456b51}.note{margin-top:40px;font-size:13px;color:#657260;line-height:1.5}</style><header>'''+html.escape(p['title'])+'''</header><div class="layout"><div class="art"><img src="'''+link+'''"></div><aside><h2>'''+html.escape(title)+'''</h2><ul>'''+points+'''</ul><div class="note">'''+html.escape(v.get('url',''))+'''</div></aside></div>''')
   specs.append({'name':name,'graphic':g['id'],'index':i})
json.dump(specs,open('build/new-video-review/polish-captures.json','w'));json.dump(s,open('build/new-video-review/polish-prepared-state.json','w'));print('Prepared',len(specs),'landscape visual layouts')
