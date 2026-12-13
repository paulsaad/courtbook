# MatchSlot Direction A+ prototype kit: design tokens, icons and components (13 Dec, Main).
# Browser-rendered HTML prototypes, not app code. One token set for website and app.
import re, os

PH = "/tmp/icons/node_modules/@phosphor-icons/core/assets"
ASSETS = "../assets"   # relative to out/html
FONTS = "../fonts"

T = {  # design tokens (WS2)
  "bg": "#F0F3F2", "surface": "#FFFFFF", "surface2": "#F7F9F8", "sunken": "#E9EEEC",
  "ink": "#141E19", "ink2": "#4B5752", "ink3": "#626E69", "disabled": "#9AA5A0",
  "line": "#E1E7E4", "line2": "#CFD8D4",
  "em": "#063D30", "em2": "#0B5443", "emTint": "#E3EEEA", "emTint2": "#CBE0D7", "emInk": "#0A4A3A",
  "red": "#D9252A", "redTint": "#FCE8E9",
  "okInk": "#0E6B45", "okBg": "#E2F2E9", "warnInk": "#7A4E00", "warnBg": "#FBF0D4", "errInk": "#B42318", "errBg": "#FDECEC",
  "wa": "#25D366",
}

def css(scale=1.0, rtl=False):
  t = T
  return f"""
@font-face{{font-family:"Inter Variable";src:url({FONTS}/inter-latin-wght-normal.woff2) format("woff2");font-weight:100 900;unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}}
@font-face{{font-family:"Inter Variable";src:url({FONTS}/inter-latin-ext-wght-normal.woff2) format("woff2");font-weight:100 900;unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}}
@font-face{{font-family:"Noto Sans Arabic";src:url({FONTS}/noto-sans-arabic-arabic-wght-normal.woff2) format("woff2");font-weight:100 900}}
:root{{--bg:{t['bg']};--surface:{t['surface']};--surface2:{t['surface2']};--sunken:{t['sunken']};--ink:{t['ink']};--ink2:{t['ink2']};--ink3:{t['ink3']};--dis:{t['disabled']};
--line:{t['line']};--line2:{t['line2']};--em:{t['em']};--em2:{t['em2']};--emt:{t['emTint']};--emt2:{t['emTint2']};--emi:{t['emInk']};--red:{t['red']};--redt:{t['redTint']};
--ok:{t['okInk']};--okbg:{t['okBg']};--warn:{t['warnInk']};--warnbg:{t['warnBg']};--err:{t['errInk']};--errbg:{t['errBg']};
--r-card:18px;--r-ctl:14px;--r-chip:10px;--r-slot:12px;--r-tile:16px;
--sh1:0 1px 2px rgba(20,30,25,.05),0 2px 10px rgba(20,30,25,.04);--sh2:0 2px 4px rgba(20,30,25,.05),0 10px 28px rgba(20,30,25,.08)}}
*{{box-sizing:border-box}}
html{{font-size:{16*scale}px}}
body{{margin:0;background:var(--bg);color:var(--ink);font-family:{'"Noto Sans Arabic",' if rtl else ''}"Inter Variable",system-ui,sans-serif;font-feature-settings:"cv11","ss01";-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}}
.ltr{{direction:ltr;unicode-bidi:isolate;display:inline-block}}
.num{{font-variant-numeric:tabular-nums;font-feature-settings:"tnum"}}
.app{{position:relative;min-height:100vh;padding-bottom:6.5rem;overflow:hidden}}
.sb{{height:2.9rem;display:flex;align-items:flex-end;justify-content:space-between;padding:0 1.6rem .45rem;font-size:.95rem;font-weight:600;letter-spacing:-.01em;direction:ltr}}
.sb .ic{{display:flex;gap:.35rem;align-items:center}}
.pad{{padding-inline:1.25rem}}
.row{{display:flex;align-items:center;gap:.75rem}}
.col{{display:flex;flex-direction:column}}
.grow{{flex:1;min-width:0}}
.h-display{{font-size:1.72rem;line-height:1.18;font-weight:600;letter-spacing:-.022em;margin:0}}
.h-title{{font-size:1.38rem;line-height:1.25;font-weight:600;letter-spacing:-.018em;margin:0}}
.h-sec{{font-size:1.06rem;line-height:1.4;font-weight:600;letter-spacing:-.01em;margin:0}}
.body{{font-size:.94rem;line-height:1.45}}
.lab{{font-size:.875rem;line-height:1.35;font-weight:500}}
.cap{{font-size:.8rem;line-height:1.35;color:var(--ink3)}}
.muted{{color:var(--ink2)}}
.trunc{{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}
.card{{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-card);box-shadow:var(--sh1)}}
.sec{{display:flex;align-items:baseline;justify-content:space-between;margin:1.75rem 1.25rem .7rem}}
.sec a{{font-size:.875rem;font-weight:500;color:var(--em);text-decoration:none}}
.iconbtn{{position:relative;flex:none;width:44px;height:44px;border-radius:999px;display:flex;align-items:center;justify-content:center;color:var(--ink);background:var(--surface);border:1px solid var(--line)}}
.badge{{position:absolute;top:-.2rem;inset-inline-end:-.2rem;min-width:1.15rem;height:1.15rem;padding:0 .3rem;border-radius:999px;background:var(--red);color:#fff;font-size:.6875rem;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid var(--bg)}}
.search{{min-height:3.1rem;flex-wrap:wrap;row-gap:.4rem;padding-block:.45rem!important;border-radius:var(--r-ctl);background:var(--surface);border:1px solid var(--line);box-shadow:var(--sh1);display:flex;align-items:center;gap:.6rem;padding:0 .95rem;color:var(--ink3);font-size:.94rem}}
.search>span:nth-child(2){{flex:1;min-width:7.5em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}}
.search .loc{{margin-inline-start:auto;white-space:nowrap;flex:none;display:flex;align-items:center;gap:.3rem;color:var(--ink);font-weight:500;font-size:.85rem;padding:.35rem .55rem;border-radius:9px;background:var(--surface2);border:1px solid var(--line)}}
.btn{{white-space:nowrap;height:3rem;border-radius:var(--r-ctl);display:flex;align-items:center;justify-content:center;gap:.5rem;font-size:.95rem;font-weight:600;text-decoration:none;border:0}}
.btn.pri{{background:var(--em);color:#fff}}
.btn.sec{{background:var(--surface);color:var(--em);border:1px solid var(--line2)}}
.btn.ghost{{background:transparent;color:var(--em)}}
.btn.dan{{background:var(--surface);color:var(--err);border:1px solid #F1C9C6}}
.btn.dis{{background:var(--sunken);color:var(--dis)}}
.btn.wa{{background:{t['wa']};color:#0B2A17}}
.chip{{height:2.25rem;padding:0 .85rem;border-radius:var(--r-chip);display:inline-flex;align-items:center;gap:.4rem;font-size:.875rem;font-weight:500;white-space:nowrap;background:var(--surface);color:var(--ink);border:1px solid var(--line)}}
.chip.on{{background:var(--emt);color:var(--emi);border-color:var(--emt2)}}
.chips{{display:flex;gap:.5rem;overflow:hidden;padding:0 1.25rem}}
.seg{{display:flex;background:var(--sunken);border-radius:12px;padding:3px}}
.seg span{{flex:1;display:flex;align-items:center;justify-content:center;gap:.3rem;text-align:center;padding:.5rem .4rem;border-radius:9px;font-size:.875rem;font-weight:500;color:var(--ink2);white-space:nowrap}}
.seg span.on{{background:var(--surface);color:var(--ink);box-shadow:0 1px 2px rgba(20,30,25,.08)}}
.tabs{{position:fixed;left:0;right:0;bottom:0;z-index:5;background:rgba(255,255,255,.97);border-top:1px solid var(--line);display:flex;padding:.45rem .25rem 1.45rem}}
.tabs a{{flex:1;display:flex;flex-direction:column;align-items:center;gap:.2rem;font-size:.75rem;font-weight:500;color:var(--ink3);text-decoration:none}}
.tabs a.on{{color:var(--em);font-weight:600}}
.tabs a .tb{{position:relative}}
.slot{{min-width:4.4rem;padding:.5rem .55rem .45rem;border-radius:var(--r-slot);background:var(--surface);border:1px solid var(--emt2);display:flex;flex-direction:column;align-items:center;gap:.05rem}}
.slot b{{font-size:.98rem;font-weight:600;color:var(--emi);letter-spacing:-.01em}}
.slot i{{font-style:normal;font-size:.75rem;color:var(--ink3)}}
.slot.off{{background:var(--surface2);border-color:var(--line);border-style:dashed}}
.slot.off b{{color:var(--dis);text-decoration:line-through;font-weight:500}}
.slot.sel{{background:var(--em);border-color:var(--em)}}
.slot.sel b,.slot.sel i{{color:#fff}}
.logo{{flex:none;display:flex;align-items:center;justify-content:center;border-radius:12px;background:var(--surface);border:1px solid var(--line);overflow:hidden;font-weight:600;color:var(--emi)}}
.logo.mono{{background:var(--emt);border-color:var(--emt2)}}
.av{{flex:none;border-radius:999px;display:flex;align-items:center;justify-content:center;font-weight:600;color:var(--emi);background:var(--emt);border:2px solid var(--surface);overflow:hidden}}
.dot{{width:.5rem;height:.5rem;border-radius:999px;background:var(--red);flex:none}}
.pill{{display:inline-flex;align-items:center;gap:.3rem;padding:.2rem .5rem;border-radius:7px;font-size:.75rem;font-weight:500;background:var(--surface2);color:var(--ink2);border:1px solid var(--line);max-width:100%}}
.pill.em{{background:var(--emt);color:var(--emi);border-color:var(--emt2)}}
.pill.warn{{background:var(--warnbg);color:var(--warn);border-color:#F2DFAE}}
.pill.red{{background:var(--redt);color:#A51C20;border-color:#F5C9CB}}
.list{{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-card);box-shadow:var(--sh1);margin:0 1.25rem}}
.li{{display:flex;align-items:center;gap:.8rem;padding:.85rem 1rem;border-top:1px solid var(--line)}}
.li:first-child{{border-top:0}}
.ticket{{position:relative;display:flex;border-radius:var(--r-card);overflow:hidden;box-shadow:var(--sh2);margin:0 1.25rem}}
.ticket .stub{{background:var(--em);color:#fff;width:5.6rem;flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:1rem .4rem;gap:.05rem}}
.ticket .stub small{{font-size:.75rem;letter-spacing:.08em;text-transform:uppercase;color:#BFD6CD;font-weight:500}}
.ticket .stub strong{{font-size:2rem;line-height:1;font-weight:600;letter-spacing:-.02em}}
.ticket .main{{flex:1;min-width:0;background:var(--surface);padding:1rem 1.05rem;border:1px solid var(--line);border-inline-start:0;border-radius:0 var(--r-card) var(--r-card) 0}}
[dir=rtl] .ticket .main{{border-radius:var(--r-card) 0 0 var(--r-card)}}
.ticket .perf{{position:absolute;top:0;bottom:0;inset-inline-start:5.6rem;width:0;border-inline-start:2px dashed rgba(255,255,255,.0)}}
.ticket .notch{{position:absolute;inset-inline-start:calc(5.6rem - .55rem);width:1.1rem;height:1.1rem;border-radius:999px;background:var(--bg)}}
.ticket .notch.t{{top:-.55rem}} .ticket .notch.b{{bottom:-.55rem}}
.dates{{display:flex;justify-content:space-between;padding:0 1rem}}
.dates .d{{width:2.8rem;display:flex;flex-direction:column;align-items:center;gap:.3rem}}
.dates .d small{{font-size:.75rem;color:var(--ink3);font-weight:500;text-transform:uppercase;letter-spacing:.04em}}
.dates .d b{{width:2.6rem;height:2.6rem;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:1.02rem;font-weight:600}}
.dates .d.on b{{background:var(--em);color:#fff;box-shadow:0 2px 8px rgba(6,61,48,.25)}}
.dates .d .tick{{width:.3rem;height:.3rem;border-radius:999px;background:transparent}}
.dates .d.today .tick{{background:var(--red)}}
.sk{{background:linear-gradient(90deg,#E6EBE9,#EEF2F0,#E6EBE9);border-radius:8px}}
.kbd{{position:fixed;z-index:6;left:0;right:0;bottom:0;height:18.2rem;background:#D3D8D6;border-top:1px solid #C3C9C6;display:flex;align-items:center;justify-content:center;color:#6B7572;font-size:.8rem}}
.label-strip{{position:fixed;left:0;right:0;bottom:0;display:none}}
"""

