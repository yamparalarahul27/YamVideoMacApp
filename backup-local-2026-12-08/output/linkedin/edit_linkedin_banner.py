from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
from html import escape
out=Path(__file__).parent
W,H,S=1584,396,3
bg='#101412'; muted='#334139'; cream='#f2eddf'; lime='#d7ef63'; green='#203329'
fontpath='/System/Library/Fonts/Menlo.ttc'
im=Image.new('RGB',(W*S,H*S),bg); d=ImageDraw.Draw(im)
svg=[f'<svg xmlns="http://www.w3.org/2000/svg" width="1584" height="396" viewBox="0 0 1584 396"><rect width="1584" height="396" fill="{bg}"/>']
def rect(x,y,w,h,c):
 d.rectangle((int(x*S),int(y*S),int((x+w)*S),int((y+h)*S)),fill=c)
 svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{c}"/>')
def text(x,y,t,size,color,bold=False):
 f=ImageFont.truetype(fontpath,size*S,index=1 if bold else 0)
 d.text((int(x*S),int(y*S)),t,font=f,fill=color,anchor='lt')
 svg.append(f'<text x="{x}" y="{y}" dominant-baseline="text-before-edge" font-family="Menlo,monospace" font-size="{size}" font-weight="{700 if bold else 400}" fill="{color}">{escape(t)}</text>')
 return d.textlength(t,font=f)/S
vocab=['DESIGN','BUILD','SHIP','LEARN','PRODUCT','SYSTEMS','AI','CODE','YAMDRIVE','AGENTUX','CREATE','MOBILE']
for row in range(11):
 x=-80-(row%3)*41; y=row*41-14; i=0
 while x<W:
  word=vocab[(row*5+i*7)%len(vocab)]
  # Background becomes quieter under the LinkedIn portrait and the main wording.
  c='#222c26' if x<440 else '#2b3730'
  width=text(x,y,word,20,c)
  x+=width+27; i+=1
# Level caption tiles: 56 px type, 77 px height, 26 px row gaps.
def word_tile(x,y,word,size,fill,angle=0):
 f=ImageFont.truetype('/System/Library/Fonts/HelveticaNeue.ttc',size*S)
 w=round(d.textlength(word,font=f)/S)+26; h=size+21
 tile=Image.new('RGBA',(w*S,h*S),fill); td=ImageDraw.Draw(tile)
 td.text((13*S,10*S),word,font=f,fill='#101412',anchor='lt')
 rotated=tile.rotate(angle,resample=Image.Resampling.BICUBIC,expand=True)
 cx=(x+w/2)*S; cy=(y+h/2)*S
 im.paste(rotated,(round(cx-rotated.width/2),round(cy-rotated.height/2)),rotated)
 svg.append(f'<g transform="rotate({-angle} {x+w/2} {y+h/2})"><rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}"/><text x="{x+13}" y="{y+10}" dominant-baseline="text-before-edge" font-family="Helvetica Neue,Arial,sans-serif" font-size="{size}" fill="#101412">{escape(word)}</text></g>')
 return w
x=640
x+=word_tile(x,56,'Design',56,cream)+5
word_tile(x,56,'products.',56,lime)
x=430
x+=word_tile(x,159,'Build',56,cream)+5
x+=word_tile(x,159,'design',56,cream)+5
word_tile(x,159,'systems.',56,lime)
x=820
x+=word_tile(x,262,'Prototype',56,cream)+5
x+=word_tile(x,262,'with',56,cream)+5
word_tile(x,262,'AI.',56,lime)
rect(40,35,18,18,lime); rect(1526,35,18,18,green)
rect(1526,343,18,18,lime)
svg.append('</svg>')
(out/'mossaic-linkedin-final.svg').write_text('\n'.join(svg))
im.resize((W,H),Image.Resampling.LANCZOS).save(out/'mossaic-linkedin-final.png')
im.save(out/'mossaic-linkedin-final-3x.png')
