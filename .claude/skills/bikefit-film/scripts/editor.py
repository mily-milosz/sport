#!/usr/bin/env python3
"""Edytor punktów: klatka z filmu z punktami ciała do poprawienia ręcznie (strona HTML, działa na telefonie).

  editor.py <film> <katalog> [--pos N] [--frame dol|przod|gora] [--out PLIK]

<katalog> to wynik analyze.js. Strona pokazuje cztery klatki pozycji (korba na dole, z przodu, u góry, z tyłu) z punktami modelu,
łuki kątów w kolorze oceny, paski norm z wagami i przycisk „Kopiuj punkty” — użytkownik wkleja wynik w rozmowie,
a picture.py przyjmuje go przez --points. Domyślnie klamki; --frame wybiera klatkę otwieraną na start.
Zapis: <katalog>/edytor.html (opublikuj jako artefakt albo wyślij plik).
"""
import base64, json, os, sys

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
    first = opt.get("frame", "dol")
    jobs = []
    for fr in ("dol", "przod", "gora", "tyl"):  # cztery położenia korby: na dole, z przodu, u góry, z tyłu
        job = next((j for j in K if j["file"].startswith(f"{pi + 1}-") and j["file"].endswith(f"-{fr}.png")), None)
        if job:
            jobs.append((fr, job))
    # Klatki czytam po kolei od początku filmu, dokładnie jak analyze.js (pose.py) i picture.py: klatka round(t·fps).
    # Przewijanie (ffmpeg -ss, CAP_PROP_POS_FRAMES) trafia o 1–2 klatki dalej, a stopa przy 75 obr./min przesuwa się
    # wtedy o ok. 4 cm — punkty poprawione na innej klatce nie pasowałyby do obrazka z zaleceniami.
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from pose import open_video
    cv2, cap, fps, _ = open_video(film)
    grabbed, idx, img = {}, -1, None
    for fr, job in sorted(jobs, key=lambda x: x[1]["t"]):
        want = int(job["n"]) if job.get("n") is not None else int(round(job["t"] * fps))  # n — klatka źródła, na której liczono punkty
        while idx < want:
            ok, f = cap.read()
            if not ok:
                break
            img, idx = f, idx + 1
        if img is not None:
            grabbed[fr] = img.copy()
    cap.release()
    frames = []
    for fr, job in jobs:
        if fr not in grabbed:
            continue
        im = grabbed[fr]; w = job["w"]
        if im.shape[1] != w:
            im = cv2.resize(im, (w, round(im.shape[0] * w / im.shape[1])), interpolation=cv2.INTER_AREA)
        H, W = im.shape[:2]
        raw = cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 90])[1].tobytes()
        pts = {k: [round(job["pts"][k]["x"], 1), round(job["pts"][k]["y"], 1)] for k, _ in PTS if k in job["pts"]}
        if job.get("crank"):
            pts["bb"] = [round(job["crank"]["cx"], 1), round(job["crank"]["cy"], 1)]
        frames.append({"key": fr, "file": job["file"], "t": job["t"], "w": W, "h": H, "pts": pts,
                       "crankR": job["crank"]["r"] if job.get("crank") else None, "img": "data:image/jpeg;base64," + base64.b64encode(raw).decode()})
    if not frames:
        sys.exit(f"Brak klatek pozycji {pi + 1} w keyframes.json")
    frames.sort(key=lambda f: f["key"] != first)
    M = P[pi]["m"]
    norm = {k: {"range": M[k].get("range"), "w": M[k].get("w"), "avg": round(M[k]["v"], 1)}
            for k in ("kneeBottom", "kneeTop", "hipTop", "torso", "shoulderWrist", "shoulder", "elbow", "kops") if k in M}
    ac = P[pi].get("ankleCircle")
    data = {"pos": P[pi]["name"], "frames": frames, "names": dict(PTS), "order": [k for k, _ in PTS],
            "crank": R["settings"]["crank"], "ankleCircle": [ac["cx"], ac["cy"], ac["r"]] if ac else None, "norm": norm}
    # werdykt nad punktami: estymacja łączna z symulacji (simulate.py → symulacja.json), a bez niej „Wynik z rachunku”
    sim_p = os.path.join(d, "symulacja.json")
    sim = json.load(open(sim_p, encoding="utf8")) if os.path.exists(sim_p) else None
    verd = {"sim": sim["best"] if sim else None, "better": sim.get("better") if sim else None, "trace": sim.get("trace") if sim else None, "now": sim.get("now") if sim else None, "rows": R.get("verdict", []),
            "pos": P[pi]["name"], "date": R.get("analyzed"), "shoe": bool(((R.get("quality") or {}).get("shoe") or {}).get("used")), "calib": bool((R.get("quality") or {}).get("calib"))}
    # na paskach norm: o ile zmieni się każdy kąt tej pozycji po zmianach z estymacji (po − teraz z modelu); strona dodaje to do
    # bieżącej wartości, więc znacznik planu idzie za poprawionymi punktami
    if sim and sim.get("best") and sim.get("now"):
        A, N0, pn = sim["best"].get("after") or {}, sim["now"], P[pi]["name"]
        plan = {}
        for grp in ("leg", pn):
            for k, v in (A.get(grp) or {}).items():
                if isinstance(v, (int, float)) and isinstance((N0.get(grp) or {}).get(k), (int, float)):
                    plan[k] = round(v - N0[grp][k], 1)
        data["plan"] = plan
    html = TEMPLATE.replace("/*DATA*/null", json.dumps(data, ensure_ascii=False)).replace("/*VERD*/null", json.dumps(verd, ensure_ascii=False))
    out = opt.get("out") or os.path.join(d, "edytor.html")
    open(out, "w", encoding="utf8").write(html)
    print(out)


