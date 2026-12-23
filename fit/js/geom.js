// Ironroad · Bike fit — geometria: z punktów na zdjęciu (ciało + rower) liczy kąty i długości, porównuje je z zakresami
// dla stylu jazdy i układa zalecenia (siodło, mostek, korby, bloki). Czyste funkcje bez DOM: strona i Node (testy).
//
// Układ roweru: początek w suporcie, x do przodu (wzdłuż linii osi kół), y w górę. Dzięki temu nie ma znaczenia,
// w którą stronę na zdjęciu jedzie rower ani czy aparat był lekko przechylony.
(function (root) {
  'use strict';

  const DEG = 180 / Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
  const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
  const dot = (a, b) => a.x * b.x + a.y * b.y;
  const len = a => Math.hypot(a.x, a.y);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const unit = a => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const dir = deg => ({ x: Math.cos(deg / DEG), y: Math.sin(deg / DEG) }); // 0° = do przodu, 90° = w górę
  const ang = v => Math.atan2(v.y, v.x) * DEG;
  const wrap = d => ((d % 360) + 360) % 360;
  // kąt przy wierzchołku b (0–180°)
  const angle = (a, b, c) => { const u = sub(a, b), v = sub(c, b), l = len(u) * len(v); return l ? Math.acos(clamp(dot(u, v) / l, -1, 1)) * DEG : 0; };

  // ── style jazdy: zakresy, do których porównuję pozycję ──
  // Co stoi za liczbami (EV niżej: 'b' = badania, 'p' = praktyka fitterów, bez potwierdzenia w badaniach):
  // knee     zgięcie kolana w dolnym położeniu, zdjęcie w bezruchu: 25–35° (Holmes, Pruitt, Whalen 1994; przegląd Bini, Hume, Croft 2011
  //          zaleca 25–30°). W ruchu kolano jest zgięte o ok. 8° bardziej (Bini, Hume 2016: 8,2 ± 5°), stąd 33–43° dla klatki z jazdy
  //          (Ferrer-Roca i in. 2012 podają 30–40°). Ten sam na każdym rowerze (niżej).
  // elbow    kąt bark–łokieć–nadgarstek (180° = wyprost). U 50 wytrenowanych kolarzy w swobodnie wybranej pozycji zgięcie 19 ± 8°
  //          (Holliday, Swart 2021), czyli ok. 153–169°; zalecenie praktyków to 20–30° zgięcia na klamkach.
  // torso    tułów (biodro → bark) względem poziomu, ręce na klamkach — umowne widełki fitterów (ok. 30–45° szybka szosa, 40–55° rekreacja).
  // shoulder kąt biodro–bark–łokieć — w przeglądach nie ma ustalonego zalecenia; zakres umowny. Od 22.12 tylko do wglądu.
  // shoulderWrist kąt biodro–bark–nadgarstek (kąt pod pachą, do linii bark–dłoń) — praktyka fitterów (Motionysis, Retül).
  // hipMin   najmniejszy kąt bark–biodro–kolano w górnym położeniu korby — umowny (źródła podają od 45°); hipMax — największy (szosa).
  // kops     środek kolana względem osi pedału przy korbie poziomo, mm (+ = przed osią) — reguła bez podstaw biomechanicznych, tylko wskazówka.
  // kneeTop  zgięcie kolana w górnym położeniu korby; ankle — praca kostki w obrocie (tylko film). Bez nich: kolano u góry do 115°, kostka bez zakresu.
  // Normy ustala właściciel. 22.12.2026: zestawienie 22 źródeł (literatura, fitterzy, aplikacje, przeliczone na konwencje strony):
  // https://claude.ai/artifact/JfhkGXSQ4VQpy4fSuxt9fU. 23.12.2026: audyt, czy normy nie przeczą sobie nawzajem (model 8000 typowych sylwetek i korb
  // 167,5–175 mm oraz ten silnik na losowych ustawieniach) — właściciel zatwierdził jedne normy nogi i łokcia dla wszystkich rowerów:
  //   kolano na dole 33–43° w ruchu (w STYLES w bezruchu, czyli o DYNAMIC mniej): Holmes, Ferrer-Roca, Swart i Holliday, Velogic, Motionysis, Physiosports.
  //     Było osobno tri 32–45°, MTB 30–40° i 32–42°, a wyścig 33–40°. W badaniu 36 kolarzy szosowych i 19 czasowych (Jongerius i in. 2022) kolano na dole
  //     i u góry nie różniło się istotnie, więc triathlon też nie jest wyjątkiem; MTB: fitterzy trzymają kąt z szosy.
  //   kolano u góry do 115° (Motionysis). Było do 112°, a w MTB 107–113°: przy kolanie na dole w środku normy (38°) typowa osoba ma u góry 113–114°, więc
  //     obie normy naraz mogło spełnić ok. 60% sylwetek (przy 115° ok. 90%). Sama ta granica dawała „siodło 17 mm w górę” dla filmów 4 i 5.
  //   biodro u góry: tylko dolna granica 45° (tri 35°). Biodro u góry to tułów + opadanie uda, ok. 17° (11–22°), więc zakres 55–65° liczył tułów drugi raz,
  //     a w wyścigu ponad połowa normy tułowia była przez niego nieosiągalna. Górnej granicy pilnuje tułów.
  //   łokieć 140–160° (tri 90–100°, PedPowerPerform Lab). Wyścig miał 150–160° i przez przeliczanie tułowia przy łokciu w normie sam dawał „kierownica
  //     23 mm w dół”, choć łokieć ma nie wpływać na wynik.
  //   kolano nad osią pedału −40…0 mm (Velogic), tri bez normy; reguła umowna, więc rusza siodło dopiero ponad 20 mm poza normą.
  //   praca kostki: tylko górna granica 30° (wytrenowani kolarze w tym samym badaniu 21 ± 7°).
  // Od stylu zależy tułów: szosa endurance 40–50° i wyścig 30–45° (Pruitt i Matheny, Burt, Velogic), tri 15–25° (Velogic, Motionysis, Nick Harris — długi
  // dystans), MTB 50–65° i 45–65° (Retül, BikeFittr). Bark do łokcia tylko do wglądu: szosa 65–90°, tri 75–90°, MTB 60–90°.
  // Bark, biodro i łokieć to praktyka fitterów — przegląd Swart i Holliday 2019: te stawy prawie nie są zbadane.
  // Bark do nadgarstka (22.12): szosa 80–90° (Motionysis; ich zakres zakłada łokieć 135–150°). Z rąk tylko on decyduje o kierownicy
  // (zasięg); bark do łokcia to w praktyce bark do nadgarstka minus połowa ugięcia łokcia, (180 − łokieć) / 2 — tylko do wglądu.
  // Tułów i bark do nadgarstka do decyzji liczę przy łokciu w normie (armAt): ugięcie rąk to wybór zawodnika, nie rower.
  // drop     siodło wyżej niż kierownica o tyle mm · tilt pochylenie siodła (− = nos w dół) · head kąt główki ramy
  // hands    rozstaw nadgarstków / rozstaw barków na zdjęciu z przodu — umowny
  const STYLES = {
    race: { name: 'Szosa — wyścigowa', short: 'szosy wyścigowej', knee: [25, 35], kneeTop: [null, 115], torso: [30, 45], shoulder: [65, 90], shoulderWrist: [80, 90], elbow: [140, 160], hipMin: 45, hipMax: null, ankle: [null, 30], kops: [-40, 0], drop: [50, 110], tilt: [-3, 0.5], head: 73, hands: [0.9, 1.3], bar: true },
    endurance: { name: 'Szosa — endurance', short: 'szosy endurance', knee: [25, 35], kneeTop: [null, 115], torso: [40, 50], shoulder: [65, 90], shoulderWrist: [80, 90], elbow: [140, 160], hipMin: 45, hipMax: null, ankle: [null, 30], kops: [-40, 0], drop: [10, 70], tilt: [-3, 0.5], head: 72.5, hands: [0.9, 1.3], bar: true },
    tt: { name: 'Czasówka / triathlon', short: 'czasówki', knee: [25, 35], kneeTop: [null, 115], torso: [15, 25], shoulder: [75, 90], elbow: [90, 100], hipMin: 35, hipMax: null, kops: null, drop: [70, 160], tilt: [-9, 0], head: 73, hands: null, aero: true },
    xc: { name: 'MTB XC / maraton', short: 'MTB XC', knee: [25, 35], kneeTop: [null, 115], torso: [45, 65], shoulder: [60, 90], elbow: [140, 160], hipMin: 45, hipMax: null, kops: [-40, 0], drop: [0, 60], tilt: [-3, 0.5], head: 69, hands: [1.6, 2.3] },
    mtb: { name: 'MTB — endurance', short: 'MTB endurance', knee: [25, 35], kneeTop: [null, 115], torso: [50, 65], shoulder: [60, 90], elbow: [140, 160], hipMin: 45, hipMax: null, kops: [-40, 0], drop: [0, 60], tilt: [-3, 0.5], head: 69, hands: [1.6, 2.3] },
  };
  // Chwyt na zdjęciu (tylko kierownica szosowa). Zakresy tułowia, barku i łokcia w STYLES opisują jazdę na klamkomanetkach;
  // z dłońmi na górze kierownicy siedzi się o kilka stopni wyżej; w dolnym chwycie tułów schodzi o ok. 10–15°, a w pozycji aero na klamkach (przedramiona poziomo) łokieć jest zgięty prawie jak na lemondce.
  // W dolnym chwycie niski tułów bierze się z ugiętych łokci (ramię stoi wtedy bardziej pionowo, więc kąt w barku maleje) — ugięty łokieć
  // nie jest tam błędem ustawienia kierownicy, tylko sposobem jazdy; kierownicę ustawia się pod klamki.
  // To poprawki umowne — sprawdzone na zdjęciach zawodowców z wyścigów, nie na badaniach.
  const GRIPS = {
    hoods: { name: 'Klamkomanetki' },
    tops: { name: 'Górny chwyt (na kierownicy)', short: 'górny chwyt', torso: 6, hip: 6, shoulder: [65, 88] },
    drops: { name: 'Dolny chwyt', short: 'dolny chwyt', torso: -12, hip: -12, elbow: [110, 168], shoulder: [55, 92] },
    aero: { name: 'Aero na klamkach', short: 'aero na klamkach', torso: -8, hip: -8, elbow: [90, 125], shoulder: [60, 85] }
  };
  const POSE_ANKLE = 0.045; // przesunięcie kostki z modelu pozy w dół goleni (ułamek długości kolano–kostka)
  // Pięta i palce z modelu pozy nie leżą na podeszwie: „pięta” jest na zapiętku (6,5% długości buta przed jego tyłem i 11,5% nad
  // podeszwą), „palce” w ok. 80% długości buta, a linia między nimi jest o ok. 12° bardziej stroma niż podeszwa. Bez poprawki stopa
  // przy pedale na dole wychodziła 28° (palce w dół) zamiast 3–6°. Oś pedału: 69,5% długości buta od pięty, 13% pod podeszwą. Miary
  // z 72 klatek filmu 7 i ze zdjęć z 21 i 22.12.2026 (but z sylwetki); rozrzut ±5% długości buta i ±7° — jedna osoba, jedne buty.
  // Długość buta: 33,5% długości nogi (biodro–kolano–kostka; na zdjęciach i filmie 33–34%), pewniej niż z odległości pięta–palce (±13%).
  const POSE_SOLE = { turn: 12, len: 0.75, leg: 0.335, x: 0.065, y: 0.115, ax: 0.695, ay: 0.13 };
  // Łokieć „prawie prosty”: 5° przed górną granicą zakresu łokcia dla roweru (szosa 155°) — dalsza kierownica wyprostowałaby ręce.
  // ELBOW_FULL to wartość dla zakresu bez górnej granicy.
  const ELBOW_FULL = 165, elbowFull = r => (r && r[1] != null ? r[1] - 5 : ELBOW_FULL);
  // Typowy błąd jednej liczby ze zdjęcia przy punktach postawionych z dokładnością ok. 1 cm (symulacja na silniku); z filmu zastępuje go rozrzut z obrotów.
  const UNCERT = { kneeBottom: 3, kneeTop: 3, hipTop: 2, torso: 2, shoulder: 3, shoulderWrist: 3, elbow: 5, kops: 12 };
  // Jak daleko (w stopniach obrotu korby) wolno szacować z innego położenia: kolano na dole i u góry do 60° (błąd modelu do ok. 4°),
  // kolano nad osią pedału do 45° (dalej błąd suportu przenosi się na wynik 1:1). Rada o siodle przód–tył tylko ze zdjęcia przy 3:00.
  const EST_MAX = { knee: 60, kops: 45 }, CONV_MIN = 2.5, CONV_FULL = 7.5; // od ilu stopni obok położenia przeliczam odczyt na 6:00 / 3:00 / 12:00 — płynnie, od CONV_FULL w całości
  const FOOT = [-2, 28]; // pochylenie stopy (pięta → palce) przy pedale na dole, + = palce niżej; widełki umowne
  const DYNAMIC = 8; // o tyle stopni kolano jest bardziej zgięte w ruchu niż w bezruchu (dolne położenie korby)
  // Wagi kątów (21.12.2026, ręce 22.12): jak mocne są dowody i co grozi, gdy kąt jest zły. Kolano na dole — jedyny kąt z badań (wysokość
  // siodła). Z rąk liczy się tylko bark do nadgarstka (zasięg; wytyczna fitterów, jak kolano nad pedałem). Łokieć i bark do łokcia
  // mają wagę 0: ugięcie łokcia to sposób trzymania rąk, a nie ustawienie roweru (zostaje wskazówka i blokada „kierownica dalej” od
  // 5° przed górną granicą łokcia), a bark do łokcia to bark do nadgarstka minus połowa ugięcia łokcia — liczony osobno dodawałby
  // łokieć drugi raz (stąd była rada „kierownica 90 mm do przodu”). Odchylenie w martwej strefie (powtarzalność pomiaru 2–3°) liczy się jako zero.
  // Wagi porządkują decyzje (symulator siodła i kierownicy, kolejność priorytetów), nie zmieniają zakresów.
  const WEIGHTS = { kneeBottom: 3, hipTop: 2, kneeTop: 1.5, torso: 1.5, shoulderWrist: 1, kops: 1, ankleRange: 0.5, elbow: 0, shoulder: 0 };
  // Biodro u góry do decyzji przy łokciu w normie? Fizycznie tak (prostsze ręce podnoszą tułów i otwierają biodro o tyle samo), ale
  // właściciel zatwierdził przeliczanie tylko tułowia i barku do nadgarstka (22.12). Klatki z filmu 7: biodro 67,5° → 71° przy łokciu
  // 140°, a kierownica 27 mm w dół i 27 do przodu zamiast 5 i 4 — decyzja należy do właściciela, do tego czasu biodro jak na zdjęciu.
  const NORM_HIP = false;
  // frame: noga na pojedynczych klatkach z jazdy — jeden obrót i model pozy na jednej klatce: te same klatki filmu 7 dają kolano na dole
  // o 4° ±1,5 niżej niż cały film (15 obrotów), więc zmiana siodła dopiero ponad 3° poza zakresem (film: 2°).
  const LEG_ANG = ['kneeBottom', 'kneeTop', 'hipTop'];
  const DEADBAND = { deg: 2, mm: 10, frame: 3 }; // kolano nad pedałem: 10 mm ≈ 2°, pomiar z filmu ma 2–3 cm
  const MM_PER_DEG = 5; // przy sumowaniu kar milimetry przeliczam na stopnie: 5 mm = 1°
  const EV = { kneeBottom: 'b', elbow: 'b', kneeTop: 'p', hipTop: 'p', kops: 'p', foot: 'p', torso: 'p', shoulder: 'p', shoulderWrist: 'p', tilt: 'p', drop: 'p', lKnee: 'p', rKnee: 'p', pelvis: 'p', shoulders: 'p', hands: 'p' };
  const WHEELS = { 622: '700C / 29″ (622 mm)', 584: '650B / 27,5″ (584 mm)', 559: '26″ (559 mm)', 406: '20″ (406 mm)' };
  const DEFAULTS = { style: 'endurance', bsd: 622, tire: 28, crank: 172.5, inseam: null, dynamic: null, grip: 'hoods', trainer: false };
  // promień koła z oponą: obręcz + dwie wysokości opony (wysokość ≈ szerokość)
  const wheelRadius = cfg => ((+cfg.bsd || 622) + 2 * (+cfg.tire || 28)) / 2;

  // ── punkty ──
  const SIDE_PTS = [
    { id: 'shoulder', g: 'body', name: 'Bark', hint: 'środek stawu barkowego' },
    { id: 'elbow', g: 'body', name: 'Łokieć', hint: 'oś zgięcia łokcia' },
    { id: 'wrist', g: 'body', name: 'Nadgarstek', hint: 'środek nadgarstka' },
    { id: 'hip', g: 'body', name: 'Biodro', hint: 'krętarz większy — twarda kość z boku biodra' },
    { id: 'knee', g: 'body', name: 'Kolano', hint: 'oś stawu, z boku kolana' },
    { id: 'ankle', g: 'body', name: 'Kostka', hint: 'kostka boczna' },
    { id: 'heel', g: 'body', name: 'Pięta', hint: 'tył buta przy podeszwie' },
    { id: 'toe', g: 'body', name: 'Palce', hint: 'czubek buta' },
    { id: 'bb', g: 'bike', name: 'Suport', hint: 'środek dużej zębatki z przodu, wokół którego kręcą się korby' },
    { id: 'pedal', g: 'bike', name: 'Środek pedału', hint: 'tam, gdzie pedał jest wkręcony w korbę: koniec ramienia korby, pod przodem buta (noga bliżej aparatu)' },
    { id: 'saddleBack', g: 'bike', name: 'Tył siodła', hint: 'tylna krawędź siodła, na górze' },
    { id: 'saddleNose', g: 'bike', name: 'Nos siodła', hint: 'czubek siodła, na górze' },
    { id: 'stemBase', g: 'bike', name: 'Mostek przy sterach', hint: 'tylny koniec mostka: oś rury sterowej (pod kapslem ze śrubą), w połowie wysokości mostka' },
    { id: 'bar', g: 'bike', name: 'Mostek przy kierownicy', hint: 'przedni koniec mostka: środek rury kierownicy w obejmie' },
    { id: 'rearAxle', g: 'bike', name: 'Oś tylnego koła', hint: 'sam środek tylnego koła (piasta)' },
    { id: 'frontAxle', g: 'bike', name: 'Oś przedniego koła', hint: 'sam środek przedniego koła (piasta)' },
    { id: 'tire', g: 'bike', name: 'Krawędź opony', hint: 'dowolny punkt na zewnętrznej krawędzi przedniej opony — z tego biorę skalę' }
  ];
  const WHEEL_PTS = ['rearAxle', 'frontAxle', 'tire']; // na trenażerze bez kół nie ma ich na zdjęciu
  const FRONT_PTS = [
    { id: 'rShoulder', g: 'body', name: 'Bark prawy' }, { id: 'lShoulder', g: 'body', name: 'Bark lewy' },
    { id: 'rElbow', g: 'body', name: 'Łokieć prawy' }, { id: 'lElbow', g: 'body', name: 'Łokieć lewy' },
    { id: 'rWrist', g: 'body', name: 'Nadgarstek prawy' }, { id: 'lWrist', g: 'body', name: 'Nadgarstek lewy' },
    { id: 'rHip', g: 'body', name: 'Biodro prawe' }, { id: 'lHip', g: 'body', name: 'Biodro lewe' },
    { id: 'rKnee', g: 'body', name: 'Kolano prawe', hint: 'środek rzepki' }, { id: 'lKnee', g: 'body', name: 'Kolano lewe', hint: 'środek rzepki' },
    { id: 'rAnkle', g: 'body', name: 'Kostka prawa', hint: 'środek stawu skokowego' }, { id: 'lAnkle', g: 'body', name: 'Kostka lewa', hint: 'środek stawu skokowego' }
  ];
  FRONT_PTS.forEach(p => { if (!p.hint) p.hint = 'strona zawodnika, nie zdjęcia'; });

  // ── punkty z modelu pozy (33 punkty MediaPipe / BlazePose, współrzędne 0–1) → punkty strony ──
  // Z boku widać tę stronę ciała, w którą stronę zdjęcia jedzie rower: jedzie w prawo = widać prawy bok.
  const LM = { nose: 0, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28, lHeel: 29, rHeel: 30, lToe: 31, rToe: 32 };
  function fromPose(lm, w, h, kind, raw) { // raw: pięta i palce tak, jak stawia je model (do dopasowania buta)
    const p = i => lm[i].rt ? { x: lm[i].x * w, y: lm[i].y * h, auto: true, rt: true } : { x: lm[i].x * w, y: lm[i].y * h, auto: true };
    const out = {};
    if (kind === 'front') { for (const d of FRONT_PTS) out[d.id] = p(LM[d.id]); return out; }
    const hx = (lm[23].x + lm[24].x) / 2, wx = (lm[15].x + lm[16].x) / 2, sx = (lm[11].x + lm[12].x) / 2;
    const fwd = Math.abs(wx - hx) > 0.02 ? wx - hx : Math.abs(sx - hx) > 0.01 ? sx - hx : lm[0].x - hx;
    const s = fwd >= 0 ? 'r' : 'l';
    for (const k of ['Shoulder', 'Elbow', 'Wrist', 'Hip', 'Knee', 'Ankle', 'Heel', 'Toe']) out[k.toLowerCase()] = p(LM[s + k]);
    // kalibracja na zdjęciach z poprawionymi ręcznie punktami (3 zdjęcia, 6:00 / 3:00 / 12:00): model stawia kostkę 2–3 cm za wysoko,
    // wzdłuż goleni — przesuwam ją o 4,5% długości kolano–kostka w dół goleni (ok. 15–20 mm)
    // (drugi model pozy, rt, trafia w kostkę boczną do 1 cm — bez poprawki)
    if (out.knee && out.ankle && !out.ankle.rt) { const a = out.ankle, d = sub(a, out.knee); out.ankle = { x: a.x + d.x * POSE_ANKLE, y: a.y + d.y * POSE_ANKLE, auto: true }; }
    if (!raw) { const s = sole(out.ankle, out.heel, out.toe, out.hip && out.knee && out.ankle ? dist(out.hip, out.knee) + dist(out.knee, out.ankle) : 0); if (s) { out.heel = Object.assign(s.heel, { auto: true }); out.toe = Object.assign(s.toe, { auto: true }); } }
    return out;
  }

  // pięta, palce i oś pedału na podeszwie z punktów modelu pozy (kostka, pięta, palce); null, gdy punktów brakuje
  function sole(ankle, heel, toe, leg) { // leg: długość nogi w pikselach, gdy znana
    if (!ankle || !heel || !toe) return null;
    if (heel.rt && toe.rt) return soleRt(ankle, heel, toe, leg);
    const v = sub(toe, heel), l = len(v); if (l < 1) return null;
    const side = v.x * (ankle.y - heel.y) - v.y * (ankle.x - heel.x) >= 0 ? 1 : -1; // po której stronie linii pięta–palce jest kostka
    const u = rot(mul(v, 1 / l), side * POSE_SOLE.turn), n = { x: -side * u.y, y: side * u.x }, L = leg > 0 ? leg * POSE_SOLE.leg : l / POSE_SOLE.len; // n: od podeszwy do kostki
    const h = sub(heel, add(mul(u, POSE_SOLE.x * L), mul(n, POSE_SOLE.y * L)));
    return { heel: h, toe: add(h, mul(u, L)), axle: add(h, sub(mul(u, POSE_SOLE.ax * L), mul(n, POSE_SOLE.ay * L))) };
  }

  // To samo z punktów drugiego modelu (RTMPose): pięta to kość piętowa, palce — czubek dużego palca, więc leżą w bucie, nie na podeszwie.
  // SOLE_RT: gdzie wypadają na długości buta (od tylnego dolnego rogu podeszwy do czubka) i nad podeszwą — średnio na 11 zdjęciach z
  // butem wskazanym przez dwóch oceniających, rozrzut 1–4 %; czubek o 7 mm niżej po drugiej parze ocen i po porównaniu z butem śledzonym na
  // filmach (linia pięta–czubek stała o 2° za bardzo palcami w górę). But dopasowuję do trzech punktów naraz (przesunięcie, obrót, skala).
  const SOLE_RT = { heel: [0.126, 0.131], toe: [0.903, 0.062], ankle: [0.250, 0.320], axle: [0.645, -0.099], leg: 0.36 };
  function soleRt(ankle, heel, toe, leg) {
    const P = [heel, toe, ankle], v = sub(toe, heel), side = v.x * (ankle.y - heel.y) - v.y * (ankle.x - heel.x) >= 0 ? 1 : -1, T = [SOLE_RT.heel, SOLE_RT.toe, SOLE_RT.ankle].map(t => ({ x: t[0], y: side * t[1] }));
    const mp = mul(P.reduce(add), 1 / 3), mt = mul(T.reduce(add), 1 / 3); let c = 0, s = 0, q = 0; // y w układzie buta — w stronę kostki
    P.forEach((p, i) => { const a = sub(T[i], mt), b = sub(p, mp); c += a.x * b.x + a.y * b.y; s += a.x * b.y - a.y * b.x; q += a.x * a.x + a.y * a.y; });
    const n = Math.hypot(c, s); if (!(n > 0)) return null; c /= n; s /= n;
    const L = leg > 0 ? (n / q + SOLE_RT.leg * leg) / 2 : n / q, at = t => { const a = mul(sub({ x: t[0], y: side * t[1] }, mt), L); return add(mp, { x: c * a.x - s * a.y, y: s * a.x + c * a.y }); };
    return { heel: at([0, 0]), toe: at([1, 0]), axle: at(SOLE_RT.axle) };
  }

  // ── położenie korby ──
  // kąt: 0° = pedał u góry (12:00), 90° = z przodu (3:00), 180° = na dole (6:00)
  const PHASES = { bottom: 'na dole', front: 'z przodu', top: 'u góry', back: 'z tyłu', other: 'pomiędzy' };
  const phaseOf = deg => deg >= 330 || deg <= 25 ? 'top' : deg >= 60 && deg <= 120 ? 'front' : deg >= 150 && deg <= 195 ? 'bottom' : deg >= 240 && deg <= 300 ? 'back' : 'other';
  const clock = deg => { const m = Math.round(wrap(deg) * 2 / 15) * 15 % 720, h = Math.floor(m / 60) || 12; return h + ':' + String(m % 60).padStart(2, '0'); };

  // typowe pochylenie stopy (palce w dół) w obrocie korby: najbardziej płasko tuż za poziomem z przodu, najmocniej przy podciąganiu
  const footTilt = deg => 17 - 9 * Math.cos((deg - 100) / DEG);
  const rot = (v, deg) => { const c = Math.cos(deg / DEG), s = Math.sin(deg / DEG); return { x: v.x * c - v.y * s, y: v.x * s + v.y * c }; };

  // noga jako dwa odcinki: biodro w H, kostka w A → gdzie jest kolano (zawsze z przodu) i jaki ma kąt
  function leg(H, A, L1, L2) {
    const d = clamp(dist(H, A), Math.abs(L1 - L2) + 1e-6, L1 + L2 - 1e-6);
    const inner = Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1)) * DEG;
    const a = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1)) * DEG;
    return { knee: add(H, mul(dir(ang(sub(A, H)) + a), L1)), flex: 180 - inner, reach: d, over: dist(H, A) > L1 + L2 };
  }

  // ── zdjęcie z boku ──
  // footRot: obrót stopy w układzie roweru w funkcji kąta korby (°), z dopasowania buta na kilku zdjęciach — zamiast typowego footTilt
  function sideMetrics(P, cfg, phaseSet, footRot) {
    cfg = Object.assign({}, DEFAULTS, cfg);
    const has = (...ids) => ids.every(i => P[i]);
    // kierunek jazdy i poziom: linia osi kół; bez niej — poziom zdjęcia i kierunek z ułożenia ciała
    let f, level = false;
    if (has('rearAxle', 'frontAxle')) { f = unit(sub(P.frontAxle, P.rearAxle)); level = true; }
    else {
      const pairs = [['hip', 'wrist'], ['hip', 'shoulder'], ['saddleBack', 'saddleNose'], ['stemBase', 'bar'], ['bb', 'bar']];
      let s = 1;
      for (const [a, b] of pairs) if (has(a, b) && Math.abs(P[b].x - P[a].x) > 1) { s = Math.sign(P[b].x - P[a].x); break; }
      f = { x: s, y: 0 };
    }
    let up = { x: f.y, y: -f.x }; if (up.y > 0) up = mul(up, -1);
    const o = P.bb || P.hip || { x: 0, y: 0 };
    const Q = {}; for (const k in P) if (P[k]) { const d = sub(P[k], o); Q[k] = { x: dot(d, f), y: dot(d, up) }; }
    const back = q => add(o, add(mul(f, q.x), mul(up, q.y))); // układ roweru → piksele zdjęcia

    // skala: promień koła (pewniejszy, bo dłuższy), w zapasie długość korby
    const mmWheel = has('frontAxle', 'tire') ? wheelRadius(cfg) / dist(P.frontAxle, P.tire) : null;
    const mmCrank = has('bb', 'pedal') && cfg.crank ? cfg.crank / (P.bb.cr > 5 ? P.bb.cr : dist(P.bb, P.pedal)) : null; // cr — wspólny promień korby z kilku zdjęć
    const mm = mmWheel || mmCrank, v = {}, est = {};
    // Suport i okrąg korby dopasowane do toru stopy na filmie (bb.fit): skala z korby jest wtedy pewna i leży w płaszczyźnie nogi,
    // więc milimetry dla siodła liczę z niej, a nie z koła, które jest kilkanaście centymetrów dalej od kamery.
    const fitCrank = !!(mmCrank && P.bb.fit && !P.bb.guess && !P.pedal.guess);
    const M = { f, up, o, Q, back, level, mm, fitCrank, mmLeg: fitCrank ? mmCrank : mm, scaleFrom: mmWheel ? 'wheel' : mmCrank ? 'crank' : null, v, est, facing: f.x >= 0 ? 1 : -1 };

    if (has('hip', 'knee', 'ankle')) { v.kneeFlex = 180 - angle(Q.hip, Q.knee, Q.ankle); M.L1 = dist(Q.hip, Q.knee); M.L2 = dist(Q.knee, Q.ankle); }
    if (has('shoulder', 'hip', 'knee')) v.hip = angle(Q.shoulder, Q.hip, Q.knee);
    if (has('shoulder', 'hip')) v.torso = ang(sub(Q.shoulder, Q.hip));
    if (has('hip', 'shoulder', 'elbow')) v.shoulder = angle(Q.hip, Q.shoulder, Q.elbow);
    if (has('hip', 'shoulder', 'wrist')) v.shoulderWrist = angle(Q.hip, Q.shoulder, Q.wrist);
    if (has('shoulder', 'elbow', 'wrist')) v.elbow = angle(Q.shoulder, Q.elbow, Q.wrist);
    if (has('elbow', 'wrist')) v.forearm = ang(sub(Q.wrist, Q.elbow)); // przedramię względem poziomu: 0° płasko do przodu, minus — dłoń niżej niż łokieć
    if (has('heel', 'toe')) v.foot = -ang(sub(Q.toe, Q.heel)); // + = palce niżej niż pięta
    // kostka: kąt między podudziem a stopą (90° — stopa prostopadle do goleni, więcej — palce w dół)
    if (has('knee', 'ankle', 'heel', 'toe')) v.ankle = angle(Q.knee, Q.ankle, add(Q.ankle, sub(Q.toe, Q.heel)));
    // O ile zmieniłoby się zgięcie kolana, gdyby stopa obróciła się wokół swojego przodu o d stopni (+ = palce bardziej w dół):
    // uniesiona pięta przybliża kostkę do biodra i zgina kolano, opuszczona — prostuje. Kąt kolana czytam więc razem ze stopą
    // (Millour i in. 2020: u zawodowców kąt kolana przy wybranej wysokości siodła zależy od ułożenia stopy).
    if (has('hip', 'knee', 'ankle', 'heel', 'toe')) {
      const ball = add(Q.heel, mul(sub(Q.toe, Q.heel), 0.7)), k0 = v.kneeFlex;
      M.kneeIfFoot = d => { const r = leg(Q.hip, add(ball, rot(sub(Q.ankle, ball), -d)), M.L1, M.L2); return r.over ? null : r.flex - k0; };
    }

    if (has('bb', 'pedal')) { v.crankDeg = wrap(Math.atan2(Q.pedal.x, Q.pedal.y) * DEG); M.crankPx = P.bb.cr > 5 ? P.bb.cr : len(Q.pedal); /* cr — wspólny promień korby z kilku zdjęć (dopasowanie buta): ta sama skala na każdym */ if (mmWheel) v.crankSeen = M.crankPx * mmWheel; }
    M.phaseAuto = v.crankDeg != null ? phaseOf(v.crankDeg) : 'other'; // bez suportu i osi pedału nie zgaduję, gdzie jest korba
    M.phaseSure = v.crankDeg != null;
    M.phase = phaseSet && phaseSet !== 'auto' ? phaseSet : M.phaseAuto;

    if (has('knee', 'pedal') && mm) v.kops = (Q.knee.x - Q.pedal.x) * mm;
    // gdzie pod stopą jest oś pedału: % długości buta od pięty — tylko z pedału wskazanego na zdjęciu, nie z propozycji
    if (has('heel', 'toe', 'pedal') && !P.pedal.guess && !P.pedal.der) { const ft = sub(Q.toe, Q.heel), l2 = dot(ft, ft); if (l2 > 1) v.axle = 100 * dot(sub(Q.pedal, Q.heel), ft) / l2; }
    if (has('saddleBack', 'saddleNose')) {
      M.saddle = mid(Q.saddleBack, Q.saddleNose);
      v.tilt = ang(sub(Q.saddleNose, Q.saddleBack));
      if (P.bb && mm) { v.saddleH = len(M.saddle) * mm; v.setback = -Q.saddleNose.x * mm; v.seatAngle = ang({ x: -M.saddle.x, y: M.saddle.y }); }
      if (P.bar && mm) { v.drop = (M.saddle.y - Q.bar.y) * mm; v.cockpit = dist(Q.saddleNose, Q.bar) * mm; }
    }
    if (has('stemBase', 'bar')) { if (mm) v.stemLen = dist(Q.stemBase, Q.bar) * mm; v.stemAngle = ang(sub(Q.bar, Q.stemBase)); }

    // punkty ustawione automatycznie z geometrii roweru (a nie znalezione na zdjęciu) — dopóki ich nie sprawdzisz, wymiary są przybliżone
    const guess = (...ids) => ids.some(i => P[i] && P[i].guess);
    M.rough = { saddle: guess('saddleBack', 'saddleNose', 'bb'), bar: guess('bar'), stem: guess('stemBase', 'bar'), crank: guess('bb', 'pedal'), scale: !mmWheel && guess('bb', 'pedal') };

    // z jednego zdjęcia: jak wyglądałaby noga w innym położeniu korby (stopa obraca się wokół osi pedału tak, jak u typowego kolarza).
    // Promień to prawdziwa długość korby, gdy skala jest z koła — źle postawiony środek pedału nie psuje wtedy wyniku.
    // Przeliczam najwyżej o 120° obrotu korby: dalej (np. z góry na dół) błąd punktów rośnie do kilkunastu stopni.
    // Z suportu albo pedału ustawionego automatycznie nie szacuję wcale — to byłoby zgadywanie na zgadywaniu.
    if (has('hip', 'knee', 'ankle', 'bb', 'pedal') && !M.rough.crank) {
      const c = mmWheel && cfg.crank ? cfg.crank / mmWheel : M.crankPx, ped = mul(unit(Q.pedal), c);
      const off = sub(Q.ankle, ped), t0 = footTilt(v.crankDeg), f0 = footRot ? footRot(v.crankDeg) : 0;
      const turn = deg => footRot ? footRot(deg) - f0 : t0 - footTilt(deg); // obrót stopy względem tego zdjęcia: zmierzony z buta albo typowy
      M.footFrom = footRot ? 'shoe' : 'typical';
      const at = (deg, H, foot) => { const p = mul({ x: Math.sin(deg / DEG), y: Math.cos(deg / DEG) }, c); return Object.assign(leg(H || Q.hip, add(p, rot(off, turn(deg) - (foot || 0))), M.L1, M.L2), { pedal: p }); }; // H: biodro przesunięte (symulacja siodła), foot: o ile palce bardziej w dół
      const away = deg => { const d = Math.abs(wrap(v.crankDeg - deg)); return Math.min(d, 360 - d); };
      M.legAt = at; // do sprawdzenia, czy zdjęcia w różnych położeniach korby pasują do siebie
      // dół to godzina 6: korba pionowo w dół (180°), a nie miejsce największego wyprostu — tam mierzy się kolano przy fittingu
      // i tam rysuję nogę; różnica między nimi to zwykle poniżej 1°
      const far = at(180);
      let near = null, nearD = 0;
      for (let d = 300; d <= 400; d += 1) { const r = at(d); if (!near || r.reach < near.reach) { near = r; nearD = d % 360; } }
      const fr = at(90);
      // „duch” nogi w innym położeniu korby, w pikselach zdjęcia — strona rysuje, jak noga ułoży się przy 6:00 i 3:00
      const ghost = (deg, r) => {
        const p = mul({ x: Math.sin(deg / DEG), y: Math.cos(deg / DEG) }, c), tw = turn(deg), g = { deg, flex: r.flex, hip: back(Q.hip), knee: back(r.knee), ankle: back(add(p, rot(off, tw))), pedal: back(p), bb: back({ x: 0, y: 0 }) };
        if (Q.heel) g.heel = back(add(p, rot(sub(Q.heel, ped), tw))); if (Q.toe) g.toe = back(add(p, rot(sub(Q.toe, ped), tw)));
        return g;
      };
      M.ghost = {};
      // z pedału z tyłu (noga w drodze do góry, kolano zgięte pod kątem prostym) wyprostu nie szacuję: 2–3 cm błędu punktów daje tam kilkanaście stopni
      M.estAway = { bottom: away(180), top: away(0), front: away(90) };
      if (away(180) <= EST_MAX.knee && !far.over) { est.kneeBottom = far.flex; M.ghost.bottom = ghost(180, far); }
      if (away(0) <= EST_MAX.knee && !near.over) {
        est.kneeTop = near.flex; M.ghost.top = ghost(nearD, near);
        // biodro u góry to najciaśniejszy kąt w górnej części obrotu, nie kąt w chwili największego zgięcia kolana (różnica 6–10°)
        if (Q.shoulder) { let hm = Infinity; for (let d = 300; d <= 400; d += 2) { const r = at(d); if (!r.over) hm = Math.min(hm, angle(Q.shoulder, Q.hip, r.knee)); } if (hm < Infinity) est.hipTop = hm; }
      }
      if (mm && away(90) <= EST_MAX.kops && !fr.over) { est.kops = (fr.knee.x - fr.pedal.x) * mm; M.ghost.front = Object.assign(ghost(90, fr), { kops: est.kops }); }
    }
    return M;
  }

  // ── propozycja punktów roweru ──
  // Koła są znalezione na zdjęciu (detect.js): W = { a: {x, y}, b: {x, y}, r } w pikselach. Reszta to typowa geometria roweru danego stylu
  // i sylwetka: suport z długości tylnych widełek i obniżenia suportu, środek pedału pod przodem stopy na okręgu korby, siodło na linii
  // rury podsiodłowej pod biodrem, kierownica pod dłońmi. To punkt wyjścia do poprawienia (guess: true), nie pomiar.
  const GEO = {
    race: { cs: 410, drop: 70, seat: 73.5, stem: 110 }, endurance: { cs: 415, drop: 72, seat: 73.5, stem: 100 },
    tt: { cs: 405, drop: 72, seat: 77, stem: 80, sad: 245 }, xc: { cs: 435, drop: 58, seat: 74.5, stem: 70 }, mtb: { cs: 435, drop: 58, seat: 74.5, stem: 70 }
  };
  const HANDS = { hoods: [-80, -40], tops: [35, -35], drops: [-50, 100], aero: [-110, -50], flat: [15, -35] }; // środek kierownicy względem nadgarstka: do przodu, w górę (mm)
  // Bez kół (trenażer, rower stacjonarny) nie ma czego wykrywać: poziom to krawędź zdjęcia, wielkość biorę z długości nogi,
  // a suport stawiam pod stopą według położenia korby (phase: 'bottom' | 'front' | 'top'; bez niego — po zgięciu kolana).
  // K: punkty roweru już sprawdzone przez człowieka (suport, środek pedału) — reszta propozycji opiera się na nich.
  function guessBike(P, cfg, W, phase, K) {
    cfg = Object.assign({}, DEFAULTS, cfg); K = K || {};
    const st = STYLES[cfg.style] || STYLES.endurance, g = GEO[cfg.style] || GEO.endurance, out = {};
    let s = 1;
    for (const [a, b] of [['hip', 'wrist'], ['hip', 'shoulder'], ['heel', 'toe']]) if (P[a] && P[b] && Math.abs(P[b].x - P[a].x) > 1) { s = Math.sign(P[b].x - P[a].x); break; }
    const put = (id, p, guess) => { out[id] = Object.assign({ x: p.x, y: p.y, auto: true }, guess ? { guess: true } : {}); };
    // przód stopy: pod nim leży środek pedału
    let ball = null;
    const sole = (up, px) => {
      const ft = sub(P.toe, P.heel); let n = unit({ x: -ft.y, y: ft.x });
      if (P.ankle ? dot(sub(P.ankle, P.heel), n) > 0 : dot(n, up) > 0) n = mul(n, -1); // w stronę podeszwy
      return add(add(P.heel, mul(ft, 0.7)), mul(n, px(28)));
    };
    let f, up, px, bb;
    if (W) {
      const L = W.a.x <= W.b.x ? W.a : W.b, R = L === W.a ? W.b : W.a, rear = s < 0 ? R : L, front = s < 0 ? L : R;
      f = unit(sub(front, rear)); up = { x: f.y, y: -f.x }; if (up.y > 0) up = mul(up, -1);
      px = v => v * W.r / wheelRadius(cfg);
      put('rearAxle', rear); put('frontAxle', front); put('tire', add(front, mul(unit(add(f, up)), W.r)));
      bb = K.bb || add(rear, add(mul(f, px(Math.sqrt(g.cs * g.cs - g.drop * g.drop))), mul(up, -px(g.drop))));
      if (P.heel && P.toe && cfg.crank) { ball = sole(up, px); const d = sub(ball, bb); if (len(d) > 1) put('pedal', add(bb, mul(unit(d), px(cfg.crank))), true); }
    } else {
      if (!(P.hip && P.knee && P.ankle && P.heel && P.toe && cfg.crank)) return out;
      // tylko gdy sylwetka wygląda na kolarza z boku: tułów pochylony do przodu, biodro nad kolanem i stopą
      if (P.shoulder) { const t = Math.atan2(P.hip.y - P.shoulder.y, (P.shoulder.x - P.hip.x) * s) * DEG; if (t < -5 || t > 70) return out; }
      if (P.hip.y > P.ankle.y - 0.5 * dist(P.knee, P.ankle) || P.hip.y > P.knee.y + 0.3 * dist(P.hip, P.knee)) return out;
      f = { x: s, y: 0 }; up = { x: 0, y: -1 };
      const legPx = dist(P.hip, P.knee) + dist(P.knee, P.ankle), legMm = cfg.inseam ? cfg.inseam * 10 + 10 : 850; // udo + podudzie
      px = K.bb && K.pedal && dist(K.bb, K.pedal) > 5 ? v => v * dist(K.bb, K.pedal) / cfg.crank : v => v * legPx / legMm; // sprawdzona korba to lepsza miara niż typowa noga
      const flex = 180 - angle(P.hip, P.knee, P.ankle), mid = ((P.heel.x + P.toe.x) / 2 - P.hip.x) * s; // stopa przed biodrem: daleko — pedał z przodu, prawie pod nim — z tyłu
      // próg w połowie między oboma położeniami: na filmach z jazdy stopa jest przy pedale z przodu 240–360 mm przed biodrem, a przy pedale z tyłu od −140 do 60 mm
      const ph = phase && phase !== 'auto' && phase !== 'other' ? phase : flex < 55 ? 'bottom' : flex > 100 ? 'top' : mid < px(130) ? 'back' : 'front';
      const t = { bottom: 175, top: 5, front: 90, back: 270 }[ph] / DEG, c = px(cfg.crank);
      ball = K.pedal || sole(up, px); put('pedal', ball, true);
      bb = K.bb || sub(ball, add(mul(f, Math.sin(t) * c), mul(up, Math.cos(t) * c)));
    }
    put('bb', bb, true);
    if (P.hip) {
      const h = dot(sub(P.hip, bb), up) - px(65); // staw biodrowy jest kilka centymetrów nad siodłem
      if (h > px(380)) {
        const m = add(bb, add(mul(f, -h / Math.tan(g.seat / DEG)), mul(up, h))), half = px((g.sad || 265) / 2);
        put('saddleBack', sub(m, mul(f, half)), true); put('saddleNose', add(m, mul(f, half)), true);
      }
    }
    if (st.aero && P.elbow) { // kierownica bazowa leży pod podłokietnikami, kilka centymetrów pod łokciem
      const bar = add(P.elbow, add(mul(f, px(40)), mul(up, -px(90))));
      put('bar', bar, true); put('stemBase', sub(bar, mul(f, px(g.stem))), true);
    }
    if (P.wrist && !st.aero) {
      const o = HANDS[st.bar ? (HANDS[cfg.grip] ? cfg.grip : 'hoods') : 'flat'], bar = add(P.wrist, add(mul(f, px(o[0])), mul(up, px(o[1]))));
      put('bar', bar, true);
      put('stemBase', sub(bar, add(mul(f, px(g.stem * 0.99)), mul(up, px(g.stem * 0.14)))), true);
      out.stemBase.pxmm = px(1); // skala dla wykrywania mostka na zdjęciu (detect.js)
    }
    return out;
  }
  // środek pedału pod przodem stopy, na okręgu korby o promieniu c (px) wokół suportu — po przeniesieniu suportu z innego zdjęcia
  function pedalAt(P, bb, c) {
    if (!(P.heel && P.toe)) return null;
    const ft = sub(P.toe, P.heel); let n = unit({ x: -ft.y, y: ft.x });
    if (P.ankle ? dot(sub(P.ankle, P.heel), n) > 0 : n.y < 0) n = mul(n, -1);
    const d = sub(add(add(P.heel, mul(ft, 0.7)), mul(n, c * 28 / 172.5)), bb);
    return len(d) > 1 ? add(bb, mul(unit(d), c)) : null;
  }

  // ── zdjęcie z przodu ──
  // lewa / prawa = strony zawodnika. Odchylenie kolana: odległość kolana od linii biodro–kostka w % długości tej linii,
  // + = na zewnątrz, − = do środka (do ramy).
  function frontMetrics(P) {
    const has = (...ids) => ids.every(i => P[i]), v = {};
    if (has('lHip', 'rHip')) {
      const c = mid(P.lHip, P.rHip);
      for (const s of ['l', 'r']) {
        if (!has(s + 'Knee', s + 'Ankle')) continue;
        const H = P[s + 'Hip'], K = P[s + 'Knee'], A = P[s + 'Ankle'], L = dist(H, A);
        if (L < 1) continue;
        const u = unit(sub(A, H)), n = { x: -u.y, y: u.x }, out = Math.sign(dot(sub(H, c), n)) || 1;
        v[s + 'Knee'] = dot(sub(K, H), n) * out / L * 100;
      }
      v.pelvis = tilt(P.rHip, P.lHip);
    }
    if (has('lShoulder', 'rShoulder')) {
      const w = dist(P.lShoulder, P.rShoulder);
      v.shoulders = tilt(P.rShoulder, P.lShoulder);
      if (has('lWrist', 'rWrist') && w > 1) v.hands = dist(P.lWrist, P.rWrist) / w;
      if (has('lElbow', 'rElbow') && w > 1) v.elbows = dist(P.lElbow, P.rElbow) / w;
    }
    return { v };
  }
  // pochylenie linii prawy → lewy względem poziomu zdjęcia; + = lewa strona zawodnika niżej
  function tilt(r, l) { let a = ang(sub(l, r)); if (a > 90) a -= 180; if (a < -90) a += 180; return a; }

  // ── ocena ──
  const grade = (val, r, tol) => {
    if (val == null) return 'na';
    if (!r) return 'info';
    const lo = r[0] == null ? -Infinity : r[0], hi = r[1] == null ? Infinity : r[1];
    return val >= lo && val <= hi ? 'ok' : val >= lo - tol && val <= hi + tol ? 'warn' : 'bad';
  };
  // przekroczenie zakresu po odjęciu martwej strefy (0 = w zakresie albo w granicach powtarzalności pomiaru)
  const excess = (val, r, unit, tol) => {
    if (val == null || !r) return 0;
    const lo = r[0] == null ? -Infinity : r[0], hi = r[1] == null ? Infinity : r[1], db = tol != null ? tol : unit === 'mm' ? DEADBAND.mm : DEADBAND.deg;
    return Math.max(0, lo - val - db, val - hi - db);
  };
  // strefa z martwą strefą: ok — w zakresie, edge — za granicą o mniej niż powtarzalność pomiaru, out — dalej
  const zoneOf = (val, r, unit, tol) => { const lo = r[0] == null ? -Infinity : r[0], hi = r[1] == null ? Infinity : r[1]; return val >= lo && val <= hi ? 'ok' : excess(val, r, unit, tol) > 0 ? 'out' : 'edge'; };
  // Suport z osi pedału zaznaczonych na kilku zdjęciach (albo klatkach) z tego samego miejsca: oś pedału leży na końcu korby,
  // więc wszystkie leżą na jednym okręgu wokół suportu. Okrąg przez każdą trójkę punktów, wynik — mediana. Pewniejsze niż środek
  // tarczy (na nagraniu z trenażera tarcza chybiła o 2,4 cm). Zwraca { x, y, r, n } albo null.
  function pedalCircle(P) {
    if (!P || P.length < 3) return null;
    const c3 = (a, b, c) => { const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y)); if (Math.abs(d) < 1e-6) return null;
      const A = a.x * a.x + a.y * a.y, B = b.x * b.x + b.y * b.y, C = c.x * c.x + c.y * c.y;
      const x = (A * (b.y - c.y) + B * (c.y - a.y) + C * (a.y - b.y)) / d, y = (A * (c.x - b.x) + B * (a.x - c.x) + C * (b.x - a.x)) / d;
      return { x, y, r: Math.hypot(a.x - x, a.y - y) }; };
    const cs = [];
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) for (let k = j + 1; k < P.length; k++) {
      // trójka zbyt blisko siebie (mniej niż ćwierć obrotu rozpiętości) daje niepewny środek
      const c = c3(P[i], P[j], P[k]); if (c && Math.max(dist(P[i], P[j]), dist(P[j], P[k]), dist(P[i], P[k])) > 1.2 * c.r) cs.push(c);
    }
    if (!cs.length) return null;
    const med = a => a.slice().sort((p, q) => p - q)[a.length >> 1];
    return { x: med(cs.map(c => c.x)), y: med(cs.map(c => c.y)), r: med(cs.map(c => c.r)), n: P.length };
  }
  // cel po poprawce: najbliższy brzeg zakresu i jeszcze kawałek (domyślnie 30% szerokości) do środka
  const into = (val, r, k) => { const m = (k == null ? 0.3 : k) * (r[1] - r[0]); return val < r[0] ? r[0] + m : val > r[1] ? r[1] - m : val; };
  const NF = []; // gotowe formatery liczb: toLocaleString tworzy nowy przy każdym wywołaniu (na stronie setki razy na jedno przeliczenie)
  const N = (x, d) => { d = d || 0; const f = NF[d] || (NF[d] = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d })); return f.format(Math.abs(x) < 0.5 * Math.pow(10, -d) ? 0 : x).replace('-', '−'); };
  const rng = (r, u, d) => r[0] == null ? `do ${N(r[1], d)}${u}` : r[1] == null ? `od ${N(r[0], d)}${u}` : `${N(r[0], d)}–${N(r[1], d)}${u}`;
  const step = (x, s) => Math.round(x / s) * s;

  // o ile przesunąć siodło wzdłuż rury podsiodłowej, żeby zgięcie kolana w dolnym położeniu zmieniło się z now na goal (mm; + = w górę)
  function saddleShift(M, now, goal) {
    const mm = M.mmLeg || M.mm; if (!M.L1 || !mm) return null;
    const d = t => Math.sqrt(M.L1 * M.L1 + M.L2 * M.L2 - 2 * M.L1 * M.L2 * Math.cos((180 - t) / DEG));
    let cos = 1;
    if (M.saddle && M.Q.hip && M.Q.bb) cos = clamp(dot(unit(M.saddle), unit(M.Q.hip)), 0.85, 1); // rura podsiodłowa a linia suport–biodro
    return (d(goal) - d(now)) / cos * mm;
  }

  // Ręce przy innym ugięciu łokcia (e, °): biodro i dłoń zostają, długości odcinków ciała też — zmienia się tylko odległość bark–dłoń,
  // więc bark obraca się wokół biodra. Zwraca D (bark–dłoń), o ile obraca się tułów (turn, + = w górę) i o ile zmieniają się kąty
  // w barku do nadgarstka (dSw) i do łokcia (dSh) względem zdjęcia. Klatki z filmu 7: łokieć 124 → 140° — tułów +4°, bark do
  // nadgarstka −3,5°, bark do łokcia +4°. Null, gdy przy takim łokciu ręce nie sięgają do dłoni.
  function armAt(Q, e) {
    const Lt = dist(Q.hip, Q.shoulder), Lu = dist(Q.shoulder, Q.elbow), Lf = dist(Q.elbow, Q.wrist), hw = dist(Q.hip, Q.wrist);
    const D = Math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * Math.cos(e / DEG));
    if (!(Math.abs(Lt - D) < hw && hw < Lt + D)) return null;
    const ac = x => Math.acos(clamp(x, -1, 1)) * DEG;
    const phi = ac((Lt * Lt + hw * hw - D * D) / (2 * Lt * hw)), sw = ac((Lt * Lt + D * D - hw * hw) / (2 * Lt * D)), al = ac((Lu * Lu + D * D - Lf * Lf) / (2 * Lu * D));
    return { D, turn: phi - angle(Q.shoulder, Q.hip, Q.wrist), dSw: sw - angle(Q.hip, Q.shoulder, Q.wrist), dSh: sw - al - angle(Q.hip, Q.shoulder, Q.elbow) };
  }
  // Łokieć do decyzji: przycięty do zakresu stylu (najbliższa granica). Zwraca { e (wartość do decyzji), eT (ten sam przesuw na
  // geometrii zdjęcia — przy filmie wartości są średnią z obrotów, a punkty z jednej klatki), A (armAt) } albo null, gdy łokieć jest w normie.
  function elbowNorm(M, st) {
    const Q = M.Q, v = M.v;
    if (st.aero || !st.elbow || v.elbow == null || !(Q.hip && Q.shoulder && Q.elbow && Q.wrist)) return null;
    const e = clamp(v.elbow, st.elbow[0], st.elbow[1]); if (Math.abs(e - v.elbow) < 0.5) return null;
    const eT = angle(Q.shoulder, Q.elbow, Q.wrist) + (e - v.elbow), A = armAt(Q, eT);
    return A ? { e, eT, A } : null;
  }

  // ręce: o ile przesunąć chwyt, żeby tułów i bark do nadgarstka trafiły w zakresy stylu. Biodro zostaje, długości odcinków ciała też.
  // Tułów obraca się wokół biodra, linia bark–dłoń ustawia się pod kątem barku do nadgarstka, a łokieć ma ugięcie z normy (dlatego
  // samym mostkiem prawie nie da się „ugiąć” łokci).
  function cockpit(M, st) {
    const Q = M.Q, v = M.v;
    if (!(Q.hip && Q.shoulder && Q.elbow && Q.wrist)) return null;
    const line = wrap(ang(sub(Q.wrist, Q.shoulder)) - ang(sub(Q.hip, Q.shoulder))); // od tułowia do linii bark–nadgarstek, przeciwnie do zegara
    if (line > 180) return null; // ręce za plecami — tego model nie opisuje
    const Lt = dist(Q.hip, Q.shoulder), Lu = dist(Q.shoulder, Q.elbow);
    let t, W;
    const at = st.aero ? 'elbow' : 'wrist';
    if (st.aero) {
      // na lemondce ciężar leży na łokciach, więc liczy się miejsce podłokietnika: tylko tułów, ręce jak teraz
      t = { torso: into(v.torso, st.torso, 0.1), shoulder: v.shoulder, elbow: v.elbow };
      if (t.torso === v.torso) return { dx: 0, dy: 0, target: t, ok: true };
      const S2 = add(Q.hip, mul(dir(t.torso), Lt));
      W = add(S2, mul(dir(180 + t.torso + wrap(ang(sub(Q.elbow, Q.shoulder)) - ang(sub(Q.hip, Q.shoulder)))), Lu));
    } else {
      // Kierownica dla tułowia i barku do nadgarstka, oba przy łokciu w normie: ugięcie rąk to wybór zawodnika (film 7: na klamkach
      // 121°, bo tak mu wygodnie), a cel liczony z barkiem do łokcia i łokciem dawał „90 mm do przodu i 100 mm w górę” (ustalenia
      // właściciela 22.12). Bark do łokcia nie rusza kierownicy wcale.
      const en = elbowNorm(M, st), A = en ? en.A : { D: dist(Q.shoulder, Q.wrist), turn: 0, dSw: 0 };
      const swNow = v.shoulderWrist != null ? v.shoulderWrist : line;
      const tN = v.torso + A.turn, sN = swNow + A.dSw; // do decyzji: przy łokciu w normie
      t = { torso: into(tN, st.torso, 0.1), shoulderWrist: st.shoulderWrist ? into(sN, st.shoulderWrist, 0.1) : sN, elbow: en ? en.e : v.elbow, norm: en ? { elbow: en.e, torso: tN, shoulderWrist: sN } : null };
      if (t.torso === tN && t.shoulderWrist === sN) return { dx: 0, dy: 0, target: t, ok: true };
      // na geometrii zdjęcia: tułów i linia bark–dłoń przy łokciu z normy, przesunięte o tyle, ile brakuje do celu
      const oT = tN - (ang(sub(Q.shoulder, Q.hip)) + A.turn), oS = sN - (line + A.dSw); // średnia z filmu a ta klatka (zdjęcie: 0)
      const tF = tN - oT + (t.torso - tN), sF = sN - oS + (t.shoulderWrist - sN);
      W = add(add(Q.hip, mul(dir(tF), Lt)), mul(dir(180 + tF + sF), A.D));
      // Tułów w normie, a bark do nadgarstka nie: to sprawa wysięgu — najprościej przesunąć kierownicę tylko w poziomie (bliżej / dalej),
      // o ile tułów zostaje w normie; utrzymanie tułowia co do stopnia dawałoby „do tyłu i w dół” zamiast „bliżej”.
      if (t.torso === tN && t.shoulderWrist !== sN) {
        const D = A.D, ac = x => Math.acos(clamp(x, -1, 1)) * DEG;
        const at = dx => { const W2 = add(Q.wrist, { x: dx, y: 0 }), hw = dist(Q.hip, W2); if (!(Math.abs(Lt - D) < hw && hw < Lt + D)) return null;
          return { W2, torso: ang(sub(W2, Q.hip)) + ac((Lt * Lt + hw * hw - D * D) / (2 * Lt * hw)) + oT, sw: ac((Lt * Lt + D * D - hw * hw) / (2 * Lt * D)) + oS }; };
        let lo = t.shoulderWrist < sN ? -Lt : 0, hi = t.shoulderWrist < sN ? 0 : Lt; // bark do nadgarstka maleje, gdy dłoń idzie do tyłu
        for (let i = 0; i < 50; i++) { const md = (lo + hi) / 2, q = at(md); if (!q) { if (t.shoulderWrist < sN) lo = md; else hi = md; continue; }
          if ((q.sw > t.shoulderWrist) === (t.shoulderWrist < sN)) { if (t.shoulderWrist < sN) hi = md; else lo = md; } else { if (t.shoulderWrist < sN) lo = md; else hi = md; } }
        const q = at((lo + hi) / 2);
        if (q && Math.abs(q.sw - t.shoulderWrist) < 0.5 && q.torso >= st.torso[0] && q.torso <= st.torso[1]) { W = q.W2; t.torso = q.torso; }
      }
    }
    const k = M.mm || 0;
    const out = { dx: (W.x - Q[at].x) * k, dy: (W.y - Q[at].y) * k, target: t, at, to: W, ok: false, scaled: !!M.mm };
    // to samo przesunięcie rozłożone na długość mostka i podkładki pod mostkiem (wzdłuż rury sterowej)
    if (M.mm && Q.stemBase && Q.bar && !st.aero && !(M.rough && M.rough.stem)) {
      const us = { x: -Math.cos(st.head / DEG), y: Math.sin(st.head / DEG) }, um = unit(sub(Q.bar, Q.stemBase));
      const det = us.x * um.y - us.y * um.x;
      if (Math.abs(det) > 0.3) {
        out.spacers = (out.dx * um.y - out.dy * um.x) / det;
        out.stem = (us.x * out.dy - us.y * out.dx) / det;
        out.stemNow = v.stemLen;
      }
    }
    return out;
  }

  // zakresy dla stylu i chwytu (jedno miejsce — z tego samego liczy analyze() i tabela historii filmów)
  function styleFor(cfg) {
    const base = STYLES[cfg.style] || STYLES.endurance, g = base.bar && cfg.grip !== 'hoods' ? GRIPS[cfg.grip] : null;
    const st = g ? Object.assign({}, base, { short: `${base.short} (${g.short})`, grip: cfg.grip, kops: cfg.grip === 'hoods' ? base.kops : null, torso: base.torso.map(x => x + g.torso), hipMin: base.hipMin + g.hip, hipMax: base.hipMax != null ? base.hipMax + g.hip : null, elbow: g.elbow || base.elbow, shoulder: g.shoulder || base.shoulder, shoulderWrist: null }) : base; // bark do nadgarstka — dane tylko dla klamek
    return { base, g, st };
  }
  // obecne zakresy pomiarów dla ustawień: { kneeBottom, kneeTop, hipTop, torso, shoulder, shoulderWrist, elbow, kops, ankleRange } — do ponownej oceny starych wyników
  function rangesFor(cfg) {
    cfg = Object.assign({}, DEFAULTS, cfg); const { st } = styleFor(cfg), dyn = cfg.dynamic === false ? 0 : DYNAMIC;
    return { kneeBottom: [st.knee[0] + dyn, st.knee[1] + dyn], kneeTop: st.kneeTop || [null, 115], hipTop: [st.hipMin, st.hipMax != null ? st.hipMax : null], torso: st.torso, shoulder: st.shoulder, shoulderWrist: st.shoulderWrist || null, elbow: st.elbow, kops: st.kops || null, ankleRange: st.ankle || null };
  }

  // ── całość: zdjęcia + ustawienia → pomiary i zalecenia ──
  // photos: [{ kind: 'side' | 'front', pts: { id: {x, y} }, phase: 'auto' | 'bottom' | 'front' | 'top' | 'back' | 'other' }]
  function analyze(photos, cfg) {
    cfg = Object.assign({}, DEFAULTS, cfg);
    const { base, g, st } = styleFor(cfg);
    // kind 'skip': zdjęcie spoza analizowanej grupy (zostaje w tablicy, żeby numery się zgadzały).
    // Klatka z filmu niesie poprawki: adj — o ile średnia z obrotów różni się od tej jednej klatki, avg — rozrzut i liczbę obrotów.
    const per = photos.map(p => {
      if (p.kind === 'skip') return { kind: 'skip' };
      if (p.kind === 'front') return Object.assign(frontMetrics(p.pts), { kind: 'front' });
      const M = Object.assign(sideMetrics(p.pts, cfg, p.phase, p.footRot), { kind: 'side', avg: p.avg || null, more: p.more || null });
      // Skala z samej korby (trenażer bez kół) zależy od dwóch punktów odległych o kilkanaście centymetrów: 2 cm błędu suportu albo pedału
      // to kilkanaście procent na wszystkich milimetrach. Sprawdzam tylko to, co pewne: noga (udo + podudzie) ma 650–1050 mm, a przy
      // wpisanym przekroku najwyżej ±15% od niego. Siodła do tego nie biorę, dopóki jego punkty są propozycją (jest zgadywane z biodra).
      if (!p.avg && M.mm && M.scaleFrom === 'crank' && M.Q && M.Q.hip && M.Q.knee && M.Q.ankle) {
        const legMm = (dist(M.Q.hip, M.Q.knee) + dist(M.Q.knee, M.Q.ankle)) * M.mm, exp = cfg.inseam ? cfg.inseam * 10 + 10 : null;
        const offLeg = exp ? Math.abs(legMm / exp - 1) > 0.15 : legMm < 650 || legMm > 1050;
        const offSad = !M.rough.saddle && M.v.saddleH != null && (M.v.saddleH < 500 || M.v.saddleH > 900);
        if (offLeg || offSad) {
          M.scaleBad = { legMm, exp, saddleH: offSad ? M.v.saddleH : null, crankPx: M.crankPx, why: offLeg ? 'leg' : 'saddle' }; M.mm = 0;
          for (const k of ['saddleH', 'setback', 'drop', 'cockpit', 'kops', 'stemLen', 'crankSeen']) if (k in M.v) M.v[k] = null;
          if (M.est) delete M.est.kops; if (M.ghost) delete M.ghost.front;
        }
      }
      if (p.adj) for (const k in p.adj) if (M.v[k] != null && p.adj[k] === p.adj[k]) M.v[k] += p.adj[k];
      // Model pozy bywa bezradny wobec rozmytej klatki: punkty zbiegają się w kłębek. Takie zdjęcie rozpoznaję po nierealnych proporcjach
      // (udo do podudzia, noga do tułowia, bark poniżej biodra) i nie biorę do pomiarów, dopóki punkty nie zostaną poprawione.
      const q = p.pts || {};
      if (!p.avg && q.hip && q.knee && q.ankle && q.shoulder) {
        const th = dist(q.hip, q.knee), sk = dist(q.knee, q.ankle), tr = dist(q.hip, q.shoulder);
        if (th < 0.45 * sk || sk < 0.45 * th || th + sk < 0.8 * tr || q.shoulder.y > q.hip.y + 0.2 * tr || q.ankle.y < q.hip.y) M.odd = true;
      }
      return M;
    });
    const sides = per.map((m, i) => ({ m, i })).filter(e => e.m.kind === 'side' && !e.m.odd), fronts = per.map((m, i) => ({ m, i })).filter(e => e.m.kind === 'front');
    const film = per.some(m => m && m.avg);
    // Zdjęcie w bezruchu czy klatka z jazdy? W ruchu kolano na dole jest zgięte o ok. 8° bardziej. Dopóki tego nie wiadomo (dynamic == null),
    // oceniam według obu zakresów naraz (22–40°) i proszę o wybór — po cichu przyjęty zły tryb przestawia werdykt o 8°.
    const dynU = cfg.dynamic == null && !film, isDyn = cfg.dynamic == null ? film : !!cfg.dynamic; // film bez ustawienia to zawsze jazda
    const metrics = [], recs = [], dyn = isDyn ? DYNAMIC : 0;
    per.forEach((m, i) => { if (m.odd) recs.push({ id: 'pose', level: 'warn', group: 'Pomiar', src: i, title: `Zdjęcie ${i + 1}: punkty nie układają się w sylwetkę kolarza`,
      text: 'Na tym zdjęciu model pozy się pomylił — zwykle przez rozmycie albo zasłoniętą nogę: udo, podudzie i tułów mają nierealne proporcje. Nie biorę go do pomiarów. Popraw punkty ręcznie albo usuń to zdjęcie.' }); });
    const kneeR = dynU ? [st.knee[0], st.knee[1] + DYNAMIC] : [st.knee[0] + dyn, st.knee[1] + dyn];
    const put = (id, label, val, unit, r, tol, extra) => {
      const m = Object.assign({ id, label, value: val, unit, range: r, status: grade(val, r, tol), text: val == null ? '—' : N(val, unit === '×' ? 2 : 0) + (unit === '×' ? ' ×' : unit === '°' || unit === '%' ? unit : ' ' + unit), target: r ? rng(r, unit === '°' ? '°' : unit === '×' ? ' ×' : ' ' + unit, unit === '×' ? 1 : 0) : '', ev: r ? EV[id] : undefined }, extra);
      if (WEIGHTS[id] != null) {
        m.w = WEIGHTS[id];
        m.db = unit === 'mm' ? DEADBAND.mm : isDyn && !film && LEG_ANG.includes(id) ? DEADBAND.frame : DEADBAND.deg;
        // strefa z martwą strefą (do kolorów): ok — w zakresie, edge — za granicą o mniej niż powtarzalność pomiaru, out — dalej
        if (r && val != null) m.dzone = m.zone = zoneOf(val, r, unit, m.db); // dzone — strefa do decyzji (tułów, bark do nadgarstka, biodro: przy łokciu w normie)
      }
      // ± przy liczbie: z filmu rozrzut między obrotami, ze zdjęcia typowy błąd przy punktach co do centymetra (podwójny dla szacunku)
      if (UNCERT[id] != null && val != null) m.pm = m.avg && m.avg.sd != null ? Math.max(1, m.avg.sd) : UNCERT[id] * (m.est ? 2 : 1);
      metrics.push(m); return m;
    };
    // wartość z właściwego zdjęcia, a gdy go nie ma — oszacowanie z innego
    // Zdjęcie „na dole” bywa zrobione przy 5:30, „z przodu” przy 2:30: kolano zmienia się tam o ok. 0,2° na stopień obrotu, a kolano nad
    // osią pedału o 2 mm na stopień. Gdy korba stoi ponad 5° obok, a suport i pedał są sprawdzone, przeliczam odczyt na dokładne położenie
    // (conv) — to ten sam rachunek co szacunek z innego zdjęcia, tylko na krótkim dystansie, gdzie myli się najwyżej o 1–2°.
    const from = (phase, key, estKey) => {
      let e = sides.find(s => s.m.phase === phase && s.m.v[key] != null);
      if (e && estKey && !e.m.avg && e.m.est[estKey] != null && e.m.estAway && e.m.estAway[phase] > CONV_MIN) {
        const w = Math.min(1, (e.m.estAway[phase] - CONV_MIN) / (CONV_FULL - CONV_MIN)); // bez progu: przy ostrym progu 5° wynik skakał o 4° od różnicy 0,2° w kącie korby
        return { val: w * e.m.est[estKey] + (1 - w) * e.m.v[key], src: e.i, M: e.m, est: false, conv: true, away: e.m.estAway[phase] };
      }
      if (e) return { val: e.m.v[key], src: e.i, M: e.m, est: false, key };
      e = estKey && (sides.find(s => s.m.phase === 'front' && s.m.est[estKey] != null) || sides.find(s => s.m.est[estKey] != null));
      return e ? { val: e.m.est[estKey], src: e.i, M: e.m, est: true, away: e.m.estAway ? e.m.estAway[phase] : null } : { val: null };
    };
    const any = (key, order) => {
      for (const ph of order || ['front', 'bottom', 'other', 'back', 'top']) { const e = sides.find(s => s.m.phase === ph && s.m.v[key] != null); if (e) return { val: e.m.v[key], src: e.i, M: e.m, key }; }
      return { val: null };
    };
    const tag = x => x.val == null ? {} : Object.assign({ src: x.src, est: !!x.est }, x.conv ? { conv: true } : {}, x.away != null ? { away: x.away } : {}, !x.est && x.key && x.M && x.M.avg && x.M.avg[x.key] ? { avg: { sd: x.M.avg[x.key].sd, n: x.M.avg[x.key].n } } : {});

    if (sides.length) {
      // ── noga ──
      let kb = from('bottom', 'kneeFlex', 'kneeBottom');
      const kbFail = !!kb.est && (kb.val < 12 || kb.val > 60); // przeliczenie wyszło poza to, co noga potrafi — nie pokazuję takiej liczby
      if (kbFail) kb = { val: null };
      const mKb = put('kneeBottom', 'Zgięcie kolana, pedał na dole', kb.val, '°', kneeR, 4, tag(kb));
      const kt = from('top', 'kneeFlex', 'kneeTop');
      const ktR = st.kneeTop || [null, 115], mKt = put('kneeTop', 'Zgięcie kolana, pedał u góry', kt.val, '°', ktR, 5, tag(kt));
      const kk = from('back', 'kneeFlex');
      put('kneeBack', 'Zgięcie kolana, pedał z tyłu', kk.val, '°', null, 0, Object.assign(tag(kk), { note: 'tylko do wglądu — dla tego położenia nie ma zakresów' }));
      const ht = from('top', 'hip', 'hipTop');
      const mHt = put('hipTop', 'Kąt biodra, pedał u góry', ht.val, '°', [st.hipMin, st.hipMax != null ? st.hipMax : null], 5, tag(ht));
      let ko = from('front', 'kops', 'kops');
      if (ko.est && (kbFail || Math.abs(ko.val) > 160)) ko = { val: null };
      // film: kolano nad pedałem policzone z okręgu korby i wielu klatek (w długościach korby) — pewniejsze niż jedna klatka z zaproponowanym pedałem
      // W niskich chwytach łokieć zasłania kolano z przodu obrotu i model przesuwa je o kilka centymetrów (podudzie „wydłuża się” o 5 cm) — tam nie liczę.
      const fk = cfg.crank && cfg.grip !== 'drops' && cfg.grip !== 'aero' && !st.aero ? sides.map(s => s.m.more && s.m.more.kops ? { st: s.m.more.kops, src: s.i, M: s.m } : null).find(Boolean) : null;
      if (fk) ko = { val: fk.st.mean * cfg.crank, src: fk.src, M: fk.M, est: false };
      else if (sides.some(s => s.m.avg)) ko = { val: null }; // film bez wiarygodnego okręgu: nie zgaduję
      const koRough = !fk && !!(ko.M && (ko.M.rough.crank || ko.M.rough.scale)); // środek pedału albo skala z propozycji strony, jeszcze niesprawdzone
      const mKo = put('kops', 'Kolano względem osi pedału', ko.val, 'mm', st.kops, 15, Object.assign(tag(ko), koRough ? { approx: true } : {}, fk ? { avg: { sd: fk.st.sd * cfg.crank, n: fk.st.n }, soft: true } : {}, st.kops ? (fk ? { note: 'z filmu: dokładność ok. 2–3 cm' } : {}) : { note: st.aero ? 'w pozycji aero nie oceniam — siedzisz celowo z przodu' : sides.some(s => s.m.avg) && ko.val == null ? 'w niskim chwycie nie mierzę — łokieć zasłania kolano' : 'oceniam tylko na klamkach — w innych chwytach siedzi się w innym miejscu siodła' }));
      // Ile poza zakresem, zanim kolano nad pedałem coś zmienia (zalecenie, estymacja, kolor): z filmu 20 mm — pomiar różni się między
      // nagraniami o 2–3 cm, a reguła jest umowna; zdjęcie w bezruchu od audytu 23.12 tak samo (było 10 mm: 28 mm do przodu
      // dla reguły bez podstaw w badaniach). Klatki z jazdy: jeden obrót zamiast
      // kilkunastu, a biodro z modelu pozy na jednej klatce przesuwa kolano przy 3:00 o 1–2 cm (klatki z filmu 7: −63 mm z biodrem
      // z klatki, −32 mm ze wspólnym biodrem, z całego filmu −53 mm i decyzja „zostaw”) — tam tylko do wglądu.
      const koView = isDyn && !fk; // klatki z jazdy: kolano nad pedałem tylko do wglądu (bez zalecenia i bez wpływu na estymację)
      if (mKo.value != null && st.kops) {
        mKo.tol = 20;
        const ov = Math.max(st.kops[0] - mKo.value, mKo.value - st.kops[1], 0); if (mKo.zone) mKo.zone = ov === 0 ? 'ok' : ov > mKo.tol ? 'out' : 'edge';
        if (koView) { mKo.soft = true; mKo.view = true; mKo.note = 'z jazdy tylko do wglądu — biodro z jednej klatki przesuwa kolano przy 3:00 o 1–2 cm; przód–tył oceń na zdjęciu w bezruchu albo z całego filmu'; }
      }
      const ft = from('bottom', 'foot');
      put('foot', 'Stopa, pedał na dole (palce w dół +)', ft.val, '°', FOOT, 8, tag(ft));
      const fTop = from('top', 'foot');
      put('footTop', 'Stopa, pedał u góry (palce w dół +)', fTop.val, '°', null, 0, Object.assign(tag(fTop), { note: 'tylko do wglądu' }));
      // praca kostki w obrocie — tylko z filmu
      const ar = sides.map(s => s.m.more && s.m.more.ankleRange ? { st: s.m.more.ankleRange, src: s.i } : null).find(Boolean);
      put('ankleRange', 'Praca kostki w obrocie', ar ? ar.st.mean : null, '°', st.ankle || null, st.ankle ? 5 : 0, ar ? { src: ar.src, avg: { sd: ar.st.sd, n: ar.st.n }, soft: true, note: 'niepewne: model pozy słabo widzi stopę (w badaniach zgodność kąta kostki z markerami jest niska) — tylko do wglądu' } : {});
      const ax = any('axle', ['front', 'bottom', 'other', 'top', 'back']);
      put('axle', 'Oś pedału pod stopą (od pięty)', ax.val, '%', null, 0, Object.assign(tag(ax), { note: 'długości buta, ±1–2 cm; przód stopy leży zwykle w ok. 70% — tylko do wglądu' }));
      // ── tułów i ręce ──
      const to = any('torso'), sh = any('shoulder'), el = any('elbow'), sw = any('shoulderWrist');
      const mTo = put('torso', 'Tułów względem poziomu', to.val, '°', st.torso, 4, tag(to));
      const mSw = put('shoulderWrist', 'Kąt w barku do nadgarstka (biodro–bark–nadgarstek)', sw.val, '°', st.shoulderWrist || null, 5, Object.assign(tag(sw), st.shoulderWrist ? {} : { note: st.aero ? 'tylko do wglądu — na lemondce liczy się bark do łokcia' : 'tylko do wglądu — zakres mam tylko dla szosy na klamkach' }));
      const mSh = put('shoulder', 'Kąt w barku do łokcia (biodro–bark–łokieć)', sh.val, '°', st.shoulder, 5, Object.assign(tag(sh), { soft: true, note: st.shoulderWrist ? 'tylko do wglądu — to w praktyce bark do nadgarstka minus połowa ugięcia łokcia' : 'tylko do wglądu — kierownicy nie rusza' }));
      const mEl = put('elbow', 'Kąt w łokciu', el.val, '°', st.elbow, 6, Object.assign(tag(el), g && g.elbow ? { ev: 'p' } : {}, st.aero ? {} : { note: 'sposób trzymania rąk — kierownicę oceniam przy łokciu w normie' }));
      // Do decyzji: tułów i bark do nadgarstka (biodro — gdy NORM_HIP) przy łokciu w normie (przyciętym do najbliższej granicy), z geometrii zdjęcia,
      // z którego jest tułów. Ugięcie rąk to wybór zawodnika — nie może przestawiać roweru (ustalenie właściciela 22.12).
      const en = to.M ? elbowNorm(to.M, st) : null;
      if (en) {
        const nm = (m, val) => { if (m.value != null && val != null && m.range) { m.norm = { value: val, elbow: en.e }; m.dzone = zoneOf(val, m.range, m.unit, m.db); } };
        nm(mTo, to.val + en.A.turn);
        if (sw.M === to.M) nm(mSw, sw.val + en.A.dSw);
        if (sh.M === to.M) nm(mSh, sh.val + en.A.dSh);
        if (NORM_HIP && ht.val != null) nm(mHt, ht.val + en.A.turn); // tułów wyżej otwiera biodro o tyle samo
      }
      const dv = m => m.norm ? m.norm.value : m.value, dzOut = m => m.value != null && !!m.range && m.dzone === 'out';
      // Przedramiona prawie poziomo przy mocno zgiętym łokciu i niskim tułowiu to pozycja aero (podłokietniki albo klamki),
      // a nie chwyt, dla którego są zakresy wybranego stylu — wtedy pytam o styl zamiast zalecać przebudowę roweru.
      const fa = any('forearm');
      const aeroPose = !st.aero && cfg.grip !== 'aero' && el.val != null && fa.val != null && to.val != null && el.val <= 130 && fa.val >= -15 && fa.val <= 35 && to.val <= 42;
      if (aeroPose) recs.push({ id: 'style', level: 'warn', group: 'Pomiar', title: 'To wygląda na pozycję aero — wybierz właściwy styl', src: el.src,
        text: `Przedramiona leżą prawie poziomo, łokieć jest zgięty do ${N(el.val)}°, tułów ma ${N(to.val)}° — tak się jedzie na podłokietnikach, a oceniam według zakresów dla ${st.short}. ` +
          'Wybierz, co jest na zdjęciu. Do tego czasu pomijam zalecenia dotyczące kierownicy i cofnięcia siodła — byłyby liczone dla innej pozycji.',
        actions: [{ label: 'Czasówka / triathlon', set: { style: 'tt' } }].concat(base.bar ? [{ label: 'Aero na klamkach', set: { grip: 'aero' } }] : []) });
      // ── rower ──
      const B = k => any(k, ['bottom', 'front', 'other', 'back', 'top']);
      const sH = B('saddleH'), sb = B('setback'), dr = B('drop'), ck = B('cockpit'), sa = B('stemAngle');
      let ti = B('tilt'), sl = B('stemLen'), cs = B('crankSeen');
      // punkty ustawione automatycznie z geometrii: siodło i kierownica dają wymiary przybliżone, a pochylenia siodła, mostka i korby nie da się z nich odczytać
      const rough = (x, k) => x.M && x.M.rough[k];
      if (rough(ti, 'saddle')) ti = { val: null }; if (rough(sl, 'stem')) sl = { val: null }; if (rough(cs, 'crank')) cs = { val: null };
      const ap = (x, ...ks) => Object.assign(tag(x), ks.concat('scale').some(k => rough(x, k)) ? { approx: true } : {});
      const lemond = cfg.inseam ? 0.883 * cfg.inseam * 10 : null;
      put('saddleH', 'Wysokość siodła (suport → środek siodła)', sH.val, 'mm', null, 0, Object.assign(ap(sH, 'saddle'), lemond ? { note: `wzór LeMonda (0,883 × przekrok): ${N(lemond)} mm` } : {}));
      put('setback', 'Nos siodła za suportem', sb.val, 'mm', null, 0, Object.assign(ap(sb, 'saddle'), cfg.style === 'tt' ? { note: 'zawody UCI: co najmniej 50 mm; w triathlonie bez ograniczeń' } : {}));
      const mTi = put('tilt', 'Pochylenie siodła (nos w dół −)', ti.val, '°', st.tilt, 2, Object.assign(tag(ti), ti.val == null ? {} : { text: N(ti.val, 1) + '°' }));
      put('drop', 'Siodło wyżej niż kierownica o', dr.val, 'mm', st.drop, 25, Object.assign(ap(dr, 'saddle', 'bar'), { soft: true }));
      put('cockpit', 'Nos siodła → kierownica', ck.val, 'mm', null, 0, ap(ck, 'saddle', 'bar'));
      put('stem', 'Mostek', sl.val, 'mm', null, 0, Object.assign(tag(sl), sl.val == null ? {} : { text: `${N(sl.val)} mm · ${N(sa.val)}° do poziomu` }));
      const crankOff = cs.val != null && cfg.crank ? Math.abs(cs.val / cfg.crank - 1) : 0;
      const fitC = !!(cs.M && cs.M.fitCrank);
      put('crank', fitC ? 'Korba z toru stopy (w skali koła)' : 'Korba zmierzona na zdjęciu', cs.val, 'mm', cfg.crank ? [cfg.crank * 0.94, cfg.crank * 1.06] : null, cfg.crank * 0.04, Object.assign(tag(cs), { target: cfg.crank ? `wpisana: ${N(cfg.crank, 1)} mm` : '' }));

      // ── zalecenia: jakość pomiaru ──
      const main = (kb.M || to.M || sides[0].m);
      // tor stopy jest bliżej kamery niż koło, więc na filmie wychodzi o kilka procent dłuższy — dopiero większa różnica to błąd
      if (fitC) { if (crankOff > 0.1) recs.push({ id: 'scale', level: 'warn', group: 'Pomiar', title: 'Długość korby nie zgadza się ze skalą koła',
        text: `Stopa na filmie zatacza okrąg o promieniu ${N(cs.val)} mm (w skali z koła), a wpisana korba ma ${N(cfg.crank, 1)} mm. Sprawdź w ustawieniach długość korby, rozmiar koła i szerokość opony oraz punkty kół na klatce. Do tego czasu milimetry są niepewne.` }); }
      else if (crankOff > 0.06) recs.push({ id: 'scale', level: 'warn', group: 'Pomiar', title: 'Sprawdź skalę zdjęcia',
        text: `Korba na zdjęciu wychodzi ${N(cs.val)} mm, a wpisana ma ${N(cfg.crank, 1)} mm. Popraw punkty: suport i środek pedału${main.scaleFrom === 'wheel' ? ', oś przedniego koła i krawędź opony — albo rozmiar koła i szerokość opony' : ''}. Do tego czasu milimetry są niepewne.` });
      if (!main.level) recs.push({ id: 'level', level: 'info', group: 'Pomiar', title: 'Poziom z krawędzi zdjęcia, skala z korby',
        text: `Ustaw aparat poziomo (poziomica w telefonie) — przechył aparatu wprost przekłamuje kąt tułowia, pochylenie siodła i kolano nad osią pedału. Milimetry liczę z długości korby (${N(cfg.crank, 1)} mm): wpisz ją dokładnie` + (main.fitCrank ? ` — suport i okrąg korby są z ${main.avg ? 'toru stopy na całym filmie' : 'buta dopasowanego na wszystkich zdjęciach'}.` : ' i starannie ustaw suport oraz środek pedału.') });
      const sbad = sides.map(e => e.m.scaleBad).find(Boolean);
      if (sbad) recs.push({ id: 'scalebad', level: 'warn', group: 'Pomiar', title: 'Skala niewiarygodna — pokazuję same kąty',
        text: `Milimetry liczę z korby (${N(cfg.crank, 1)} mm = odległość suport–oś pedału na zdjęciu, ${N(sbad.crankPx)} px). Wychodzi z tego ` +
          (sbad.why === 'leg' ? `noga (biodro–kolano–kostka) ${N(sbad.legMm)} mm, a ${sbad.exp ? `z przekroku ${N(cfg.inseam, 1)} cm powinno ok. ${N(sbad.exp)} mm` : 'u dorosłego to zwykle 750–950 mm'}` : `siodło ${N(sbad.saddleH)} mm nad suportem`) +
          '. Najczęściej to suport albo oś pedału postawione kilka centymetrów obok (2 cm to kilkanaście procent skali) — popraw te dwa punkty. Do tego czasu pokazuję same kąty, bez milimetrów.' });
      else if (!main.mm) recs.push({ id: 'noscale', level: 'info', group: 'Pomiar', title: 'Brak skali',
        text: 'Ustaw suport i środek pedału — z długości korby policzę zmiany w milimetrach, a nie tylko kierunek.' });

      // Tor stopy na filmie powinien być okręgiem. Spłaszczony albo poszarpany ma dwie przyczyny, których z samego toru nie rozróżnię:
      // kamera nie stoi prostopadle i poziomo — albo model gubi rozmytą stopę. Dlatego mówię o obu, a nie wyrokuję o kamerze.
      const cf = sides.map(s => s.m.more && s.m.more.crankFit).find(Boolean);
      if (cf && (cf.ratio < 0.94 || cf.ratio > 1.08 || cf.rms > 0.1)) {
        const flat = cf.ratio < 0.94, low = cf.ratio > 1.08;
        recs.push({ id: 'camera', level: 'warn', group: 'Pomiar', kind: flat ? 'flat' : low ? 'low' : 'noisy',
          title: flat ? 'Tor stopy jest spłaszczony — kamera stoi skośnie albo stopa jest rozmyta' : low ? 'Tor stopy jest niski — kamera patrzy z góry albo z dołu, albo stopa jest rozmyta' : 'Tor stopy jest nieregularny — model gubi stopę',
          text: (flat ? `Okrąg, po którym krąży stopa, jest na filmie węższy niż wyższy (${N(cf.ratio * 100)}%). Tak wygląda okrąg oglądany skośnie, pod kątem ok. ${N(Math.acos(clamp(cf.ratio, 0, 1)) * DEG)}° — albo tor, na którym model gubi rozmytą stopę z przodu i z tyłu obrotu. `
            : low ? `Okrąg, po którym krąży stopa, jest na filmie niższy niż szerszy (${N(100 / cf.ratio)}%). Tak wygląda, gdy kamera jest pochylona albo stoi dużo wyżej lub niżej niż rower — albo gdy model gubi rozmytą stopę na górze i na dole obrotu. `
            : 'Stopa powinna krążyć po okręgu, a jej punkty na filmie skaczą — zwykle dlatego, że but jest rozmyty albo czymś zasłonięty. ') +
            'Zobacz na klatkach, czy punkty pięty i palców leżą na bucie. Jeśli leżą, popraw ustawienie kamery: prostopadle do roweru, poziomo, na wysokości bioder. Jeśli nie — potrzeba mocniejszego światła na rower (albo 60 klatek/s, jeśli aparat na to pozwala). ' +
            'Do tego czasu kąty mogą być przekłamane o kilka stopni, a milimetry są niepewne.' + (cf.ok === false ? ' Suportu i skali nie biorę wtedy z toru stopy — punkty roweru są propozycją z sylwetki.' : '') });
      }
      // wymiary z obrazu a zmierzone: udo i podudzie razem to mniej więcej przekrok
      if (cfg.inseam && main.L1 && (main.mmLeg || main.mm)) {
        const legMm = (main.L1 + main.L2) * (main.mmLeg || main.mm), exp = cfg.inseam * 10 + 10, off = legMm / exp - 1;
        if (Math.abs(off) > 0.12) recs.push({ id: 'legscale', level: 'info', group: 'Pomiar', title: 'Skala nie zgadza się z przekrokiem',
          text: `Udo i podudzie mają na ${main.avg ? 'filmie' : 'zdjęciu'} razem ${N(legMm)} mm, a z przekroku ${N(cfg.inseam, 1)} cm wychodzi ok. ${N(exp)} mm (${off > 0 ? '+' : '−'}${N(Math.abs(off) * 100)}%). ` +
            `Sprawdź ${main.scaleFrom === 'wheel' && !main.fitCrank ? 'rozmiar koła, szerokość opony i punkty kół' : 'wpisaną długość korby' + (main.fitCrank ? '' : ' oraz suport i środek pedału')}, punkty biodra i kostki oraz przekrok. Do tego czasu milimetry są niepewne.` });
      }

      // ── siodło: wysokość ──
      if (kbFail) {
        recs.push({ id: 'saddleH', level: 'info', group: 'Siodło', title: 'Do wysokości siodła potrzebne zdjęcie z pedałem na dole',
          text: 'Z tego ujęcia nie da się wiarygodnie przeliczyć kąta kolana w dolnym położeniu korby. Dodaj zdjęcie z boku z pedałem na dole (korba pionowo w dół, 6:00) — albo sprawdź punkty: biodro, kolano, kostka, suport i środek pedału.' });
      } else if (kb.val != null && mKb.status !== 'ok') {
        const low = kb.val > kneeR[1], goal = into(kb.val, kneeR), mmS = saddleShift(kb.M, kb.val, goal);
        // Stopa na dole jest zmierzona — o „sięganie palcami” nie pytam (22.12). W normie: nie sięgasz, to argument przeciw obniżaniu
        // siodła; palce mocno w dół — osobne zalecenie niżej („sięgasz palcami do pedału”). Bez pomiaru stopy nic o sięganiu.
        // O odczucia pytam tylko tam, gdzie z boku nie widać: kołysanie bioder, ból z przodu albo z tyłu kolana.
        const ftOk = ft.val != null && !ft.est && ft.val >= FOOT[0] && ft.val <= FOOT[1], ftToes = ft.val != null && !ft.est && ft.val > FOOT[1];
        const huge = mmS != null ? Math.abs(mmS) > 40 : Math.abs(goal - kb.val) > 16;
        if (huge) {
          // Różnica rzędu kilku centymetrów rzadko jest ustawieniem roweru — zwykle to chwila uchwycona na zdjęciu albo punkty.
          recs.push({ id: 'saddleH', level: 'warn', group: 'Siodło', up: low, mm: mmS, title: `Siodło wygląda na dużo za ${low ? 'niskie' : 'wysokie'} — najpierw sprawdź ${kb.M.avg ? 'nagranie' : 'zdjęcie'}`,
            text: `Zgięcie kolana w dolnym położeniu: ${N(kb.val)}°${kb.est ? ' (oszacowane z innego położenia korby)' : ''}, zakres dla ${st.short}: ${rng(kneeR, '°')}. Z rachunku wychodzi ${mmS != null ? `ok. ${N(Math.abs(mmS))} mm` : 'kilka centymetrów'} — tak duży błąd ustawienia zdarza się rzadko. ` +
              'Częstsze przyczyny: korba nie jest w najniższym punkcie, jazda bez nacisku na pedały (zjazd, luz), przesunięcie na nos siodła albo uniesienie się z niego, źle postawione biodro, kolano lub kostka. ' +
              `Jeśli zdjęcie jest dobre i punkty się zgadzają, ${low ? 'podnoś' : 'opuszczaj'} siodło po 5–10 mm i po każdej zmianie zrób nowe zdjęcie.` });
        } else if ((low ? kb.val - kneeR[1] : kneeR[0] - kb.val) <= mKb.db * (kb.est ? 2 : 1) && !(ft.val != null && !kb.est && (ft.val > FOOT[1] || ft.val < FOOT[0]))) { // stopa poza typowym zakresem to osobny dowód — wtedy niżej, razem ze stopą
          // W martwej strefie (2° za granicą, z klatek z jazdy 3°, dla szacunku z innego położenia korby dwa razy tyle) jest powtarzalność pomiaru — z tego nie wynika zmiana siodła.
          // Ta sama strefa decyduje o kolorze (zone), o priorytetach i o werdykcie.
          // Bez pola mm: wnioski z filmu nie liczą tego jako „siodło za wysoko / za nisko”.
          const off = low ? kb.val - kneeR[1] : kneeR[0] - kb.val;
          recs.push({ id: 'saddleH', level: 'info', group: 'Siodło', up: low, soft: true, title: 'Wysokość siodła na granicy zakresu — nie musisz zmieniać',
            text: `Zgięcie kolana w dolnym położeniu: ${N(kb.val)}°, zakres dla ${st.short}: ${rng(kneeR, '°')} — ${low ? 'ponad' : 'poniżej'} zakresu o ${N(Math.max(1, off))}°, a to mieści się w dokładności pomiaru${kb.est ? ' (szacunek z innego położenia korby)' : ''}. ` +
              (low ? 'Jeśli czujesz ból albo ucisk z przodu kolana, podnieś siodło o 3–5 mm i porównaj.'
                : ftToes ? `Stopa ${N(ft.val)}°, sięgasz do pedału, siodło prawdopodobnie za wysoko — opuść je o 3–5 mm i porównaj.`
                : (ftOk ? `Stopa ${N(ft.val)}°, nie sięgasz do pedału — to przemawia przeciw obniżaniu siodła. ` : '') + 'Jeśli czujesz kołysanie bioder albo ból z tyłu kolana, opuść siodło o 3–5 mm i porównaj.') });
        } else {
          // Całość z rachunku naraz (cel: 30% w głąb zakresu), zaokrąglona do 5 mm — tak chce właściciel: przestawić od razu tyle,
          // ile wychodzi, a potem korygować mniejszymi krokami na kolejnym zdjęciu albo filmie. To samo w wyniku z filmu i w symulatorze.
          const full = mmS != null ? Math.abs(mmS) : Math.abs(goal - kb.val) * 2.5, stp = Math.max(5, step(full, 5));
          const how = `o ${N(stp)} mm`, big = true;
          recs.push({ id: 'saddleH', level: kb.est ? 'warn' : mKb.status, group: 'Siodło', up: low, mm: mmS, step: stp, title: `${low ? 'Podnieś' : 'Opuść'} siodło ${how}`,
            text: `Zgięcie kolana w dolnym położeniu: ${N(kb.val)}°${kb.est ? ' (oszacowane z innego położenia korby)' : ''}, zakres dla ${st.short}: ${rng(kneeR, '°')}. ` +
              (low ? 'Za niskie siodło obciąża przód kolana i zabiera moc.' : 'Za wysokie siodło to kołysanie bioder i ból z tyłu kolana.' +
                (ftOk ? ` Stopa ${N(ft.val)}°, nie sięgasz do pedału — to przemawia przeciw obniżaniu, więc przed zmianą sprawdź punkty biodra, kolana i kostki.` : '')) +
              ` To całość z rachunku (cel: ${N(goal)}°${mmS == null ? '; szacunek 2–3 mm na każdy stopień' : ''}). Przestaw od razu, potem ${kb.M.avg ? 'nagraj nowy film' : 'zrób nowe zdjęcie'} i dokoryguj mniejszym krokiem.` +
              (kb.M.fitCrank ? ` Milimetry liczę z długości korby (${N(cfg.crank, 1)} mm) i okręgu, po którym krąży stopa${kb.M.avg ? ' na filmie' : ' (but dopasowany na wszystkich zdjęciach)'}.` : '') +
              (kb.est ? ' Dla pewności zrób zdjęcie z pedałem na dole (korba pionowo w dół, 6:00).' : '') });
        }
      }
      if (dynU && kb.val != null) {
        const st0 = [st.knee[0], st.knee[1]], dy0 = [st.knee[0] + DYNAMIC, st.knee[1] + DYNAMIC], db = DEADBAND.deg * (kb.est ? 2 : 1);
        const say = r => kb.val > r[1] + db ? 'siodło za nisko' : kb.val < r[0] - db ? 'siodło za wysoko' : 'siodło dobrze';
        const a = say(st0), b = say(dy0);
        recs.push({ id: 'mode', level: a === b ? 'info' : 'warn', group: 'Pomiar', split: a !== b, title: 'Zdjęcie w bezruchu czy z jazdy?',
          text: `Kolano na dole ma ${N(kb.val)}°. Zdjęcie z zatrzymanymi pedałami (norma ${rng(st0, '°')}): ${a}. Klatka z jazdy (norma ${rng(dy0, '°')}): ${b}. W ruchu kolano jest zgięte o ok. ${DYNAMIC}° bardziej, więc bez tego wyboru nie da się ocenić wysokości siodła.`,
          actions: [{ label: 'W bezruchu', set: { dynamic: false } }, { label: 'Z jazdy', set: { dynamic: true } }] });
        const rs = recs.find(r => r.id === 'saddleH');
        if (rs && a !== b) { rs.title = 'Wysokość siodła — najpierw wybierz: zdjęcie w bezruchu czy z jazdy'; rs.level = 'info'; rs.unsure = true; delete rs.mm; delete rs.up; }
      }
      if (kbFail || (kb.val != null && mKb.status !== 'ok')) { /* zalecenie już jest */
      } else if (kb.val == null && lemond && sH.val != null && Math.abs(sH.val - lemond) > 0.03 * lemond) {
        recs.push({ id: 'saddleH', level: 'info', group: 'Siodło', title: `Wysokość siodła odbiega od wzoru o ${N(Math.abs(sH.val - lemond))} mm`,
          text: `Zmierzona: ${N(sH.val)} mm, ze wzoru LeMonda: ${N(lemond)} mm. To tylko punkt wyjścia — rozstrzyga kąt kolana, więc zaznacz biodro, kolano i kostkę.` });
      }
      // ── siodło a stopa: kąt kolana czytam razem z ułożeniem stopy ──
      // Gdy stopa na dole jest poza typowym zakresem, przeliczam kolano na stopę ułożoną na brzegu tego zakresu i dopiero to oceniam.
      if (ft.val != null && kb.val != null && !kb.est && ft.M === kb.M && kb.M.kneeIfFoot && (ft.val > FOOT[1] || ft.val < FOOT[0])) {
        const toes = ft.val > FOOT[1], dk = kb.M.kneeIfFoot((toes ? FOOT[1] : FOOT[0]) - ft.val);
        if (dk != null) {
          const kn = kb.val + dk, okN = grade(kn, kneeR, 4) === 'ok', rs = recs.find(r => r.id === 'saddleH');
          const how = toes ? `jest pochylona o ${N(ft.val)}° palcami w dół (zwykle do ${N(FOOT[1])}°)` : `ma piętę poniżej palców (${N(ft.val)}°)`;
          const why = toes ? 'Uniesiona pięta zgina kolano' : 'Opuszczona pięta prostuje kolano';
          const pts = ft.M.avg ? '' : ' Sprawdź też na zdjęciu punkty pięty i palców.';
          if (mKb.status === 'ok' && !okN && (toes ? kn < kneeR[0] : kn > kneeR[1])) {
            const s = saddleShift(kb.M, kn, into(kn, kneeR)), mmS = N(Math.max(3, Math.abs(s != null ? s : (into(kn, kneeR) - kn) * 2.5)));
            recs.push(toes
              ? { id: 'foot', level: 'warn', group: 'Siodło', src: ft.src, title: 'Siodło prawdopodobnie za wysoko — sięgasz palcami do pedału',
                text: `Kolano na dole ma ${N(kb.val)}° i mieści się w zakresie, ale stopa ${how}. ${why}: przy typowym ułożeniu stopy miałoby ok. ${N(kn)}°, czyli poniżej zakresu ${rng(kneeR, '°')}. Jeśli nie pedałujesz tak celowo, opuść siodło o ok. ${mmS} mm — po 3–5 mm — i sprawdź, czy pięta zejdzie niżej.${pts}` }
              : { id: 'foot', level: 'info', group: 'Siodło', src: ft.src, title: 'Pięta opada — siodło może być za nisko',
                text: `Kolano na dole ma ${N(kb.val)}° i mieści się w zakresie, ale stopa ${how}. ${why}: przy typowym ułożeniu stopy miałoby ok. ${N(kn)}°, czyli powyżej zakresu ${rng(kneeR, '°')}. Jeśli to nie Twój styl pedałowania, spróbuj podnieść siodło o ok. ${mmS} mm — po 3–5 mm.${pts}` });
          } else if (rs && mKb.status !== 'ok' && okN) {
            delete rs.mm; delete rs.step; rs.byFoot = true;
            // kolano poza zakresem tylko przez stopę: zmiana wysokości siodła według samego kolana poszłaby w złą stronę
            Object.assign(rs, { level: 'info', title: 'Wysokość siodła zostaw — kąt kolana wynika z ułożenia stopy',
              text: `Zgięcie kolana w dolnym położeniu: ${N(kb.val)}°, zakres dla ${st.short}: ${rng(kneeR, '°')} — samo kolano wskazywałoby na siodło za ${kb.val > kneeR[1] ? 'niskie' : 'wysokie'}. Ale stopa ${how}. ${why}: przy typowym ułożeniu stopy miałoby ok. ${N(kn)}°, czyli w zakresie. ` +
                `Nie zmieniaj siodła z samego kąta kolana. Nie zmuszaj też stopy do innego ułożenia — narzucona technika pogarsza sprawność (Cannon i in. 2007); jeśli ${toes ? 'opuszczanie palców' : 'opuszczanie pięty'} nie jest Twoim stylem, ${toes ? 'opuść' : 'podnieś'} siodło o 3 mm i porównaj.${pts}` });
            delete rs.up;
          } else if (rs && toes && kb.val < kneeR[0]) rs.text += ` Do tego stopa ${how} — sięgasz do pedału, więc siodło jest faktycznie jeszcze wyżej, niż pokazuje samo kolano.`;
          else if (rs && !toes && kb.val > kneeR[1]) rs.text += ` Do tego stopa ${how}, co jest typowe przy za niskim siodle.`;
        }
      }

      // ── kolano na dole i u góry muszą pasować do jednej korby ──
      // Między pedałem u góry a na dole noga wydłuża się o ok. dwie długości korby. Liczę to z kątów kolana obu zdjęć i długości uda i podudzia;
      // gdy wychodzi wyraźnie mniej albo więcej, któreś zdjęcie nie pokazuje skrajnego położenia albo punkty stoją źle (rozmyta klatka z filmu
      // potrafi przekłamać kolano przy prostej nodze o 10°). Wtedy z kąta kolana nie wolno zalecać zmiany siodła.
      // Na filmie nie sprawdzam — tam kąty są średnią z wielu obrotów.
      // Ile noga powinna się wydłużyć, liczę dla faktycznych położeń korby na obu zdjęciach (z suportu i pedału), z biodrem za
      // suportem i stopą obracającą się jak u typowego kolarza — każde zdjęcie przewiduje drugie, biorę średnią. Zdjęcie zrobione
      // przy 1:00 zamiast 12:00 nie jest więc błędem. Próg −15%…+20%: różna praca kostki zmienia wynik o kilka procent (na filmie 5
      // od −4 do +3%), a punkty modelu pozy o kolejne kilka. Łapie dopiero naprawdę niepasującą parę (np. 6 cm różnicy siodła).
      if (kb.val != null && kt.val != null && !kb.est && !kt.est && kb.M && kt.M && kb.M !== kt.M && !kb.M.avg && !kt.M.avg && kb.M.mm && kt.M.mm && cfg.crank) {
        // Z jazdy biodro rusza się w obrocie o ok. 3 cm (każde zdjęcie ma swoje): wydłużenie nogi liczę wtedy od jednego biodra —
        // średniego z obu zdjęć — żeby ruch biodra nie udawał niepasujących zdjęć.
        const Hc = isDyn && kb.M.Q.hip && kt.M.Q.hip ? mul(add(kb.M.Q.hip, kt.M.Q.hip), 0.5) : null;
        const ext = M => { const Q = M.Q; if (!(Q.hip && Q.knee && Q.ankle) || M.v.kneeFlex == null) return null; if (Hc) return dist(Hc, Q.ankle) * M.mm; const t = dist(Q.hip, Q.knee), s = dist(Q.knee, Q.ankle); return Math.sqrt(t * t + s * s + 2 * t * s * Math.cos(M.v.kneeFlex / DEG)) * M.mm; };
        const eb = ext(kb.M), et = ext(kt.M);
        const ch = [];
        if (eb != null && kb.M.legAt && kt.M.v.crankDeg != null) ch.push(eb - kb.M.legAt(kt.M.v.crankDeg, Hc || undefined).reach * kb.M.mm);
        if (et != null && kt.M.legAt && kb.M.v.crankDeg != null) ch.push(kt.M.legAt(kb.M.v.crankDeg, Hc || undefined).reach * kt.M.mm - et);
        const E = ch.length ? ch.reduce((x, y) => x + y, 0) / ch.length : 2 * cfg.crank * 0.977;
        const q = eb != null && et != null && E > 0.5 * cfg.crank ? (eb - et) / E : null;
        if (q != null && (q < 0.85 || q > 1.2)) {
          recs.push({ id: 'legfit', level: 'warn', group: 'Pomiar', ratio: q, title: 'Zdjęcia z pedałem na dole i u góry nie pasują do siebie',
            text: `Między tymi zdjęciami noga wydłuża się o ok. ${N(eb - et)} mm, a przy korbie ${N(cfg.crank, 1)} mm i tych położeniach korby powinna o ok. ${N(E)} mm. Kolano na dole (${N(kb.M.v.kneeFlex)}°) i u góry (${N(kt.M.v.kneeFlex)}°) nie mogą więc być oba prawdziwe: ` +
              'któreś zdjęcie nie pokazuje skrajnego położenia pedału albo punkty biodra, kolana lub kostki stoją nie tam, gdzie trzeba — częste na rozmytej klatce z filmu. ' +
              'Popraw punkty albo zrób ostre zdjęcia. Do pomiaru z jazdy lepszy jest cały film: tam kąty są średnią z wielu obrotów.' });
          const rs = recs.find(r => r.id === 'saddleH');
          if (rs && rs.up != null && !rs.soft) {
            rs.text = `Z samego kąta kolana na dole (${N(kb.val)}°) wyszłoby, że siodło jest za ${rs.up ? 'niskie' : 'wysokie'}${rs.mm != null ? ` o ok. ${N(Math.abs(rs.mm))} mm` : ''}. Ale zdjęcia z pedałem na dole i u góry nie pasują do siebie (zalecenie „Pomiar” wyżej), więc tej liczbie nie można ufać. Siodła na tej podstawie nie zmieniaj.`;
            rs.title = 'Wysokość siodła — najpierw sprawdź zdjęcia'; rs.level = 'info'; rs.unsure = true; delete rs.mm;
          }
          if (mKb.status !== 'ok') { mKb.soft = true; mKb.note = 'niepewne: nie pasuje do zdjęcia z pedałem u góry'; }
        }
      }

      // ── siodło: przód–tył i pochylenie ──
      // z filmu pomiar różni się między nagraniami o 2–3 cm: zmianę podpowiadam dopiero ponad 20 mm poza zakresem i tylko krokiem 10 mm (tak samo liczy wynik z filmu)
      const koOut = ko.val != null && st.kops ? Math.max(st.kops[0] - ko.val, ko.val - st.kops[1], 0) : 0;
      if (ko.val != null && st.kops && !aeroPose && !ko.est && !koView && koOut > (mKo.tol != null ? mKo.tol : DEADBAND.mm)) {
        const fwd = ko.val < st.kops[0], d = clamp(step(Math.abs(into(ko.val, st.kops) - ko.val), 5), fk ? 10 : 5, 30); // całość z rachunku (cel: 30% w głąb zakresu), co 5 mm
        const hFirst = fk && recs.some(r => r.id === 'saddleH' && r.mm != null && !r.soft && !r.unsure); // jak w wyniku z filmu: najpierw wysokość
        recs.push({ id: 'setback', level: 'info', group: 'Siodło', title: koRough ? `Siodło może być za bardzo z ${fwd ? 'tyłu' : 'przodu'} — najpierw sprawdź środek pedału` : `Przesuń siodło ${fwd ? 'do przodu' : 'do tyłu'} o ${N(d)} mm`, rough: koRough,
          text: `Przy korbie poziomo środek kolana jest ${N(Math.abs(ko.val))} mm ${ko.val < 0 ? 'za' : 'przed'} osią pedału${ko.est ? ' (oszacowane)' : ''}; dla ${st.short} przyjmuję ${rng(st.kops, ' mm')}. ` +
            (fk ? 'Pomiar z filmu ma dokładność ok. 2–3 cm. ' : '') + `Reguła „kolano nad osią pedału” nie ma potwierdzenia w badaniach — to tylko punkt wyjścia; ważniejsze, żeby ręce nie dźwigały ciężaru tułowia. Pamiętaj, że ${fwd ? 'przesunięcie do przodu skraca' : 'cofnięcie wydłuża'} drogę do pedału: na każde 10 mm ${fwd ? 'podnieś' : 'opuść'} siodło o ok. 3 mm.` });
      }
      if (ti.val != null && mTi.status !== 'ok') {
        const upN = ti.val > st.tilt[1];
        recs.push({ id: 'tilt', level: mTi.status === 'bad' ? 'warn' : 'info', group: 'Siodło', title: `Siodło pochylone nosem ${upN ? 'w górę' : 'w dół'} o ${N(Math.abs(ti.val), 1)}° — do sprawdzenia poziomicą`,
          text: `Siodło jest pochylone ${N(Math.abs(ti.val), 1)}° nosem ${ti.val > 0 ? 'w górę' : 'w dół'} (zakres: ${rng(st.tilt, '°')}). ` +
            (upN ? 'Nos w górę uciska krocze i zaokrągla plecy.' : 'Mocno opuszczony nos zsuwa Cię do przodu i przenosi ciężar na ręce.') + ' Siodła o falistym profilu mierz poziomicą położoną na całej długości.' });
      }

      // ── kierownica ──
      // Rada jest zawsze o kierownicy: ile do przodu / do tyłu i ile w górę / w dół — czym to ustawić (podkładki, mostek, regulacja
      // trenażera), to już sprawa roweru. Podaję całość z rachunku, zaokrągloną do 5 mm; korekty mniejszymi krokami po nowym zdjęciu.
      //  · rada jest tylko wtedy, gdy tułów albo bark do nadgarstka (przy łokciu w normie) wychodzi poza zakres o więcej niż martwą
      //    strefę — łokieć i bark do łokcia nie ruszają kierownicy (22.12), najwyżej podpowiedź o trzymaniu rąk;
      //  · łokieć prawie prosty (5° przed górną granicą zakresu) kasuje tylko ruch do przodu — ruch w górę albo w dół zostaje;
      //  · biodro poniżej minimum kasuje ruchy, które je zamykają (w dół i do przodu).
      const up = to.M && to.M.v.shoulder != null && to.M.v.elbow != null ? to.M : null;
      const c = up && !aeroPose ? cockpit(up, st) : null;
      // Powód do ruszania kierownicy: tułów albo bark do nadgarstka poza zakresem — oba przy łokciu w normie. Łokieć i bark do łokcia
      // nigdy — ugięcie rąk to wybór zawodnika (film 7), a rada liczona dla nich była bez sensu: „90 mm do przodu i 100 mm w górę”
      // (ustalenia właściciela 22.12).
      const barOut = dzOut(mTo) || (!st.aero && dzOut(mSw));
      const hipShut = ht.val != null && dv(mHt) < st.hipMin - mHt.db * (ht.est ? 2 : 1);
      if (c && !c.ok && barOut) {
        const why = [], atN = m => m.norm ? `, przy łokciu ${N(m.norm.elbow)}°: ${N(m.norm.value)}°` : '';
        for (const [m, r, n] of [[mTo, st.torso, 'tułów'], [mSw, st.aero ? null : st.shoulderWrist, 'bark do nadgarstka']])
          if (r && m.value != null && zoneOf(dv(m), r, '°') !== 'ok') why.push(`${n} ${N(m.value)}°${atN(m)} (zakres ${rng(r, '°')})`);
        const lvl = 'warn'; // tułów to widełki umowne — nie daje czerwonego
        const whatN = st.aero ? 'Podłokietniki' : 'Kierownica';
        const mv = (dx, dy) => [Math.abs(dx) >= 3 ? `${N(Math.abs(dx))} mm ${dx < 0 ? 'do tyłu' : 'do przodu'}` : '', Math.abs(dy) >= 3 ? `${N(Math.abs(dy))} mm ${dy > 0 ? 'w górę' : 'w dół'}` : ''].filter(Boolean).join(' i ');
        let text = `Powód: ${why.join(', ')}. `;
        const now = up.Q[c.at], px = up.mm || 1;
        let dx = c.scaled ? c.dx : (c.to.x - now.x), dy = c.scaled ? c.dy : (c.to.y - now.y); // bez skali: w pikselach, tylko kierunek
        const lim = c.scaled ? 10 : 2, notes = [];
        const holdF = !st.aero && el.val != null && el.val >= elbowFull(st.elbow) && dx > lim;
        if (holdF) { dx = 0; notes.push(`Ruch do przodu pomijam: łokieć ma już ${N(el.val)}°, dalsza kierownica wyprostowałaby ręce i przeniosła ciężar na dłonie.`); }
        if (hipShut && (dy < 0 || dx > 0)) { if (dy < 0) dy = 0; if (dx > 0) dx = 0; notes.push(`Ruchy w dół i do przodu pomijam: biodro u góry obrotu ma ${N(ht.val)}° przy minimum ${N(st.hipMin)}°, a one zamknęłyby je bardziej.`); }
        const far = c.scaled ? Math.hypot(dx, dy) : 0;
        const move = Object.assign({}, c, { dx, dy, to: { x: now.x + dx / (c.scaled ? px : 1), y: now.y + dy / (c.scaled ? px : 1) } });
        let title = '', stepv = null;
        if (!c.scaled) {
          title = [Math.abs(dx) > 2 ? (dx < 0 ? 'do tyłu' : 'do przodu') : '', Math.abs(dy) > 2 ? (dy > 0 ? 'w górę' : 'w dół') : ''].filter(Boolean).join(' i ');
          if (title) title = `${whatN}: ${title}`;
        } else if (far > 150 && !up.avg) {
          // kilkanaście centymetrów to nie regulacja, tylko znak, że coś nie gra ze zdjęciem albo ustawieniami
          title = `${whatN} ${N(far / 10)} cm od celu — najpierw sprawdź zdjęcie`;
          text += `Z rachunku wychodzi przesunięcie: ${mv(dx, dy)}. Tyle się nie reguluje. Sprawdź punkty barku, biodra, łokcia i nadgarstka, ustawienia „Styl” i „Chwyt” oraz to, czy zdjęcie jest zrobione prostopadle z boku. `;
        } else {
          stepv = { dx: step(dx, 5), dy: step(dy, 5) }; // całość z rachunku, co 5 mm
          const m = mv(stepv.dx, stepv.dy);
          if (m) {
            title = `${whatN}: ${m}`;
            text += `To całość z rachunku, liczona przy biodrze w obecnym miejscu. Przestaw od razu, ${up.avg ? 'nagraj nowy film' : 'zrób nowe zdjęcie'} i dokoryguj mniejszym krokiem. Kierunek jest pewniejszy niż liczba, bo zakres tułowia jest umowny. `;
            text += st.aero ? 'Ustaw to wspornikami podłokietników i długością nakładki. ' : cfg.trainer ? 'Na trenażerze z regulowaną ramą ustaw to wysięgiem i wysokością kierownicy. ' : 'Czym to ustawić (podkładki pod mostkiem, mostek), zależy od roweru. ';
          }
        }
        if (notes.length) text += notes.join(' ') + ' ';
        if (title) {
          text += `Żółty cel na ${up.avg ? 'klatce' : 'zdjęciu'} pokazuje, dokąd trafią ${st.aero ? 'łokcie' : 'dłonie'} — to wynik obliczeń, nie punkt do przesuwania. Liczone przy biodrze w obecnym miejscu — po zmianie siodła ${up.avg ? 'nagraj film' : 'zrób zdjęcie'} jeszcze raz.`;
          recs.push({ id: 'cockpit', level: lvl, group: 'Kierownica', title, text, move, step: stepv, src: to.src });
        } else if (holdF) {
          recs.push({ id: 'cockpit', level: 'info', group: 'Kierownica', hold: true, src: to.src, title: 'Kierownicy nie odsuwaj — łokieć jest już prawie prosty',
            text: text + `Z samych zakresów wyszłoby „kierownica do przodu”${c.scaled ? ` (${mv(c.dx, c.dy)})` : ''}, ale łokieć ma już ${N(el.val)}°. Dalsza kierownica oznacza wtedy jazdę na wyprostowanych rękach i ciężar na dłoniach. Zostaw, a jeśli chcesz niższej pozycji — uginaj łokcie.` });
        }
      }
      // Ręce: łokieć poza normą to sposób trzymania rąk — tylko podpowiedź; kierownicę i tak liczę przy łokciu w normie (22.12).
      // Bark do łokcia — tylko do wglądu, bez osobnej rady (to bark do nadgarstka minus połowa ugięcia łokcia).
      if (el.val != null && el.val > 172 && !st.aero) recs.push({ id: 'elbowLock', level: 'info', group: 'Kierownica', title: 'Łokcie prawie zablokowane — ugnij je lekko',
        text: `Kąt w łokciu ${N(el.val)}° — wyprostowane ręce przenoszą drgania na barki i kark. Rozluźnij barki i lekko ugnij łokcie. Kierownicy dla łokcia nie ruszam; jeśli z ugiętymi łokciami nie da się jechać, możesz ją przysunąć o ok. 10 mm.` });
      else if (el.val != null && mEl.zone === 'out' && !st.aero) {
        const bent = el.val < st.elbow[0], at = [[mTo, 'tułów'], [mSw, 'bark do nadgarstka'], [mSh, 'bark do łokcia'], [mHt, 'biodro u góry']].filter(([m]) => m.norm).map(([m, n]) => `${n} ${N(m.norm.value)}°`);
        recs.push({ id: 'arms', level: 'info', group: 'Kierownica', title: `Łokcie ${bent ? 'mocno ugięte' : 'prawie proste'} — to trzymanie rąk, nie rower`,
          text: `Łokieć ${N(el.val)}° (norma ${rng(st.elbow, '°')}). Kierownicę oceniam tak, jakby łokieć był w normie` + (at.length ? ` (${N(en.e)}°): ${at.join(', ')}` : '') + '. ' +
            (bent ? 'Jeśli jedzie Ci się wygodnie, zostaw; gdy męczą się ręce albo barki, trzymaj ręce swobodniej, z mniej ugiętymi łokciami.' : 'Rozluźnij barki i lekko ugnij łokcie.') });
      } else if (st.aero) {
        const armOut = [[mSh, sh, st.shoulder, 'bark'], [mEl, el, st.elbow, 'łokieć']].filter(([m, a]) => a.val != null && m.zone === 'out');
        if (armOut.length) recs.push({ id: 'arms', level: 'info', group: 'Kierownica', title: `${(n => n[0].toUpperCase() + n.slice(1))(armOut.map(x => x[3]).join(' i '))} poza zakresem — podłokietników dla ${armOut.length > 1 ? 'nich' : 'tego'} nie ruszam`,
          text: `${armOut.map(([, a, r, n]) => `${n[0].toUpperCase() + n.slice(1)} ${N(a.val)}° (${rng(r, '°')})`).join(', ')}. To głównie sposób trzymania rąk — podłokietniki ustawiam tylko dla tułowia i biodra.` });
      }

      // ── korby i biodro ──
      // Biodro poniżej minimum (ponad martwą strefę): otwiera je kierownica wyżej. Jeśli zalecenie dla kierownicy już idzie w górę — dopisuję
      // powód tam; jeśli tułów ma zapas do górnej granicy — osobny krok 10 mm w górę; inaczej tylko informacja.
      if (hipShut) {
        const rc = recs.find(r => r.id === 'cockpit' && !r.hold), room = to.val == null || dv(mTo) + 1.5 <= st.torso[1];
        const fact = `Kąt bark–biodro–kolano u góry obrotu: ${N(ht.val)}°${ht.est ? ' (oszacowany)' : ''}${mHt.norm ? `, przy łokciu ${N(mHt.norm.elbow)}°: ${N(mHt.norm.value)}°` : ''}, minimum dla ${st.short}: ${N(st.hipMin)}°.`;
        if (rc && rc.step && rc.step.dy > 0) rc.text += ` Ruch w górę otworzy też biodro (${N(ht.val)}° przy minimum ${N(st.hipMin)}°).`;
        // ile w górę: 10 mm to ok. 1° w biodrze i w tułowiu — tyle, ile brakuje biodru, ale nie więcej, niż tułów ma zapasu (10–40 mm)
        const upMm = room ? clamp(step(Math.min(st.hipMin - dv(mHt), to.val == null ? 4 : st.torso[1] - dv(mTo)) * 10, 5), 10, 40) : 0;
        if (rc && rc.step && rc.step.dy > 0) { /* dopisane wyżej */ }
        else recs.push({ id: 'hip', level: 'warn', group: 'Kierownica', up: upMm, title: room ? `${st.aero ? 'Podłokietniki' : 'Kierownica'}: ${N(upMm)} mm w górę — biodro za mocno zamknięte` : 'Biodro za mocno zamknięte — tułów jest już przy górnej granicy',
          text: fact + (room ? ` Każde 10 mm kierownicy w górę to ok. 1° w biodrze i ok. 1° w tułowiu; tyle mieści się w zapasie tułowia — przestaw i sprawdź${st.grip ? ' także pozycję na klamkach' : ''}.` : ' Wyżej ustawiona kierownica wyprostowałaby tułów ponad zakres — zostaw i obserwuj.') + ' Siodła nie opuszczaj — to zamknęłoby biodro jeszcze bardziej.' });
      }
      if (kt.val != null && kt.val > ktR[1] + mKt.db * (kt.est ? 2 : 1) && !recs.some(r => r.id === 'saddleH' && r.up)) recs.push({ id: 'kneeTop', level: 'info', group: 'Siodło', title: 'Kolano mocno zgięte w górnym położeniu',
        text: `Zgięcie ${N(kt.val)}°${kt.est ? ' (oszacowane)' : ''} przy granicy ${N(ktR[1])}°. Otworzy je siodło wyżej — o ile kolano na dole ma jeszcze zapas do górnej granicy. Jeśli nie ma, zostaw: wysokość siodła rozstrzyga kolano na dole.` });
    }

    // ── zdjęcie z przodu ──
    if (fronts.length) {
      const worst = k => fronts.map(e => e.m.v[k]).filter(x => x != null).sort((a, b) => Math.abs(b) - Math.abs(a))[0];
      const src = { src: fronts[0].i };
      const kL = worst('lKnee'), kR = worst('rKnee'), pe = worst('pelvis'), sho = worst('shoulders'), ha = worst('hands');
      const side = x => x == null ? '' : Math.abs(x) < 0.5 ? '' : x > 0 ? ' na zewnątrz' : ' do środka';
      const mL = put('lKnee', 'Kolano lewe od linii biodro–stopa', kL, '%', [-4, 4], 4, Object.assign({}, src, kL == null ? {} : { text: N(Math.abs(kL)) + '%' + side(kL) }));
      const mR = put('rKnee', 'Kolano prawe od linii biodro–stopa', kR, '%', [-4, 4], 4, Object.assign({}, src, kR == null ? {} : { text: N(Math.abs(kR)) + '%' + side(kR) }));
      const low = x => x > 0 ? 'lewa strona niżej' : 'prawa strona niżej';
      const mPe = put('pelvis', 'Przechył miednicy', pe, '°', [-2, 2], 2, Object.assign({}, src, pe == null ? {} : { text: N(Math.abs(pe), 1) + '°' + (Math.abs(pe) >= 0.5 ? ', ' + low(pe) : '') }));
      const mSo = put('shoulders', 'Przechył barków', sho, '°', [-2.5, 2.5], 2.5, Object.assign({}, src, sho == null ? {} : { text: N(Math.abs(sho), 1) + '°' + (Math.abs(sho) >= 0.5 ? ', ' + low(sho) : '') }));
      const mHa = put('hands', 'Rozstaw rąk / rozstaw barków', ha, '×', st.hands, 0.15, src);
      for (const [m, val, name] of [[mL, kL, 'Lewe'], [mR, kR, 'Prawe']]) {
        if (val == null || m.status === 'ok') continue;
        recs.push(val < 0
          ? { id: m.id, level: 'warn', group: 'Stopy i kolana', title: `${name} kolano ucieka do środka`,
            text: `Odchylenie ${N(Math.abs(val))}% długości nogi w stronę ramy. To obserwacja, nie zalecenie zmiany na rowerze: z jednego zdjęcia z przodu nie widać przyczyny (stopa, biodro, wysokość siodła). Jeśli kolano boli albo tak pracuje stale — pokaż to fizjoterapeucie albo fitterowi.` }
          : { id: m.id, level: m.status === 'bad' ? 'warn' : 'info', group: 'Stopy i kolana', title: `${name} kolano ucieka na zewnątrz`,
            text: `Odchylenie ${N(Math.abs(val))}% długości nogi od ramy. To obserwacja, nie zalecenie zmiany na rowerze: bywa objawem za niskiego siodła albo ograniczonej ruchomości biodra. Sprawdź wysokość siodła na zdjęciu z boku.` });
      }
      if (kL != null && kR != null && Math.abs(kL - kR) > 5 && mL.status === 'ok' && mR.status === 'ok')
        recs.push({ id: 'kneeAsym', level: 'info', group: 'Stopy i kolana', title: 'Kolana pracują niesymetrycznie', text: `Lewe ${N(Math.abs(kL))}%${side(kL)}, prawe ${N(Math.abs(kR))}%${side(kR)}. To obserwacja — sprawdź, czy siedzisz prosto na siodle.` });
      if (pe != null && mPe.status !== 'ok') recs.push({ id: 'pelvis', level: 'warn', group: 'Siodło', title: 'Miednica przechyla się na bok',
        text: `Przechył ${N(Math.abs(pe), 1)}° (${low(pe)}). Jeśli biodra kołyszą się przy każdym obrocie, siodło jest za wysoko; stały przechył na jedną stronę to często różnica długości nóg albo krzywo ustawione siodło. Upewnij się, że aparat stał poziomo.` });
      if (sho != null && mSo.status !== 'ok') recs.push({ id: 'shoulders', level: 'info', group: 'Kierownica', title: 'Barki nie są na jednym poziomie',
        text: `Przechył ${N(Math.abs(sho), 1)}° (${low(sho)}). Sprawdź, czy klamki są na tej samej wysokości i czy kierownica nie jest skręcona w mostku.` });
      if (ha != null && st.hands && mHa.status !== 'ok') recs.push({ id: 'hands', level: 'info', group: 'Kierownica', title: ha > st.hands[1] ? 'Kierownica jest szeroka względem barków' : 'Kierownica jest wąska względem barków',
        text: `Rozstaw rąk to ${N(ha, 2)} × rozstaw barków; dla ${st.short} przyjmuję ${rng(st.hands, '', 1)}. ` + (ha > st.hands[1] ? 'Węższa kierownica zmniejszy opór i odciąży barki.' : 'Szersza kierownica otworzy klatkę piersiową i da pewniejsze prowadzenie.') });
    }

    // czego brakuje do pełnej analizy
    const todo = [];
    if (!sides.length) todo.push('Dodaj zdjęcie z boku — z niego liczę siodło i kierownicę.');
    else {
      if (!sides.some(s => s.m.phase === 'bottom') ) todo.push(sides.some(s => s.m.est.kneeBottom != null) ? 'Zdjęcie z pedałem na dole potwierdzi kąt kolana — teraz jest oszacowany.' : sides.some(s => s.m.phase === 'back') ? 'Z pedału z tyłu nie szacuję wyprostu kolana — dodaj zdjęcie z boku z pedałem na dole, z niego policzę wysokość siodła.' : 'Dodaj zdjęcie z boku z pedałem na dole — z niego policzę wysokość siodła.');
      if (st.kops && !sides.some(s => s.m.phase === 'front') && !sides.some(s => s.m.est.kops != null)) todo.push('Zdjęcie z korbą poziomo z przodu pokaże położenie kolana nad pedałem.');
    }
    if (sides.some(s => s.m.rough && s.m.rough.crank)) todo.unshift('Sprawdź suport i środek pedału (puste kółka na zdjęciu) — dopiero z potwierdzonych oszacuję kolano w innych położeniach korby.');
    if (!fronts.length) todo.push('Zdjęcie z przodu pokaże tor kolan, miednicę i szerokość kierownicy.');
    // kolejność jak przy ustawianiu roweru: najpierw siodło, potem kierownica, na końcu korby i bloki
    const rank = { bad: 0, warn: 1, info: 2 }, order = ['Pomiar', 'Siodło', 'Kierownica', 'Stopy i kolana'];
    recs.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || rank[a.level] - rank[b.level]);
    const checked = metrics.filter(m => m.range && m.value != null && !m.soft && m.id !== 'crank');
    // priorytety: kąty poza zakresem o więcej niż martwa strefa, od największej kary (waga × przekroczenie)
    const focus = metrics.filter(m => m.w && m.value != null && m.range && !m.est).map(m => ({ id: m.id, label: m.label, w: m.w, soft: !!m.soft, over: excess(m.norm ? m.norm.value : m.value, m.range, m.unit, m.tol != null ? m.tol : m.db) }))
      .filter(f => f.over > 0).map(f => Object.assign(f, { penalty: f.w * (f.over / (f.id === 'kops' ? MM_PER_DEG : 1)) })).sort((a, b) => b.penalty - a.penalty);
    const plan = sides.length ? estimate(metrics, per, st, recs, cfg) : null;
    return { metrics, recs, per, todo, style: st, focus, plan, allOk: checked.length >= 3 && checked.every(m => m.status === 'ok') };
  }

  // ── estymacja łączna: siodło i kierownica naraz, krok po kroku co 1 mm (jak simulate.py dla filmu) ──
  // Model 2D z punktów zdjęć: noga — z kinematyki dwóch odcinków przy pedale obracanym wokół suportu (legAt), biodro przesuwa się
  // z siodłem wzdłuż rury podsiodłowej (wysokość) i poziomo (przód–tył); ręce — tułów obraca się wokół biodra za dłońmi, a łokieć
  // ma stałe ugięcie (kierownica go nie zmienia — to wybór zawodnika): do decyzji ugięcie z normy (łokieć poza nią przycięty do najbliższej
  // granicy), do wartości „po zmianach” — jak teraz. Siodło i kierownicę liczę po kolei (fitPart): w każdym kroku sprawdzam ruchy o 1 mm,
  // biorę ten, który najbardziej poprawia ważony wynik, i liczę od nowa — aż nic nie pomaga. Kąt nogi poza zakresem ciągnę mocno w głąb zakresu
  // (kolano na dole 30% szerokości, reszta 10%), a w zakresie — słabiej — ku środkowi (±10% szerokości): ideał, nie tylko „w normie”. Każdy
  // milimetr kosztuje odrobinę, więc ruch pojawia się tylko tam, gdzie coś realnie zyskuje. Siodło przód–tył tylko przy kolanie nad osią pedału zmierzonym przy 3:00;
  // ruch kierownicy do przodu odpada przy łokciu od 5° przed górną granicą. Zwraca { move: {su, sb, bf, bu} mm, now, after, norm, out, atLimit, trace } albo null.
  const PLAN = { hard: 4, reg: 0.01, ideal: 0.3, band: 0.1, step: 1, min: 5, little: 0.5, lim: [40, 30, 80, 80], net: [8, 10, 20, 20], margin: { kneeBottom: 0.3 } };
  // „Można lepiej” (życzenie właściciela, 23.12: „ciągnij do środka normy, nawet jak człowiek łapie się w normie; możesz nie zmieniać, ale jak zmienisz
  // o tyle, poprawisz widełki”). Po werdykcie szukam jeszcze ruchu, który zbliża kąty do środka normy: kwadrat odległości od środka z wagą kąta, więc
  // najpierw to, co najdalej. Część roweru, którą i tak trzeba ruszyć, dostaje to od razu w werdykcie; część, która może zostać — jako podpowiedź.
  // cap: najwyżej tyle mm ponad werdykt (kierownica: razem z nim), step: podpowiedź co 5 mm, gain: poprawa mniejsza niż dokładność pomiaru się nie liczy,
  // score: najmniejszy zysk ważony, kops: kolano nad pedałem dopiero 10 mm poza normą (dokładność ze zdjęcia; z filmu i z klatek z jazdy wcale).
  const PLUS = { reg: 0.05, cap: [20, 10, 20, 30], step: 5, gain: 2, gainMm: 8, score: 1.5, kops: 10 };
  // Noga: tylko te kąty ciągną w głąb zakresu (gdy są poza nim) i ku środkowi (gdy są w nim). Reszta — tułów, biodro, bark do nadgarstka —
  // ma tylko karę za wyjście poza normę (ustalenie 22.12 po klatkach z filmu 7: tułów 42° w normie 40–55 obniżał siodło o 16 mm).
  const LEG_IDS = ['kneeBottom', 'kneeTop', 'kops'];
  function estimate(metrics, per, st, recs, cfg) {
    cfg = cfg || {};
    const by = {}; metrics.forEach(m => { if (m.value != null && !(m.id in by)) by[m.id] = m; });
    const Ms = per.filter(m => m && m.kind === 'side' && !m.odd);
    const kb = by.kneeBottom, legM = [kb && per[kb.src]].concat(Ms).find(m => m && m.legAt && m.mmLeg && m.Q.hip);
    const tm = by.torso, armM = !st.aero && !recs.some(r => r.id === 'style') && tm && per[tm.src] && per[tm.src].mm && ['hip', 'shoulder', 'elbow', 'wrist'].every(k => per[tm.src].Q[k]) ? per[tm.src] : null;
    if (!legM && !armM) return null;
    const seatOf = M => M && M.Q.bb !== undefined && len(M.Q.hip) > 1 ? unit(M.Q.hip) : dir(180 - 73.5); // suport → biodro ≈ rura podsiodłowa
    const seat = seatOf(legM || armM);
    // ręce
    let arm = null, armN = null, eNorm = null;
    if (armM) {
      const Q = armM.Q, k = armM.mm, Lt = dist(Q.hip, Q.shoulder), Lu = dist(Q.shoulder, Q.elbow), Lf = dist(Q.elbow, Q.wrist), D0 = dist(Q.shoulder, Q.wrist);
      const two = (A, C, L1, L2) => { const D = dist(A, C) || 1e-9, d = Math.min(D, L1 + L2 - 1e-6), a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a)), u = mul(sub(C, A), 1 / D), m = add(A, mul(u, a));
        return [{ x: m.x - h * u.y, y: m.y + h * u.x }, { x: m.x + h * u.y, y: m.y - h * u.x }]; };
      // D — odległość bark–dłoń, czyli ugięcie łokcia: jak teraz (D0 — do wglądu, „łokcie jak trzymasz”) albo z normy (do decyzji)
      const mk = D => (su, sb, bf, bu) => {
        const dH = mul({ x: seat.x * su - sb, y: seat.y * su }, 1 / k), H = add(Q.hip, dH), W = add(Q.wrist, mul({ x: bf, y: bu }, 1 / k));
        let S = add(Q.shoulder, dH); // za dłońmi idzie tułów
        const hw = dist(H, W); if (Math.abs(Lt - D) < hw && hw < Lt + D) { const c2 = two(H, W, Lt, D); S = dist(c2[0], S) < dist(c2[1], S) ? c2[0] : c2[1]; }
        const E2 = two(S, W, Lu, Lf), E = E2[0].y < E2[1].y ? E2[0] : E2[1]; // łokieć pod linią bark–dłoń
        return { torso: ang(sub(S, H)), shoulder: angle(H, S, E), shoulderWrist: angle(H, S, W), elbow: angle(S, E, W) };
      };
      arm = mk(D0);
      const en = elbowNorm(armM, st); // łokieć poza normą: do decyzji przycięty do najbliższej granicy (jak w analyze)
      if (en) { armN = mk(en.A.D); eNorm = en.e; }
    }
    // noga (z biodrem przesuniętym o siodło); biodro u góry — z kierunkiem tułowia z modelu rąk
    // Stopa na dole poza typowym zakresem (FOOT): opuszczona pięta prostuje kolano, mocno opuszczone palce je zginają. Do decyzji liczę wtedy kolano
    // przy stopie na brzegu tego zakresu — tak samo jak uwaga „kąt kolana wynika z ułożenia stopy”. Do 23.12 rachunek tego nie wiedział: na zdjęciach z
    // postoju z piętą o 7° niżej niż palce kolano 13° (przy typowej stopie 25°, w normie) dawało „siodło 21 mm w dół” pod uwagą „wysokość zostaw”.
    const ftM = by.foot, footFix = legM && kb && ftM && !kb.est && !ftM.est && per[kb.src] === legM && ftM.src === kb.src && legM.kneeIfFoot ? clamp(ftM.value, FOOT[0], FOOT[1]) - ftM.value : 0;
    const legs = new Map();
    const legAt = (su, sb) => {
      const key = su + ',' + sb; if (legs.has(key)) return legs.get(key);
      const Q = legM.Q, k = legM.mmLeg, H = add(Q.hip, mul({ x: seat.x * su - sb, y: seat.y * su }, 1 / k));
      const b6 = legM.legAt(180, H), f3 = legM.legAt(90, H); let near = null; const tops = [];
      for (let d = 300; d <= 400; d += 2) { const r = legM.legAt(d, H); tops.push(r.knee); if (!near || r.reach < near.reach) near = r; }
      const n6 = footFix ? legM.legAt(180, H, footFix) : b6;
      const o = { H, kneeBottom: b6.over ? null : b6.flex, kneeBottomN: n6.over ? null : n6.flex, kneeTop: near.flex, kops: (f3.knee.x - f3.pedal.x) * k, tops };
      legs.set(key, o); return o;
    };
    const t0 = armM ? armM.v.torso : (by.torso ? by.torso.value : 45);
    // norm — ręce z łokciem w normie i stopa w typowym ułożeniu (do decyzji); bez — jak na zdjęciu (wartości „po zmianach” do wglądu)
    const model = (x, norm) => {
      const o = {}, a0 = arm ? arm(...x) : null, a = norm && armN ? armN(...x) : a0;
      if (a) Object.assign(o, a);
      if (legM) { const l = legAt(x[0], x[1]), ta = NORM_HIP ? a : a0; o.kneeBottom = norm ? l.kneeBottomN : l.kneeBottom; o.kneeTop = l.kneeTop; o.kops = l.kops;
        const S = add(l.H, mul(dir(ta ? ta.torso : t0), 100)); o.hipTop = Math.min(...l.tops.map(K => angle(S, l.H, K))); }
      return o;
    };
    const zero = [0, 0, 0, 0], base = model(zero), baseN = model(zero, true);
    const hold = !!(arm && by.elbow && by.elbow.value >= elbowFull(by.elbow.range)); // prawie proste ręce
    // co oceniam: kąty z zakresem i wagą, które model umie przeliczyć
    const terms = [];
    // łokieć i bark do łokcia nie wchodzą do rachunku (nie ruszają siodła ani kierownicy — 22.12); ich wartości po zmianie są tylko
    // do wglądu. Tułów, bark do nadgarstka i biodro — przy łokciu w normie (v0: wartość do decyzji przed ruchem).
    for (const id of ['kneeBottom', 'kneeTop', 'hipTop', 'kops', 'torso', 'shoulderWrist']) {
      const m = by[id]; if (!m || !m.range || !m.w || base[id] == null) continue;
      const v0 = m.value + (baseN[id] - base[id]);
      // przód–tył tylko z pomiaru przy 3:00 i nie z klatek z jazdy: tam biodro z jednej klatki przesuwa kolano przy 3:00 o 1–2 cm
      // (klatki z filmu 7: −63 mm z biodrem z klatki, −32 mm ze wspólnym, a z całego filmu −53 mm) — tylko do wglądu
      if (id === 'kops' && (m.est || !st.kops || cfg.dynamic)) continue;
      const raw = v => Math.max(m.range[0] != null ? m.range[0] - v : 0, m.range[1] != null ? v - m.range[1] : 0, 0);
      const db0 = (id === 'kops' ? (m.tol != null ? m.tol : DEADBAND.mm) : m.db || DEADBAND.deg) * (m.est ? 2 : 1), over0 = raw(v0), wd = m.range[0] != null && m.range[1] != null ? m.range[1] - m.range[0] : 25;
      // Martwa strefa to dokładność pomiaru: wyjście poza normę o tyle nie jest powodem ani do ruchu, ani do jego wstrzymania — dla tułowia, biodra,
      // barku do nadgarstka i kolana nad pedałem po obu stronach normy (od 23.12, tak samo simulate.py). Przedtem tylko dla kąta, który już był za
      // granicą, i 3 mm różnicy w pomiarze filmu 4 zmieniały radę z 17 mm w górę i 11 do przodu na 8 mm w górę.
      // Kolano na dole i u góry: tylko po tej stronie, po której już wyszło — film 5 dostawał 28 mm w górę i kolano 31° (norma od 33°) „za darmo”,
      // byle poprawić kolano u góry (22.12).
      const [lo, hi] = m.range, both = id !== 'kneeBottom' && id !== 'kneeTop', dLo = lo != null && (both || v0 < lo) ? db0 : 0, dHi = hi != null && (both || v0 > hi) ? db0 : 0, beyond = d => v => Math.max(0, lo != null ? lo - v - d : 0, hi != null ? v - hi - dHi : 0);
      // Bark do nadgarstka pod normą przy prawie prostych rękach nie rusza roweru. Otwiera się, gdy dłonie oddalają się od biodra, a tego przy
      // prostych rękach nie robię (hold); zostawała kierownica w dół: na zdjęciach z 21.12 50 mm dla 1° w tym kącie i tułów 5° niżej.
      const free = id === 'shoulderWrist' && hold && lo != null && lo - v0 > db0, out = beyond(free ? Infinity : dLo);
      const mg = (PLAN.margin[id] || 0.1) * wd, inner = v => Math.max(m.range[0] != null ? m.range[0] + mg - v : 0, m.range[1] != null ? v - m.range[1] + mg : 0, 0);
      // „ideał”: środek zakresu ±10% szerokości — kąt w normie też ciągnę ku środkowi, słabiej niż kąt spoza normy
      // ku środkowi ciągnę dopiero poza niepewnością pomiaru (± przy liczbie: ze zdjęć 3° dla kolana, z filmu rozrzut obrotów) i poza
      // martwą strefą — różnica mniejsza niż dokładność pomiaru to „zostaw”, jak w wyniku z filmu. Klatki z filmu 7: kolano na dole 30°
      // ±3 (z filmu 35°) dawało siodło 6 mm w dół, a kolano 63 mm za pedałem (z filmu 53, „zostaw”) — 30 mm do przodu.
      // Ideał tylko dla nogi (LEG_IDS): zysk kąta, który już jest w normie, nie uzasadnia ruchu (22.12). Kąt tuż za granicą, w martwej
      // strefie, zostaje jak jest — jak w wyniku z filmu: „na granicy, różnica mniejsza niż dokładność pomiaru”.
      const legT = LEG_IDS.includes(id), edge0 = over0 > 0 && over0 <= db0;
      const mid = legT && !edge0 && m.range[0] != null && m.range[1] != null ? (m.range[0] + m.range[1]) / 2 : null, bandI = Math.max(PLAN.band * wd, m.pm || 0) + db0, toIdeal = v => mid == null ? 0 : Math.max(0, Math.abs(v - mid) - bandI);
      // O wysokości siodła rozstrzyga kolano na dole: gdy siodło rusza dla innego kąta (zwykle kolana u góry), kolano na dole nie może
      // wejść w brzeg normy (30% szerokości) głębiej, niż jest teraz. Gdy samo jest wyraźnie poza normą, pilnuje tego „inner”.
      const keep = id === 'kneeBottom' && over0 <= db0 && lo != null && hi != null, gLo = keep ? Math.max(0, lo + mg - v0) : 0, gHi = keep ? Math.max(0, v0 - hi + mg) : 0;
      const guard = v => keep ? Math.max(0, lo + mg - v - gLo) + Math.max(0, v - hi + mg - gHi) : 0;
      terms.push({ id, m, out, raw: free ? v => Math.max(0, hi != null ? v - hi : 0) : raw, left: beyond(dLo), free, inner, guard, toIdeal, mid, leg: legT, out0: over0 > db0, mg, sc: id === 'kops' ? 1 / MM_PER_DEG : 1 });
    }
    if (!terms.length) return null;
    const lock = [!legM, !legM || !terms.some(t => t.id === 'kops'), !arm, !arm];
    // Prawie proste ręce blokują wszystko, co oddala dłonie od biodra: kierownicę do przodu, a tak samo siodło do tyłu (zdjęcia z 21.12:
    // „siodło 30 mm do tyłu” dla barku do nadgarstka i zaraz „kierownica 10 mm do tyłu”). Wyjątek: kolano za daleko przed osią pedału.
    const kt_ = terms.find(t => t.id === 'kops'), holdBack = hold && !(kt_ && kt_.out0 && kt_.m.range[1] != null && kt_.m.value > kt_.m.range[1]);
    const valOf = (t, mod) => t.m.value + (mod[t.id] - base[t.id]);
    // Kto za co odpowiada (23.12, uwaga właściciela: „to głównie noga, a pozycja wyścigowa wiąże się bardziej z tułowiem i rękami”): o siodle
    // decyduje tylko noga — kolano na dole, u góry i nad pedałem — a tułów, biodro i bark do nadgarstka ustawia kierownica.
    // Przedtem wszystkie kąty liczyły się razem i siodło szło w górę także po to, żeby obniżyć tułów: klatki z filmu 7 w stylu wyścigowym
    // dostawały 15 mm w górę (kolano 33 → 27°), a w endurance nic. Biodro też nie rusza siodła: przy kolanie 9 cm przed pedałem ciągnęło je jeszcze
    // do przodu. Tak samo simulate.py.
    const legTerm = (t, v) => t.m.w * t.sc * (t.out(v) * PLAN.hard + t.guard(v) + (t.out0 ? t.inner(v) : 0) + PLAN.ideal * t.toIdeal(v)); // poza zakresem — mocno w głąb; w zakresie — słabiej ku środkowi
    const sumOut = (x, on) => { const mod = model(x, true); return terms.reduce((q, t) => on(t) ? q + t.m.w * t.sc * t.out(valOf(t, mod)) : q, 0); };
    const seatCost = x => { const mod = model([x[0], x[1], 0, 0], true); return PLAN.reg * (Math.abs(x[0]) + Math.abs(x[1])) + terms.reduce((q, t) => t.leg ? q + legTerm(t, valOf(t, mod)) : q, 0); };
    const seatPen = x => sumOut([x[0], x[1], 0, 0], t => t.leg), barPen = x => sumOut(x, t => !t.leg);
    const barCost = x => PLAN.reg * (Math.abs(x[2]) + Math.abs(x[3])) / 2 + PLAN.hard * barPen(x); // czy trzeba: ile kąty wychodzą poza normę i martwą strefę
    // ile: gdy kierownica musi ruszyć, kąt wchodzi do samej normy — do brzegu martwej strefy zostawał po ruchu 2° za nią, na żółto (23.12)
    const barEdge = x => { const mod = model(x, true); return PLAN.reg * (Math.abs(x[2]) + Math.abs(x[3])) / 2 + PLAN.hard * terms.reduce((q, t) => t.leg ? q : q + t.m.w * t.sc * (t.out0 ? t.raw : t.out)(valOf(t, mod)), 0); };
    const cost = x => seatCost(x) + barCost(x), penalty = x => sumOut(x, () => true); // cost — do porównania dwóch przebiegów (mirror.js pick)
    const DIRS = [[1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1],
      [1, 1, 0, 0], [1, -1, 0, 0], [-1, 1, 0, 0], [-1, -1, 0, 0], [0, 0, 1, 1], [0, 0, 1, -1], [0, 0, -1, 1], [0, 0, -1, -1]];
    const trace = [];
    const stay = (d, off) => d.some((v, j) => v && (lock[j] || off.includes(j))) || (hold && d[2] > 0) || (holdBack && d[1] > 0); // ruch niedozwolony; off — osie, które mają zostać, jakie są
    const descend = (x, fn, off, lim = PLAN.lim) => { let c = fn(x);
      for (let it = 0; it < 1500; it++) {
        let best = null;
        for (const d of DIRS) {
          if (stay(d, off)) continue;
          const y = x.map((v, j) => v + d[j] * PLAN.step); if (y.some((v, j) => Math.abs(v) > lim[j])) continue;
          const cy = fn(y); if (!best || cy < best.c) best = { c: cy, y };
        }
        if (!best || best.c > c - 1e-6) break;
        c = best.c; x = best.y;
      }
      return x; };
    const span = q => q.reduce((t, v) => t + Math.abs(v), 0), put = (q, j, v) => q.map((w, i) => i === j ? v : w);
    // Samo zejście co 1 mm czasem utyka (na siatce 1800 ustawień 48 razy przy siodle: „15 mm w dół i 7 do przodu” zamiast „16 mm w dół” z sześć razy
    // mniejszą karą). Dlatego drugi raz schodzę z najlepszego miejsca rzadkiej siatki całego zakresu i biorę lepszy wynik (23.12).
    const search = (x, [p, q], fn, off, lim = PLAN.lim) => {
      const a = descend(x, fn, off, lim); let b = null, cb = fn(a) - 0.05;
      for (let i = -lim[p]; i <= lim[p]; i += PLAN.net[p]) for (let k = -lim[q]; k <= lim[q]; k += PLAN.net[q]) {
        const y = put(put(x, p, i), q, k); if (stay(y.map((v, j) => v - x[j]), off)) continue; const c = fn(y); if (!b || c < b.c) b = { c, y }; }
      const z = b && descend(b.y, fn, off, lim); return z && fn(z) < cb ? z : a;
    };
    // Jedna część roweru: axes — jej dwa ruchy, fn — koszt, pen — ile kąty wychodzą poza normę. Najlepszy ruch, a potem:
    //  · bez zbędnych: ruch, bez którego wynik jest prawie tak samo dobry (PLAN.little), odpada — film 5: „siodło 11 mm do tyłu” dla 0,3°. Na
    //    większy zamieniam go tylko, gdy kąty są po nim wyraźnie bliżej normy (do 23.12 krótki film dostawał 30 mm do przodu zamiast 3 mm w dół);
    //  · bez drobnych: poniżej 5 mm to „zostaw” — mniej niż podziałka kierownicy (5 mm) i siodła (10 mm) i niż dokładność pomiaru; reszta liczy
    //    się wtedy bez niego. Wyjątek: mały ruch, który wyrównuje duży (siodło 30 mm do tyłu wydłuża nogę, więc 4 mm w dół są potrzebne) — 5 mm.
    const fitPart = (x, axes, fn, pen) => {
      let off = [0, 1, 2, 3].filter(j => !axes.includes(j)); x = search(x, axes, fn, off);
      for (const j of axes) {
        if (!x[j]) continue; const y = descend(put(x, j, 0), fn, off.concat(j));
        if (span(y) <= span(x) ? fn(y) <= fn(x) + PLAN.little : fn(y) < fn(x) && pen(y) < pen(x) - PLAN.little) { x = y; off = off.concat(j); }
      }
      for (let n = 0; n < 4; n++) {
        const j = axes.filter(i => x[i] && Math.abs(x[i]) < PLAN.min).sort((p, q) => Math.abs(x[p]) - Math.abs(x[q]))[0]; if (j == null) break;
        const z = put(x, j, 0), up = put(x, j, Math.sign(x[j]) * PLAN.min); let y = descend(z, fn, off.concat(j)); if (span(y) > span(x)) y = z;
        if (axes.some(i => Math.abs(z[i]) >= PLAN.min) && pen(y) > pen(up) + PLAN.little) x = up; else { x = y; off = off.concat(j); }
      }
      return x.map((v, j) => axes.includes(j) && Math.abs(v) < PLAN.min ? 0 : v);
    };
    // Najpierw siodło — na każdym rowerze. Potem kierownica, tylko gdy tułów, biodro albo bark do nadgarstka zostają poza normą, i tylko tyle,
    // ile trzeba do normy. Nie dla łokcia ani barku do łokcia (waga 0 — ugięcie to wybór zawodnika) i nie dla kąta, który już jest w normie
    // (film 7: „kierownica 80 mm w górę i 68 do przodu” tylko dla tułowia 43 → 46° w normie i łokcia, 22.12).
    const saddleFirst = !lock[2], force = cfg.force; // force — ruch ustalony z zewnątrz (podwójne sprawdzenie w lustrze: to, co potwierdzają oba przebiegi)
    let x = force ? force.map(v => Math.abs(v) < PLAN.min ? 0 : v) : fitPart(zero.slice(), [1, 0], seatCost, seatPen);
    if (!force) {
      if (x[0] || x[1]) trace.push({ what: 'saddle', to: x.slice() });
      if (!lock[2] && barPen(x) > 0.15) { const y = fitPart(x, [2, 3], barCost, barPen); if ((y[2] || y[3]) && barPen(y) < barPen(x) - 0.3) { x = descend(y, barEdge, [0, 1, 2, 3].filter(j => j < 2 || !y[j])); trace.push({ what: 'bar', to: x.slice() }); } }
    }
    // ── ku środkowi normy (PLUS) ── z — ruch ponad werdykt. Żaden kąt nie może przez niego wyjść z normy ani odejść od niej dalej.
    const far = terms.map(t => { const [lo, hi] = t.m.range, v0 = valOf(t, baseN); if (lo == null || hi == null || t.free) return null; const mid = (lo + hi) / 2, half = (hi - lo) / 2;
      if (t.id === 'kops' && !(Math.abs(v0 - mid) >= half + PLUS.kops)) return null; // umowna reguła: tylko gdy wyraźnie poza normą
      return { t, mid, half, near: Math.max(PLUS.gain, t.id === 'kops' ? 0 : t.m.pm || 0), w: t.m.w * t.sc / half }; }).filter(Boolean); // near — bliżej środka niż dokładność pomiaru: nie ma czego poprawiać
    const both = (v, z) => v.map((a, j) => a + z[j]);
    // Tułów i bark do nadgarstka liczę i tak, jak trzymasz ręce, i przy łokciu w normie: ruch ma poprawiać jedno i drugie, bo przy ugiętych łokciach
    // ten sam tułów jest raz poniżej, raz powyżej środka. from — skąd zaczynam (rower po werdykcie i po podpowiedzi dla siodła), ref — kąt „teraz” do pokazania.
    const plus = (axes, from, ref, need, given) => {
      const seatP = axes[0] < 2, F = far.filter(f => !!f.t.leg === seatP); if (!F.length) return null;
      const vals = y => { const n = model(y, true), a = seatP ? n : model(y); return { n: t => valOf(t, n), a: t => valOf(t, a) }; }, d2 = (f, v) => ((v.n(f.t) - f.mid) ** 2 + (v.a(f.t) - f.mid) ** 2) / 2;
      // co jest w normie, zostaje w normie, a co poza nią, nie odchodzi dalej. Siodło pilnuje tylko nogi (jak w werdykcie — inaczej podpowiedź
      // zależałaby od stylu), a kierownicę liczę już po podpowiedzi dla siodła.
      const mine = terms.filter(t => !!t.leg === seatP), v0 = vals(from), lim0 = new Map(mine.map(t => [t, Math.max(t.raw(v0.n(t)), t.id === 'kops' ? t.m.tol || 0 : 0)])), worse = v => mine.reduce((q, t) => q + t.m.w * t.sc * Math.max(0, t.raw(v.n(t)) - lim0.get(t)), 0);
      const cap = PLUS.cap.map((c, j) => !axes.includes(j) || (need && !from[j]) || (j === 1 && !F.some(f => f.t.id === 'kops')) ? 0 : Math.max(0, Math.min(need && j > 1 ? c - Math.abs(from[j]) : c, PLAN.lim[j] - Math.abs(from[j]))));
      const fn = z => { if (need && z.some((v, j) => v * from[j] < 0)) return Infinity; const v = vals(both(from, z)); return F.reduce((q, f) => q + f.w * d2(f, v), 0) + PLUS.reg * span(z) + 20 * worse(v); };
      const sh = y => { const m = model(y); return t => valOf(t, m); }, b = sh(ref), run = on => { // on — osie, które mogą się ruszyć
        const off = [0, 1, 2, 3].filter(j => !cap[j] || !on.includes(j)); let z = given || search(zero.slice(), axes, fn, off, cap);
        if (!given) for (const j of on) if (z[j]) { const y = descend(put(z, j, 0), fn, off.concat(j), cap); if (fn(y) <= fn(z) + PLAN.little) z = y; } // bez ruchów, które prawie nic nie dają
        if (need) return z.some(Boolean) ? { z, c: fn(z) } : null;
        if (!given) { const to5 = f => z.map(v => f(v / PLUS.step) * PLUS.step || 0), r = to5(Math.round); z = worse(vals(both(from, r))) <= worse(vals(both(from, z))) + 0.05 ? r : to5(Math.trunc); } // podpowiedź co 5 mm
        if (!z.some(Boolean)) return null;
        const e = vals(both(from, z)), end = sh(both(from, z)), nearer = (f, k) => Math.abs(v0[k](f.t) - f.mid) - Math.abs(e[k](f.t) - f.mid);
        const gain = F.map(f => ({ id: f.t.id, mid: f.mid, now: b(f.t), after: end(f.t), by: nearer(f, 'a'), ok: Math.abs(v0.a(f.t) - f.mid) >= f.near && nearer(f, 'a') >= (f.t.id === 'kops' ? PLUS.gainMm : PLUS.gain) && nearer(f, 'n') >= 0,
          spoils: nearer(f, 'a') < (f.t.id === 'kops' ? -5 : -1) && Math.abs(e.a(f.t) - f.mid) > f.near })), c = fn(z);
        return fn(zero) - c >= PLUS.score && gain.some(g => g.ok) && !gain.some(g => g.spoils) ? { z, c, gain: gain.filter(g => g.by >= (g.id === 'kops' ? 5 : 1)) } : null; };
      // siodło: wysokość i przód–tył razem; kierownica: jeden ruch, ten, który daje więcej — dwa naraz (w dół i do tyłu) walczą ze sobą o 1–2°
      return need || given || seatP ? run(axes) : axes.map(j => run([j])).filter(Boolean).sort((p, q) => p.c - q.c)[0] || null;
    };
    const hint = zero.slice(), gains = {};
    for (const [part, axes] of [['saddle', [1, 0]], ['bar', [2, 3]]]) {
      if (axes.every(j => lock[j])) continue; const need = axes.some(j => x[j]); if (need ? force : part === 'bar' ? hold : recs.some(r => r.id === 'mode' && r.split)) continue; // prawie proste ręce: najpierw ugnij łokcie, tułów zejdzie sam; siodło: dopiero, gdy wiadomo, czy zdjęcie jest z jazdy
      const given = !need && cfg.hint ? zero.map((v, j) => axes.includes(j) ? cfg.hint[j] : 0) : null; if (given && !given.some(Boolean)) continue; // podwójne sprawdzenie w lustrze: podpowiedź potwierdzona w obu przebiegach
      const q = plus(axes, need ? x : both(x, hint), x, need, given); if (!q) continue;
      if (need) { x = both(x, q.z); const t = trace.filter(e => e.what === part).pop(); if (t) t.to = x.slice(); } else { axes.forEach(j => { hint[j] = q.z[j]; }); gains[part] = q.gain; }
    }
    const barNeeded = !!(x[2] || x[3]);
    trace.forEach(t => { t.penalty = penalty(t.to); });
    // now / after — z łokciem jak teraz (to zobaczysz na zdjęciu po zmianie); norm — wartości do decyzji przy łokciu w normie
    const mod = model(x), modN = model(x, true), now = {}, after = {}, nowN = {}, afterN = {};
    for (const t of terms) { now[t.id] = t.m.value; after[t.id] = valOf(t, mod); nowN[t.id] = valOf(t, baseN); afterN[t.id] = valOf(t, modN); }
    for (const id of ['shoulderWrist', 'shoulder', 'elbow']) if (!(id in now) && by[id] && mod[id] != null && base[id] != null) { now[id] = by[id].value; after[id] = by[id].value + (mod[id] - base[id]); }
    const ideal = {}; for (const t of terms) if (t.mid != null) ideal[t.id] = t.mid;
    // łokieć prawie prosty, a model go nie zmienia (ugięcie to wybór zawodnika): rada — ugnij łokcie albo kierownica 10 mm bliżej
    const elbowTip = !!(arm && after.elbow != null && after.elbow >= elbowFull(by.elbow && by.elbow.range) && x[2] > -5);
    const sw = terms.find(t => t.free && t.left(afterN[t.id]) > 0.15); // bark do nadgarstka zostaje pod normą, bo ręce są prawie proste — do wyjaśnienia
    return { elbowTip, armsLock: sw ? { value: afterN[sw.id], range: sw.m.range } : null, saddleFirst, barNeeded, move: { su: x[0], sb: x[1], bf: x[2], bu: x[3] }, now, after, ideal, penaltyNow: penalty(zero), penalty: penalty(x),
      norm: eNorm != null ? { elbow: eNorm, now: nowN, after: afterN } : null,
      foot: footFix && nowN.kneeBottom != null ? { value: ftM.value, to: ftM.value + footFix, now: nowN.kneeBottom, after: afterN.kneeBottom } : null, // kolano na dole przy typowym ułożeniu stopy
      better: hint.some(Boolean) ? (() => { const m = model(both(x, hint)), a = {}; for (const id of Object.keys(after)) if (m[id] != null && base[id] != null) a[id] = now[id] + (m[id] - base[id]);
        return { move: { su: hint[0], sb: hint[1], bf: hint[2], bu: hint[3] }, saddle: gains.saddle || null, bar: gains.bar || null, after: a }; })() : null, // nieobowiązkowa podpowiedź: ruch ponad werdykt, co przybliża do środka normy i kąty po niej
      out: terms.filter(t => t.left(afterN[t.id]) > 0.15).map(t => t.id), atLimit: x.map((v, j) => Math.abs(v) >= PLAN.lim[j]),
      locked: { height: lock[0], fore: lock[1], bar: lock[2] }, trace, legFrom: legM ? per.indexOf(legM) : null, armFrom: armM ? per.indexOf(armM) : null, model, cost };
  }

  // ── przykład: sylwetka na rowerze szosowym zbudowana z wymiarów (do pokazania strony bez zdjęcia i do testów) ──
  // o: { crankDeg, torso, saddleH, saddleX (przesunięcie siodła do tyłu względem kąta 73,5°), stem, spacers, facing, scale (px/mm) }
  function demo(o) {
    o = Object.assign({ crankDeg: 175, torso: 36, saddleH: 672, saddleX: 0, stem: 120, spacers: 10, facing: 1, scale: 0.5, crank: 172.5, thigh: 425, shank: 430, trunk: 505, arm: 300, forearm: 265 }, o);
    const R = 339, head = 73, B = {};
    B.bb = { x: 0, y: 0 }; B.rearAxle = { x: -404, y: 70 }; B.frontAxle = { x: 588, y: 70 };
    B.tire = add(B.frontAxle, mul(dir(35), R));
    const sad = add(mul(dir(180 - 73.5), o.saddleH), { x: -o.saddleX, y: 0 });
    B.saddleBack = add(sad, { x: -135, y: 0 }); B.saddleNose = add(sad, { x: 135, y: -4 });
    const us = { x: -Math.cos(head / DEG), y: Math.sin(head / DEG) };
    B.stemBase = add({ x: 392, y: 580 }, mul(us, o.spacers));
    B.bar = add(B.stemBase, mul(dir(90 - head - 6), o.stem));
    B.pedal = mul({ x: Math.sin(o.crankDeg / DEG), y: Math.cos(o.crankDeg / DEG) }, o.crank);
    // stopa: kostka za i nad osią pedału, palce lekko w dół
    const ft = footTilt(o.crankDeg) + (o.foot || 0); // foot: dodatkowe opuszczenie palców (stopnie)
    B.ankle = add(B.pedal, add(mul(dir(180 - ft), 95), mul(dir(90 - ft), 95)));
    B.heel = add(B.ankle, add(mul(dir(180 - ft), 55), mul(dir(-90 - ft), 62)));
    B.toe = add(B.pedal, add(mul(dir(-ft), 85), mul(dir(-90 - ft), 8)));
    B.hip = add(sad, { x: 5, y: 95 });
    B.knee = leg(B.hip, B.ankle, o.thigh, o.shank).knee;
    B.shoulder = add(B.hip, mul(dir(o.torso), o.trunk));
    B.wrist = add(B.bar, { x: 85, y: 40 }); // dłonie na klamkach
    const d = clamp(dist(B.shoulder, B.wrist), 1, o.arm + o.forearm - 1);
    const a = Math.acos(clamp((o.arm * o.arm + d * d - o.forearm * o.forearm) / (2 * o.arm * d), -1, 1)) * DEG;
    B.elbow = add(B.shoulder, mul(dir(ang(sub(B.wrist, B.shoulder)) - a), o.arm));
    const w = 1000, h = 880, ox = o.facing > 0 ? 420 : w - 420, oy = 715, pts = {};
    for (const k in B) pts[k] = { x: ox + o.facing * B[k].x * o.scale, y: oy - B[k].y * o.scale };
    return { w, h, pts, wheelPx: R * o.scale, headPx: 62 * o.scale };
  }

  const FIT = { rangesFor, armAt, elbowNorm, zoneOf, NORM_HIP, footTilt, DYNAMIC, EV, UNCERT, EST_MAX, ELBOW_FULL, elbowFull, WEIGHTS, DEADBAND, MM_PER_DEG, excess, pedalCircle, POSE_ANKLE, POSE_SOLE, sole, STYLES, GRIPS, WHEELS, DEFAULTS, SIDE_PTS, FRONT_PTS, PHASES, wheelRadius, fromPose, guessBike, pedalAt, WHEEL_PTS, sideMetrics, frontMetrics, analyze, cockpit, saddleShift, leg, demo, phaseOf, clock, angle, dist, N };
  if (typeof module !== 'undefined' && module.exports) module.exports = FIT; else root.FIT = FIT;
})(typeof self !== 'undefined' ? self : this);
