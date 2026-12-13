import re, html, pathlib
PH="/tmp/phos/package/assets"
def ph(name, w="regular"):
    s=open(f"{PH}/{w}/{name}{'' if w=='regular' else '-'+w}.svg").read()
    return re.sub(r'<svg[^>]*>', '', s).replace('</svg>','')
def svg(inner, size, color, vb="0 0 24 24"):
    return f'<svg width="{size}" height="{size}" viewBox="{vb}" style="color:{color}" fill="none">{inner}</svg>'
def st(c, w=1.75): return f'fill="none" stroke="currentColor" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"'
S=st(None); N='fill="none" stroke="currentColor" stroke-width="1.5"'; NET='fill="none" stroke="currentColor" stroke-width="2.3"'
court={
 "padel":f'<rect {N} x="4" y="2.5" width="16" height="19" rx="1"/><line {NET} x1="4" y1="12" x2="20" y2="12"/><line {N} x1="4" y1="7.5" x2="20" y2="7.5"/><line {N} x1="4" y1="16.5" x2="20" y2="16.5"/><line {N} x1="12" y1="7.5" x2="12" y2="16.5"/>',
 "tennis":f'<rect {N} x="3" y="2.5" width="18" height="19" rx="1"/><line {N} x1="5.5" y1="2.5" x2="5.5" y2="21.5"/><line {N} x1="18.5" y1="2.5" x2="18.5" y2="21.5"/><line {NET} x1="3" y1="12" x2="21" y2="12"/><line {N} x1="5.5" y1="7" x2="18.5" y2="7"/><line {N} x1="5.5" y1="17" x2="18.5" y2="17"/><line {N} x1="12" y1="7" x2="12" y2="17"/>',
 "football":f'<rect {N} x="3" y="2.5" width="18" height="19" rx="1"/><line {N} x1="3" y1="12" x2="21" y2="12"/><circle {N} cx="12" cy="12" r="3"/><rect {N} x="8" y="2.5" width="8" height="3.5"/><rect {N} x="8" y="18" width="8" height="3.5"/>',
 "basketball":f'<rect {N} x="3" y="2.5" width="18" height="19" rx="1"/><line {N} x1="3" y1="12" x2="21" y2="12"/><circle {N} cx="12" cy="12" r="2.5"/><rect {N} x="9" y="2.5" width="6" height="5"/><rect {N} x="9" y="16.5" width="6" height="5"/>',
 "volleyball":f'<rect {N} x="4" y="3" width="16" height="18" rx="1"/><line {NET} x1="4" y1="12" x2="20" y2="12"/><line {N} x1="4" y1="9" x2="20" y2="9"/><line {N} x1="4" y1="15" x2="20" y2="15"/>',
 "squash":f'<rect {N} x="4" y="2.5" width="16" height="19" rx="1"/><line {NET} x1="4" y1="4.5" x2="20" y2="4.5"/><line {N} x1="4" y1="12.5" x2="20" y2="12.5"/><line {N} x1="12" y1="12.5" x2="12" y2="21.5"/><rect {N} x="4" y="12.5" width="4" height="4"/><rect {N} x="16" y="12.5" width="4" height="4"/>',
 "badminton":f'<rect {N} x="4" y="2.5" width="16" height="19" rx="1"/><line {NET} x1="4" y1="12" x2="20" y2="12"/><line {N} x1="4" y1="9.5" x2="20" y2="9.5"/><line {N} x1="4" y1="14.5" x2="20" y2="14.5"/><line {N} x1="12" y1="2.5" x2="12" y2="9.5"/><line {N} x1="12" y1="14.5" x2="12" y2="21.5"/>',
 "table_tennis":f'<rect {N} x="3" y="6" width="18" height="12" rx="1"/><line {NET} x1="12" y1="4.5" x2="12" y2="19.5"/><line {N} x1="3" y1="12" x2="21" y2="12"/>',
}
F='fill="currentColor"'
equip={
 "padel":f'<rect {S} x="4.5" y="2.5" width="10" height="12" rx="5"/><path {S} d="M9.5 14.5v3.2M8.3 17.7h2.4l.4 3.8H7.9z"/><circle cx="7.6" cy="6.6" r=".75" {F}/><circle cx="11.4" cy="6.6" r=".75" {F}/><circle cx="9.5" cy="9.4" r=".75" {F}/><circle {S} cx="18.5" cy="17.5" r="2.3"/>',
 "tennis":f'<circle {S} cx="12" cy="12" r="8.5"/><path {S} d="M5.2 6.8c3.3 2.4 3.3 8 0 10.4M18.8 6.8c-3.3 2.4-3.3 8 0 10.4"/>',
 "football":f'<circle {S} cx="12" cy="12" r="8.5"/><path {S} d="m12 8.2 3.4 2.5-1.3 4h-4.2l-1.3-4zM12 8.2V3.6M15.4 10.7l4.3-1.4M14.1 14.7l2.7 3.6M9.9 14.7l-2.7 3.6M8.6 10.7 4.3 9.3"/>',
 "basketball":f'<circle {S} cx="12" cy="12" r="8.5"/><path {S} d="M3.5 12h17M12 3.5v17M6 6c2.6 2.4 2.6 9.6 0 12M18 6c-2.6 2.4-2.6 9.6 0 12"/>',
 "volleyball":f'<circle {S} cx="12" cy="12" r="8.5"/><path {S} d="M12 12V3.5M12 12l7.4 4.3M12 12l-7.4 4.3M12 3.5c-3.6 2-5.6 6.5-4.6 11.2M19.4 16.3c-.4-4.1-3.3-8.1-7.9-9.6M4.6 16.3c3.7 1.7 8.6 1.3 12.1-2"/>',
 "squash":f'<ellipse {S} cx="10" cy="7.5" rx="4.2" ry="5.5" transform="rotate(-30 10 7.5)"/><path fill="none" stroke="currentColor" stroke-width="1" d="M7.4 5.2l5.3 4.2M8.2 9.8l3.6-5.6"/><path {st(None,2.1)} d="m12.6 12.2 1.6 2.8M13.4 14.2l3.6 6.2"/><circle cx="18.6" cy="6" r="1.6" {F}/>',
 "badminton":f'<path {S} d="M9.2 13.8 5 4.5M12 13.3V3.8M14.8 13.8 19 4.5M5 4.5c2.3 1 4.6 1.3 7 1.3s4.7-.3 7-1.3M7.2 9.5c1.6.5 3.2.7 4.8.7s3.2-.2 4.8-.7"/><path {S} d="M8.6 13.8h6.8v1.4a3.4 3.4 0 0 1-6.8 0z"/>',
 "table_tennis":f'<circle cx="10" cy="10" r="6.5" {F}/><path {st(None,3)} d="m14.8 14.8 4.2 4.2"/><circle {S} cx="19" cy="5" r="1.7"/>',
}
phs={"tennis":"tennis-ball","football":"soccer-ball","basketball":"basketball","volleyball":"volleyball","table_tennis":"ping-pong","squash":"racquet"}
names={"padel":"Padel","tennis":"Tennis","football":"Football","basketball":"Basketball","volleyball":"Volleyball","squash":"Squash","badminton":"Badminton","table_tennis":"Table tennis"}
s18=st(None,1.8)
cur_ui={
 "Home":f'<path {s18} d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
 "Courts":f'<rect {s18} x="4" y="3" width="16" height="18" rx="1.5"/><line {s18} x1="4" y1="12" x2="20" y2="12"/><line {s18} x1="12" y1="7" x2="12" y2="17"/>',
 "Games":f'<circle {s18} cx="8" cy="8" r="3"/><circle {s18} cx="16.5" cy="8" r="3"/><path {s18} d="M2.5 19c.6-3 2.7-4.6 5.5-4.6s4.9 1.6 5.5 4.6M13.5 14.6c.9-.2 2-.2 3-.2 2.8 0 4.9 1.6 5.5 4.6"/>',
 "Bookings":f'<rect {s18} x="3.5" y="5" width="17" height="15.5" rx="2"/><path {s18} d="M3.5 10h17M8 3v4M16 3v4"/>',
 "Profile":f'<circle {s18} cx="12" cy="8.5" r="4"/><path {s18} d="M4 21c1.2-4 4.3-6 8-6s6.8 2 8 6"/>',
 "Bell":f'<path {s18} d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z"/><path {s18} d="M10 20a2 2 0 0 0 4 0"/>',
 "Messages":f'<path {s18} d="M4 5h16v11H9l-5 4z"/>',
 "Coach":f'<circle {s18} cx="12" cy="7.5" r="3.5"/><path {s18} d="M5 21c.8-4 3.5-6.5 7-6.5s6.2 2.5 7 6.5M12 14.5v3"/>',
 "Search":f'<circle {s18} cx="10.5" cy="10.5" r="6"/><path {s18} d="m15 15 5 5"/>',
 "Map":f'<path {s18} d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21Z"/><circle {s18} cx="12" cy="9.5" r="2.5"/>',
 "Filter":'',
}
W='stroke="#fff"'
SF='stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"'
own_fill={
 "Home":f'<path {SF} fill="currentColor" d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
 "Courts":f'<rect {SF} fill="currentColor" x="4" y="3" width="16" height="18" rx="1.5"/><path fill="none" {W} stroke-width="1.75" stroke-linecap="round" d="M6.5 12h11M12 7v10"/>',
 "Games":f'<circle {SF} fill="currentColor" cx="8" cy="8" r="3"/><circle {SF} fill="currentColor" cx="16.5" cy="8" r="3"/><path {SF} fill="currentColor" d="M2.5 19c.6-3 2.7-4.6 5.5-4.6s4.9 1.6 5.5 4.6zM13.5 14.6c.9-.2 2-.2 3-.2 2.8 0 4.9 1.6 5.5 4.6h-7.4"/>',
 "Bookings":f'<rect {SF} fill="currentColor" x="3.5" y="5" width="17" height="15.5" rx="2"/><path fill="none" {W} stroke-width="1.75" d="M3.5 10h17"/><path {S} d="M8 3v4M16 3v4"/>',
 "Profile":f'<circle {SF} fill="currentColor" cx="12" cy="8.5" r="4"/><path {SF} fill="currentColor" d="M4 21c1.2-4 4.3-6 8-6s6.8 2 8 6z"/>',
}
ph_ui={"Home":"house-simple","Courts":"squares-four","Games":"users-three","Bookings":"calendar-blank","Profile":"user","Bell":"bell","Messages":"chat-teardrop","Coach":"chalkboard-teacher","Search":"magnifying-glass","Map":"map-trifold","Filter":"sliders-horizontal"}
EM="#063D30"; RED="#FF0000"; MUTED="#4A5450"
def cell(content, label=""): return f'<div class="cell">{content}<div class="lab">{html.escape(label)}</div></div>'
out=['<section><h2>1. Sports: court plans (current) vs equipment pictograms (proposed), at the sizes the app uses</h2>',
 '<p class="note">Sizes: 16 (game card line), 20 (chips and filters), 24 (lists), 28 (club page). Red is the current mark colour; emerald is Direction B. Phosphor (MIT) has tennis, football, basketball, volleyball, table tennis and a generic racquet, but <b>no padel, squash or badminton</b>, so the sports set must be our own either way.</p>',
 '<table><tr><th></th>'+''.join(f'<th>{names[k]}</th>' for k in court)+'</tr>']