def _svg_file(path, size, color):
  s = open(path).read()
  s = re.sub(r'<svg[^>]*>', f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 256 256" fill="{color}" aria-hidden="true" style="flex:none;display:block">', s, count=1)
  return s

def ph(name, size=22, color="currentColor", w="regular"):
  f = f"{PH}/{w}/{name}{'' if w=='regular' else '-'+w}.svg"
  return _svg_file(f, size, color)

# Custom sports set on Phosphor's 256 grid and regular weight (stroke 16, round caps and joins).
SPORTS = {
 "padel": '<path d="M128 24c-37 0-66 27-66 64 0 26 13 46 32 58l10 6v28h48v-28l10-6c19-12 32-32 32-58 0-37-29-64-66-64z"/><path d="M104 180v28a24 24 0 0 0 48 0v-28"/><circle cx="104" cy="76" r="9" fill="currentColor" stroke="none"/><circle cx="152" cy="76" r="9" fill="currentColor" stroke="none"/><circle cx="128" cy="104" r="9" fill="currentColor" stroke="none"/><circle cx="104" cy="128" r="9" fill="currentColor" stroke="none"/><circle cx="152" cy="128" r="9" fill="currentColor" stroke="none"/>',
 "tennis": '<circle cx="128" cy="128" r="96"/><path d="M60 60c34 34 34 102 0 136M196 60c-34 34-34 102 0 136"/>',
 "football": '<circle cx="128" cy="128" r="96"/><path d="M128 88l38 28-14 44h-48l-14-44z"/><path d="M128 88V34M166 116l50-16M152 160l30 44M104 160l-30 44M90 116l-50-16"/>',
 "basketball": '<circle cx="128" cy="128" r="96"/><path d="M32 128h192M128 32v192"/><path d="M60 60c26 18 40 42 40 68s-14 50-40 68M196 60c-26 18-40 42-40 68s14 50 40 68"/>',
 "volleyball": '<circle cx="128" cy="128" r="96"/><path d="M128 32c-28 30-28 66 0 96M128 128c40 4 70 26 82 52M128 128c-26 30-60 42-94 38"/><path d="M60 62c28 4 52 22 68 66M224 116c-28-4-60 4-96 12M88 214c4-30 20-58 40-86"/>',
 "squash": '<ellipse cx="112" cy="88" rx="56" ry="66"/><path d="M134 150l42 82"/><path d="M76 70h72M70 100h84M84 130h56M112 26v122"/><circle cx="200" cy="64" r="16"/>',
 "badminton": '<path d="M100 196l-28-148h112l-28 148"/><path d="M128 48v148M86 120h84M78 84h100"/><path d="M96 196h64v4a32 32 0 0 1-64 0z"/>',
 "tabletennis": '<circle cx="110" cy="110" r="70"/><path d="M160 160l50 50"/><path d="M196 196l16 16" stroke-width="28"/><circle cx="204" cy="56" r="18"/>',
}
SPORT_NAME = {"padel": "Padel", "tennis": "Tennis", "football": "Football", "basketball": "Basketball", "volleyball": "Volleyball",
              "squash": "Squash", "badminton": "Badminton", "tabletennis": "Table tennis"}

def sport(name, size=22, color="currentColor", label=None):
  a = f'role="img" aria-label="{label}"' if label else 'aria-hidden="true"'
  return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 256 256" fill="none" stroke="{color}" '
          f'stroke-width="16" stroke-linecap="round" stroke-linejoin="round" {a} style="flex:none;display:block">{SPORTS[name]}</svg>')

