# Artwork-to-mask size of a launcher icon image (used by brand/previews.py to compare with the approved Android previews).
import numpy as np
from PIL import Image
def measure(img):
    a=np.asarray(img.convert('RGB')).astype(int)
    em=(a[...,1]>a[...,0]+15)&(a.sum(2)<400)
    inside=np.zeros(em.shape,bool)
    for y in range(a.shape[0]):
        xs=np.where(em[y])[0]
        if len(xs)>2: inside[y,xs.min()+3:xs.max()-2]=True
    ys,xs=np.where(em); mw=xs.max()-xs.min()+1; mh=ys.max()-ys.min()+1
    content=inside&((a.min(2)>200)|((a[...,0]>170)&(a[...,1]<90)&(a[...,2]<90)))
    cy,cx=np.where(content)
    return dict(mask=int(mw), content_w=int(cx.max()-cx.min()+1), content_h=int(cy.max()-cy.min()+1), w_ratio=round((cx.max()-cx.min()+1)/mw,3), h_ratio=round((cy.max()-cy.min()+1)/mh,3))