for title, src, color, sizes in [("Current: court plan, red", court, RED, [16,20,24,28]),("Proposed: equipment, red (A)", equip, RED, [16,20,24,28]),("Proposed: equipment, emerald (B)", equip, EM, [16,20,24,28])]:
    out.append(f'<tr><td class="rowh">{title}</td>'+''.join('<td>'+''.join(svg(src[k], sz, color) for sz in sizes)+'</td>' for k in court)+'</tr>')
out.append('<tr><td class="rowh">Phosphor regular (for comparison)</td>'+''.join('<td>'+(''.join(f'<svg width="{sz}" height="{sz}" viewBox="0 0 256 256" style="color:{EM}" fill="currentColor">{ph(phs[k])}</svg>' for sz in [16,20,24,28]) if k in phs else '<span class="miss">none</span>')+'</td>' for k in court)+'</tr>')
out.append('<tr><td class="rowh">In a chip (20 px, as the Courts and Games filters)</td>'+''.join(f'<td><span class="chip">{svg(equip[k],20,RED)} {names[k]}</span><br><span class="chip">{svg(court[k],20,RED)} {names[k]}</span></td>' for k in court)+'</tr>')
out.append('<tr><td class="rowh">On the dark ticket chip (16 px)</td>'+''.join(f'<td><span class="dchip">{svg(equip[k],16,"#fff")} {names[k]}</span></td>' for k in court)+'</tr></table></section>')
out.append('<section><h2>2. Navigation and common icons: inactive / active</h2><p class="note">24 px, as in the tab bar. Current: outline only; active = heavier stroke (2.1) + emerald + red bar. Proposed own set: same outlines at 1.75, active = filled. Phosphor: regular / fill pairs. MatchSlot has <b>no filter icon</b> today (filters are chips).</p><table><tr><th></th>'+''.join(f'<th>{k}</th>' for k in ph_ui)+'</tr>')
out.append('<tr><td class="rowh">Current (inactive / active)</td>'+''.join('<td>'+(svg(cur_ui[k],24,MUTED)+svg(cur_ui[k].replace('stroke-width="1.8"','stroke-width="2.1"'),24,EM) if cur_ui[k] else '<span class="miss">none</span>')+'</td>' for k in ph_ui)+'</tr>')
out.append('<tr><td class="rowh">Proposed own (outline / fill)</td>'+''.join('<td>'+(svg(cur_ui[k].replace('stroke-width="1.8"','stroke-width="1.75"'),24,MUTED)+svg(own_fill.get(k, cur_ui[k].replace('stroke-width="1.8"','stroke-width="2"')),24,EM) if cur_ui[k] else '<span class="miss">to draw</span>')+'</td>' for k in ph_ui)+'</tr>')
out.append('<tr><td class="rowh">Phosphor (regular / fill)</td>'+''.join(f'<td><svg width="24" height="24" viewBox="0 0 256 256" style="color:{MUTED}" fill="currentColor">{ph(ph_ui[k])}</svg><svg width="24" height="24" viewBox="0 0 256 256" style="color:{EM}" fill="currentColor">{ph(ph_ui[k],"fill")}</svg></td>' for k in ph_ui)+'</tr></table>')
def bar(kind):
    items=["Home","Courts","Games","Bookings","Profile"]; cells=[]
    for i,k in enumerate(items):
        on=i==1
        if kind=="cur": ic=svg(cur_ui[k].replace('stroke-width="1.8"','stroke-width="2.1"') if on else cur_ui[k],24,EM if on else MUTED)
        elif kind=="own": ic=svg(own_fill[k],24,EM) if on else svg(cur_ui[k].replace('stroke-width="1.8"','stroke-width="1.75"'),24,MUTED)
        else: ic=f'<svg width="24" height="24" viewBox="0 0 256 256" style="color:{EM if on else MUTED}" fill="currentColor">{ph(ph_ui[k],"fill" if on else "regular")}</svg>'
        ind='<div class="ind"></div>' if on and kind!="ph" else '<div class="ind off"></div>'
        cells.append(f'<div class="tab">{ind}{ic}<div class="tl" style="color:{EM if on else MUTED};font-weight:{600 if on else 500}">{k}</div></div>')
    return '<div class="bar">'+''.join(cells)+'</div>'
