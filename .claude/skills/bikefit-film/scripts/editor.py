#!/usr/bin/env python3
"""Edytor punktów: klatka z filmu z punktami ciała do poprawienia ręcznie (strona HTML, działa na telefonie).

  editor.py <film> <katalog> [--pos N] [--frame dol|przod|gora] [--out PLIK]

<katalog> to wynik analyze.js. Strona pokazuje klatkę z punktami modelu, liczy kąty na żywo i daje przycisk „Kopiuj
punkty” — użytkownik wkleja wynik w rozmowie, a picture.py przyjmuje go przez --points. Domyślnie klamki, pedał na dole.
Zapis: <katalog>/edytor.html (opublikuj jako artefakt albo wyślij plik).
"""
import base64, io, json, os, subprocess, sys

PTS = [("shoulder", "bark"), ("elbow", "łokieć"), ("wrist", "nadgarstek"), ("hip", "biodro"), ("knee", "kolano"),
       ("ankle", "kostka"), ("heel", "pięta"), ("toe", "palce"), ("pedal", "oś pedału"), ("bb", "suport")]


def main():
    a, pos, opt = sys.argv[1:], [], {}
    i = 0
    while i < len(a):
        if a[i].startswith("--") and i + 1 < len(a):
            opt[a[i][2:]] = a[i + 1]; i += 2
        else:
            pos.append(a[i]); i += 1
    if len(pos) != 2:
        sys.exit(__doc__)
    film, d = pos
    R = json.load(open(os.path.join(d, "result.json"), encoding="utf8"))
    K = json.load(open(os.path.join(d, "keyframes.json"), encoding="utf8"))
    P = R["positions"]
    pi = int(opt["pos"]) - 1 if "pos" in opt else next((k for k, p in enumerate(P) if p["kind"] == "hoods"), 0)
    frame = opt.get("frame", "dol")
    job = next((j for j in K if j["file"].startswith(f"{pi + 1}-") and j["file"].endswith(f"-{frame}.png")), None)
    if not job:
        sys.exit(f"Brak klatki {pi + 1}-…-{frame}.png w keyframes.json")
    w = job["w"]
    # czysta klatka (bez rysunku z klatek kontrolnych), w rozmiarze klatek kontrolnych
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", str(job["t"]), "-i", film, "-frames:v", "1",
                          "-vf", f"scale={w}:-2", "-q:v", "3", "-f", "image2pipe", "-vcodec", "mjpeg", "-"], capture_output=True).stdout
    if not raw:
        sys.exit("ffmpeg nie wyciągnął klatki")
    from PIL import Image
    im = Image.open(io.BytesIO(raw)); W, H = im.size
    pts = {k: [round(job["pts"][k]["x"], 1), round(job["pts"][k]["y"], 1)] for k, _ in PTS if k in job["pts"]}
    if job.get("crank"):
        pts["bb"] = [round(job["crank"]["cx"], 1), round(job["crank"]["cy"], 1)]
    M = P[pi]["m"]
    norm = {k: {"range": M[k].get("range"), "w": M[k].get("w"), "avg": round(M[k]["v"], 1)} for k in ("kneeBottom", "torso", "shoulder", "elbow") if k in M}
    ac = P[pi].get("ankleCircle")
    data = {
        "title": f"{P[pi]['name']} · {'pedał na dole' if frame == 'dol' else 'pedał u góry' if frame == 'gora' else 'korba z przodu'}",
        "frame": job["file"], "t": job["t"], "w": W, "h": H, "pts": pts, "names": dict(PTS), "order": [k for k, _ in PTS if k in pts],
        "crankR": job["crank"]["r"] if job.get("crank") else None,
        "ankleCircle": [ac["cx"], ac["cy"], ac["r"]] if ac else None, "norm": norm, "phase": frame,
        "img": "data:image/jpeg;base64," + base64.b64encode(raw).decode(),
    }
    html = TEMPLATE.replace("/*DATA*/null", json.dumps(data, ensure_ascii=False))
    out = opt.get("out") or os.path.join(d, "edytor.html")
    open(out, "w", encoding="utf8").write(html)
    print(out)


