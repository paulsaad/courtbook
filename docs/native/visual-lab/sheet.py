import sys, glob, os
from PIL import Image, ImageDraw, ImageFont
out, cols, scale = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]); files = sys.argv[4:]
ims=[Image.open(f).convert("RGB") for f in files]
w=int(ims[0].width*scale); h=int(ims[0].height*scale); pad=16; lab=34
rows=(len(ims)+cols-1)//cols
S=Image.new("RGB",(cols*(w+pad)+pad, rows*(h+lab+pad)+pad),(255,255,255)); d=ImageDraw.Draw(S)
f=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 18)
for i,(im,fn) in enumerate(zip(ims,files)):
    x=pad+(i%cols)*(w+pad); y=pad+(i//cols)*(h+lab+pad)
    d.text((x,y), os.path.basename(fn)[:-4], fill=(20,20,20), font=f)
    S.paste(im.resize((w,int(im.height*scale))), (x,y+lab))
    d.rectangle([x-1,y+lab-1,x+w,y+lab+h], outline=(200,200,200))
S.save(out)