TEMPLATE = r"""<!DOCTYPE html>
<html lang="pl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Punkty na klatce</title>
<meta name="claude:search" content="Edytor punktów ciała na czterech klatkach z filmu z jazdy na rowerze: korba na dole, z przodu, u góry i z tyłu. Przeciąga się albo stawia punkty, a łuki kątów, paski norm i wagi przeliczają się na żywo, jak na obrazku z zaleceniami bike fitu. Ciemna strona z dużym zdjęciem, lupą i przyciskiem kopiowania punktów.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root{color-scheme:dark;--bg:#111317;--card:#1b1e24;--ink:#eceef1;--mut:#9aa0a8;--line:#2c3038;--ok:#2ec27e;--warn:#e0a800;--bad:#e5534b;--acc:#ff9f43;--sel:#4dabf7}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.4 Inter,system-ui,sans-serif;overflow-x:clip}
button{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:9px;min-height:38px;padding:0 12px;cursor:pointer}
button:focus-visible{outline:2px solid var(--sel);outline-offset:2px}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style></head><body>
<style>
.wrap{display:flex;flex-direction:column}
aside{padding:12px 14px 20px}
h1{font-size:17px;line-height:1.2;margin:0}.lead{margin:4px 0 10px;color:var(--mut);font-size:13px}
.tabs{display:flex;gap:6px}.tabs button{flex:1;padding:0 6px}.tabs button.on{background:var(--ink);color:#111;font-weight:700;border-color:var(--ink)}
.tabs button.ed::after{content:" •";color:var(--acc)}
.edit{display:flex;flex-direction:column;background:#000}
#stage{position:relative;background:#000;touch-action:none;user-select:none;-webkit-user-select:none}
#svg{display:block;width:100%;height:auto;max-height:62vh;touch-action:none}
#loupe{position:absolute;left:8px;top:8px;width:132px;height:132px;border-radius:12px;border:2px solid #fff;display:none;background:#000;box-shadow:0 4px 18px #0008}
.tools{background:var(--bg);padding:8px 10px;display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--line)}
.bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.chips button{min-height:34px;padding:0 10px;border-radius:999px;font-size:13px}
.chips button.on{background:var(--sel);border-color:var(--sel);color:#06121d;font-weight:700}
.chips button.ed::after{content:" •";color:var(--acc)}
#hint{margin:0;color:var(--mut);font-size:12px}
h2{font-size:15px;margin:16px 0 2px}
#verd{margin:0 0 12px}
.vb{background:var(--card);border:1px solid var(--line);border-left:5px solid var(--acc);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.vb h3{margin:0;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);font-weight:600}
.vb .mv{font-size:17px;font-weight:700;line-height:1.25}.vb .mv small{display:block;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--mut)}
.vb p{margin:0;font-size:12.5px;color:var(--mut)}.vb p b{color:var(--ink);font-weight:600}
.vb details{font-size:12.5px;color:var(--mut)}.vb details p{margin:6px 0 0}.vb summary{cursor:pointer;color:var(--ink)}.vb ol{margin:6px 0 0;padding-left:18px}.vb li{margin:2px 0}
.vr{display:flex;flex-direction:column;gap:1px;padding-top:6px;border-top:1px solid var(--line)}.vr b{font-size:13px}.vr span{font-size:12px;color:var(--mut)}
.g{padding:8px 0;border-bottom:1px solid var(--line)}
.gt{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.gn{font-size:14px}.gn small{color:var(--mut);margin-left:5px;font-size:12px}
.gv{font-size:19px;font-weight:700;font-variant-numeric:tabular-nums}
.gs{color:var(--mut);font-size:12px;margin:1px 0 6px}
.gb{position:relative;height:10px;display:flex;border-radius:3px}
.gb i{display:block;height:100%}
.gb b{position:absolute;top:-6px;width:5px;height:22px;margin-left:-2.5px;background:#fff;box-shadow:0 0 0 1.5px #111;border-radius:1px}
.gb s{position:absolute;top:-6px;height:22px;margin-left:-1px;border-left:2px dashed #fff;filter:drop-shadow(0 0 1px #000)}
.gv .to{font-weight:600;font-size:15px;color:var(--mut)}.gv .to b{color:var(--ink)}
.dsc{margin:2px 0}.dsc summary{cursor:pointer}
.lg{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;color:var(--mut);font-size:12px;margin:4px 0 2px}
.lg i{display:inline-block;width:0;height:14px;vertical-align:-3px;margin-right:5px}.lg .now{border-left:5px solid #fff}.lg .aft{border-left:2px dashed #fff}
.gr{color:var(--mut);font-size:11px;margin-top:4px;text-align:center}
.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}.m{color:var(--mut);font-size:12px}
.info{display:grid;grid-template-columns:1fr auto;gap:3px 10px;margin-top:8px;font-size:13px}.info span:nth-child(even){text-align:right;font-variant-numeric:tabular-nums}
textarea{width:100%;height:70px;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:8px;font:12px/1.4 ui-monospace,Menlo,monospace}
#copy{background:var(--acc);border-color:var(--acc);color:#1a0f00;font-weight:700}
/* szeroki ekran (tablet poziomo, komputer): po lewej opisy i kąty, po prawej edycja obrazu na całą wysokość */
@media (min-width:860px){
  .wrap{display:grid;grid-template-columns:minmax(300px,360px) minmax(0,1fr);height:100vh;height:100dvh}
  aside{overflow-y:auto;border-right:1px solid var(--line)}
  .edit{order:2;min-height:0}
  #stage{flex:1;min-height:0}
  #svg{width:100%;height:100%;max-height:none}
}
</style>
<div class="wrap">
<div class="edit">
  <div id="stage"><svg id="svg" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet"></svg><canvas id="loupe" width="264" height="264"></canvas></div>
  <div class="tools">
    <div class="bar"><button id="zin" aria-label="Powiększ">＋</button><button id="zout" aria-label="Pomniejsz">－</button><button id="zfoot">Stopa</button><button id="zall">Całość</button><button id="undo">Cofnij</button><button id="reset">Model</button>
      <span style="flex:1"></span><button id="nl" aria-label="W lewo o pół piksela">←</button><button id="nu" aria-label="W górę o pół piksela">↑</button><button id="nd" aria-label="W dół o pół piksela">↓</button><button id="nr" aria-label="W prawo o pół piksela">→</button></div>
    <div class="bar chips" id="chips"></div>
    <p id="hint"></p>
  </div>
</div>
<aside>
  <h1 id="ttl">Punkty na klatce</h1>
  <p class="lead">Wybierz punkt, potem stuknij jego miejsce na zdjęciu albo przeciągnij kółko; strzałki — o pół piksela. Dwa palce lub kółko myszy — powiększenie, przeciąganie pustego miejsca — przesuwanie.</p>
  <div id="verd"></div>
  <div class="tabs" id="tabs"></div>
  <h2>Kąty i normy</h2>
  <details class="m dsc"><summary>Szczegóły</summary>Duża liczba: średnia z obrotów poprawiona o różnicę Twoje punkty − model na tej klatce; po strzałce — po zmianach z werdyktu. Zielony w normie, żółty do 2° za granicą, czerwony dalej.</details>
  <div class="lg"><span><i class="now"></i>teraz</span><span><i class="aft"></i>po zmianach z werdyktu</span></div>
  <div id="gauges"></div><div class="info" id="info"></div>
  <h2>Wyślij poprawki</h2>
  <div class="bar"><button id="copy">Kopiuj punkty</button><span id="cmsg" class="m"></span></div>
  <p class="m">Punkty ze wszystkich czterech klatek. Wklej je w rozmowie; jeśli kopiowanie nie działa, zaznacz tekst niżej.</p>
  <textarea id="out" readonly></textarea>
</aside>
</div>

<script>
{
const D=/*DATA*/null;
const NS='http://www.w3.org/2000/svg',svg=document.getElementById('svg'),lp=document.getElementById('loupe'),lc=lp.getContext('2d');
const by=id=>document.getElementById(id);
by('ttl').textContent='Punkty na klatce — '+D.pos;
const FN={dol:'Na dole',przod:'Z przodu',gora:'U góry',tyl:'Z tyłu'};
const MODEL={},P={},IMG={},KEY=f=>'fitpts2:'+f.file+':'+f.t;
for(const f of D.frames){MODEL[f.key]=JSON.parse(JSON.stringify(f.pts));P[f.key]=JSON.parse(JSON.stringify(f.pts));IMG[f.key]=Object.assign(new Image(),{src:f.img});
  try{const s=JSON.parse(localStorage.getItem(KEY(f))||'null');if(s&&s.pts)Object.assign(P[f.key],s.pts);}catch(e){}}
const hot=window.claude?.hot;
let cur=D.frames[0].key,sel='ankle',hist=[],vb=[0,0,1,1];
const F=()=>D.frames.find(f=>f.key===cur);
const sc=()=>Math.max(vb[2]/(svg.clientWidth||1),vb[3]/(svg.clientHeight||1))||1; // pikseli obrazu na piksel ekranu
const el=(t,a,p)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);(p||svg).appendChild(e);return e;};
const BG=el('image',{x:0,y:0}),G=el('g',{});
const COL={ankle:'#ff9f43',heel:'#74c0fc',toe:'#74c0fc',pedal:'#51cf66',bb:'#dee2e6'},STC={ok:'#2ec27e',warn:'#e0a800',bad:'#e5534b'};
const LINES=[['shoulder','elbow'],['elbow','wrist'],['shoulder','hip'],['hip','knee'],['knee','ankle'],['ankle','heel'],['heel','toe'],['toe','ankle'],['bb','pedal']];
const deg=Math.PI/180,A2=(p,q)=>Math.atan2(q[1]-p[1],q[0]-p[0])/deg;
const ang=(a,b,c)=>{const ux=a[0]-b[0],uy=a[1]-b[1],vx=c[0]-b[0],vy=c[1]-b[1],l=Math.hypot(ux,uy)*Math.hypot(vx,vy);return l?Math.acos(Math.max(-1,Math.min(1,(ux*vx+uy*vy)/l)))/deg:NaN;};
const side=Q=>Math.sign((Q.wrist||Q.toe)[0]-Q.hip[0])||1;
function angles(Q,f){
  const o={},h=(...k)=>k.every(x=>Q[x]),s=side(Q);
  if(h('hip','knee','ankle'))o.knee=180-ang(Q.hip,Q.knee,Q.ankle);
  if(h('shoulder','hip'))o.torso=Math.atan2(Q.hip[1]-Q.shoulder[1],(Q.shoulder[0]-Q.hip[0])*s)/deg;
  if(h('hip','shoulder','elbow'))o.shoulder=ang(Q.hip,Q.shoulder,Q.elbow);
  if(h('hip','shoulder','wrist'))o.shoulderWrist=ang(Q.hip,Q.shoulder,Q.wrist);
  if(h('shoulder','elbow','wrist'))o.elbow=ang(Q.shoulder,Q.elbow,Q.wrist);
  if(h('shoulder','hip','knee'))o.hip=ang(Q.shoulder,Q.hip,Q.knee);
  if(h('knee','ankle','heel','toe'))o.ankle=ang(Q.knee,Q.ankle,[Q.ankle[0]+Q.toe[0]-Q.heel[0],Q.ankle[1]+Q.toe[1]-Q.heel[1]]);
  if(h('heel','toe'))o.foot=Math.atan2(Q.toe[1]-Q.heel[1],(Q.toe[0]-Q.heel[0])*s)/deg;
  if(h('heel','toe','pedal')){const fx=Q.toe[0]-Q.heel[0],fy=Q.toe[1]-Q.heel[1];o.axle=((Q.pedal[0]-Q.heel[0])*fx+(Q.pedal[1]-Q.heel[1])*fy)/(fx*fx+fy*fy)*100;}
  if(h('bb','pedal')){o.crank=((Math.atan2((Q.pedal[0]-Q.bb[0])*s,-(Q.pedal[1]-Q.bb[1]))/deg)+360)%360;if(f.crankR)o.crankMm=Math.hypot(Q.pedal[0]-Q.bb[0],Q.pedal[1]-Q.bb[1])*D.crank/f.crankR;}
  if(h('knee','pedal')&&f.crankR)o.kops=(Q.knee[0]-Q.pedal[0])*s*D.crank/f.crankR;
  return o;
}
// kąty z normą na każdej klatce: [klucz normy, nazwa, klucz kąta]
const ROWS={dol:[['kneeBottom','Kolano na dole (zgięcie)','knee']],gora:[['kneeTop','Kolano u góry (zgięcie)','knee'],['hipTop','Biodro u góry','hip']],przod:[['kops','Kolano względem osi pedału','kops']],tyl:[]};
const COMMON=[['torso','Tułów','torso'],['shoulderWrist','Bark do nadgarstka','shoulderWrist'],['shoulder','Bark do łokcia','shoulder'],['elbow','Łokieć','elbow']];
function status(v,r,mm){if(!r||v==null||isNaN(v))return'';const lo=r[0]??-1e9,hi=r[1]??1e9,db=mm?10:2;return v>=lo&&v<=hi?'ok':(v>=lo-db&&v<=hi+db?'warn':'bad');}
function corrected(f){const a=angles(P[f.key],f),a0=angles(MODEL[f.key],f),o={};
  for(const[nk,,k]of[...ROWS[f.key],...COMMON]){const nm=D.norm[nk];if(a[k]==null||isNaN(a[k]))continue;
    o[nk]={v:a[k],v0:a0[k],d:a[k]-a0[k],avg:nm&&nk!=='kops'?nm.avg+(a[k]-a0[k]):null,nm};}
  return o;}
function wedge(c,p1,p2,r,col){const a1=A2(c,p1),a2=A2(c,p2),d=((a2-a1+540)%360)-180,P1=[c[0]+r*Math.cos(a1*deg),c[1]+r*Math.sin(a1*deg)],P2=[c[0]+r*Math.cos(a2*deg),c[1]+r*Math.sin(a2*deg)];
  el('path',{d:`M${c[0]} ${c[1]}L${P1[0]} ${P1[1]}A${r} ${r} 0 0 ${d>0?1:0} ${P2[0]} ${P2[1]}Z`,fill:col,'fill-opacity':.3,stroke:col,'stroke-width':sc()*2.5},G);
  const m=(a1+d/2)*deg;return[c[0]+(r+16*sc())*Math.cos(m),c[1]+(r+16*sc())*Math.sin(m)];}
function label(x,y,t,col,k){const e=el('text',{x,y,fill:col,'font-size':15*k,'font-weight':700,'text-anchor':'middle','dominant-baseline':'middle',stroke:'#000','stroke-width':3.5*k,'paint-order':'stroke'},G);e.textContent=t;}
function draw(){
  const f=F(),Q=P[cur],k=sc(),r=9*k,sw=2.4*k,s=side(Q),C=corrected(f);G.innerHTML='';
  if(f.crankR&&Q.bb)el('circle',{cx:Q.bb[0],cy:Q.bb[1],r:f.crankR,fill:'none',stroke:'#fff','stroke-opacity':.55,'stroke-dasharray':`${6*k} ${5*k}`,'stroke-width':1.6*k},G);
  if(D.ankleCircle)el('circle',{cx:D.ankleCircle[0],cy:D.ankleCircle[1],r:D.ankleCircle[2],fill:'none',stroke:'#ff9f43','stroke-opacity':.3,'stroke-width':1.4*k},G);
  // łuki kątów w kolorze oceny (jak na obrazku z zaleceniami)
  const W=(nk,c,p1,p2,frac)=>{const x=C[nk];if(!x)return;const col=STC[status(x.v,x.nm&&x.nm.range)]||'#fff',rr=frac*Math.min(Math.hypot(p1[0]-c[0],p1[1]-c[1]),Math.hypot(p2[0]-c[0],p2[1]-c[1]));
    const L=wedge(c,p1,p2,rr,col);label(L[0],L[1],Math.round(x.v)+'°',col,k);};
  if(Q.hip&&Q.knee&&Q.ankle&&(cur==='dol'||cur==='gora'))W(cur==='dol'?'kneeBottom':'kneeTop',Q.knee,[2*Q.knee[0]-Q.hip[0],2*Q.knee[1]-Q.hip[1]],Q.ankle,0.42);
  if(cur==='gora'&&Q.shoulder&&Q.hip&&Q.knee)W('hipTop',Q.hip,Q.shoulder,Q.knee,0.33);
  if(Q.hip&&Q.shoulder)W('torso',Q.hip,[Q.hip[0]+s*100,Q.hip[1]],Q.shoulder,0.38);
  if(Q.hip&&Q.shoulder&&Q.wrist&&D.norm.shoulderWrist&&D.norm.shoulderWrist.range)W('shoulderWrist',Q.shoulder,Q.hip,Q.wrist,0.6);
  if(Q.hip&&Q.shoulder&&Q.elbow)W('shoulder',Q.shoulder,Q.hip,Q.elbow,0.3);
  if(Q.shoulder&&Q.elbow&&Q.wrist)W('elbow',Q.elbow,Q.shoulder,Q.wrist,0.5);
  if(Q.hip&&Q.shoulder)el('line',{x1:Q.hip[0],y1:Q.hip[1],x2:Q.hip[0]+s*Math.hypot(Q.shoulder[0]-Q.hip[0],Q.shoulder[1]-Q.hip[1])*0.5,y2:Q.hip[1],stroke:'#ddd','stroke-width':1.5*k,'stroke-dasharray':`${5*k} ${4*k}`},G);
  if(cur==='przod'&&Q.knee&&Q.pedal&&C.kops){const col=STC[status(C.kops.v,C.kops.nm&&C.kops.nm.range,1)]||'#fff';
    el('line',{x1:Q.knee[0],y1:Q.knee[1],x2:Q.knee[0],y2:Q.pedal[1],stroke:col,'stroke-width':2*k,'stroke-dasharray':`${6*k} ${4*k}`},G);
    el('line',{x1:Q.knee[0],y1:Q.pedal[1],x2:Q.pedal[0],y2:Q.pedal[1],stroke:col,'stroke-width':3*k},G);
    label((Q.knee[0]+Q.pedal[0])/2,Q.pedal[1]+14*k,(C.kops.v>0?'+':'−')+Math.abs(Math.round(C.kops.v))+' mm',col,k);}
  for(const[a,b]of LINES)if(Q[a]&&Q[b])el('line',{x1:Q[a][0],y1:Q[a][1],x2:Q[b][0],y2:Q[b][1],stroke:a==='bb'?'#51cf66':['ankle','heel','toe'].includes(a)?'#74c0fc':'#fff','stroke-width':sw,'stroke-linecap':'round','stroke-opacity':.9},G);
  for(const key of D.order){if(!Q[key])continue;const on=key===sel;
    const c=el('circle',{cx:Q[key][0],cy:Q[key][1],r:on?r*1.25:r,fill:on?'#4dabf7':(COL[key]||'#fff'),'fill-opacity':on?.35:.25,stroke:on?'#4dabf7':(COL[key]||'#fff'),'stroke-width':on?3*k:2*k},G);c.dataset.k=key;
    if(on){el('line',{x1:Q[key][0]-r*2,y1:Q[key][1],x2:Q[key][0]+r*2,y2:Q[key][1],stroke:'#4dabf7','stroke-width':1.2*k},G);el('line',{x1:Q[key][0],y1:Q[key][1]-r*2,x2:Q[key][0],y2:Q[key][1]+r*2,stroke:'#4dabf7','stroke-width':1.2*k},G);}
    const t=el('text',{x:Q[key][0]+r*1.5,y:Q[key][1]-r*0.9,fill:'#fff','font-size':12*k,'font-weight':600,stroke:'#000','stroke-width':3*k,'paint-order':'stroke'},G);t.textContent=D.names[key];
  }
  gauges(C);out();
}
const fmt=(v,mm)=>v==null||isNaN(v)?'—':(mm?(v>0?'+':v<0?'−':'')+Math.abs(Math.round(v))+' mm':Math.round(v)+'°');
function bar(v,pl,r,mm){const lo=r[0],hi=r[1],tol=Math.max(mm?10:3,0.3*(hi-lo)),q=pl==null?v:pl;let a=Math.min(lo-2*tol,v-3,q-3),b=Math.max(hi+2*tol,v+3,q+3);const X=t=>(t-a)/(b-a)*100,db=mm?10:2;
  const z=[[a,lo-db,'#b5473f'],[lo-db,lo,'#b58a12'],[lo,hi,'#22955f'],[hi,hi+db,'#b58a12'],[hi+db,b,'#b5473f']];
  return`<div class="gb">${z.map(([p,q,c])=>`<i style="width:${Math.max(0,X(q)-X(p))}%;background:${c}"></i>`).join('')}${pl!=null&&Math.abs(pl-v)>=0.5?`<s style="left:${X(pl)}%"></s>`:''}<b style="left:${X(v)}%"></b></div><div class="gr">norma ${fmt(lo,mm)} … ${fmt(hi,mm)}</div>`;}
// wartość po zmianach z werdyktu: bieżąca (z Twoimi punktami) + zmiana z estymacji łącznej dla tego kąta
const pl=(k,x)=>D.plan&&D.plan[k]!=null?(x.avg??x.v)+D.plan[k]:null;
function gauges(C){
  const f=F(),rows=[...ROWS[cur],...COMMON];
  by('gauges').innerHTML=rows.map(([nk,name])=>{const x=C[nk];if(!x)return'';const nm=x.nm||{},mm=nk==='kops',st=status(x.avg??x.v,nm.range,mm),dd=x.d;
    return`<div class="g"><div class="gt"><span class="gn">${name}${nm.w!=null?`<small>waga ×${nm.w}</small>`:''}</span><span class="gv ${st}">${fmt(x.avg??x.v,mm)}${pl(nk,x)!=null&&Math.abs(pl(nk,x)-(x.avg??x.v))>=0.5?` <span class="to">→ <b class="${status(pl(nk,x),nm.range,mm)}">${fmt(pl(nk,x),mm)}</b></span>`:''}</span></div>
      <div class="gs">na tej klatce: model ${fmt(x.v0,mm)} → Twoje punkty ${fmt(x.v,mm)}${Math.abs(dd)>=0.5?` (${dd>0?'+':'−'}${Math.abs(dd).toFixed(1)}${mm?' mm':'°'})`:''}${nm.avg!=null?` · średnia z obrotów ${fmt(nm.avg,mm)}${mm?' (inną metodą)':''}`:''}</div>
      ${nm.range?bar(x.avg??x.v,pl(nk,x),nm.range,mm):''}</div>`;}).join('');
  const a=angles(P[cur],f),I=[];
  if(a.ankle!=null)I.push(['Kostka (goleń–stopa)',Math.round(a.ankle)+'°']);
  if(a.foot!=null)I.push(['Stopa, palce w dół +',Math.round(a.foot)+'°']);
  if(a.axle!=null)I.push(['Oś pedału pod stopą, od pięty',Math.round(a.axle)+'%']);
  if(a.crank!=null)I.push(['Korba (180° = na dole)',Math.round(a.crank)+'°']);
  if(a.crankMm!=null)I.push(['Suport → oś pedału (korba '+D.crank+' mm)',Math.round(a.crankMm)+' mm']);
  by('info').innerHTML=I.map(([n,v])=>`<span>${n}</span><span>${v}</span>`).join('');
}
function changed(key){const M=MODEL[key],Q=P[key];return Object.keys(Q).filter(k=>M[k]&&Math.hypot(Q[k][0]-M[k][0],Q[k][1]-M[k][1])>0.25);}
function out(){
  const o={pos:D.pos,frames:D.frames.map(f=>({frame:f.file,t:f.t,w:f.w,changed:changed(f.key),points:Object.fromEntries(Object.entries(P[f.key]).map(([k,v])=>[k,[+v[0].toFixed(1),+v[1].toFixed(1)]]))}))};
  by('out').value=JSON.stringify(o);
  const ch=changed(cur);for(const b of document.querySelectorAll('#chips button'))b.classList.toggle('ed',ch.includes(b.dataset.k));
  for(const b of document.querySelectorAll('#tabs button'))b.classList.toggle('ed',changed(b.dataset.f).length>0);
  try{localStorage.setItem(KEY(F()),JSON.stringify({pts:P[cur]}));}catch(e){}
  hot?.snapshot?.(()=>({v:3,sig:SIG,P,cur,sel}));
}
function tabs(){by('tabs').innerHTML=D.frames.map(f=>`<button data-f="${f.key}" class="${f.key===cur?'on':''}">${FN[f.key]}</button>`).join('');}
function chips(){by('chips').innerHTML=D.order.filter(k=>P[cur][k]).map(k=>`<button data-k="${k}" class="${k===sel?'on':''}">${D.names[k]}</button>`).join('');
  by('hint').textContent='Wybrany: '+D.names[sel]+' — stuknij jego miejsce na zdjęciu.';}
function show(key,keepView){cur=key;const f=F();BG.setAttribute('href',f.img);BG.setAttribute('width',f.w);BG.setAttribute('height',f.h);hist=[];tabs();chips();if(!keepView)foot();else draw();}
by('tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)show(b.dataset.f);});
by('chips').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;sel=b.dataset.k;chips();draw();});
const pt=e=>{const m=svg.getScreenCTM().inverse(),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(m);return[p.x,p.y];};
function setVB(x,y,w){const f=F();w=Math.max(f.w/12,Math.min(f.w,w));const h=w*f.h/f.w;x=Math.max(0,Math.min(f.w-w,x));y=Math.max(0,Math.min(f.h-h,y));vb=[x,y,w,h];svg.setAttribute('viewBox',vb.join(' '));draw();}
function zoomTo(fz,c){setVB(c[0]-(c[0]-vb[0])/fz,c[1]-(c[1]-vb[1])/fz,vb[2]/fz);}
function foot(){const f=F(),Q=P[cur],q=['ankle','heel','toe','pedal','knee'].map(k=>Q[k]).filter(Boolean),cx=q.reduce((a,b)=>a+b[0],0)/q.length,cy=q.reduce((a,b)=>a+b[1],0)/q.length,w=f.w/3.2;setVB(cx-w/2,cy-w*f.h/f.w/2,w);}
function loupe(p){const im=IMG[cur],S=264,z=3;lp.style.display='block';lc.fillStyle='#000';lc.fillRect(0,0,S,S);lc.drawImage(im,p[0]-S/z/2,p[1]-S/z/2,S/z,S/z,0,0,S,S);
  lc.strokeStyle='#4dabf7';lc.lineWidth=2;lc.beginPath();for(const[dx,dy]of[[0,-1],[0,1],[-1,0],[1,0]]){lc.moveTo(S/2+dx*8,S/2+dy*8);lc.lineTo(S/2+dx*40,S/2+dy*40);}lc.stroke();
  const left=(p[0]-vb[0])/vb[2]<0.4;lp.style.left=left?'':'8px';lp.style.right=left?'8px':'';}
const hideL=ms=>{clearTimeout(hideL.t);hideL.t=setTimeout(()=>lp.style.display='none',ms);};
const touches=new Map();let mode=null,start=null,moved=false,grab=null,pinch=null;
svg.addEventListener('pointerdown',e=>{svg.setPointerCapture(e.pointerId);touches.set(e.pointerId,[e.clientX,e.clientY]);
  if(touches.size===2){const[a,b]=[...touches.values()];pinch={d:Math.hypot(a[0]-b[0],a[1]-b[1]),vb:vb.slice(),c:pt({clientX:(a[0]+b[0])/2,clientY:(a[1]+b[1])/2})};mode='pinch';return;}
  const k=e.target.dataset&&e.target.dataset.k;start=[e.clientX,e.clientY];moved=false;
  if(k){sel=k;chips();hist.push(JSON.stringify(P[cur]));const p=pt(e);grab=[p[0]-P[cur][k][0],p[1]-P[cur][k][1]];mode='drag';draw();loupe(P[cur][k]);}
  else{mode='pan';grab={vb:vb.slice(),p:[e.clientX,e.clientY]};}});
svg.addEventListener('pointermove',e=>{if(!touches.has(e.pointerId))return;touches.set(e.pointerId,[e.clientX,e.clientY]);
  if(mode==='pinch'&&touches.size===2){const[a,b]=[...touches.values()],fz=Math.hypot(a[0]-b[0],a[1]-b[1])/pinch.d,c=pinch.c;setVB(c[0]-(c[0]-pinch.vb[0])/fz,c[1]-(c[1]-pinch.vb[1])/fz,pinch.vb[2]/fz);return;}
  if(Math.hypot(e.clientX-start[0],e.clientY-start[1])>6)moved=true;
  const f=F();
  if(mode==='drag'){const p=pt(e);P[cur][sel]=[Math.max(0,Math.min(f.w,p[0]-grab[0])),Math.max(0,Math.min(f.h,p[1]-grab[1]))];draw();loupe(P[cur][sel]);}
  else if(mode==='pan'&&moved){const kk=Math.max(grab.vb[2]/svg.clientWidth,grab.vb[3]/svg.clientHeight);setVB(grab.vb[0]-(e.clientX-grab.p[0])*kk,grab.vb[1]-(e.clientY-grab.p[1])*kk,grab.vb[2]);}});
const up=e=>{touches.delete(e.pointerId);if(mode==='pinch'){if(touches.size===0)mode=null;return;}
  if(mode==='pan'&&!moved&&sel&&P[cur][sel]){hist.push(JSON.stringify(P[cur]));P[cur][sel]=pt(e);draw();loupe(P[cur][sel]);hideL(900);}
  else if(mode==='drag')hideL(600);mode=null;};
svg.addEventListener('pointerup',up);svg.addEventListener('pointercancel',up);
svg.addEventListener('wheel',e=>{e.preventDefault();zoomTo(e.deltaY<0?1.25:0.8,pt(e));},{passive:false});
by('zin').onclick=()=>zoomTo(1.5,[vb[0]+vb[2]/2,vb[1]+vb[3]/2]);
by('zout').onclick=()=>zoomTo(1/1.5,[vb[0]+vb[2]/2,vb[1]+vb[3]/2]);
by('zall').onclick=()=>setVB(0,0,F().w);
by('zfoot').onclick=foot;
by('undo').onclick=()=>{if(hist.length){P[cur]=JSON.parse(hist.pop());draw();}};
by('reset').onclick=()=>{hist.push(JSON.stringify(P[cur]));P[cur]=JSON.parse(JSON.stringify(MODEL[cur]));draw();};
const nudge=(dx,dy)=>{if(!P[cur][sel])return;hist.push(JSON.stringify(P[cur]));P[cur][sel]=[P[cur][sel][0]+dx,P[cur][sel][1]+dy];draw();loupe(P[cur][sel]);hideL(1200);};
by('nl').onclick=()=>nudge(-.5,0);by('nr').onclick=()=>nudge(.5,0);by('nu').onclick=()=>nudge(0,-.5);by('nd').onclick=()=>nudge(0,.5);
by('copy').onclick=async()=>{const t=by('out').value;try{await navigator.clipboard.writeText(t);by('cmsg').textContent='Skopiowane — wklej w rozmowie.';}catch(e){by('out').select();by('cmsg').textContent='Zaznaczyłem tekst — skopiuj go ręcznie.';}};
const ro=new ResizeObserver(()=>draw());ro.observe(svg);
const SIG=D.frames.map(f=>f.file+'@'+f.t).join('|');
// punkty z otwartej strony wracają tylko na te same klatki — po nowej analizie klatki są inne i stare punkty by nie pasowały
const boot=d=>{const ok=d&&d.v===3&&d.sig===SIG;if(ok&&d.P)for(const k in d.P)if(P[k])P[k]=d.P[k];if(ok&&d.cur&&P[d.cur])cur=d.cur;if(ok&&d.sel)sel=d.sel;show(cur);};
hot?.ready?hot.ready(boot):boot(hot?.data??{});
}
</script>
<script>
(()=>{const V=/*VERD*/null,el=document.getElementById('verd');if(!V||!el)return;
const esc=t=>String(t).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])),n=v=>String(Math.round(Math.abs(v)));
const NM={kneeBottom:'kolano na dole',kneeTop:'kolano u góry',kops:'kolano wzgl. osi pedału',hipTop:'biodro',torso:'tułów',shoulderWrist:'bark do nadgarstka',shoulder:'bark do łokcia',elbow:'łokieć'};
const mv=(a,b,pa,na,pb,nb)=>[a?`${n(a)} mm ${a>0?pa:na}`:'',b?`${n(b)} mm ${b>0?pb:nb}`:''].filter(Boolean).join(', ')||'zostaw';
let dt='',h='<div class="vb"><h3>Werdykt'+(V.date?' · '+esc(V.date):'')+'</h3>';
if(V.sim){const m=V.sim.move,A=V.sim.after,N=V.now||{},B=V.better; // B — nieobowiązkowa podpowiedź ku środkowi normy
 const pl=k=>B&&B[k]&&B[k].length?`<small>Można lepiej: ${k==='saddle'?mv(B.move.saddleUp,B.move.saddleBack,'w górę','w dół','do tyłu','do przodu'):mv(B.move.barUp,B.move.barFwd,'w górę','w dół','do przodu','do tyłu')}, ${B[k].map(g=>`${NM[g.key]||g.key} ${Math.round(g.now)} → ${Math.round(g.after)}°`).join(', ')}</small>`:'';
 h+=`<div class="mv"><small>Siodło</small>${mv(m.saddleUp,m.saddleBack,'w górę','w dół','do tyłu','do przodu')}${pl('saddle')}</div>`;
 const wh=V.sim.wheels!=null?V.sim.wheels:V.sim.saddleFirst,bt=wh?mv(m.barUp,m.barFwd,'w górę (podkładki pod mostek)','w dół (podkładki nad mostek)','dalej (dłuższy mostek)','bliżej (krótszy mostek)'):mv(m.barUp,m.barFwd,'w górę','w dół','do przodu','do tyłu');
 if(V.sim.saddleFirst)dt+=V.sim.barNeeded?'<p>Siodło liczę z nogi, a kierownicę z tułowia, biodra i barku do nadgarstka: do normy i dalej ku jej środkowi.</p>':'<p>Kierownica zostaje: jej ruch nie wprowadziłby do normy niczego więcej. Siodło liczę z nogi, a łokieć i bark do łokcia nie ruszają kierownicy.</p>';
 h+=`<div class="mv"><small>Kierownica</small>${bt}${V.sim.elbowTip?(bt==='zostaw'?' — ugnij łokcie'+(V.sim.armsLock?'':' albo 10 mm do tyłu'):'; łokcie lekko ugnij'):''}${pl('bar')}</div>`;
 if(V.sim.elbowTip)dt+='<p>Łokieć prawie prosty (przy górnej granicy normy). Model go nie zmienia — ugięcie to Twój wybór: najpierw ugnij łokcie i rozluźnij barki'+(V.sim.armsLock?'':', a jeśli się nie da, kierownica 10 mm do tyłu')+'.</p>';
 const ch=(o,a)=>Object.keys(a||{}).map(k=>`${NM[k]||k} <b>${Math.round((o||{})[k])}→${Math.round(a[k])}${k==='kops'?' mm':'°'}</b>`).join(', ');
 dt+=`<p>Noga: ${ch(N.leg,A.leg)}</p>`;
 for(const k of Object.keys(A))if(k!=='leg')dt+=`<p>${esc(k)}: ${ch(N[k],A[k])}</p>`;
 if(V.sim.outOfRange&&V.sim.outOfRange.length)dt+=`<p>Zostaje poza zakresem: ${V.sim.outOfRange.map(o=>`${NM[o.key]||o.key}${o.position?' ('+esc(o.position)+')':''} ${Math.round(o.value)}`).join('; ')}</p>`;
 if((V.sim.atLimit||[]).some(Boolean))dt+='<p>Któryś ruch doszedł do granicy modelu: to „ile się da”, nie dokładna liczba.</p>';
 dt+='<p>Estymacja łączna na modelu, krok po kroku co 1 mm, ze wszystkich chwytów. Przestaw naraz, nagraj nowy film, potem korekty mniejszymi krokami.</p>';
 if(V.trace&&V.trace.length){const L=[];let p={saddleUp:0,saddleBack:0,barFwd:0,barUp:0};for(const s of V.trace.slice(0,14)){const t=s.to,d={u:t.saddleUp-p.saddleUp,b:t.saddleBack-p.saddleBack,f:t.barFwd-p.barFwd,h:t.barUp-p.barUp};
   L.push(`<li>${s.what==='siodło'?'siodło '+mv(d.u,d.b,'w górę','w dół','do tyłu','do przodu'):'kierownica '+mv(d.h,d.f,'w górę','w dół','do przodu','do tyłu')} → kara ${String(s.penalty).replace('.',',')}</li>`);p=t;}
  dt+=`<p>Jak do tego doszedł model (${V.trace.length} etapów):</p><ol>${L.join('')}</ol>`;}
}else for(const r of V.rows)h+=`<div class="vr"><b>${esc(r.label)}: ${esc(r.text)}</b><span>${esc(r.why||'')}</span></div>`;
dt+=`<p>${V.calib?'Punkty z Twojej kalibracji.':V.shoe?'Stopa z buta śledzonego na całym filmie; poprawki punktów niżej są opcjonalne.':'Stopa z modelu pozy — popraw punkty niżej.'}</p>`;
if(V.sim)h+=`<details><summary>Szczegóły</summary>${dt}</details>`;else h+=dt;h+='</div>';
el.innerHTML=h;})();
</script>
</body></html>
"""

if __name__ == "__main__":
    main()
