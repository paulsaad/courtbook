from PIL import Image, ImageDraw, ImageFilter, ImageFont
import random, math
random.seed(4)
def cover(path, surf, line, sky1, sky2, kind):
    W,H=1600,900; im=Image.new("RGB",(W,H)); d=ImageDraw.Draw(im)
    for y in range(H//2):
        t=y/(H/2); d.line([(0,y),(W,y)], fill=tuple(int(sky1[i]*(1-t)+sky2[i]*t) for i in range(3)))
    d.rectangle([0,H*0.42,W,H*0.5], fill=(60,90,60))           # hedge / trees
    for x in range(0,W,40): d.ellipse([x-30,H*0.36+random.randint(-15,15),x+50,H*0.5], fill=(40+random.randint(0,25),80+random.randint(0,30),45))
    d.rectangle([0,H*0.5,W,H], fill=surf)
    # perspective court
    cx=W/2; top=H*0.56; bot=H*1.05
    def P(u,v): # u in -1..1 across, v 0..1 depth (0 near)
        y=bot-(bot-top)*v; w=(W*0.62)*(1-0.55*v); return (cx+u*w/2, y)
    pts=[P(-1,0),P(1,0),P(1,1),P(-1,1)]; d.polygon(pts, outline=line, width=6)
    d.line([P(0,0.08),P(0,0.92)], fill=line, width=4)
    d.line([P(-1,0.5),P(1,0.5)], fill=(235,235,235), width=10)    # net
    for v in (0.25,0.75): d.line([P(-1,v),P(1,v)], fill=line, width=4)
    if kind=="padel":  # glass walls
        for side in (-1,1): d.polygon([P(side,0),P(side,1),(P(side,1)[0],P(side,1)[1]-120),(P(side,0)[0],P(side,0)[1]-260)], outline=(220,235,240), width=3)
    for x in (W*0.12,W*0.88): d.line([(x,H*0.2),(x,H*0.55)], fill=(70,70,70), width=8); d.ellipse([x-22,H*0.18,x+22,H*0.23], fill=(250,245,210))
    im=im.filter(ImageFilter.GaussianBlur(1.2)); im.save(path, quality=88)
cover("img/batroun-cover.jpg",(52,120,190),(245,245,245),(250,190,140),(140,180,230),"padel")
cover("img/tripoli-cover.jpg",(40,110,70),(240,240,240),(170,200,235),(210,225,240),"football")
cover("img/amioun-cover.jpg",(70,120,170),(245,245,245),(190,215,240),(225,235,245),"tennis")
def logo(path, bg, fg, letters, shape):
    S=512; im=Image.new("RGBA",(S,S),(0,0,0,0)); d=ImageDraw.Draw(im)
    if shape=="circle": d.ellipse([8,8,S-8,S-8], fill=bg)
    else: d.rounded_rectangle([8,8,S-8,S-8], radius=110, fill=bg)
    d.arc([70,70,S-70,S-70], 200, 340, fill=fg, width=18)
    try: f=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 190)
    except: f=ImageFont.load_default()
    tw=d.textlength(letters,font=f); d.text(((S-tw)/2,S*0.33), letters, font=f, fill=fg)
    im.save(path)
logo("img/batroun-logo.png",(12,74,110),(255,255,255),"BP","circle")
logo("img/tripoli-logo.png",(170,30,40),(255,236,200),"TSC","rounded")
logo("img/amioun-logo.png",(60,100,40),(240,230,180),"AT","circle")
