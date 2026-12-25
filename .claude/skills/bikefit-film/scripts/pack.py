#!/usr/bin/env python3
"""Buduje samodzielną paczkę skilla do wgrania na claude.ai (Customize → Skills): dokłada silnik z fit/js, model pozy, kroje strony,
zaślepki bibliotek graficznych i bieżącą historię jako zalążek.

  python3 pack.py [katalog wyjściowy]   →  <katalog>/bikefit-film.skill
"""
import os, platform, re, shutil, subprocess, sys, tempfile, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
SKILL = os.path.dirname(HERE)
ROOT = os.path.abspath(os.path.join(SKILL, "..", "..", ".."))
out = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
stage = os.path.join(tempfile.mkdtemp(), "bikefit-film")

shutil.copytree(SKILL, stage, ignore=shutil.ignore_patterns("pack.py", "__pycache__", "engine", "assets", "evals"))
os.makedirs(os.path.join(stage, "engine"))
for f in ("plan.js", "geom.js", "motion.js", "detect.js", "tiles.js", "look.js", "mirror.js", "ride.js", "play.js"):
    shutil.copy(os.path.join(ROOT, "fit", "js", f), os.path.join(stage, "engine", f))
# style strony: dotyk.js wkłada je (z krojami) do strony z wynikiem filmu
os.makedirs(os.path.join(stage, "engine", "css"))
for f in ("fit.css", "play.css", "fonts.css"):
    shutil.copy(os.path.join(ROOT, "fit", "css", f), os.path.join(stage, "engine", "css", f))
ver = re.search(r"\?v=([0-9a-z-]+)", open(os.path.join(ROOT, "fit", "index.html"), encoding="utf-8").read())
open(os.path.join(stage, "engine", "VERSION"), "w").write((ver.group(1) if ver else "?") + "\n")
os.makedirs(os.path.join(stage, "assets"))
shutil.copy(os.path.join(ROOT, "fit", "vendor", "mediapipe", "pose_landmarker_full.task"), os.path.join(stage, "assets"))
shutil.copy(os.path.join(ROOT, "fit", "vendor", "mediapipe", "LICENSE"), os.path.join(stage, "assets", "LICENSE-mediapipe"))
# kroje strony (Saira, SIL OFL) — na stronie z wynikiem (dotyk.js) i na obrazku (wynik.js)
shutil.copytree(os.path.join(ROOT, "fit", "vendor", "fonts"), os.path.join(stage, "assets", "fonts"))
hist = os.path.join(ROOT, "fit", "history", "bikefit-historia.json")
if os.path.exists(hist):
    shutil.copy(hist, os.path.join(stage, "assets"))
# zaślepki libEGL/libGLESv2 dla tej architektury (gdy w środowisku docelowym nie ma kompilatora)
stub = os.path.join(stage, "assets", "glstub", platform.machine())
os.makedirs(stub)
src = os.path.join(tempfile.mkdtemp(), "stub.c")
open(src, "w").write("".join(f"void *{s}(void) {{ return 0; }}\n" for s in open(os.path.join(HERE, "glsyms.txt")).read().split()))
for n in ("libEGL.so.1", "libGLESv2.so.2"):
    subprocess.check_call(["cc", "-shared", "-fPIC", "-O1", f"-Wl,-soname,{n}", "-o", os.path.join(stub, n), src])

os.makedirs(out, exist_ok=True)
dst = os.path.join(out, "bikefit-film.skill")
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
    for d, _, files in os.walk(stage):
        for f in sorted(files):
            p = os.path.join(d, f)
            z.write(p, os.path.relpath(p, os.path.dirname(stage)))
print(f"{dst}  ({os.path.getsize(dst) / 1e6:.1f} MB)\nkatalog roboczy paczki: {stage}")
