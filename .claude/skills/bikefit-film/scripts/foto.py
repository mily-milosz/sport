#!/usr/bin/env python3
"""Ocena pozycji ze zdjęć — tym samym silnikiem co strona /fit/ (dwa modele pozy, but, suport, biodro z kolana, podwójne sprawdzenie w lustrze).

  python3 foto.py <zdjęcie> [<zdjęcie> …] --postoj|--jazda [--out KATALOG]
                  [--bike trainer|road|mtb] [--style endurance|race|tri] [--crank MM] [--history PLIK] [--site KATALOG]

--postoj  rower stoi, korba ustawiana ręcznie (statyw);  --jazda  zdjęcia w trakcie pedałowania albo klatki z filmu.
Od tego zależą normy (w bezruchu kolano na dole ma o 8° mniej) i to, czy biodro jest wspólne dla wszystkich zdjęć — dlatego trzeba to podać.
Najlepiej 3–4 zdjęcia z jednego miejsca: korba na dole, z przodu, u góry (i z tyłu).

Skrypt otwiera stronę w niewidocznej przeglądarce (Chrome) na tym komputerze; zdjęcia nigdzie nie wychodzą. Pliki strony bierze z repozytorium,
a poza nim — z ~/.cache/bikefit-film/sport (git clone z GitHuba, raz; potem odświeża).

Wynik w katalogu: raport.txt (werdykt i pomiary), wynik.json, zdjecie-N.png (zdjęcie z punktami i kątami — obejrzyj każde), strona.png (cała strona z wynikiem).
"""
import argparse, functools, http.server, json, os, re, shutil, subprocess, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(os.path.expanduser("~"), ".cache", "bikefit-film")
REPO = "https://github.com/mily-milosz/sport.git"
WAIT = 420  # s na całe liczenie (pierwsze uruchomienie wczytuje modele)


def version(d):
    """Wersja silnika strony w katalogu d (np. 2026-12-23d) albo None."""
    try:
        m = re.search(r"\?v=([\w-]+)", open(os.path.join(d, "fit", "index.html"), encoding="utf-8").read())
        return m.group(1) if m else None
    except OSError:
        return None