out.append('<div class="bars"><div><h3>Current tab bar</h3>'+bar("cur")+'</div><div><h3>Own set, filled active (A keeps the red bar)</h3>'+bar("own")+'</div><div><h3>Phosphor regular / fill (B: no red bar)</h3>'+bar("ph")+'</div></div></section>')
css='''body{font-family:Inter,system-ui,sans-serif;margin:24px;color:#0F1512;background:#fff}h1{font-size:22px}h2{font-size:17px;margin-top:28px}h3{font-size:13px;font-weight:600;margin:6px 0}
.note{font-size:13px;color:#4A5450;max-width:1100px}table{border-collapse:collapse;font-size:12px}th{font-weight:600;padding:6px 8px;text-align:center}td{border-top:1px solid #E6E8E5;padding:8px;text-align:center;vertical-align:middle}
td svg{margin:0 3px;vertical-align:middle}.rowh{text-align:left;font-weight:600;max-width:170px;color:#333}.miss{color:#999;font-style:italic}
.chip{display:inline-flex;align-items:center;gap:6px;border:1px solid #E6E8E5;border-radius:999px;padding:6px 10px;margin:2px;font-size:13px;white-space:nowrap}
.dchip{display:inline-flex;align-items:center;gap:5px;background:#0B3A2C;color:#fff;border-radius:999px;padding:4px 9px;font-size:12px;white-space:nowrap;}
.bars{display:flex;gap:24px;margin-top:16px}.bar{display:flex;width:390px;border-top:1px solid #E6E8E5;padding-top:8px;background:#fff}.tab{flex:1;display:flex;flex-direction:column;align-items:center;position:relative}
.ind{position:absolute;top:-9px;width:28px;height:3px;border-radius:2px;background:#FF0000}.ind.off{background:transparent}.tl{font-size:11px;margin-top:3px}'''
page=f'<!DOCTYPE html><html><head><meta charset="utf-8"><title>MatchSlot icon alternatives</title><style>{css}</style></head><body><h1>MatchSlot icon alternatives (Aux, 13 Dec): actual in-app sizes</h1><p class="note">Drawn at the app\'s real sizes, from the app\'s own SVG paths (current) and the visual-lab branch (proposed). The launcher logo is unchanged and not shown. Android notification icon: options A/B/C on a separate sheet; C recommended, not chosen.</p>{"".join(out)}</body></html>'
open("icon-sheet.html","w").write(page)