def page(title, body, scale=1.0, rtl=False, lang="en", extra=""):
  return f'''<!doctype html><html lang="{lang}" dir="{'rtl' if rtl else 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title><style>{css(scale, rtl)}{extra}</style></head><body>{body}</body></html>'''

def statusbar():
  return ('<div class="sb"><span class="num">9:41</span><span class="ic">'
          '<svg width="18" height="11" viewBox="0 0 18 11"><rect x="0" y="7" width="3" height="4" rx="1" fill="#141E19"/><rect x="5" y="5" width="3" height="6" rx="1" fill="#141E19"/><rect x="10" y="2.5" width="3" height="8.5" rx="1" fill="#141E19"/><rect x="15" y="0" width="3" height="11" rx="1" fill="#141E19"/></svg>'
          '<svg width="26" height="12" viewBox="0 0 26 12"><rect x=".5" y=".5" width="22" height="11" rx="3" fill="none" stroke="#141E19" opacity=".4"/><rect x="2" y="2" width="16" height="8" rx="2" fill="#141E19"/><rect x="23.5" y="4" width="2" height="4" rx="1" fill="#141E19" opacity=".4"/></svg>'
          '</span></div>')

TABS_IN = [("home", "house"), ("courts", "court-basketball"), ("games", "users-three"), ("bookings", "calendar-blank"), ("profile", "user-circle")]
TABS_OUT = [("home", "house"), ("courts", "court-basketball"), ("games", "users-three"), ("signin", "user-circle")]

