import json,pathlib
s=json.load(open('build/new-video-review/add-worklog-state.json'))['result'];c=s['clips'][0];cid=c['id'];gs=c['graphics']['items'];first=next(g for g in gs if g['props'].get('title')=='Work timeline');a=first['start'];b=next(g['start'] for g in gs if g['props'].get('title')=='UI experiments');commands=[]
for g in gs:
 if a<g['start']<b:commands.append(dict(type='removeGraphic',clipID=cid,graphicID=g['id']))
root=pathlib.Path('/Users/yamparalarahul/Desktop/Yamparala Media/2026-10-25 Weekly Build Update/Files/Worklog-demo')
visuals=[]
for filename,label,at in [('timeline-video.jpg','Timeline',.4),('modules-video.jpg','Modules',213.3-a),('module-detail-video.jpg','Module detail',220.7-a),('before-after-video.jpg','Before / after',230.6-a)]:
 visuals.append(dict(image=str(root/filename),label=label+' · Demo data',shortLabel=label,at=at,aspect=1280/720))
p=first['props'].copy();p.update(title='Work log',presentation='notebookToScreen',sidebarLabels=True,screenAt=2.1,visuals=visuals,items=[dict(text='Timeline and module progress',state='done'),dict(text='Before and after views',state='done')],beats=[dict(text=t,at=start-a,end=end-a) for t,start,end in [('Timeline view',200.8,202.2),('Gantt chart',209.8,211.4),('Modules',213.8,215),('Before and after',231.1,233),('UI changes',234.2,235.7)]])
commands.append(dict(type='updateGraphic',clipID=cid,graphicID=first['id'],graphic=dict(start=a,end=b,props=p)))
layouts=[dict(start=l['start'],end=l['end'],layout=l['layout'],**({'bubble':l['bubble']} if l.get('bubble') else {})) for l in c['screen']['layouts'] if l['end']<=a+.02 or l['start']>=b-.02]
layouts.append(dict(start=a,end=b,layout='screen'));layouts.sort(key=lambda l:l['start']);commands.append(dict(type='replaceLayouts',clipID=cid,layouts=layouts))
pathlib.Path('build/new-video-review/add-worklog-edit.json').write_text(json.dumps(dict(sessionID=s['sessionID'],projectID=s['projectID'],expectedRevision=s['revision'],label='Add approved fictional worklog demo views',commands=commands),indent=2));print('Demo covers',round(a,2),'to',round(b,2))
