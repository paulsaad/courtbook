# Quality of the stored 256 px photo after the app's pipeline vs an ideal crop of the full-size original.
import math, random
from PIL import Image, ImageDraw, ImageFilter, ImageChops, ImageStat
random.seed(7)
def detailed(W,H):
    im=Image.new('RGB',(W,H),(120,140,160)); d=ImageDraw.Draw(im)
    for _ in range(4000):
        x,y=random.randrange(W),random.randrange(H); r=random.randrange(3,40)
        d.ellipse([x,y,x+r,y+r],fill=(random.randrange(256),random.randrange(256),random.randrange(256)))
    pass
    return im.filter(ImageFilter.GaussianBlur(1.2))
def psnr(a,b):
    diff=ImageChops.difference(a,b); mse=sum(v*v for v in ImageStat.Stat(diff).rms)/3
    return 99 if mse==0 else 10*math.log10(255*255/mse)
def run(work, shrink, W, H, zoom, cap):
    orig=detailed(W,H)
    s=min(W,H); zmax=min(4, max(1, (min(W,H)*min(1,work/max(W,H)))/256)) if cap else 4
    z=min(zoom,zmax)
    # ideal: crop the same region from the original, straight to 256
    side_o=s/z; ox,oy=(W-side_o)/2,(H-side_o)/2
    ideal=orig.crop((ox,oy,ox+side_o,oy+side_o)).resize((256,256),Image.LANCZOS)
    # app: working copy (long side <= work), crop, shrink to <= shrink, JPEG 0.85, server resize to 256
    k=min(1,work/max(W,H)); wc=orig.resize((round(W*k),round(H*k)),Image.LANCZOS)
    side=min(wc.size)/z; cx,cy=(wc.width-side)/2,(wc.height-side)/2
    c=wc.crop((round(cx),round(cy),round(cx+side),round(cy+side)))
    if c.width>shrink: c=c.resize((shrink,shrink),Image.LANCZOS)
    c.save('/tmp/zq.jpg',quality=85); c=Image.open('/tmp/zq.jpg').convert('RGB').resize((256,256),Image.LANCZOS)
    return round(c.width and side), z, psnr(ideal,c)
print(f"{'photo':<12}{'zoom':>5} | {'before 2048/1024':>22} | {'after 1600/640, zoom capped':>30}")
for name,(W,H) in {'4:3 12MP':(4032,3024),'16:9':(4000,2250),'20:9 shot':(2400,1080)}.items():
    for zoom in (1,2,4):
        b=run(2048,1024,W,H,zoom,False); a=run(1600,640,W,H,zoom,True)
        print(f"{name:<12}{zoom:>5} | cut {b[0]:>4}px PSNR {b[2]:5.1f} dB | cut {a[0]:>4}px z={a[1]:.2f} PSNR {a[2]:5.1f} dB")

import os
def variant(W,H,zoom,work,shrink,q):
    orig=detailed(W,H); s=min(W,H); z=zoom
    side_o=s/z; ox,oy=(W-side_o)/2,(H-side_o)/2
    ideal=orig.crop((ox,oy,ox+side_o,oy+side_o)).resize((256,256),Image.LANCZOS)
    k=min(1,work/max(W,H)); wc=orig.resize((round(W*k),round(H*k)),Image.LANCZOS)
    side=min(wc.size)/z; cx,cy=(wc.width-side)/2,(wc.height-side)/2
    c=wc.crop((round(cx),round(cy),round(cx+side),round(cy+side)))
    if c.width>shrink: c=c.resize((shrink,shrink),Image.LANCZOS)
    c.save('/tmp/zq.jpg',quality=q); b=os.path.getsize('/tmp/zq.jpg'); c=Image.open('/tmp/zq.jpg').convert('RGB').resize((256,256),Image.LANCZOS)
    return b, psnr(ideal,c)
print()
print(f"{'upload':<14}{'zoom 1: KB / PSNR':>22}{'zoom 2: KB / PSNR':>22}")
for work,shrink,q in [(2048,1024,85),(1600,640,85),(1600,640,92),(1600,640,95),(1600,768,90),(2048,512,95)]:
    r=[variant(4032,3024,z,work,shrink,q) for z in (1,2)]
    print(f"{shrink}px q{q:<6}"+''.join(f"{b//1024:>10} KB {p:5.1f} dB" for b,p in r))
print()
for work,shrink,q in [(2048,640,85),(2048,640,92),(1600,1024,85),(4032,640,85),(4032,256,90)]:
    r=[variant(4032,3024,z,work,shrink,q) for z in (1,2)]
    print(f"work{work} {shrink}px q{q:<4}"+''.join(f"{b//1024:>10} KB {p:5.1f} dB" for b,p in r))
