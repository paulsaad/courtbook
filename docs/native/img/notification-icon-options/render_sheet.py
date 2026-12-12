from PIL import Image, ImageDraw, ImageFont
F='/usr/share/fonts/truetype/google-fonts/ofl/roboto/Roboto[wdth,wght].ttf'
font=lambda s: ImageFont.truetype(F,s)
icons={'A  #302 emblem':'A_302_96.png','B  flame silhouette':'B_flame_96.png','C  clock ring and time slot\n    (RECOMMENDED)':'C_clock_96.png'}
def icon(name,size,rgb):
    im=Image.open(name).convert('RGBA').resize((size,size),Image.LANCZOS); a=im.split()[3]
    return Image.merge('RGBA',[Image.new('L',im.size,c) for c in rgb]+[a])
W=1500; rowh=210; H=150+rowh*3+60
sheet=Image.new('RGB',(W,H),(246,246,244)); d=ImageDraw.Draw(sheet)
d.text((24,18),"MatchSlot notification icon alternatives (notification-only assets; the app logo is unchanged). Recommended: C. Not chosen yet: Paul decides.",font=font(22),fill=(20,20,20))
cols=[("Status bar, dark",(22,22,24),(255,255,255)),("Status bar, light",(250,250,250),(70,72,76)),("Drawer, light",(255,255,255),(4,120,87)),("Drawer, dark",(32,33,36),(110,210,170))]
x0=330; cw=290
for i,(t,_,_) in enumerate(cols): d.text((x0+i*cw+8,70),t,font=font(18),fill=(40,40,40))
d.text((x0+8,96),"actual size 24 px  |  3x (72 px)",font=font(14),fill=(90,90,90))
for r,(label,f) in enumerate(icons.items()):
    y=130+r*rowh
    d.text((24,y+60),label,font=font(19),fill=(20,20,20))
    for i,(t,bg,fg) in enumerate(cols):
        bx=x0+i*cw
        if t.startswith("Status"):
            d.rectangle((bx,y,bx+cw-16,y+44),fill=bg); d.text((bx+10,y+12),"9:41",font=font(18),fill=fg)
            for k in (64,94): ic=icon(f,24,fg); sheet.paste(ic,(bx+k,y+10),ic)
            d.rectangle((bx,y+56,bx+cw-16,y+56+96),fill=bg); big=icon(f,72,fg); sheet.paste(big,(bx+(cw-16-72)//2,y+68),big)
        else:
            d.rounded_rectangle((bx,y,bx+cw-16,y+150),radius=18,fill=bg)
            txt=(20,20,20) if bg[0]>128 else (235,235,235); sub=(90,90,90) if bg[0]>128 else (170,170,170)
            sm=icon(f,20,fg); sheet.paste(sm,(bx+14,y+16),sm)
            d.text((bx+42,y+16),"MatchSlot · now",font=font(15),fill=sub); d.text((bx+14,y+48),"MatchSlot",font=font(18),fill=txt)
            d.text((bx+14,y+76),"You have a booking update.",font=font(16),fill=sub)
            lg=icon(f,40,fg); sheet.paste(lg,(bx+cw-16-56,y+90),lg)
d.text((24,H-40),"Rendering follows Android: the small icon's alpha only, tinted by the system (white or grey in the status bar; the app's accent in the drawer).",font=font(15),fill=(80,80,80))
sheet.save('notification-icon-alternatives-ABC.png')