TEMPLATE = r"""<!DOCTYPE html>
<html lang="pl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Punkty na klatce</title>
<meta name="claude:search" content="Edytor punktów ciała na klatce z filmu z jazdy na rowerze. Przeciąga się albo stawia punkty (bark, łokieć, biodro, kolano, kostka, pięta, palce, oś pedału, suport), a kąty bike fitu liczą się na żywo. Ciemna strona z dużym zdjęciem, lupą i przyciskiem kopiowania punktów.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root{color-scheme:dark;--bg:#111317;--card:#1b1e24;--ink:#eceef1;--mut:#9aa0a8;--line:#2c3038;--ok:#2ec27e;--warn:#e0a800;--bad:#e5534b;--acc:#ff9f43;--sel:#4dabf7}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 Inter,system-ui,sans-serif;overflow-x:clip}
button{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:10px;min-height:44px;padding:0 14px;cursor:pointer}
button:focus-visible{outline:2px solid var(--sel);outline-offset:2px}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style></head><body>
<style>
header{padding:14px 16px 6px}h1{font-size:22px;line-height:1.1;margin:0}header p{margin:4px 0 0;color:var(--mut);font-size:14px}
#stage{position:relative;background:#000;touch-action:none;user-select:none;-webkit-user-select:none}
#svg{display:block;width:100%;height:auto;max-height:72vh;touch-action:none}
#loupe{position:absolute;left:8px;top:8px;width:132px;height:132px;border-radius:12px;border:2px solid #fff;display:none;background:#000;box-shadow:0 4px 18px #0008}
.bar{display:flex;flex-wrap:wrap;gap:8px;padding:10px 16px}
.chips button{min-height:40px;padding:0 12px;border-radius:999px}
.chips button.on{background:var(--sel);border-color:var(--sel);color:#06121d;font-weight:700}
.chips button.ed::after{content:" •";color:var(--acc)}
#hint{padding:0 16px;color:var(--mut);font-size:14px}
</style>
<header><h1 id="ttl">Punkty na klatce</h1><p>Wybierz punkt, potem stuknij w jego miejsce na zdjęciu albo przeciągnij kółko. Dwa palce — powiększenie, jeden palec na pustym miejscu — przesuwanie.</p></header>
<div id="stage"><svg id="svg" xmlns="http://www.w3.org/2000/svg"></svg><canvas id="loupe" width="264" height="264"></canvas></div>
<div class="bar"><button id="zin" aria-label="Powiększ">＋</button><button id="zout" aria-label="Pomniejsz">－</button><button id="zfoot">Stopa</button><button id="zall">Całość</button><button id="undo">Cofnij</button><button id="reset">Model</button></div>
<div class="bar chips" id="chips"></div>
<p id="hint"></p>
<div class="bar"><button id="nl" aria-label="W lewo">←</button><button id="nu" aria-label="W górę">↑</button><button id="nd" aria-label="W dół">↓</button><button id="nr" aria-label="W prawo">→</button><span style="align-self:center;color:var(--mut);font-size:13px">o ½ piksela</span></div>

<style>
section{padding:6px 16px 18px}h2{font-size:17px;margin:10px 0 8px}
table{width:100%;border-collapse:collapse}td,th{padding:9px 6px;border-bottom:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums}
th{color:var(--mut);font-weight:600;font-size:13px}td:first-child,th:first-child{text-align:left}
.v{font-weight:700;font-size:17px}.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}.m{color:var(--mut);font-size:13px}
textarea{width:100%;height:96px;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:10px;font:13px/1.4 ui-monospace,Menlo,monospace}
#copy{background:var(--acc);border-color:var(--acc);color:#1a0f00;font-weight:700}
</style>
<section><h2>Kąty na tej klatce</h2>
<table><thead><tr><th>kąt</th><th>model</th><th>Twoje punkty</th><th>zmiana</th><th>norma</th></tr></thead><tbody id="tb"></tbody></table>
<p class="m">Kąty z jednej klatki. Na obrazku z zaleceniami są średnie z obrotów — zmiana z tej tabeli pokazuje, o ile model myli się na tym nagraniu.</p></section>
<section><h2>Wyślij poprawki</h2><button id="copy">Kopiuj punkty</button> <span id="cmsg" class="m"></span>
<p class="m">Wklej skopiowany tekst w rozmowie. Jeśli kopiowanie nie działa, zaznacz tekst poniżej.</p><textarea id="out" readonly></textarea></section>

<script>
{
const D=/*DATA*/null;
const NS='http://www.w3.org/2000/svg',svg=document.getElementById('svg'),lp=document.getElementById('loupe'),lc=lp.getContext('2d');
document.getElementById('ttl').textContent='Punkty na klatce — '+D.title;
const model=JSON.parse(JSON.stringify(D.pts));let P=JSON.parse(JSON.stringify(D.pts));
const KEY='fitpts:'+D.frame+':'+D.t;
try{const s=JSON.parse(localStorage.getItem(KEY)||'null');if(s&&s.pts)P=Object.assign(P,s.pts);}catch(e){}
const hot=window.claude?.hot;
let sel='ankle',hist=[],vb=[0,0,D.w,D.h];
const img=new Image();img.src=D.img;
svg.setAttribute('viewBox',vb.join(' '));
const el=(t,a,p)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);(p||svg).appendChild(e);return e;};
el('image',{href:D.img,x:0,y:0,width:D.w,height:D.h});
const G=el('g',{});
const LINES=[['shoulder','elbow'],['elbow','wrist'],['shoulder','hip'],['hip','knee'],['knee','ankle'],['ankle','heel'],['heel','toe'],['toe','ankle'],['bb','pedal']];
const COL={ankle:'#ff9f43',heel:'#74c0fc',toe:'#74c0fc',pedal:'#51cf66',bb:'#dee2e6'};
const ang=(a,b,c)=>{const ux=a[0]-b[0],uy=a[1]-b[1],vx=c[0]-b[0],vy=c[1]-b[1],l=Math.hypot(ux,uy)*Math.hypot(vx,vy);return l?Math.acos(Math.max(-1,Math.min(1,(ux*vx+uy*vy)/l)))*180/Math.PI:NaN;};
const s=Math.sign((P.wrist||P.toe)[0]-P.hip[0])||1;
function angles(Q){
  const o={},h=(...k)=>k.every(x=>Q[x]);
  if(h('hip','knee','ankle'))o.knee=180-ang(Q.hip,Q.knee,Q.ankle);
  if(h('shoulder','hip'))o.torso=Math.atan2(Q.hip[1]-Q.shoulder[1],(Q.shoulder[0]-Q.hip[0])*s)*180/Math.PI;
  if(h('hip','shoulder','elbow'))o.shoulder=ang(Q.hip,Q.shoulder,Q.elbow);
  if(h('shoulder','elbow','wrist'))o.elbow=ang(Q.shoulder,Q.elbow,Q.wrist);
  if(h('shoulder','hip','knee'))o.hip=ang(Q.shoulder,Q.hip,Q.knee);
  if(h('knee','ankle','heel','toe'))o.ankle=ang(Q.knee,Q.ankle,[Q.ankle[0]+Q.toe[0]-Q.heel[0],Q.ankle[1]+Q.toe[1]-Q.heel[1]]);
  if(h('heel','toe'))o.foot=Math.atan2(Q.toe[1]-Q.heel[1],(Q.toe[0]-Q.heel[0])*s)*180/Math.PI;
  if(h('heel','toe','pedal')){const fx=Q.toe[0]-Q.heel[0],fy=Q.toe[1]-Q.heel[1];o.axle=((Q.pedal[0]-Q.heel[0])*fx+(Q.pedal[1]-Q.heel[1])*fy)/(fx*fx+fy*fy)*100;}
  if(h('bb','pedal'))o.crank=((Math.atan2((Q.pedal[0]-Q.bb[0])*s,-(Q.pedal[1]-Q.bb[1]))*180/Math.PI)+360)%360;
  return o;
}
const ROWS=[['knee','Kolano (zgięcie)','kneeBottom'],['torso','Tułów','torso'],['shoulder','Bark','shoulder'],['elbow','Łokieć','elbow'],['hip','Biodro (bark–biodro–kolano)'],['ankle','Kostka (goleń–stopa)'],['foot','Stopa, palce w dół +'],['axle','Oś pedału pod stopą, % od pięty'],['crank','Korba, 180° = na dole']];
const A0=angles(model);
function stat(v,r){if(!r)return'';const lo=r[0]??-1e9,hi=r[1]??1e9;return v>=lo&&v<=hi?'ok':(v>=lo-2&&v<=hi+2?'warn':'bad');}
function table(){
  const A=angles(P),f=x=>x==null||isNaN(x)?'—':Math.round(x)+(x===A.axle||x===A0.axle?'%':'°');
  document.getElementById('tb').innerHTML=ROWS.map(([k,n,nk])=>{const nm=nk&&D.norm[nk],v=A[k],v0=A0[k],dv=v-v0,ph=(k==='knee'&&D.phase!=='dol');
    const r=nm&&!ph?nm.range:null,st=stat(v,r);
    return `<tr><td>${n}${nm&&nm.w?` <span class="m">×${nm.w}</span>`:''}</td><td class="m">${f(v0)}</td><td class="v ${st}">${f(v)}</td><td class="m">${isNaN(dv)?'—':(Math.abs(dv)<0.5?'0':(dv>0?'+':'−')+Math.abs(dv).toFixed(Math.abs(dv)<10?1:0))}</td><td class="m">${r?r[0]+'–'+r[1]:''}</td></tr>`;}).join('');
}
function out(){
  const ch=Object.keys(P).filter(k=>Math.hypot(P[k][0]-model[k][0],P[k][1]-model[k][1])>0.25);
  const o={frame:D.frame,t:D.t,w:D.w,changed:ch,points:Object.fromEntries(Object.entries(P).map(([k,v])=>[k,[+v[0].toFixed(1),+v[1].toFixed(1)]]))};
  document.getElementById('out').value=JSON.stringify(o);
  for(const b of document.querySelectorAll('#chips button'))b.classList.toggle('ed',ch.includes(b.dataset.k));
  try{localStorage.setItem(KEY,JSON.stringify({pts:P}));}catch(e){}
  hot?.snapshot?.(()=>({pts:P,sel}));
}
function draw(){
  const k=vb[2]/svg.clientWidth||1,r=9*k,sw=2.4*k;G.innerHTML='';
  if(D.crankR&&P.bb)el('circle',{cx:P.bb[0],cy:P.bb[1],r:D.crankR,fill:'none',stroke:'#fff','stroke-opacity':.55,'stroke-dasharray':`${6*k} ${5*k}`,'stroke-width':1.6*k},G);
  if(D.ankleCircle)el('circle',{cx:D.ankleCircle[0],cy:D.ankleCircle[1],r:D.ankleCircle[2],fill:'none',stroke:'#ff9f43','stroke-opacity':.35,'stroke-width':1.4*k},G);
  for(const[a,b]of LINES)if(P[a]&&P[b])el('line',{x1:P[a][0],y1:P[a][1],x2:P[b][0],y2:P[b][1],stroke:a==='bb'?'#51cf66':['ankle','heel','toe'].includes(a)?'#74c0fc':'#fff','stroke-width':sw,'stroke-linecap':'round','stroke-opacity':.9},G);
  for(const key of D.order){if(!P[key])continue;const on=key===sel;
    const c=el('circle',{cx:P[key][0],cy:P[key][1],r:on?r*1.25:r,fill:on?'#4dabf7':(COL[key]||'#fff'),'fill-opacity':on?.35:.25,stroke:on?'#4dabf7':(COL[key]||'#fff'),'stroke-width':on?3*k:2*k},G);c.dataset.k=key;
    if(on){el('line',{x1:P[key][0]-r*2,y1:P[key][1],x2:P[key][0]+r*2,y2:P[key][1],stroke:'#4dabf7','stroke-width':1.2*k},G);el('line',{x1:P[key][0],y1:P[key][1]-r*2,x2:P[key][0],y2:P[key][1]+r*2,stroke:'#4dabf7','stroke-width':1.2*k},G);}
    const t=el('text',{x:P[key][0]+r*1.5,y:P[key][1]-r*0.9,fill:'#fff','font-size':13*k,'font-weight':700,stroke:'#000','stroke-width':3*k,'paint-order':'stroke'},G);t.textContent=D.names[key];
  }
  table();out();
}
function chips(){document.getElementById('chips').innerHTML=D.order.map(k=>`<button data-k="${k}" class="${k===sel?'on':''}">${D.names[k]}</button>`).join('');
  document.getElementById('hint').textContent='Wybrany: '+D.names[sel]+' — stuknij jego miejsce na zdjęciu.';}
document.getElementById('chips').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;sel=b.dataset.k;chips();draw();});
const pt=e=>{const m=svg.getScreenCTM().inverse(),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m);return[p.x,p.y];};
function setVB(x,y,w){w=Math.max(D.w/12,Math.min(D.w,w));const h=w*D.h/D.w;x=Math.max(0,Math.min(D.w-w,x));y=Math.max(0,Math.min(D.h-h,y));vb=[x,y,w,h];svg.setAttribute('viewBox',vb.join(' '));draw();}
function zoomAt(f,cx,cy){const w=vb[2]/f;setVB(cx-(cx-vb[0])*vb[2]/vb[2]/f*1,cy-(cy-vb[1])/f,w);}
function zoomTo(f,c){const w=vb[2]/f,h=w*D.h/D.w;setVB(c[0]-(c[0]-vb[0])/f,c[1]-(c[1]-vb[1])/f,w);}
function loupe(p){lp.style.display='block';const z=3,S=264,half=S/2/z/2;lc.imageSmoothingEnabled=true;lc.fillStyle='#000';lc.fillRect(0,0,S,S);
  lc.drawImage(img,p[0]-S/2/z/2*2,p[1]-S/2/z/2*2,S/z,S/z,0,0,S,S);
  lc.strokeStyle='#4dabf7';lc.lineWidth=2;lc.beginPath();lc.moveTo(S/2,S/2-40);lc.lineTo(S/2,S/2-8);lc.moveTo(S/2,S/2+8);lc.lineTo(S/2,S/2+40);lc.moveTo(S/2-40,S/2);lc.lineTo(S/2-8,S/2);lc.moveTo(S/2+8,S/2);lc.lineTo(S/2+40,S/2);lc.stroke();
  lp.style.left=(p[0]-vb[0])/vb[2]<0.4?'':'8px';lp.style.right=(p[0]-vb[0])/vb[2]<0.4?'8px':'';}
const touches=new Map();let mode=null,start=null,moved=false,grab=null,pinch=null;
svg.addEventListener('pointerdown',e=>{svg.setPointerCapture(e.pointerId);touches.set(e.pointerId,[e.clientX,e.clientY]);
  if(touches.size===2){const[a,b]=[...touches.values()];pinch={d:Math.hypot(a[0]-b[0],a[1]-b[1]),vb:vb.slice(),c:pt({clientX:(a[0]+b[0])/2,clientY:(a[1]+b[1])/2})};mode='pinch';return;}
  const k=e.target.dataset&&e.target.dataset.k;start=[e.clientX,e.clientY];moved=false;
  if(k){sel=k;chips();hist.push(JSON.stringify(P));const p=pt(e);grab=[p[0]-P[k][0],p[1]-P[k][1]];mode='drag';draw();loupe(P[k]);}
  else{mode='pan';grab={vb:vb.slice(),p:[e.clientX,e.clientY]};}});
svg.addEventListener('pointermove',e=>{if(!touches.has(e.pointerId))return;touches.set(e.pointerId,[e.clientX,e.clientY]);
  if(mode==='pinch'&&touches.size===2){const[a,b]=[...touches.values()],dd=Math.hypot(a[0]-b[0],a[1]-b[1]),f=dd/pinch.d,w=pinch.vb[2]/f,c=pinch.c;setVB(c[0]-(c[0]-pinch.vb[0])/f,c[1]-(c[1]-pinch.vb[1])/f,w);return;}
  if(Math.hypot(e.clientX-start[0],e.clientY-start[1])>6)moved=true;
  if(mode==='drag'){const p=pt(e);P[sel]=[Math.max(0,Math.min(D.w,p[0]-grab[0])),Math.max(0,Math.min(D.h,p[1]-grab[1]))];draw();loupe(P[sel]);}
  else if(mode==='pan'&&moved){const k=grab.vb[2]/svg.clientWidth;setVB(grab.vb[0]-(e.clientX-grab.p[0])*k,grab.vb[1]-(e.clientY-grab.p[1])*k,grab.vb[2]);}});
const up=e=>{touches.delete(e.pointerId);if(mode==='pinch'){if(touches.size===0)mode=null;return;}
  if(mode==='pan'&&!moved&&sel){hist.push(JSON.stringify(P));P[sel]=pt(e);draw();loupe(P[sel]);setTimeout(()=>lp.style.display='none',900);}
  else if(mode==='drag')setTimeout(()=>lp.style.display='none',600);mode=null;};
svg.addEventListener('pointerup',up);svg.addEventListener('pointercancel',up);
svg.addEventListener('wheel',e=>{e.preventDefault();zoomTo(e.deltaY<0?1.25:0.8,pt(e));},{passive:false});
const by=id=>document.getElementById(id);
by('zin').onclick=()=>zoomTo(1.5,[vb[0]+vb[2]/2,vb[1]+vb[3]/2]);
by('zout').onclick=()=>zoomTo(1/1.5,[vb[0]+vb[2]/2,vb[1]+vb[3]/2]);
by('zall').onclick=()=>setVB(0,0,D.w);
by('zfoot').onclick=()=>{const q=['ankle','heel','toe','pedal'].map(k=>P[k]).filter(Boolean),cx=q.reduce((a,b)=>a+b[0],0)/q.length,cy=q.reduce((a,b)=>a+b[1],0)/q.length,w=D.w/4.5;setVB(cx-w/2,cy-w*D.h/D.w/2,w);};
by('undo').onclick=()=>{if(hist.length){P=JSON.parse(hist.pop());draw();}};
by('reset').onclick=()=>{hist.push(JSON.stringify(P));P=JSON.parse(JSON.stringify(model));draw();};
const nudge=(dx,dy)=>{hist.push(JSON.stringify(P));P[sel]=[P[sel][0]+dx,P[sel][1]+dy];draw();loupe(P[sel]);clearTimeout(nudge.t);nudge.t=setTimeout(()=>lp.style.display='none',1200);};
by('nl').onclick=()=>nudge(-.5,0);by('nr').onclick=()=>nudge(.5,0);by('nu').onclick=()=>nudge(0,-.5);by('nd').onclick=()=>nudge(0,.5);
by('copy').onclick=async()=>{const t=by('out').value;try{await navigator.clipboard.writeText(t);by('cmsg').textContent='Skopiowane — wklej w rozmowie.';}catch(e){by('out').select();by('cmsg').textContent='Zaznaczyłem tekst — skopiuj go ręcznie.';}};
new ResizeObserver(()=>draw()).observe(svg);
const start0=d=>{if(d&&d.pts)P=Object.assign(P,d.pts);if(d&&d.sel&&P[d.sel])sel=d.sel;chips();img.onload=()=>by('zfoot').click();if(img.complete)by('zfoot').click();draw();};
hot?.ready?hot.ready(start0):start0(hot?.data??{});
}
</script>
</body></html>
"""

if __name__ == "__main__":
    main()
