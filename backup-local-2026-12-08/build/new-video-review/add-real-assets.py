import json,copy,pathlib
root=pathlib.Path('/Users/yamparalarahul/Desktop/Yamparala Media/2026-10-25 Weekly Build Update/Files')
s=json.load(open('build/new-video-review/visual-ready-state.json'))['result'];c=s['clips'][0];cid=c['id'];commands=[]
def cmd(t,**kw): commands.append(dict(type=t,clipID=cid,**kw))
def visual(file,label,url='',at=.4,portrait=False):return dict(image=str(root/file),label=label,url=url,at=at,portrait=portrait)
def beats(*items):return [dict(text=text,at=at,end=end) for text,at,end in items]
updates={
'Thumbnail maker':dict(visuals=[visual('App-views/5h-thumbnail-eye-path.png','YamVideo · Thumbnail maker')]),
'Paper graphics':dict(visuals=[visual('App-views/19-gallery-paper.png','YamVideo · Paper graphics')]),
'App fixes':dict(visuals=[visual('Website-views/yamdraw-launcher.webp','YamDraw','hirahul.xyz/yamdraw'),visual('Website-views/yamdrive-trip.webp','YamDrive','hirahul.xyz/yamdrive',3.8,True)]),
'YamDraw sharing':dict(visuals=[visual('Website-views/yamdraw-web.webp','YamDraw · Web markup','hirahul.xyz/yamdraw')]),
'YamDrive live activity':dict(visuals=[visual('Website-views/yamdrive-trip.webp','YamDrive · App screen','hirahul.xyz/yamdrive',.4,True)]),
'Portfolio':dict(visuals=[visual('Website-views/portfolio.jpg','My portfolio','hirahul.xyz')]),
'Event QR page':dict(visuals=[visual('QR-Tshirt-background-blurred.png','A QR code you can wear','hirahul.xyz/met',.4,True),visual('Website-views/event-met.jpg','Where the QR code takes you','hirahul.xyz/met',7.1)]),
'FluidVoice':dict(visuals=[visual('Website-views/github-fluidvoice.jpg','FluidVoice on GitHub','github.com/altic-dev/FluidVoice')],beats=beats(('FluidVoice',.45,2.2),('Speech to text',3.2,5.5),('Open source',11.25,13.8)))
}
# Expand a few real-screen inserts through their relevant spoken explanations.
spans={'Portfolio':(159,169.92),'Event QR page':(175.5,187.52),'FluidVoice':(307.8,321.8)}
for g in c['graphics']['items']:
 title=g['props'].get('title'); isdetail=g['props'].get('fullPage')
 if isdetail and title in updates:
  ng=copy.deepcopy(g);ng['props'].update(updates[title])
  if title in spans:ng['start'],ng['end']=spans[title]
  cmd('updateGraphic',graphicID=g['id'],graphic={k:ng[k] for k in ['start','end','props']})
# Clear the expanded intervals in adjacent side notes.
for g in c['graphics']['items']:
 if g['props'].get('fullPage') or g['props'].get('variant')!='weeklyProgress':continue
 start,end=g['start'],g['end'];newstart,newend=start,end
 for a,b in spans.values():
  if start < b and end > a:
   if start>=a and end<=b:newend=newstart
   elif start<a:newend=min(newend,a)
   else:newstart=max(newstart,b)
 if newend-newstart<.5:cmd('removeGraphic',graphicID=g['id'])
 elif (newstart,newend)!=(start,end):cmd('updateGraphic',graphicID=g['id'],graphic=dict(start=newstart,end=newend))
# Align the native live-camera layouts with the longer note inserts.
for title,(a,b) in spans.items():
 old=next(g for g in c['graphics']['items'] if g['props'].get('fullPage') and g['props'].get('title')==title)
 layout=min(c['screen']['layouts'],key=lambda l:abs(l['start']-old['start']))
 cmd('updateLayout',layoutID=layout['id'],layout=dict(start=a,end=b))
cmd('updateScreen',screen=dict(bubble=dict(corner='middleLeft')))
# Actual repositories replace the empty canvas during the GitHub discussion.
a,b=274.7,300.33
g=next(g for g in c['graphics']['items'] if g['start']<a<g['end'])
cmd('updateGraphic',graphicID=g['id'],graphic=dict(end=a))
p=dict(variant='weeklyProgress',title='Tools on GitHub',completed=13,total=15,fullPage=True,pip=True,pageTurn=True,items=[dict(text='/brag',state='done'),dict(text='Agent Reach',state='done')],visuals=[
 visual('Website-views/github-brag.jpg','/brag on GitHub','github.com/latent-spaces/brag',.4),
 visual('Website-views/github-agent-reach.jpg','Agent Reach on GitHub','github.com/Panniantong/Agent-Reach',6.2),
 visual('Website-views/github-brag-readme.jpg','/brag · The skill','github.com/latent-spaces/brag',8.0),
 visual('Website-views/github-agent-reach.jpg','Agent Reach · Search references','github.com/Panniantong/Agent-Reach',15.4)],
 beats=beats(('GitHub',.4,1.75),('Two repos',1.86,3.1),('/brag',3.57,5.1),('Agent Reach',6.3,8),('Kinetic text',10.6,12.4),('Searching references',19.05,21.0),('Claude + Codex',22.5,24.7)))
cmd('addGraphic',graphic=dict(kind='titleCard',start=a,end=b,props=p,transform=dict(x=1,y=0,scale=1)))
cmd('addLayout',layout=dict(start=a,end=b,layout='screen'))
commands.sort(key=lambda x: 0 if x['type']=='removeGraphic' else 1 if x['type']=='updateGraphic' and 'props' not in x['graphic'] else 2)
payload=dict(sessionID=s['sessionID'],projectID=s['projectID'],expectedRevision=s['revision'],label='Real product screens, GitHub references and middle-left camera',commands=commands)
pathlib.Path('build/new-video-review/real-assets-edit.json').write_text(json.dumps(payload,indent=2));print('Prepared',len(commands),'commands')