def site(explicit=None):
    """Katalog, w którym leży fit/index.html."""
    if explicit:
        d = os.path.abspath(explicit)
        for q in (d, os.path.dirname(d)):
            if os.path.exists(os.path.join(q, "fit", "index.html")):
                return q
        sys.exit(f"W {explicit} nie ma strony (fit/index.html).")
    root = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
    if os.path.exists(os.path.join(root, "fit", "js", "limbs.js")):
        return root
    d = os.path.join(CACHE, "sport")
    git = lambda *a, cwd=None: subprocess.run(["git", *a], cwd=cwd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    mine = os.path.join(HERE, "..", "engine", "VERSION")
    mine = open(mine, encoding="utf-8").read().strip() if os.path.exists(mine) else None

    def checked():
        if mine and version(d) != mine:
            print(f"UWAGA: zdjęcia liczy strona w wersji {version(d)}, a skill ma silnik {mine} — normy ze zdjęć i z filmu mogą się różnić.", flush=True)
        return d

    if os.path.exists(os.path.join(d, "fit", "index.html")):
        # stara kopia strony = stare normy: odśwież po 6 godzinach i zawsze, gdy ma inną wersję niż silnik skilla
        if time.time() - os.path.getmtime(d) > 6 * 3600 or (mine and version(d) != mine):
            if git("pull", "-q", "--ff-only", cwd=d).returncode == 0:
                os.utime(d)
        return checked()
    print("Pobieram pliki strony (ok. 60 MB, raz)…", file=sys.stderr, flush=True)
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(CACHE, exist_ok=True)
    r = git("clone", "-q", "--depth", "1", "--filter=blob:none", "--sparse", REPO, d)
    if r.returncode == 0:
        r = git("sparse-checkout", "set", "fit", cwd=d)
    if r.returncode or not os.path.exists(os.path.join(d, "fit", "index.html")):
        sys.exit("Nie udało się pobrać strony z GitHuba: " + (r.stderr or "").strip()[-300:] + "\nPodaj jej katalog przez --site albo użyj strony w przeglądarce.")
    return checked()


def chrome():
    """Uruchamiacz przeglądarki i ścieżka do niej (None — ta z playwrighta)."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "--break-system-packages", "playwright"], stdout=subprocess.DEVNULL)
        from playwright.sync_api import sync_playwright
    exe = next((p for p in map(shutil.which, ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser")) if p), None)
    return sync_playwright, exe


def profile(history=None):
    """Korba i styl z historii (jak w analyze.js); history — plik innej osoby."""
    if history and not os.path.exists(history):
        sys.exit(f"Nie ma pliku historii: {history}")
    try:
        js = "const r=require(process.argv[1]).read(process.argv[2]);process.stdout.write(JSON.stringify(r.data.profile||{}))"
        return json.loads(subprocess.run(["node", "-e", js, os.path.join(HERE, "history.js")] + ([os.path.abspath(history)] if history else []), stdout=subprocess.PIPE, text=True, check=True).stdout)
    except Exception:
        return {}


def wait(pg, cond, limit):
    """Czeka na warunek; wait_for_function odpada, bo strona ma zakaz eval (CSP)."""
    end = time.time() + limit
    while time.time() < end:
        if pg.evaluate(cond):
            return True
        pg.wait_for_timeout(150)
    return False


READ = """() => { const S = BF.S, R = S.res, C = S.chk || {}, P = R && R.plan, r = (v, d = 1) => v == null ? null : +(+v).toFixed(d), o1 = o => o && Object.fromEntries(Object.entries(o).filter(([, v]) => v === +v).map(([k, v]) => [k, r(v)]));
  return { ok: !!C.ok, fail: !!C.fail, deg: r(C.deg, 2), bad: (C.bad || []).map(q => ({ why: q.why, id: q.id || null, name: q.id ? FIT.low(q.id) : null, a: r(q.a), b: r(q.b), photo: q.i + 1, point: q.at || null })), animation: C.anim ? { ok: C.anim.ok, deg: r(C.anim.deg, 2) } : null,
    model: S.photos.some(p => p.kind === 'side' && p.pts.knee && p.pts.knee.rt) ? 'rtmpose-m + mediapipe' : 'mediapipe',
    metrics: (R ? R.metrics : []).filter(m => m.value != null).map(m => ({ id: m.id, name: m.label, v: r(m.value), unit: m.unit, range: m.range || null, zone: m.zone || null, est: !!(m.est || m.approx) })), verdict: R && BF.verdict ? BF.verdict(R).rows.map(x => ({ label: x.label, text: x.text, better: x.plus ? x.plus.mv : null })) : null,
    move: P ? o1(P.move) : null, better: P && P.better ? o1(P.better.move) : null, after: P ? o1(P.after) : null,
    photos: S.photos.map(p => ({ w: p.w, h: p.h, kind: p.kind, points: Object.fromEntries(Object.entries(p.pts || {}).filter(([, v]) => v && v.x === +v.x).map(([k, v]) => [k, [r(v.x), r(v.y)]])) })), report: BF.report ? BF.report() : '' }; }"""


def main():
    ap = argparse.ArgumentParser(description="Ocena pozycji ze zdjęć silnikiem strony /fit/.")
    ap.add_argument("photos", nargs="+")
    how = ap.add_mutually_exclusive_group(required=True)
    how.add_argument("--postoj", action="store_true", help="rower stoi, korba ustawiana ręcznie")
    how.add_argument("--jazda", action="store_true", help="w trakcie pedałowania albo klatki z filmu")
    ap.add_argument("--out", default="foto-wynik")
    ap.add_argument("--bike", choices=["trainer", "road", "mtb"], default="trainer")
    ap.add_argument("--style", choices=["endurance", "race", "tri"])
    ap.add_argument("--crank", type=float)
    ap.add_argument("--history", help="historia innej osoby: stąd korba i styl")
    ap.add_argument("--site")
    a = ap.parse_args()
    files = [os.path.abspath(p) for p in a.photos]
    for p in files:
        if not os.path.exists(p):
            sys.exit(f"Nie ma pliku {p}")
    prof = profile(a.history)
    style = a.style or {"race": "race", "xc": "race", "tt": "tri", "tri": "tri"}.get(prof.get("style"), "endurance")
    if a.bike == "mtb" and style == "tri":
        sys.exit("MTB nie ma stylu tri — wybierz endurance albo race.")
    crank = a.crank or prof.get("crank") or 172.5
    root, out = site(a.site), os.path.abspath(a.out)
    os.makedirs(out, exist_ok=True)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm"}

        def log_message(self, *_):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    sync_playwright, exe = chrome()
    t0 = time.time()
    with sync_playwright() as pw:
        try:
            br = pw.chromium.launch(executable_path=exe, args=["--no-sandbox"])
        except Exception:
            subprocess.check_call([sys.executable, "-m", "playwright", "install", "chromium"], stdout=subprocess.DEVNULL)
            br = pw.chromium.launch(args=["--no-sandbox"])
        pg = br.new_page(viewport={"width": 1280, "height": 900}, accept_downloads=True)
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(f"http://127.0.0.1:{srv.server_port}/fit/index.html")
        wait(pg, "!!(window.BF && BF.S)", 30)
        pg.locator(f'#cat button[data-v="{a.bike}"]').click()
        pg.locator(f'#sub button[data-v="{style}"]').click()
        pg.locator("#crank").fill(str(crank))
        pg.locator(f'#dyn button[data-v="{1 if a.jazda else 0}"]').click()
        pg.set_input_files("#files", files)
        if not wait(pg, "!!(BF.S.chk && BF.S.chk.st === 'done' && !BF.S.photos.some(p => p.busy))", WAIT):
            pg.screenshot(path=os.path.join(out, "strona.png"), full_page=True)
            sys.exit("Strona nie skończyła liczyć" + (": " + "; ".join(errs) if errs else "") + f" — zobacz {out}/strona.png")
        pg.wait_for_timeout(400)
        R = pg.evaluate(READ)
        for i in range(len(R["photos"])):
            pg.evaluate("i => BF.select(i, true)", i)
            pg.wait_for_timeout(250)
            with pg.expect_download() as d:
                pg.evaluate("document.getElementById('save-png').click()")
            d.value.save_as(os.path.join(out, f"zdjecie-{i + 1}.png"))
        low = next((i for i, p in enumerate(R["photos"]) if p["kind"] == "side" and p["points"].get("pedal") and p["points"].get("bb") and p["points"]["pedal"][1] > p["points"]["bb"][1] + abs(p["points"]["pedal"][0] - p["points"]["bb"][0])), 0)
        pg.evaluate("i => BF.select(i, true)", low)
        pg.evaluate("() => { for (const id of ['vd-more', 'recs-d']) document.getElementById(id).open = true; BF.animSetup(); }")
        pg.wait_for_timeout(600)
        pg.screenshot(path=os.path.join(out, "strona.png"), full_page=True)
        br.close()
    srv.shutdown()
    R.update(settings={"bike": a.bike, "style": style, "crank": crank, "riding": a.jazda}, files=[os.path.basename(p) for p in files], errors=errs)
    json.dump(R, open(os.path.join(out, "wynik.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(os.path.join(out, "raport.txt"), "w", encoding="utf-8").write(R["report"] + "\n")
    print(R["report"])
    print(f"\nPunkty: {R['model']}; korba {crank:g} mm; {'z jazdy' if a.jazda else 'na postoju'}; {time.time() - t0:.0f} s.")
    if R["fail"]:
        print("UWAGA: sprawdzenie w lustrze się nie wykonało — nie podawaj decyzji.")
    elif not R["ok"]:
        print("NIE ZGADZA SIĘ zdjęcie z odbiciem — nie podawaj decyzji. Najpierw popraw punkt:")
        for q in R["bad"]:
            print(f"  zdjęcie {q['photo']}: {q['point'] or '?'}" + (f" ({q['name']} {q['a']} albo {q['b']})" if q["name"] else ""))
    print(f"Obejrzyj zdjęcia z punktami przed oceną: {out}/zdjecie-1.png … zdjecie-{len(R['photos'])}.png; strona z wynikiem: {out}/strona.png")


if __name__ == "__main__":
    main()