def tabbar(active, L, signed_in=True, unread=None):
  items = []
  for k, icon in (TABS_IN if signed_in else TABS_OUT):
    on = k == active
    ic = ph(icon, 25, "currentColor", "fill" if on else "regular")
    items.append(f'<a class="{"on" if on else ""}"><span class="tb">{ic}</span><span>{L[k]}</span></a>')
  return f'<nav class="tabs" aria-label="{L["main"]}">{"".join(items)}</nav>'

def logo_compact(white=False, scale=1.0):
  # standards v1.2 §1-2: the canonical emblem (public/brand/matchslot-emblem-light.png, unaltered), the name MatchSlot in
  # text and the official slogan FIND • BOOK • PLAY with #FF0000 separators. A+ amendment (for approval): emblem 100 -> 64
  # and name 30 -> 24 on the phone Home; the slogan stays at the standard's 12 px (legible on real phones), 0.18 em.
  # The lockup is brand artwork: fixed pixel sizes, not scaled by the phone's text size (the rest of the screen is).
  ink = "#FFFFFF" if white else "var(--em)"
  sep = '<span style="display:inline-block;width:.3em;height:.3em;border-radius:9px;background:#FF0000;margin:0 .34em 0 .16em;vertical-align:.14em"></span>'
  return (f'<div class="row" style="gap:.6rem"><img src="{ASSETS}/emblem-light.png" alt="" style="height:{64*scale}px;width:auto;display:block;flex:none">'
          f'<div class="col" style="gap:5px"><span style="font-size:{24*scale}px;font-weight:700;letter-spacing:-.015em;color:{ink};line-height:1">MatchSlot</span>'
          f'<span style="font-size:{12*scale}px;font-weight:600;letter-spacing:.18em;color:{ink};line-height:1;white-space:nowrap">FIND{sep}BOOK{sep}PLAY</span></div></div>')

def club_logo(c, size=3, extra=""):
  if c.get("logo"):
    return f'<div class="logo" style="width:{size}rem;height:{size}rem;{extra}">{c["logo"]}</div>'
  return f'<div class="logo mono" style="width:{size}rem;height:{size}rem;font-size:{size*0.34}rem;{extra}">{c["mono"]}</div>'

PLAYER_PHOTOS = False   # profile photos are paused today (photo_uploads_paused); the "photos" variant shows them on

def avatar(initials, size=2.2, photo=None):
  if photo and PLAYER_PHOTOS:
    return f'<div class="av" style="width:{size}rem;height:{size}rem;background:{photo}"></div>'
  return f'<div class="av" style="width:{size}rem;height:{size}rem;font-size:{size*0.36}rem">{initials}</div>'
