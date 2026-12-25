# Turns the Gemini pictures in src/art into the small web pictures in site/assets.  python src/art/make.py
from PIL import Image, ImageDraw
import os
A=os.path.dirname(os.path.abspath(__file__)); OUT=os.path.join(A,'..','..','site','assets')
def clean(name, floor=10):
    im=Image.open(os.path.join(A,name)).convert('RGB'); w,h=im.size
    ImageDraw.Draw(im).rectangle([int(w*.9),int(h*.86),w,h],fill=(0,0,0))      # the generator's corner mark
    # near-black becomes true black, so the picture has no visible edge on the black page
    return im.point(lambda v: 0 if v<=floor else int((v-floor)*255/(255-floor)))
def lit(im, k=.8, beam=None):
    # red-orange light and cyan light on the clear crystals, like the logo. Coloured pixels (the red beam) and white glints stay as they are.
    import numpy as np
    a=np.asarray(im).astype(np.float32)/255; h,w=a.shape[:2]; y,x=np.mgrid[0:h,0:w]
    t=np.clip(np.abs(y/h-beam)*2.4,0,1) if beam is not None else np.clip(.5+.9*(x/w-.5)-.5*(y/h-.5),0,1)   # warm near the beam, or warm from lower left
    t=t[...,None]; warm=np.array([1.6,.5,.2],np.float32); cool=np.array([.28,1.05,1.5],np.float32); lean=warm*(1-t)+cool*t
    g=a.mean(axis=2,keepdims=True); sat=a.max(axis=2,keepdims=True)-a.min(axis=2,keepdims=True)
    keep=np.clip(np.maximum((g-.74)/.26, sat*3.5),0,1)
    o=a*(1-k)+g*lean*k; o=o*(1-keep)+a*keep
    return Image.fromarray((np.clip(o,0,1)*255).astype('uint8'))
def save(im, name, width, q=80):
    im=im.resize((width, round(im.size[1]*width/im.size[0])), Image.LANCZOS); p=os.path.join(OUT,name); im.save(p,'WEBP',quality=q,method=6); print(name, im.size, os.path.getsize(p)//1024,'KB')
s=lit(clean('shards-wide.jpg'),beam=.5); w,h=s.size; save(s.crop((int(w*.34),0,w,h)),'fx-shards.webp',1500)
b=clean('beam-wide.jpg',14); w,h=b.size; save(b.crop((0,int(h*.3),w,int(h*.7))),'fx-beam.webp',1800,78)
save(lit(clean('shard-one.jpg')),'fx-shard.webp',900)
save(lit(clean('burst.jpg'),.6),'fx-burst.webp',1100)
# the crystal interior the 3D atom refracts: cropped clear of the corner mark, kept as it is (no black floor)
g=Image.open(os.path.join(A,'gem-inside.jpg')).convert('RGB'); w,h=g.size; g=g.crop((0,0,int(w*.88),int(h*.88))).resize((1024,1024),Image.LANCZOS); p=os.path.join(OUT,'fx-gem.webp'); g.save(p,'WEBP',quality=88,method=6); print('fx-gem.webp',g.size,os.path.getsize(p)//1024,'KB')

# desktop: the same crop at its native size, so facets stay sharp on large screens
g2=Image.open(os.path.join(A,'gem-inside.jpg')).convert('RGB'); w,h=g2.size; g2=g2.crop((0,0,int(w*.88),int(h*.88))); p=os.path.join(OUT,'fx-gem-2k.webp'); g2.save(p,'WEBP',quality=86,method=6); print('fx-gem-2k.webp',g2.size,os.path.getsize(p)//1024,'KB')

# deep space behind the lower sections: site/space.js lets the gas flow and adds twinkling stars on top of this picture
s=Image.open(os.path.join(A,'space-wide.jpg')).convert('RGB').resize((1920,1080),Image.LANCZOS); p=os.path.join(OUT,'fx-space.webp'); s.save(p,'WEBP',quality=80,method=6); print('fx-space.webp',s.size,os.path.getsize(p)//1024,'KB')
