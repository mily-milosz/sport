// Ironroad · Bike fit — geometria: z punktów na zdjęciu (ciało + rower) liczy kąty i długości, porównuje je z zakresami
// dla stylu jazdy i mówi, czego pomiarowi brakuje. O ile przestawić siodło i kierownicę, decyduje plan.js. Czyste funkcje bez DOM: strona i Node.
//
// Układ roweru: początek w suporcie, x do przodu, y w górę — nie ma znaczenia, w którą stronę na zdjęciu jedzie rower. Poziom to krawędź
// zdjęcia (przechył aparatu wprost przekłamuje tułów), a skala — długość korby: suport i oś pedału.
(function (root) {
  'use strict';
  const FP = typeof module !== 'undefined' && module.exports ? require('./plan.js') : root.FITPLAN; // decyzja: ile przestawić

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
  const median = a => { const b = a.slice().sort((p, q) => p - q), k = b.length >> 1; return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2; }; // przy parzystej liczbie — średnia dwóch środkowych: zdjęcie i odbicie dają to samo
  // kąt przy wierzchołku b (0–180°)
  const angle = (a, b, c) => { const u = sub(a, b), v = sub(c, b), l = len(u) * len(v); return l ? Math.acos(clamp(dot(u, v) / l, -1, 1)) * DEG : 0; };

  // ── style jazdy: zakresy, do których porównuję pozycję ──
  // Co stoi za liczbami (EV niżej: 'b' = badania, 'm' = obliczenia: model ciała z prób wygody, ruchomości i oporu, 'p' = praktyka fitterów, bez potwierdzenia w badaniach):
  // knee     zgięcie kolana w dolnym położeniu, liczone od środka stawu biodrowego, zdjęcie w bezruchu. Badania mierzyły od krętarza (kość z boku biodra): 25–35° w bezruchu
  //          (Holmes, Pruitt, Whalen 1994; przegląd Bini, Hume, Croft 2011 zaleca 25–30°). W ruchu kolano jest zgięte średnio o 5–8° bardziej (u ludzi 3–13°), stąd 33–43° z jazdy:
  //          25–35° plus 8° (Millour i in. 2019). Strona i film liczą od środka stawu, a od niego ta sama noga jest prostsza, więc norma to 22–32° i 30–40° (niżej: TROCH).
  //          30–40° u Ferrer-Roki i in. 2012 to założenie dla najdalszego wyprostu, czyli to samo siodło. Ten sam na każdym rowerze (niżej).
  // elbow    kąt bark–łokieć–nadgarstek (180° = wyprost). U 50 wytrenowanych kolarzy w swobodnie wybranej pozycji zgięcie 19 ± 8°
  //          (Holliday, Swart 2021), czyli ok. 153–169°; zalecenie praktyków to 20–30° zgięcia na klamkach.
  // torso    tułów (biodro → bark) względem poziomu, ręce na klamkach. Zakresy właściciela z 24.12.2026, z badań wygody i z modelu ciała (niżej).
  // shoulder kąt biodro–bark–łokieć — w przeglądach nie ma ustalonego zalecenia; zakres umowny. Od 22.12 tylko do wglądu.
  // shoulderWrist kąt biodro–bark–nadgarstek (kąt pod pachą, do linii bark–dłoń) — praktyka fitterów (Motionysis, Retül).
  // hip      najmniejszy kąt bark–biodro–kolano w górnym położeniu korby = tułów + opadanie uda (szosa i MTB 18°, lemondka z siodłem z przodu 26°). Mówi, czy w biodrze jest miejsce, żeby pochylić
  //          miednicę zamiast zginać dół pleców. Progu nie podaje żadna otwarta praca; zakresy fitterów to 55–65° (szosa) i 66–76° (MTB).
  // kops     środek kolana względem osi pedału przy korbie poziomo, mm (+ = przed osią) — reguła bez podstaw biomechanicznych, tylko wskazówka.
  // kneeTop  zgięcie kolana w górnym położeniu korby; ankle — praca kostki w obrocie (tylko film). Bez nich: kolano u góry do 115°, kostka bez zakresu.
  // Normy ustala właściciel. 22.12.2026: zestawienie 22 źródeł (literatura, fitterzy, aplikacje, przeliczone na konwencje strony):
  // https://claude.ai/artifact/JfhkGXSQ4VQpy4fSuxt9fU. 23.12.2026: audyt, czy normy nie przeczą sobie nawzajem (model 8000 typowych sylwetek i korb
  // 167,5–175 mm oraz ten silnik na losowych ustawieniach) — właściciel zatwierdził jedne normy nogi i łokcia dla wszystkich rowerów:
  //   kolano na dole 33–43° w ruchu od krętarza (w STYLES od środka stawu i w bezruchu, czyli o TROCH i DYNAMIC mniej): Holmes, Ferrer-Roca, Swart i Holliday, Velogic, Motionysis, Physiosports.
  //     Było osobno tri 32–45°, MTB 30–40° i 32–42°, a wyścig 33–40°. W badaniu 36 kolarzy szosowych i 19 czasowych (Jongerius i in. 2022) kolano na dole
  //     i u góry nie różniło się istotnie. To czasowcy, nie triathloniści (ci w mniejszej próbie siedzieli nieco niżej, Bini i in. 2014), więc jedna norma dla tri to decyzja praktyczna; MTB: fitterzy trzymają kąt z szosy.
  //   kolano u góry do 115° (Motionysis). Było do 112°, a w MTB 107–113°: przy kolanie na dole 38° typowa osoba ma u góry 113–114°, więc
  //     obie normy naraz mogło spełnić ok. 60% sylwetek (przy 115° ok. 74%, a u osób 150–160 cm 42%: model na wymiarach 6026 osób, 24.12). Sama ta granica dawała „siodło 17 mm w górę” dla filmów 4 i 5.
  //   biodro u góry: do 24.12 sama dolna granica 45° (tri 35°), teraz zakres przy tułowiu (niżej). Powyżej niego nic się nie dzieje (UP): otwarte biodro nie szkodzi, a wysokości kierownicy pilnuje tułów.
  //     Gdyby ruszało kierownicą w obie strony, u osób z udem opadającym o ponad 20° (ok. jedna trzecia) zwężałoby normę tułowia. U 18 szosowców udo opada o 20 ± 3°, od 15 do 30° (Skovereng i in. 2020).
  //   łokieć 140–170° (tri 90–100°, PedPowerPerform Lab). Do 24.12 było do 160°: w widoku z boku 14 obcych kolarzy w jeździe miało 162 ± 6°, 11 z nich od 155°
  //     (nagrania ze zbioru Vella, Guillaumier 2026), a w bezruchu 50 kolarzy 161 ± 8° (Holliday, Swart 2021). To zakres tego, jak ludzie jeżdżą, nie „najlepszy kąt”. Wyścig miał 150–160° i przez przeliczanie tułowia przy łokciu w normie sam dawał „kierownica
  //     23 mm w dół”, choć łokieć ma nie wpływać na wynik.
  //   kolano nad osią pedału −40…0 mm (Velogic), tri bez normy; reguła umowna; od 24.12 tylko do wglądu, siodła nie rusza.
  //   praca kostki: tylko górna granica 30° (typowo 22 ± 7°, 230 osób), od 24.12 bez wagi.
  // Od stylu zależą tułów i biodro (24.12.2026; przedtem szosa 40–50° i 30–45°, MTB endurance 50–65° i wyścig 45–65°, biodro od 45°, tri od 35°):
  //   szosa endurance 45–55° i MTB endurance 50–60°: jedyna próba wygody (35, 45 i 55°) wygrana przez najbardziej wyprostowany tułów (Priego Quesada i in. 2017) i model 24 000 osób. Przy 50° 87% mężczyzn ma w biodrze miejsce, żeby dół
  //     pleców zgiąć najwyżej o 15° (przy 40° 58%), a kark zużywa połowę zakresu zamiast 71%. MTB o 5° wyżej: podjazd 12% zabiera miejsce w biodrze, a 5° tułowia to w wietrze ok. 1 W przy 18 km/h (szosa 30 km/h: 3–5 W).
  //   szosa wyścig 35–50° i MTB wyścig 45–55° (5° niżej niż MTB endurance; 45–65° sięgało wyżej niż ono): decyzje właściciela, biodro z tej samej zasady (+18°).
  //   tri 15–25°: z 25 na 20° ok. 70 s na 90 km, z 20 na 15° ok. 60 s, a kasuje to 17–20 minut dłuższego siedzenia prosto; przy 15° kark zużywa ok. 90% zakresu, przy 20° ok. 80%. Niżej wolno (DOWN): nic nie rusza, jest uwaga, żeby to
  //     sprawdzić. Biodro 41–51° pilnuje mocy (w sprincie 38° zamiast 54° zabrało 6–7%: Too 1991), dlatego przy siodle jak na szosie rachunek kończy ok. 25°, a przy wysuniętym do przodu ok. 20°.
  // Bark do łokcia tylko do wglądu: szosa 65–90°, tri 75–90°, MTB 60–90°.
  // Bark, biodro i łokieć to praktyka fitterów — przegląd Swart i Holliday 2019: te stawy prawie nie są zbadane.
  // Bark do nadgarstka (22.12): szosa 80–90° (Motionysis; ich zakres zakłada łokieć 135–150°). Z rąk tylko on decyduje o kierownicy
  // (zasięg); bark do łokcia to w praktyce bark do nadgarstka minus połowa ugięcia łokcia, (180 − łokieć) / 2 — tylko do wglądu.
  // Tułów, biodro i bark do nadgarstka do decyzji liczę przy łokciu w normie (armAt): ugięcie rąk to wybór zawodnika, nie rower.
  // drop     siodło wyżej niż kierownica o tyle mm (− = niżej), tylko do wglądu; na szosie i w MTB wynika z tułowia: typowa osoba, bark do nadgarstka 85°, łokieć 155° (model, 24.12.2026) · tilt pochylenie siodła (− = nos w dół)
  // hands    rozstaw nadgarstków / rozstaw barków na zdjęciu z przodu — umowny
  // TROCH — o tyle stopni kolano na dole wychodzi prostsze od środka stawu biodrowego niż od krętarza. Sam punkt biodra, reszta nogi ta sama: strona kontra biodro zaznaczone ręcznie
  // u 13 nagranych kolarzy 2,6 ± 2,2°, w laboratorium u 31 osób 4–7° (Galindo-Martínez i in. 2024). Decyzja właściciela z 24.12.2026: norma od stawu, bo między osiami uda i podudzia
  // zgina się kolano, a krętarz leży u każdego trochę inaczej. Pozostałych kątów to nie dotyczy: tułów, biodro i bark mają w literaturze definicję od środka stawu (Holliday, Swart 2021),
  // a u góry obrotu wybór punktu nic nie zmienia (te same osoby: 0,7 ± 2,4°)
  const TROCH = 3, LEG = { knee: [25 - TROCH, 35 - TROCH], kneeTop: [null, 115] }; // jedne normy nogi dla każdego roweru
  // Trzeci element zakresu: strona, po której kąt nie rusza roweru. UP — powyżej górnej granicy jest dobrze (biodro), DOWN — poniżej dolnej jest „na granicy”, do sprawdzenia próbą (tułów w tri).
  const UP = 1, DOWN = -1;
  const BASE = Object.assign({ elbow: [140, 170], kops: [-40, 0], tilt: [-3, 0.5] }, LEG), ROAD = Object.assign({}, BASE, { shoulder: [65, 90], shoulderWrist: [80, 90], ankle: [null, 30], hands: [0.9, 1.3], bar: true }), MTB = Object.assign({}, BASE, { shoulder: [60, 90], hands: [1.6, 2.3] });
  const STYLES = {
    race: Object.assign({}, ROAD, { name: 'Szosa — wyścigowa', short: 'szosy wyścigowej', torso: [35, 50], hip: [53, 68, UP], ev: { torso: 'p', hipTop: 'p' }, drop: [-20, 160] }),
    endurance: Object.assign({}, ROAD, { name: 'Szosa — endurance', short: 'szosy endurance', torso: [45, 55], hip: [63, 73, UP], drop: [-80, 40] }),
    tt: Object.assign({}, LEG, { name: 'Czasówka / triathlon', short: 'czasówki', torso: [15, 25, DOWN], hip: [41, 51, UP], w: { torso: 1.5, hipTop: 1.5 }, shoulder: [75, 90], elbow: [90, 100], kops: null, drop: [70, 160], tilt: [-9, 0], hands: null, aero: true }),
    xc: Object.assign({}, MTB, { name: 'MTB XC / maraton', short: 'MTB XC', torso: [45, 55], hip: [63, 73, UP], ev: { torso: 'p', hipTop: 'p' }, drop: [-30, 80] }),
    mtb: Object.assign({}, MTB, { name: 'MTB — endurance', short: 'MTB endurance', torso: [50, 60], hip: [68, 78, UP], drop: [-80, 30] }),
  };
  // Chwyt na zdjęciu (tylko kierownica szosowa). Zakresy tułowia, barku i łokcia w STYLES opisują jazdę na klamkomanetkach;
  // z dłońmi na górze kierownicy siedzi się o kilka stopni wyżej; w dolnym chwycie tułów schodzi o ok. 9°, a w pozycji aero na klamkach (przedramiona poziomo) łokieć jest zgięty prawie jak na lemondce.
  // W dolnym chwycie niski tułów bierze się z ugiętych łokci (ramię stoi wtedy bardziej pionowo, więc kąt w barku maleje) — ugięty łokieć
  // nie jest tam błędem ustawienia kierownicy, tylko sposobem jazdy; kierownicę ustawia się pod klamki.
  // Górny i dolny chwyt od 24.12.2026 z pomiarów: względem klamek +4,3 ± 1,5° i −8,9 ± 2,3° tułowia (było +6 i −12). Aero na klamkach z dwóch filmów właściciela (5 i 8): tułów −21 i −23°, biodro −20 i −21°. Do 24.12 było umowne −8°
  // i przy wyższej normie tułowia sam ten rzadki chwyt żądał kierownicy 80 mm w górę, choć klamki, góra i dół były w normie.
  const GRIPS = {
    hoods: { name: 'Klamkomanetki' },
    tops: { name: 'Górny chwyt (na kierownicy)', short: 'górny chwyt', torso: 4, hip: 4, shoulder: [65, 88] },
    drops: { name: 'Dolny chwyt', short: 'dolny chwyt', torso: -9, hip: -8, elbow: [110, 168], shoulder: [55, 92] },
    aero: { name: 'Aero na klamkach', short: 'aero na klamkach', torso: -22, hip: -21, elbow: [90, 125], shoulder: [60, 85] }
  };
  const legMm = cfg => cfg.inseam ? cfg.inseam * 10 + 10 : 850; // udo + podudzie: z przekroku albo typowe (mm)
  const POSE_ANKLE = 0.045; // przesunięcie kostki z modelu pozy w dół goleni (ułamek długości kolano–kostka)
  // Pięta i palce z modelu pozy nie leżą na podeszwie: „pięta” jest na zapiętku (6,5% długości buta przed jego tyłem i 11,5% nad
  // podeszwą), „palce” w ok. 80% długości buta, a linia między nimi jest o ok. 12° bardziej stroma niż podeszwa. Bez poprawki stopa
  // przy pedale na dole wychodziła 28° (palce w dół) zamiast 3–6°. Oś pedału: 69,5% długości buta od pięty, 13% pod podeszwą. Miary
  // z 72 klatek filmu 7 i ze zdjęć z 21 i 22.12.2026 (but z sylwetki); rozrzut ±5% długości buta i ±7° — jedna osoba, jedne buty.
  // Długość buta: 33,5% długości nogi (biodro–kolano–kostka; na zdjęciach i filmie 33–34%), pewniej niż z odległości pięta–palce (±13%).
  const POSE_SOLE = { turn: 12, len: 0.75, leg: 0.335, x: 0.065, y: 0.115, ax: 0.695, ay: 0.13 };
  // Łokieć „prawie prosty”: 5° przed górną granicą zakresu łokcia dla roweru (szosa i MTB 165°, do 24.12.2026 155°) — dalsza kierownica wyprostowałaby ręce.
  // ELBOW_FULL to wartość dla zakresu bez górnej granicy. armReserve — ile mm (w tej samej skali co a, b, d) zostało ręce do tego kąta: ramię a, przedramię b,
  // bark–nadgarstek d; od 155° to ok. 9 mm.
  const ELBOW_FULL = 165, elbowFull = r => (r && r[1] != null ? r[1] - 5 : ELBOW_FULL), armReserve = (a, b, d, r) => Math.max(0, Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(elbowFull(r) / DEG)) - d);
  // Typowy błąd jednej liczby ze zdjęcia przy punktach postawionych z dokładnością ok. 1 cm (symulacja na silniku); z filmu zastępuje go rozrzut z obrotów.
  const UNCERT = { kneeBottom: 3, kneeTop: 3, hipTop: 2, torso: 2, shoulder: 3, shoulderWrist: 3, elbow: 5, kops: 12 };
  // Jak daleko (w stopniach obrotu korby) wolno szacować z innego położenia: kolano na dole i u góry do 60° (błąd modelu do ok. 4°),
  // kolano nad osią pedału do 45° (dalej błąd suportu przenosi się na wynik 1:1).
  const EST_MAX = { knee: 60, kops: 45 }, CONV_MIN = 2.5, CONV_FULL = 7.5; // od ilu stopni obok położenia przeliczam odczyt na 6:00 / 3:00 / 12:00 — płynnie, od CONV_FULL w całości
  const FOOT = [-2, 28]; // pochylenie stopy (pięta → palce) przy pedale na dole, + = palce niżej; widełki umowne
  const DYNAMIC = 8; // o tyle stopni kolano jest bardziej zgięte w ruchu niż w bezruchu (dolne położenie korby)
  // Wagi kątów (21.12.2026, ręce 22.12): jak mocne są dowody i co grozi, gdy kąt jest zły. Kolano na dole — jedyny kąt z badań (wysokość
  // siodła). Z rąk liczy się tylko bark do nadgarstka (zasięg; wytyczna fitterów). Łokieć i bark do łokcia
  // mają wagę 0: ugięcie łokcia to sposób trzymania rąk, a nie ustawienie roweru (zostaje wskazówka i blokada „kierownica dalej” od
  // 5° przed górną granicą łokcia), a bark do łokcia to bark do nadgarstka minus połowa ugięcia łokcia — liczony osobno dodawałby
  // łokieć drugi raz (stąd była rada „kierownica 90 mm do przodu”). Kolano u góry od 24.12 też 0: granicy 115° nie potwierdza żadne badanie, 10 mm siodła zmienia je o 1,5°, a
  // u osób 150–160 cm na zwykłej korbie wychodzi ponad nią zwykle, a u 160–170 cm mniej więcej co drugiej — z wagą 1,5 ruszało im siodło, choć kolano na dole było w normie. Odchylenie w martwej strefie (próg decyzji) liczy się jako zero.
  // Wagi porządkują decyzje (symulator siodła i kierownicy, kolejność priorytetów), nie zmieniają zakresów.
  // Kolano nad pedałem od 24.12 też 0: zakresu −40…0 mm nie uzasadnia żadne badanie, a przesuwanie siodła przód–tył prawie nie zmienia docisku rzepki
  // (Bini i in. 2013, Ménard i in. 2020, Gatti i in. 2021), więc nie „chroni kolana”. Siodła przód–tył narzędzie samo nie rusza.
  // Praca kostki od 24.12 też 0: 30° to opis typowych kolarzy (22 ± 7°, 230 osób; ok. 1 na 7 zdrowych ma ponad 30°), a nie próg; celowe opuszczanie pięty pogarsza sprawność.
  // Tułów 2 i biodro 1 (24.12.2026; było 1,5 i 2). To ta sama kierownica widziana z dwóch stron, więc razem ważą tyle co kolano: tułów więcej, bo od niego zależą kark, dłonie i wiatr, a jego wygodę ktoś zmierzył,
  // biodro mniej, bo mówi tylko, czy miednica ma się gdzie pochylić. W tri po 1,5 (STYLES.tt.w): 5° za wysoko kosztuje ok. 70 s na 90 km, biodro ciaśniejsze o 5° ok. 75 s.
  const WEIGHTS = { kneeBottom: 3, hipTop: 1, kneeTop: 0, torso: 2, shoulderWrist: 1, kops: 0, ankleRange: 0, elbow: 0, shoulder: 0 }, weightOf = (id, st) => st && st.w && st.w[id] != null ? st.w[id] : WEIGHTS[id];
  // Biodro u góry do decyzji też przy łokciu w normie (od 24.12.2026): prostsze ręce podnoszą tułów i otwierają biodro o tyle samo, a oba kąty mają teraz jedną normę. Liczone inaczej przeczyłyby sobie przy mocno ugiętych łokciach
  // (tułów w normie, biodro „za ciasne”). Film liczył tak już wcześniej.
  // frame: noga na pojedynczych klatkach z jazdy — jeden obrót i model pozy na jednej klatce: te same klatki filmu 7 dają kolano na dole
  // o 4° ±1,5 niżej niż cały film (15 obrotów), więc zmiana siodła dopiero ponad 3° poza zakresem (film: 2°).
  const LEG_ANG = ['kneeBottom', 'kneeTop', 'hipTop'];
  // mm: kolano nad pedałem — pomiar różni się między nagraniami o 2–3 cm, a reguła jest umowna, więc na czerwono dopiero ponad 20 mm poza normą (siodła nie rusza).
  // still: kolano na dole ze zdjęcia w bezruchu — sam typowy błąd to 4,2° (w jeździe 1,7°), a różnica do jazdy u jednych wynosi 3°, u innych 13° (Bini i Hume 2016), więc siodło rusza
  // dopiero kąt wyraźnie poza normą; ride: to samo zdjęcie przeliczone na stopę z filmu (błąd ok. ±3°).
  // photo: tułów, biodro i bark do nadgarstka na zdjęciach (decyzja właściciela z 24.12.2026). Próg 2° dawał mu na tych samych zdjęciach „zostaw” przy tułowiu 52° i od razu „31 mm w dół” przy 53°, a w jeździe
  // na filmie miał 49,6°. Kąt 2–4° poza normą to granica: kierownica stoi, a strona prosi o film (estimate: near). Na filmie próg zostaje 2°, a przy 2–4° skill prosi o drugi film (simulate.js).
  const DEADBAND = { deg: 2, mm: 20, frame: 3, still: 5, ride: 3, photo: 4 }, BAR_ANG = ['hipTop', 'torso', 'shoulderWrist'];
  const CAM = { lo: 0.9, hi: 1.1, rms: 0.1 }; // tor stopy na filmie: dobry kształt okręgu (szerokość / wysokość) i rozrzut punktów — dalej kamera stoi skośnie albo but jest rozmyty
  // O ile więcej niż zwykle może się mylić kąt, gdy tor stopy jest spłaszczony (kamera skośnie, za wysoko albo za nisko): model kamery 3,5 m od roweru, 26 ustawień, trzy sylwetki.
  // Przy 0,96 (skos ok. 15°) kolano na dole i tułów mylą się do 4,5°, przy 0,90 (25°) do 7° — sama granica „dobre 0,90–1,10” przepuszczała to jako pomiar pewny.
  // c: { ratio — szerokość do wysokości toru, axes — krótsza oś elipsy do dłuższej: skos 20° razem z pochyleniem 14° zostawia szerokość równą wysokości (0,98), a osie pokazują ok. 0,9 }.
  // camSlack — dodatek do martwej strefy w stopniach; do 0,98 zero, bo tyle ma samo śledzenie buta. camYaw — skos w stopniach.
  const camFlat = c => c && c.ratio > 0 ? Math.min(1, c.ratio, 1 / c.ratio, c.axes || 1) : 1, camSlack = c => Math.max(0, 52 * (1 - camFlat(c)) - 1), camYaw = c => Math.acos(camFlat(c)) * DEG;
  const MM_PER_DEG = 5; // przy sumowaniu kar milimetry przeliczam na stopnie: 5 mm = 1°
  const EV_SAY = { b: ['badania', 'Zakres przeliczony z zalecenia klinicznego; środek zgodny z próbami, granic nikt nie sprawdził'], m: ['obliczenia', 'Policzone na modelu ciała z prób wygody, zakresu ruchu i oporu powietrza; granic nikt nie sprawdził na ludziach'], p: ['praktyka', 'Umowne widełki fitterów — bez potwierdzenia w badaniach'] };
  const EV = { kneeBottom: 'b', elbow: 'p', kneeTop: 'p', hipTop: 'm', kops: 'p', foot: 'p', torso: 'm', shoulder: 'p', shoulderWrist: 'p', tilt: 'p', drop: 'p', lKnee: 'p', rKnee: 'p', pelvis: 'p', shoulders: 'p', hands: 'p' };
  const DEFAULTS = { style: 'endurance', crank: 172.5, inseam: null, dynamic: null, footRide: null, grip: 'hoods' }; // footRide — stopa na dole w jeździe (°, palce w dół na plus), z filmu
  // Nazwy pomiarów — te same na kafelkach, liście, w zaleceniach, przy sprawdzeniu w lustrze i w GIF-ie z filmu; HOW — co dokładnie jest mierzone
  const NAME = { kneeBottom: 'Kolano na dole', kneeTop: 'Kolano u góry', hipTop: 'Biodro u góry', torso: 'Tułów', shoulderWrist: 'Bark do nadgarstka', shoulder: 'Bark do łokcia', elbow: 'Łokieć', kops: 'Kolano nad pedałem',
    foot: 'Stopa na dole', footTop: 'Stopa u góry', kneeBack: 'Kolano z tyłu', ankleRange: 'Praca kostki', axle: 'Oś pedału od pięty', saddleH: 'Wysokość siodła', setback: 'Nos za suportem', tilt: 'Pochylenie siodła', drop: 'Siodło nad kierownicą', cockpit: 'Nos → kierownica', stem: 'Mostek',
    lKnee: 'Kolano lewe', rKnee: 'Kolano prawe', pelvis: 'Przechył miednicy', shoulders: 'Przechył barków', hands: 'Rozstaw rąk do barków' };
  const HOW = { kneeBottom: 'zgięcie kolana przy korbie pionowo w dół (6:00), od środka stawu biodrowego; od krętarza jest ok. 3° więcej', kneeTop: 'zgięcie kolana przy pedale u góry', hipTop: 'kąt bark–biodro–kolano przy pedale u góry', torso: 'linia biodro–bark względem poziomu', shoulderWrist: 'kąt biodro–bark–nadgarstek', shoulder: 'kąt biodro–bark–łokieć', elbow: 'kąt bark–łokieć–nadgarstek',
    kops: 'środek kolana względem osi pedału przy korbie poziomo z przodu (3:00); plus — przed osią', foot: 'linia pięta–palce względem poziomu, pedał na dole; plus — palce niżej', footTop: 'linia pięta–palce względem poziomu, pedał u góry; plus — palce niżej', kneeBack: 'zgięcie kolana przy pedale z tyłu', ankleRange: 'o ile stopni kostka rusza się w obrocie', axle: 'w % długości buta',
    saddleH: 'suport → środek siodła', setback: 'o ile nos siodła jest za suportem', tilt: 'minus — nos w dół', cockpit: 'nos siodła → środek kierownicy', lKnee: 'odchylenie od linii biodro–stopa', rKnee: 'odchylenie od linii biodro–stopa', hands: 'odległość nadgarstków do odległości barków' };
  const low = id => { const n = NAME[id] || id; return n[0].toLowerCase() + n.slice(1); };

  // ── punkty ──
  const SIDE_PTS = [
    { id: 'shoulder', g: 'body', name: 'Bark', hint: 'środek stawu barkowego' },
    { id: 'elbow', g: 'body', name: 'Łokieć', hint: 'oś zgięcia łokcia' },
    { id: 'wrist', g: 'body', name: 'Nadgarstek', hint: 'środek nadgarstka' },
    { id: 'hip', g: 'body', name: 'Biodro', hint: 'środek stawu biodrowego — ok. 1–2 cm przed krętarzem (twardą kością z boku biodra), w stronę kierownicy' },
    { id: 'knee', g: 'body', name: 'Kolano', hint: 'oś stawu, z boku kolana' },
    { id: 'ankle', g: 'body', name: 'Kostka', hint: 'kostka boczna' },
    { id: 'heel', g: 'body', name: 'Pięta', hint: 'tył buta przy podeszwie' },
    { id: 'toe', g: 'body', name: 'Palce', hint: 'czubek buta' },
    { id: 'bb', g: 'bike', name: 'Suport', hint: 'środek dużej zębatki z przodu, wokół którego kręcą się korby' },
    { id: 'pedal', g: 'bike', name: 'Oś pedału', hint: 'tam, gdzie pedał jest wkręcony w korbę: koniec ramienia korby, pod przodem buta (noga bliżej aparatu)' },
    { id: 'saddleBack', g: 'bike', name: 'Tył siodła', hint: 'tylna krawędź siodła, na górze' },
    { id: 'saddleNose', g: 'bike', name: 'Nos siodła', hint: 'czubek siodła, na górze' },
    { id: 'stemBase', g: 'bike', name: 'Mostek przy sterach', hint: 'tylny koniec mostka: oś rury sterowej (pod kapslem ze śrubą), w połowie wysokości mostka' },
    { id: 'bar', g: 'bike', name: 'Mostek przy kierownicy', hint: 'przedni koniec mostka: środek rury kierownicy w obejmie' }
  ];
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

  // typowe pochylenie stopy (palce w dół) w obrocie korby: najbardziej płasko tuż za poziomem z przodu, najmocniej przy podciąganiu. W jeździe stopa obraca
  // się o ok. ±20° (trzy pomiary: 37–44° pełnego obrotu — Park, Caldwell 2021; Plaza-Bravo i in. 2022; Carpes i in. 2009 — zgodne z przeliczeniem z Barratt i in. 2016; 20 publicznych filmów: 41 ± 8°), a przy 6:00 stoi ok. +12°
  // (w największym wyproście +7°). Do 24.12.2026 było ±9°: na tych filmach typowy błąd kolana szacowanego z innego położenia korby spada z 3,3 do 2,2°. W bezruchu
  // nikt tego nie zmierzył, więc tam zostaje ±9°. Pierwsza liczba ustawia tylko sylwetkę przykładową (demo): linia pięta–palce wychodzi w niej o 10° bardziej w dół.
  const footTilt = (deg, ride) => (ride ? 6 : 17) - (ride ? 22 : 9) * Math.cos((deg - 100) / DEG);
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
    // kierunek jazdy z ułożenia ciała, poziom — krawędź zdjęcia
    let s = 1; for (const [a, b] of [['hip', 'wrist'], ['hip', 'shoulder'], ['saddleBack', 'saddleNose'], ['stemBase', 'bar'], ['bb', 'bar']]) if (has(a, b) && Math.abs(P[b].x - P[a].x) > 1) { s = Math.sign(P[b].x - P[a].x); break; }
    const f = { x: s, y: 0 }, up = { x: 0, y: -1 };
    const o = P.bb || P.hip || { x: 0, y: 0 };
    const Q = {}; for (const k in P) if (P[k]) { const d = sub(P[k], o); Q[k] = { x: dot(d, f), y: dot(d, up) }; }
    const back = q => add(o, add(mul(f, q.x), mul(up, q.y))); // układ roweru → piksele zdjęcia

    // skala z długości korby; cr — wspólny promień korby z kilku zdjęć (dopasowanie buta, okrąg toru stopy na filmie): ta sama skala na każdym
    const crankPx = has('bb', 'pedal') ? P.bb.cr > 5 ? P.bb.cr : dist(P.bb, P.pedal) : null, mm = crankPx && cfg.crank ? cfg.crank / crankPx : null, v = {}, est = {};
    const M = { f, up, o, Q, back, mm, crankPx, fitCrank: !!(mm && P.bb.fit && !P.bb.guess && !P.pedal.guess), v, est, facing: s }; // fitCrank — suport i okrąg korby z buta albo z toru stopy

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
    // O ile zmieniłoby się zgięcie kolana, gdyby stopa obróciła się wokół osi pedału o d stopni (+ = palce bardziej w dół); bez osi pedału — wokół przodu podeszwy:
    // uniesiona pięta przybliża kostkę do biodra i zgina kolano, opuszczona — prostuje. Kąt kolana czytam więc razem ze stopą
    // (Millour i in. 2020: u zawodowców kąt kolana przy wybranej wysokości siodła zależy od ułożenia stopy).
    if (has('hip', 'knee', 'ankle', 'heel', 'toe')) {
      const ball = Q.pedal && !P.pedal.guess && !P.pedal.typ ? Q.pedal : add(Q.heel, mul(sub(Q.toe, Q.heel), 0.7)), k0 = v.kneeFlex; // ta sama oś co w legAt, więc pytanie o tryb i werdykt mają jedno kolano
      // Noga, która nie sięga pedału, jest prosta (0°), a nie „nie wiadomo”: do 24.12 przy siodle o 4 mm wyższym wpisana stopa przestawała się liczyć i zamiast „40 mm w dół” wychodziło „zostaw”.
      M.kneeIfFoot = d => { const r = leg(Q.hip, add(ball, rot(sub(Q.ankle, ball), -d)), M.L1, M.L2); return (r.over ? 0 : r.flex) - k0; };
    }

    if (has('bb', 'pedal')) v.crankDeg = wrap(Math.atan2(Q.pedal.x, Q.pedal.y) * DEG);
    M.phaseAuto = v.crankDeg != null ? phaseOf(v.crankDeg) : 'other'; // bez suportu i osi pedału nie zgaduję, gdzie jest korba
    M.phaseSure = v.crankDeg != null;
    M.phase = phaseSet && phaseSet !== 'auto' ? phaseSet : M.phaseAuto;

    if (has('knee', 'pedal') && mm) v.kops = (Q.knee.x - Q.pedal.x) * mm;
    // gdzie pod stopą jest oś pedału: % długości buta od pięty — tylko z pedału wskazanego na zdjęciu, nie z propozycji
    if (has('heel', 'toe', 'pedal') && !P.pedal.guess && !P.pedal.typ && !P.pedal.der) { const ft = sub(Q.toe, Q.heel), l2 = dot(ft, ft); if (l2 > 1) v.axle = 100 * dot(sub(Q.pedal, Q.heel), ft) / l2; }
    if (has('saddleBack', 'saddleNose')) {
      M.saddle = mid(Q.saddleBack, Q.saddleNose);
      v.tilt = ang(sub(Q.saddleNose, Q.saddleBack));
      if (P.bb && mm) { v.saddleH = len(M.saddle) * mm; v.setback = -Q.saddleNose.x * mm; }
      if (P.bar && mm) { v.drop = (M.saddle.y - Q.bar.y) * mm; v.cockpit = dist(Q.saddleNose, Q.bar) * mm; }
    }
    if (has('stemBase', 'bar')) { if (mm) v.stemLen = dist(Q.stemBase, Q.bar) * mm; v.stemAngle = ang(sub(Q.bar, Q.stemBase)); }

    // punkty ustawione automatycznie z typowej geometrii roweru (a nie znalezione na zdjęciu) — dopóki ich nie sprawdzisz, wymiary są przybliżone.
    // guess — jeszcze do ponownego zgadywania, typ — ta sama typowa geometria, tylko już wspólna dla zdjęć z jednego miejsca
    const guess = (...ids) => ids.some(i => P[i] && (P[i].guess || P[i].typ));
    M.rough = { saddle: guess('saddleBack', 'saddleNose', 'bb'), bar: guess('bar'), stem: guess('stemBase', 'bar'), crank: guess('bb', 'pedal') };

    // z jednego zdjęcia: jak wyglądałaby noga w innym położeniu korby (stopa obraca się wokół osi pedału tak, jak u typowego kolarza).
    // Przeliczam najwyżej o EST_MAX obrotu korby: dalej (np. z góry na dół) błąd punktów rośnie do kilkunastu stopni.
    // Z suportu albo pedału ustawionego automatycznie nie szacuję wcale — to byłoby zgadywanie na zgadywaniu.
    if (has('hip', 'knee', 'ankle', 'bb', 'pedal') && !M.rough.crank) {
      const c = crankPx, ped = mul(unit(Q.pedal), c);
      const off = sub(Q.ankle, ped), tilt = deg => footTilt(deg, cfg.dynamic === true), t0 = tilt(v.crankDeg), f0 = footRot ? footRot(v.crankDeg) : 0;
      const turn = deg => footRot ? footRot(deg) - f0 : t0 - tilt(deg); // obrót stopy względem tego zdjęcia: zmierzony z buta albo typowy
      const at = (deg, H, foot) => { const p = mul({ x: Math.sin(deg / DEG), y: Math.cos(deg / DEG) }, c); return Object.assign(leg(H || Q.hip, add(p, rot(off, turn(deg) - (foot || 0))), M.L1, M.L2), { pedal: p }); }; // H: biodro przesunięte (symulacja siodła), foot: o ile palce bardziej w dół
      const away = deg => { const d = Math.abs(wrap(v.crankDeg - deg)); return Math.min(d, 360 - d); };
      M.legAt = at; // do sprawdzenia, czy zdjęcia w różnych położeniach korby pasują do siebie
      // dół to godzina 6: korba pionowo w dół (180°), a nie miejsce największego wyprostu — tam mierzy się kolano przy fittingu
      // i tam rysuję nogę; w jeździe najdalszy wyprost jest o ok. 3° prostszy niż kolano przy 6:00 (Millour i in. 2019: 3°, model nogi: 2–5,6°)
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
  // Typowa geometria roweru danego stylu i sylwetka: poziom to krawędź zdjęcia, wielkość biorę z długości nogi, suport stawiam pod stopą według
  // położenia korby, oś pedału pod przodem stopy, siodło na linii rury podsiodłowej pod biodrem, kierownicę pod dłońmi. To punkt wyjścia do
  // poprawienia (guess: true), nie pomiar. seat — kąt rury podsiodłowej, stem — długość mostka, sad — długość siodła.
  const GEO = {
    race: { seat: 73.5, stem: 110 }, endurance: { seat: 73.5, stem: 100 }, tt: { seat: 77, stem: 80, sad: 245 }, xc: { seat: 74.5, stem: 70 }, mtb: { seat: 74.5, stem: 70 }
  };
  const HANDS = { hoods: [-80, -40], tops: [35, -35], drops: [-50, 100], aero: [-110, -50], flat: [15, -35] }; // środek kierownicy względem nadgarstka: do przodu, w górę (mm)
  // Siodło z typowej geometrii: jego środek na rurze podsiodłowej, 75 mm pod stawem biodrowym: z tomografii
  // wychodzi 77 ± 11 mm u mężczyzn (17 osób) i 68 ± 10 mm u kobiet (12), a na 19 filmach 81 ± 14 mm (siodło wskazane na oko). bb, hip — piksele, facing: 1 — jedzie w prawo, px — mm → piksele. Null, gdy biodro jest nieprawdopodobnie nisko.
  function saddleAt(bb, hip, facing, px, style) {
    const g = GEO[style] || GEO.endurance, h = bb.y - hip.y - px(75); if (!(h > px(380))) return null;
    const m = { x: bb.x - facing * h / Math.tan(g.seat / DEG), y: bb.y - h }, half = facing * px((g.sad || 265) / 2);
    return { saddleBack: { x: m.x - half, y: m.y }, saddleNose: { x: m.x + half, y: m.y } };
  }
  // phase: 'bottom' | 'front' | 'top' | 'back' — położenie korby; bez niego — po zgięciu kolana. K: punkty roweru już sprawdzone przez człowieka
  // (suport, oś pedału) — reszta propozycji opiera się na nich.
  function guessBike(P, cfg, phase, K) {
    cfg = Object.assign({}, DEFAULTS, cfg); K = K || {};
    const st = STYLES[cfg.style] || STYLES.endurance, g = GEO[cfg.style] || GEO.endurance, out = {};
    let s = 1;
    for (const [a, b] of [['hip', 'wrist'], ['hip', 'shoulder'], ['heel', 'toe']]) if (P[a] && P[b] && Math.abs(P[b].x - P[a].x) > 1) { s = Math.sign(P[b].x - P[a].x); break; }
    const put = (id, p, guess) => { out[id] = Object.assign({ x: p.x, y: p.y, auto: true }, guess ? { guess: true } : {}); };
    // przód stopy: pod nim leży oś pedału
    const sole = (up, px) => {
      const ft = sub(P.toe, P.heel); let n = unit({ x: -ft.y, y: ft.x });
      if (P.ankle ? dot(sub(P.ankle, P.heel), n) > 0 : dot(n, up) > 0) n = mul(n, -1); // w stronę podeszwy
      return add(add(P.heel, mul(ft, 0.7)), mul(n, px(28)));
    };
    if (!(P.hip && P.knee && P.ankle && P.heel && P.toe && cfg.crank)) return out;
    // tylko gdy sylwetka wygląda na kolarza z boku: tułów pochylony do przodu, biodro nad kolanem i stopą
    if (P.shoulder) { const t = Math.atan2(P.hip.y - P.shoulder.y, (P.shoulder.x - P.hip.x) * s) * DEG; if (t < -5 || t > 70) return out; }
    if (P.hip.y > P.ankle.y - 0.5 * dist(P.knee, P.ankle) || P.hip.y > P.knee.y + 0.3 * dist(P.hip, P.knee)) return out;
    const f = { x: s, y: 0 }, up = { x: 0, y: -1 }, legPx = dist(P.hip, P.knee) + dist(P.knee, P.ankle);
    const px = K.bb && K.pedal && dist(K.bb, K.pedal) > 5 ? v => v * dist(K.bb, K.pedal) / cfg.crank : v => v * legPx / legMm(cfg); // sprawdzona korba to lepsza miara niż typowa noga
    const flex = 180 - angle(P.hip, P.knee, P.ankle), mid = ((P.heel.x + P.toe.x) / 2 - P.hip.x) * s; // stopa przed biodrem: daleko — pedał z przodu, prawie pod nim — z tyłu
    // próg w połowie między oboma położeniami: na filmach z jazdy stopa jest przy pedale z przodu 240–360 mm przed biodrem, a przy pedale z tyłu od −140 do 60 mm
    const ph = phase && phase !== 'auto' && phase !== 'other' ? phase : flex < 55 ? 'bottom' : flex > 100 ? 'top' : mid < px(130) ? 'back' : 'front';
    const t = { bottom: 175, top: 5, front: 90, back: 270 }[ph] / DEG, c = px(cfg.crank), ball = K.pedal || sole(up, px); put('pedal', ball, true);
    const bb = K.bb || sub(ball, add(mul(f, Math.sin(t) * c), mul(up, Math.cos(t) * c)));
    put('bb', bb, true);
    const sad = saddleAt(bb, P.hip, s, px, cfg.style); if (sad) for (const id in sad) put(id, sad[id], true);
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

  // oś pedału pod przodem stopy, na okręgu korby o promieniu c (px) wokół suportu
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
    const lo = r[0] == null ? -Infinity : r[0], hi = r[1] == null || r[2] === UP ? Infinity : r[1];
    return val >= lo && val <= hi ? 'ok' : (val >= lo - tol || r[2] === DOWN) && val <= hi + tol ? 'warn' : 'bad';
  };
  // Przekroczenie zakresu po odjęciu martwej strefy (0 = w zakresie albo w martwej strefie). Liczone z tej liczby, którą widać
  // (całe stopnie i milimetry), żeby kolor, tekst obok, decyzja i GIF z filmu zmieniały się w tym samym miejscu.
  const excess = (val, r, unit, tol) => {
    if (val == null || !r) return 0; val = Math.round(val);
    const lo = r[0] == null || r[2] === DOWN ? -Infinity : r[0], hi = r[1] == null || r[2] === UP ? Infinity : r[1], db = tol != null ? tol : unit === 'mm' ? DEADBAND.mm : DEADBAND.deg;
    return Math.max(0, lo - val - db, val - hi - db);
  };
  // strefa z martwą strefą: ok — w zakresie, edge — za granicą, ale w martwej strefie, out — dalej
  const zoneOf = (val, r, unit, tol) => { val = Math.round(val); const lo = r[0] == null ? -Infinity : r[0], hi = r[1] == null || r[2] === UP ? Infinity : r[1]; return val >= lo && val <= hi ? 'ok' : excess(val, r, unit, tol) > 0 ? 'out' : 'edge'; };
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
    return { x: median(cs.map(c => c.x)), y: median(cs.map(c => c.y)), r: median(cs.map(c => c.r)), n: P.length };
  }
  // cel po poprawce: najbliższy brzeg zakresu i jeszcze kawałek (domyślnie 30% szerokości) do środka
  const NF = []; // gotowe formatery liczb: toLocaleString tworzy nowy przy każdym wywołaniu (na stronie setki razy na jedno przeliczenie)
  const N = (x, d) => { d = d || 0; const f = NF[d] || (NF[d] = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d })); return f.format(Math.abs(x) < 0.5 * Math.pow(10, -d) ? 0 : x).replace('-', '−'); };
  const rng = (r, u, d) => r[0] == null ? `do ${N(r[1], d)}${u}` : r[1] == null ? `od ${N(r[0], d)}${u}` : `${N(r[0], d)}–${N(r[1], d)}${u}`;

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

  // zakresy dla stylu i chwytu (jedno miejsce — z tego samego liczy analyze() i tabela historii filmów)
  function styleFor(cfg) {
    const base = STYLES[cfg.style] || STYLES.endurance, g = base.bar && cfg.grip !== 'hoods' ? GRIPS[cfg.grip] : null;
    const by = (r, d) => r.map((x, i) => i < 2 && x != null ? x + d : x);
    const st = g ? Object.assign({}, base, { short: `${base.short} (${g.short})`, grip: cfg.grip, kops: null, torso: by(base.torso, g.torso), hip: by(base.hip, g.hip), elbow: g.elbow || base.elbow, shoulder: g.shoulder || base.shoulder, shoulderWrist: null }) : base; // bark do nadgarstka — dane tylko dla klamek
    return { base, g, st };
  }
  // obecne zakresy pomiarów dla ustawień: { kneeBottom, kneeTop, hipTop, torso, shoulder, shoulderWrist, elbow, kops, ankleRange } — do ponownej oceny starych wyników
  function rangesFor(cfg) {
    cfg = Object.assign({}, DEFAULTS, cfg); const { st } = styleFor(cfg), dyn = cfg.dynamic === false ? 0 : DYNAMIC;
    return { kneeBottom: [st.knee[0] + dyn, st.knee[1] + dyn], kneeTop: st.kneeTop, hipTop: st.hip, torso: st.torso, shoulder: st.shoulder, shoulderWrist: st.shoulderWrist || null, elbow: st.elbow, kops: st.kops || null, ankleRange: st.ankle || null };
  }

  // ── całość: zdjęcia + ustawienia → pomiary i zalecenia ──
  // photos: [{ kind: 'side' | 'front', pts: { id: {x, y} }, phase: 'auto' | 'bottom' | 'front' | 'top' | 'back' | 'other' }]
  function analyze(photos, cfg) {
    cfg = Object.assign({}, DEFAULTS, cfg);
    const { g, st } = styleFor(cfg);
    // kind 'skip': zdjęcie spoza analizowanej grupy (zostaje w tablicy, żeby numery się zgadzały).
    // Klatka z filmu niesie poprawki: adj — o ile średnia z obrotów różni się od tej jednej klatki, avg — rozrzut i liczbę obrotów.
    const per = photos.map(p => {
      if (p.kind === 'skip') return { kind: 'skip' };
      if (p.kind === 'front') return Object.assign(frontMetrics(p.pts), { kind: 'front' });
      const M = Object.assign(sideMetrics(p.pts, cfg, p.phase, p.footRot), { kind: 'side', avg: p.avg || null, more: p.more || null });
      // Skala z korby zależy od dwóch punktów odległych o kilkanaście centymetrów: 2 cm błędu suportu albo pedału
      // to kilkanaście procent na wszystkich milimetrach. Sprawdzam tylko to, co pewne: noga (udo + podudzie) ma 650–1050 mm, a przy
      // wpisanym przekroku najwyżej ±15% od niego. Siodła do tego nie biorę, dopóki jego punkty są propozycją (jest zgadywane z biodra).
      if (!p.avg && M.mm && M.Q.hip && M.Q.knee && M.Q.ankle) {
        const L = (dist(M.Q.hip, M.Q.knee) + dist(M.Q.knee, M.Q.ankle)) * M.mm, exp = cfg.inseam ? legMm(cfg) : null;
        const offLeg = exp ? Math.abs(L / exp - 1) > 0.15 : L < 650 || L > 1050;
        const offSad = !M.rough.saddle && M.v.saddleH != null && (M.v.saddleH < 500 || M.v.saddleH > 900);
        if (offLeg || offSad) {
          M.scaleBad = { legMm: L, exp, saddleH: offSad ? M.v.saddleH : null, crankPx: M.crankPx, why: offLeg ? 'leg' : 'saddle' }; M.mm = 0;
          for (const k of ['saddleH', 'setback', 'drop', 'cockpit', 'kops', 'stemLen']) if (k in M.v) M.v[k] = null;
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
    const put = (id, val, unit, r, tol, extra) => {
      const m = Object.assign({ id, label: NAME[id], how: HOW[id] || '', value: val, unit, range: r, status: grade(val, r, tol), text: val == null ? '—' : N(val, unit === '×' ? 2 : 0) + (unit === '×' ? ' ×' : unit === '°' || unit === '%' ? unit : ' ' + unit), target: r ? rng(r, unit === '°' ? '°' : unit === '×' ? ' ×' : ' ' + unit, unit === '×' ? 1 : 0) : '', ev: r ? (st.ev && st.ev[id]) || EV[id] : undefined }, extra);
      if (WEIGHTS[id] != null) {
        m.w = weightOf(id, st);
        m.db0 = (unit === 'mm' ? DEADBAND.mm : cfg.dynamic === false && id === 'kneeBottom' ? (m.ride ? DEADBAND.ride : DEADBAND.still) : isDyn && !film && LEG_ANG.includes(id) ? DEADBAND.frame : DEADBAND.deg) * (m.est ? 2 : 1); // szacunek z innego położenia korby jest dwa razy mniej pewny
        m.db = !film && BAR_ANG.includes(id) ? Math.max(m.db0, DEADBAND.photo) : m.db0; // db0 — próg, od którego ruszałby film
        // strefa z martwą strefą (do kolorów): ok — w zakresie, edge — za granicą, ale w martwej strefie, out — dalej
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
    // To samo ujęcie zrobione dwa razy: każde zdjęcie przeliczam osobno, wynik to mediana, a pokazuję zdjęcie najbliższe jej. Do 24.12.2026 liczyło się pierwsze
    // wczytane i te same zdjęcia w innej kolejności dawały „siodło 23 mm w górę” albo „zostaw”. Na filmie (avg) klatka jest już średnią z obrotów.
    const middle = L => { const vs = L.map(x => x.val), md = median(vs), far = x => Math.round(Math.abs(x.val - md) * 1e6); return Object.assign({}, L.slice().sort((a, b) => far(a) - far(b) || a.val - b.val)[0], { val: md, all: vs }); }; // far: z dwóch zdjęć oba są równie daleko od mediany — bez zaokrąglenia o wyborze decydował szum obliczeń i odbicie w lustrze brało drugie zdjęcie
    const from = (phase, key, estKey, each) => { // each — poprawka liczona osobno na każdym zdjęciu, przed medianą
      let L = sides.filter(s => s.m.phase === phase && s.m.v[key] != null).map(e => {
        if (estKey && !e.m.avg && e.m.est[estKey] != null && e.m.estAway && e.m.estAway[phase] > CONV_MIN) {
          const w = Math.min(1, (e.m.estAway[phase] - CONV_MIN) / (CONV_FULL - CONV_MIN)); // bez progu: przy ostrym progu 5° wynik skakał o 4° od różnicy 0,2° w kącie korby
          return { val: w * e.m.est[estKey] + (1 - w) * e.m.v[key], src: e.i, M: e.m, est: false, conv: true, away: e.m.estAway[phase] };
        }
        return { val: e.m.v[key], src: e.i, M: e.m, est: false, key };
      });
      if (each) { L = L.map(each); if (L.some(x => x.ride)) L = L.filter(x => x.ride); }
      if (L.length) return L.length < 2 || L[0].M.avg ? L[0] : middle(L);
      const e = estKey && (sides.find(s => s.m.phase === 'front' && s.m.est[estKey] != null) || sides.find(s => s.m.est[estKey] != null));
      return e ? { val: e.m.est[estKey], src: e.i, M: e.m, est: true, away: e.m.estAway ? e.m.estAway[phase] : null } : { val: null };
    };
    const any = (key, order) => {
      for (const ph of order || ['front', 'bottom', 'other', 'back', 'top']) { const L = sides.filter(s => s.m.phase === ph && s.m.v[key] != null), off = s => (s.m.estAway && s.m.estAway[ph]) || 0; // z powtórzonych ujęć to, na którym korba stoi najdokładniej — jedno dla wszystkich kątów
        const e = L.length < 2 || L[0].m.avg ? L[0] : L.sort((a, b) => off(a) - off(b) || (a.m.v.torso || 0) - (b.m.v.torso || 0))[0]; if (e) return { val: e.m.v[key], src: e.i, M: e.m, key }; }
      return { val: null };
    };
    const tag = x => x.val == null ? {} : Object.assign({ src: x.src, est: !!x.est }, x.conv ? { conv: true } : {}, x.away != null ? { away: x.away } : {}, !x.est && x.key && x.M && x.M.avg && x.M.avg[x.key] ? { avg: { sd: x.M.avg[x.key].sd, n: x.M.avg[x.key].n } } : {});

    if (sides.length) {
      // ── noga ──
      // Zdjęcie w bezruchu przeliczone na jazdę przez stopę (23.12): w bezruchu kolano jest prostsze głównie dlatego, że stopa stoi inaczej — po uwzględnieniu
      // stopy różnica znika (Holliday i in. 2017). Gdy wiadomo, jak stopa stoi na dole w jeździe (cfg.footRide, z filmu), liczę kolano dla takiej stopy
      // i oceniam normą jazdy. Bez tej liczby zostaje stała poprawka o DYNAMIC stopni, choć u jednych wynosi ona 3°, a u innych 13° (Bini i Hume 2016).
      // Każde zdjęcie ma swoją stopę, więc przeliczam je osobno, a dopiero potem biorę medianę.
      const toRide = x => { const f = x.M.v.foot, d = cfg.dynamic === false && cfg.footRide != null && f != null && x.M.kneeIfFoot ? x.M.kneeIfFoot(cfg.footRide - f) : null; return d == null ? x : Object.assign({}, x, { val: Math.max(0, x.val + d), ride: { photo: x.val, foot: f, to: cfg.footRide } }); };
      let kb = from('bottom', 'kneeFlex', 'kneeBottom', toRide);
      const kbFail = !!kb.est && (kb.val < 12 || kb.val > 60); // przeliczenie wyszło poza to, co noga potrafi — nie pokazuję takiej liczby
      if (kbFail) kb = { val: null };
      const ride = kb.ride || null;
      const mKb = put('kneeBottom', kb.val, '°', ride ? [st.knee[0] + DYNAMIC, st.knee[1] + DYNAMIC] : kneeR, 4, Object.assign(tag(kb), ride ? { ride, note: `przeliczone na jazdę: na zdjęciu ${N(ride.photo)}° przy stopie ${N(ride.foot)}°, w jeździe stopa ma ${N(ride.to)}°` } : {}));
      if (kb.all && Math.max(...kb.all) - Math.min(...kb.all) > 2 * DEADBAND.deg) recs.push({ id: 'twice', level: 'warn', group: 'Pomiar', src: kb.src, title: `Zdjęcia z pedałem na dole dają różne kolano: ${N(Math.min(...kb.all))}° i ${N(Math.max(...kb.all))}°`,
        text: `Liczę ze środka (${N(kb.val)}°). Zostaw to zdjęcie, na którym korba stoi pionowo, a stopa jest ułożona jak w czasie jazdy; drugie usuń.` });
      const kt = from('top', 'kneeFlex', 'kneeTop');
      put('kneeTop', kt.val, '°', st.kneeTop, 5, Object.assign(tag(kt), { soft: true, note: 'tylko do wglądu' }));
      const kk = from('back', 'kneeFlex');
      put('kneeBack', kk.val, '°', null, 0, Object.assign(tag(kk), { note: 'tylko do wglądu' }));
      const ht = from('top', 'hip', 'hipTop');
      const mHt = put('hipTop', ht.val, '°', st.hip, 5, tag(ht));
      let ko = from('front', 'kops', 'kops');
      if (ko.est && (kbFail || Math.abs(ko.val) > 160)) ko = { val: null };
      // film: kolano nad pedałem policzone z okręgu korby i wielu klatek (w długościach korby) — pewniejsze niż jedna klatka z zaproponowanym pedałem
      // W niskich chwytach łokieć zasłania kolano z przodu obrotu i model przesuwa je o kilka centymetrów (podudzie „wydłuża się” o 5 cm) — tam nie liczę.
      const fk = cfg.crank && cfg.grip !== 'drops' && cfg.grip !== 'aero' && !st.aero ? sides.map(s => s.m.more && s.m.more.kops ? { st: s.m.more.kops, src: s.i, M: s.m } : null).find(Boolean) : null;
      if (fk) ko = { val: fk.st.mean * cfg.crank, src: fk.src, M: fk.M, est: false };
      else if (sides.some(s => s.m.avg)) ko = { val: null }; // film bez wiarygodnego okręgu: nie zgaduję
      const koRough = !fk && !!(ko.M && ko.M.rough.crank); // suport albo oś pedału z propozycji strony, jeszcze niesprawdzone
      const mKo = put('kops', ko.val, 'mm', st.kops, 15, Object.assign(tag(ko), koRough ? { approx: true } : {}, fk ? { avg: { sd: fk.st.sd * cfg.crank, n: fk.st.n }, soft: true } : {}, st.kops ? (fk ? { note: 'z filmu: dokładność 2–3 cm' } : {}) : { note: st.aero ? 'w tri nie oceniam' : 'oceniam tylko na klamkach' }));
      // Klatki z jazdy: jeden obrót zamiast kilkunastu, a biodro z modelu pozy na jednej klatce przesuwa kolano przy 3:00 o 1–2 cm (klatki z filmu 7:
      // −63 mm z biodrem z klatki, −32 mm ze wspólnym biodrem, z całego filmu −53 mm i decyzja „zostaw”) — tam tylko do wglądu, bez zalecenia.
      const koView = isDyn && !fk;
      if (mKo.value != null && st.kops) { mKo.soft = true; mKo.view = true; mKo.note = koView ? 'z jazdy tylko do wglądu' : fk ? 'tylko do wglądu; z filmu dokładność 2–3 cm' : 'tylko do wglądu'; }
      const ft = from('bottom', 'foot');
      put('foot', ft.val, '°', FOOT, 8, tag(ft));
      const fTop = from('top', 'foot');
      put('footTop', fTop.val, '°', null, 0, Object.assign(tag(fTop), { note: 'tylko do wglądu' }));
      // praca kostki w obrocie — tylko z filmu
      const ar = sides.map(s => s.m.more && s.m.more.ankleRange ? { st: s.m.more.ankleRange, src: s.i } : null).find(Boolean);
      put('ankleRange', ar ? ar.st.mean : null, '°', st.ankle || null, st.ankle ? 5 : 0, ar ? { src: ar.src, avg: { sd: ar.st.sd, n: ar.st.n }, soft: true, note: 'tylko do wglądu' } : {});
      const ax = any('axle', ['front', 'bottom', 'other', 'top', 'back']);
      put('axle', ax.val, '%', null, 0, Object.assign(tag(ax), { note: '±1–2 cm, tylko do wglądu' }));
      // ── tułów i ręce ──
      const to = any('torso'), sh = any('shoulder'), el = any('elbow'), sw = any('shoulderWrist');
      const mTo = put('torso', to.val, '°', st.torso, 4, tag(to));
      const mSw = put('shoulderWrist', sw.val, '°', st.shoulderWrist || null, 5, Object.assign(tag(sw), st.shoulderWrist ? {} : { note: 'tylko do wglądu' }));
      const mSh = put('shoulder', sh.val, '°', st.shoulder, 5, Object.assign(tag(sh), { soft: true, note: 'tylko do wglądu' }));
      const mEl = put('elbow', el.val, '°', st.elbow, 6, Object.assign(tag(el), g && g.elbow ? { ev: 'p' } : {}, st.aero ? {} : { note: 'sposób trzymania rąk' }));
      // Do decyzji: tułów, biodro i bark do nadgarstka przy łokciu w normie (przyciętym do najbliższej granicy), z geometrii zdjęcia,
      // z którego jest tułów. Ugięcie rąk to wybór zawodnika — nie może przestawiać roweru (ustalenie właściciela 22.12).
      const en = to.M ? elbowNorm(to.M, st) : null;
      if (en) {
        const nm = (m, val) => { if (m.value != null && val != null && m.range) { m.norm = { value: val, elbow: en.e }; m.dzone = zoneOf(val, m.range, m.unit, m.db); } };
        nm(mTo, to.val + en.A.turn);
        if (sw.M === to.M) nm(mSw, sw.val + en.A.dSw);
        if (sh.M === to.M) nm(mSh, sh.val + en.A.dSh);
        if (ht.val != null) nm(mHt, ht.val + en.A.turn); // tułów wyżej otwiera biodro o tyle samo
      }
      // Przedramiona prawie poziomo przy mocno zgiętym łokciu i niskim tułowiu to pozycja aero (podłokietniki albo klamki),
      // a nie chwyt, dla którego są zakresy wybranego stylu — wtedy pytam o styl zamiast zalecać przebudowę roweru.
      const fa = any('forearm');
      const aeroPose = !st.aero && cfg.grip !== 'aero' && el.val != null && fa.val != null && to.val != null && el.val <= 130 && fa.val >= -15 && fa.val <= 35 && to.val <= 42;
      if (aeroPose) recs.push({ id: 'style', level: 'warn', group: 'Pomiar', title: 'To wygląda na pozycję aero — wybierz rodzaj roweru', src: el.src,
        text: `Przedramiona leżą prawie poziomo, łokieć jest zgięty do ${N(el.val)}°, tułów ma ${N(to.val)}° — tak się jedzie na podłokietnikach, a oceniam według zakresów dla ${st.short}. ` +
          'Do czasu wyboru nie podaję ruchu kierownicy ani siodła w przód i w tył — byłyby liczone dla innej pozycji.',
        actions: [{ label: 'Czasówka / triathlon', set: { style: 'tt' } }] });
      // I odwrotnie: wybrane tri, a ręce prawie proste — to zdjęcie z klamek. Bez tego podłokietniki wychodziły 80 mm w dół i 80 do przodu (audyt 23.12).
      if (st.aero && el.val != null && to.val != null && el.val > 135 && to.val > st.torso[1]) recs.push({ id: 'style', level: 'warn', group: 'Pomiar', title: 'To nie jest pozycja na lemondce — zmień rodzaj roweru albo zdjęcie', src: el.src,
        text: `Łokieć ma ${N(el.val)}°, a tułów ${N(to.val)}° — na podłokietnikach łokieć jest zgięty do ok. 90–100°. W tri oceniam tylko zdjęcia na lemondce, więc podłokietników nie liczę.`,
        actions: [{ label: 'Endurance', set: { style: 'endurance' } }, { label: 'Wyścig', set: { style: 'race' } }] });
      // Tri z tułowiem poniżej normy: rower zostaje (DOWN), a uwaga mówi, kiedy tak nisko ma sens. 50 mm podłokietników to ok. 6° tułowia, czyli 3–4% oporu w watach
      if (st.aero && to.val != null && el.val <= 135 && Math.round(to.val) < st.torso[0]) recs.push({ id: 'low', level: 'info', group: 'Kierownica', src: to.src, title: `Tułów ${N(to.val)}° to nisko: sprawdź, czy tak wytrzymasz`,
        text: `Poniżej ${N(st.torso[0])}° jest szybciej tylko wtedy, gdy utrzymasz to przez cały etap. Próba: dwa razy 10 minut z tym samym tętnem, raz tak, raz z podłokietnikami 50 mm wyżej. Zostań nisko, jeśli tracisz mniej niż 3% mocy, mówisz krótkimi zdaniami i bez bólu karku widzisz drogę.` });
      // ── rower ──
      const B = k => any(k, ['bottom', 'front', 'other', 'back', 'top']);
      const sH = B('saddleH'), sb = B('setback'), dr = B('drop'), ck = B('cockpit'), sa = B('stemAngle');
      let ti = B('tilt'), sl = B('stemLen');
      // punkty ustawione automatycznie z geometrii: siodło i kierownica dają wymiary przybliżone, a pochylenia siodła i mostka nie da się z nich odczytać
      const rough = (x, k) => x.M && x.M.rough[k];
      if (rough(ti, 'saddle')) ti = { val: null }; if (rough(sl, 'stem')) sl = { val: null };
      const ap = (x, ...ks) => Object.assign(tag(x), ks.concat('crank').some(k => rough(x, k)) ? { approx: true } : {});
      const lemond = cfg.inseam ? 0.883 * cfg.inseam * 10 : null;
      put('saddleH', sH.val, 'mm', null, 0, Object.assign(ap(sH, 'saddle'), lemond ? { note: `wzór LeMonda (0,883 × przekrok): ${N(lemond)} mm; tylko na start, u wielu osób nie trafia` } : {}));
      put('setback', sb.val, 'mm', null, 0, Object.assign(ap(sb, 'saddle'), cfg.style === 'tt' ? { note: 'zawody UCI: nos co najmniej 50 mm za suportem (przy wyjątku ze względu na budowę ciała 0 mm); World Triathlon bez draftingu: najwyżej 50 mm przed i 150 mm za suportem' } : {}));
      const mTi = put('tilt', ti.val, '°', st.tilt, 2, Object.assign(tag(ti), { target: rng(st.tilt, '°', 1) }, ti.val == null ? {} : { text: N(ti.val, 1) + '°' }));
      put('drop', dr.val, 'mm', st.drop, 25, Object.assign(ap(dr, 'saddle', 'bar'), { soft: true, say: 'kierownica w dół = więcej' }));
      put('cockpit', ck.val, 'mm', null, 0, ap(ck, 'saddle', 'bar'));
      put('stem', sl.val, 'mm', null, 0, Object.assign(tag(sl), sl.val == null ? {} : { text: `${N(sl.val)} mm · ${N(sa.val)}° do poziomu` }));
      // ── zalecenia: jakość pomiaru ──
      const main = kb.M || to.M || sides[0].m;
      const sbad = sides.map(e => e.m.scaleBad).find(Boolean);
      if (sbad) recs.push({ id: 'scalebad', level: 'warn', group: 'Pomiar', title: 'Skala niewiarygodna — pokazuję same kąty',
        text: `Milimetry liczę z korby (${N(cfg.crank, 1)} mm = odległość suport–oś pedału na zdjęciu, ${N(sbad.crankPx)} px). Wychodzi z tego ` +
          (sbad.why === 'leg' ? `noga (biodro–kolano–kostka) ${N(sbad.legMm)} mm, a ${sbad.exp ? `z przekroku ${N(cfg.inseam, 1)} cm powinno ok. ${N(sbad.exp)} mm` : 'u dorosłego to zwykle 750–950 mm'}` : `siodło ${N(sbad.saddleH)} mm nad suportem`) +
          '. Najczęściej to suport albo oś pedału postawione kilka centymetrów obok (2 cm to kilkanaście procent skali) — popraw te dwa punkty. Do tego czasu pokazuję same kąty, bez milimetrów.' });
      else if (!main.mm) recs.push({ id: 'noscale', level: 'info', group: 'Pomiar', title: 'Brak skali',
        text: 'Ustaw suport i oś pedału — z długości korby policzę zmiany w milimetrach, a nie tylko kierunek.' });

      // Tor stopy na filmie powinien być okręgiem. Spłaszczony albo poszarpany ma dwie przyczyny, których z samego toru nie rozróżnię:
      // kamera nie stoi prostopadle i poziomo — albo model gubi rozmytą stopę. Dlatego mówię o obu, a nie wyrokuję o kamerze.
      const cf = sides.map(s => s.m.more && s.m.more.crankFit).find(Boolean);
      if (cf && (cf.ratio < CAM.lo || cf.ratio > CAM.hi || cf.rms > CAM.rms)) {
        const flat = cf.ratio < CAM.lo, low = cf.ratio > CAM.hi;
        recs.push({ id: 'camera', level: 'warn', group: 'Pomiar', kind: flat ? 'flat' : low ? 'low' : 'noisy',
          title: flat ? 'Tor stopy jest spłaszczony — kamera stoi skośnie albo stopa jest rozmyta' : low ? 'Tor stopy jest niski — kamera patrzy z góry albo z dołu, albo stopa jest rozmyta' : 'Tor stopy jest nieregularny — model gubi stopę',
          text: (flat ? `Okrąg, po którym krąży stopa, jest na filmie węższy niż wyższy (${N(cf.ratio * 100)}%). Tak wygląda okrąg oglądany skośnie, pod kątem ok. ${N(Math.acos(clamp(cf.ratio, 0, 1)) * DEG)}° — albo tor, na którym model gubi rozmytą stopę z przodu i z tyłu obrotu. `
            : low ? `Okrąg, po którym krąży stopa, jest na filmie niższy niż szerszy (${N(100 / cf.ratio)}%). Tak wygląda, gdy kamera jest pochylona albo stoi dużo wyżej lub niżej niż rower — albo gdy model gubi rozmytą stopę na górze i na dole obrotu. `
            : 'Stopa powinna krążyć po okręgu, a jej punkty na filmie skaczą — zwykle dlatego, że but jest rozmyty albo czymś zasłonięty. ') +
            'Zobacz na klatkach, czy punkty pięty i palców leżą na bucie. Jeśli leżą, popraw ustawienie kamery: prostopadle do roweru, poziomo, na wysokości bioder. Jeśli nie — potrzeba mocniejszego światła na rower (albo 60 klatek/s, jeśli aparat na to pozwala). ' +
            'Do tego czasu kąty mogą być przekłamane o kilka stopni, a milimetry są niepewne.' + (cf.ok === false ? ' Suportu i skali nie biorę wtedy z toru stopy — punkty roweru są propozycją z sylwetki.' : '') });
      }
      // wymiary z obrazu a zmierzone: udo i podudzie razem to mniej więcej przekrok
      if (cfg.inseam && main.L1 && main.mm) {
        const L = (main.L1 + main.L2) * main.mm, exp = legMm(cfg), off = L / exp - 1;
        if (Math.abs(off) > 0.12) recs.push({ id: 'legscale', level: 'info', group: 'Pomiar', title: 'Skala nie zgadza się z przekrokiem',
          text: `Udo i podudzie mają na ${main.avg ? 'filmie' : 'zdjęciu'} razem ${N(L)} mm, a z przekroku ${N(cfg.inseam, 1)} cm wychodzi ok. ${N(exp)} mm (${off > 0 ? '+' : '−'}${N(Math.abs(off) * 100)}%). ` +
            `Sprawdź wpisaną długość korby${main.fitCrank ? '' : ' oraz suport i oś pedału'}, punkty biodra i kostki oraz przekrok. Do tego czasu milimetry są niepewne.` });
      }

      // ── czego estymacja nie wie: czy pomiarowi można wierzyć i jak trzymać ręce ──
      // O ile przestawić, mówi wyłącznie estimate() → plan.js. Do 23.12 każdy kąt miał tu jeszcze własny wzór z milimetrami („podnieś siodło o 12 mm”,
      // „kierownica 25 mm w górę”), liczony osobno — i potrafił przeczyć werdyktowi obok.
      if (kbFail) recs.push({ id: 'needBottom', level: 'info', group: 'Pomiar', title: 'Do wysokości siodła potrzebne zdjęcie z pedałem na dole',
        text: 'Z tego ujęcia nie da się wiarygodnie przeliczyć kolana na dolne położenie korby. Dodaj zdjęcie z boku z korbą pionowo w dół (6:00) albo sprawdź punkty: biodro, kolano, kostka, suport i oś pedału.' });
      if (dynU && kb.val != null) {
        const st0 = [st.knee[0], st.knee[1]], dy0 = [st.knee[0] + DYNAMIC, st.knee[1] + DYNAMIC], q = kb.est ? 2 : 1;
        const say = (v, r, db) => excess(v, r, '°', db * q) <= 0 ? 'siodło dobrze' : v > r[1] ? 'siodło za nisko' : 'siodło za wysoko';
        // W bezruchu do decyzji idzie kolano przy typowej stopie, a z wpisaną „Stopą w jeździe” — przeliczone na jazdę (estimate, toRide). Pytanie musi mówić to samo co werdykt po wyborze: do
        // 24.12 przy pięcie o 9° niżej niż palce stało tu „siodło dobrze”, a po wyborze „W bezruchu” wychodziło 35 mm w górę
        const f0 = kb.est || !kb.M ? null : kb.M.v.foot, turn = d => f0 != null && kb.M.kneeIfFoot ? kb.M.kneeIfFoot(d - f0) : null, rd = cfg.footRide != null ? turn(cfg.footRide) : null, fx = rd == null && f0 != null && (f0 < FOOT[0] || f0 > FOOT[1]) ? turn(clamp(f0, FOOT[0], FOOT[1])) : null, vs = kb.val + (rd != null ? rd : fx || 0);
        const a = rd != null ? say(vs, dy0, DEADBAND.ride) : say(vs, st0, DEADBAND.still), b = say(kb.val, dy0, DEADBAND.frame), ask = !(a === 'siodło dobrze' && b === a); // ruch też zależy od trybu, więc bez wyboru nie podaję milimetrów
        recs.push({ id: 'mode', level: ask ? 'warn' : 'info', group: 'Pomiar', split: ask, title: 'Zdjęcie w bezruchu czy z jazdy?',
          text: `Kolano na dole ma ${N(kb.val)}°. Zdjęcie z zatrzymanymi pedałami (${rd != null ? `przeliczone na stopę w jeździe ${N(cfg.footRide)}°: ${N(vs)}°, norma ${rng(dy0, '°')}` : `${fx ? `przy typowym ułożeniu stopy ${N(vs)}°, ` : ''}norma ${rng(st0, '°')}`}): ${a}. Klatka z jazdy (norma ${rng(dy0, '°')}): ${b}. W ruchu kolano jest zgięte średnio o 5–${DYNAMIC}° bardziej, u jednych o 3°, u innych o 13°, więc bez tego wyboru nie da się ocenić wysokości siodła.`,
          actions: [{ label: 'W bezruchu', set: { dynamic: false } }, { label: 'Z jazdy', set: { dynamic: true } }] });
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
          if (mKb.status !== 'ok') { mKb.soft = true; mKb.note = 'niepewne: nie pasuje do zdjęcia z pedałem u góry'; }
        }
      }

      if (ti.val != null && mTi.status !== 'ok') {
        const upN = ti.val > st.tilt[1];
        recs.push({ id: 'tilt', level: mTi.status === 'bad' ? 'warn' : 'info', group: 'Siodło', title: `Siodło pochylone nosem ${upN ? 'w górę' : 'w dół'} o ${N(Math.abs(ti.val), 1)}° — do sprawdzenia poziomicą`,
          text: `Siodło jest pochylone ${N(Math.abs(ti.val), 1)}° nosem ${ti.val > 0 ? 'w górę' : 'w dół'} (zakres: ${rng(st.tilt, '°', 1)}). ` +
            (upN ? 'Nos niżej odciąża przód krocza (tak wychodzi w modelu komputerowym).' : 'Mocno opuszczony nos zsuwa Cię do przodu i przenosi ciężar na ręce.') + ' Siodła o falistym profilu mierz poziomicą położoną na całej długości.' });
      }

      // Łokieć poza normą to sposób trzymania rąk — tylko podpowiedź; kierownicę i tak liczę przy łokciu w normie (22.12)
      if (el.val != null && mEl.zone === 'out' && !st.aero) {
        const bent = el.val < st.elbow[0], at = [[mTo, 'tułów'], [mSw, 'bark do nadgarstka'], [mSh, 'bark do łokcia'], [mHt, 'biodro u góry']].filter(([m]) => m.norm).map(([m, n]) => `${n} ${N(m.norm.value)}°`);
        recs.push({ id: 'arms', level: 'info', group: 'Kierownica', title: `Łokcie ${bent ? 'mocno ugięte' : 'prawie proste'} — to trzymanie rąk, nie rower`,
          text: `Łokieć ${N(el.val)}° (norma ${rng(st.elbow, '°')}). Kierownicę oceniam tak, jakby łokieć był w normie` + (at.length ? ` (${N(en.e)}°): ${at.join(', ')}` : '') + '. ' +
            (bent ? 'Jeśli jedzie Ci się wygodnie, zostaw; gdy męczą się ręce albo barki, trzymaj ręce swobodniej, z mniej ugiętymi łokciami.' : 'Rozluźnij barki i lekko ugnij łokcie: ugięte ręce prawdopodobnie lepiej tłumią wstrząsy.') });
      } else if (st.aero) {
        const armOut = [[mSh, sh, st.shoulder, 'bark'], [mEl, el, st.elbow, 'łokieć']].filter(([m, a]) => a.val != null && m.zone === 'out');
        if (armOut.length) recs.push({ id: 'arms', level: 'info', group: 'Kierownica', title: `${(n => n[0].toUpperCase() + n.slice(1))(armOut.map(x => x[3]).join(' i '))} poza zakresem — podłokietników dla ${armOut.length > 1 ? 'nich' : 'tego'} nie ruszam`,
          text: `${armOut.map(([, a, r, n]) => `${n[0].toUpperCase() + n.slice(1)} ${N(a.val)}° (${rng(r, '°')})`).join(', ')}. To głównie sposób trzymania rąk — podłokietniki ustawiam tylko dla tułowia i biodra.` });
      }
    }

    // ── zdjęcie z przodu ──
    if (fronts.length) {
      const worst = k => fronts.map(e => e.m.v[k]).filter(x => x != null).sort((a, b) => Math.abs(b) - Math.abs(a))[0];
      const src = { src: fronts[0].i };
      const kL = worst('lKnee'), kR = worst('rKnee'), pe = worst('pelvis'), sho = worst('shoulders'), ha = worst('hands');
      const side = x => x == null ? '' : Math.abs(x) < 0.5 ? '' : x > 0 ? ' na zewnątrz' : ' do środka';
      const mL = put('lKnee', kL, '%', [-4, 4], 4, Object.assign({}, src, kL == null ? {} : { text: N(Math.abs(kL)) + '%' + side(kL) }));
      const mR = put('rKnee', kR, '%', [-4, 4], 4, Object.assign({}, src, kR == null ? {} : { text: N(Math.abs(kR)) + '%' + side(kR) }));
      const low = x => x > 0 ? 'lewa strona niżej' : 'prawa strona niżej';
      const mPe = put('pelvis', pe, '°', [-2, 2], 2, Object.assign({}, src, pe == null ? {} : { text: N(Math.abs(pe), 1) + '°' + (Math.abs(pe) >= 0.5 ? ', ' + low(pe) : '') }));
      const mSo = put('shoulders', sho, '°', [-2.5, 2.5], 2.5, Object.assign({}, src, sho == null ? {} : { text: N(Math.abs(sho), 1) + '°' + (Math.abs(sho) >= 0.5 ? ', ' + low(sho) : '') }));
      const mHa = put('hands', ha, '×', st.hands, 0.15, src);
      for (const [m, val, name] of [[mL, kL, 'Lewe'], [mR, kR, 'Prawe']]) {
        if (val == null || m.status === 'ok') continue;
        recs.push(val < 0
          ? { id: m.id, level: 'warn', group: 'Stopy i kolana', title: `${name} kolano ucieka do środka`,
            text: `Odchylenie ${N(Math.abs(val))}% długości nogi w stronę ramy. To obserwacja, nie zalecenie zmiany na rowerze: z jednego zdjęcia z przodu nie widać przyczyny (stopa, biodro, wysokość siodła). Jeśli kolano boli albo tak pracuje stale — pokaż to fizjoterapeucie albo fitterowi.` }
          : { id: m.id, level: m.status === 'bad' ? 'warn' : 'info', group: 'Stopy i kolana', title: `${name} kolano ucieka na zewnątrz`,
            text: `Odchylenie ${N(Math.abs(val))}% długości nogi od ramy. To obserwacja, nie zalecenie zmiany na rowerze: przyczyny z jednego zdjęcia nie widać.` });
      }
      if (kL != null && kR != null && Math.abs(kL - kR) > 5 && mL.status === 'ok' && mR.status === 'ok')
        recs.push({ id: 'kneeAsym', level: 'info', group: 'Stopy i kolana', title: 'Kolana pracują niesymetrycznie', text: `Lewe ${N(Math.abs(kL))}%${side(kL)}, prawe ${N(Math.abs(kR))}%${side(kR)}. To obserwacja — sprawdź, czy siedzisz prosto na siodle.` });
      if (pe != null && mPe.status !== 'ok') recs.push({ id: 'pelvis', level: 'warn', group: 'Siodło', title: 'Miednica przechyla się na bok',
        text: `Przechył ${N(Math.abs(pe), 1)}° (${low(pe)}). Kołysanie o ok. 2° na każdą stronę jest normalne. Większe może znaczyć, że siodło jest za wysoko: porównaj nagranie przed zmianą i po niej. Stały przechył sprawdź najpierw na siodle, a gdy coś boli wciąż po tej samej stronie, idź do fizjoterapeuty. Upewnij się, że aparat stał poziomo.` });
      if (sho != null && mSo.status !== 'ok') recs.push({ id: 'shoulders', level: 'info', group: 'Kierownica', title: 'Barki nie są na jednym poziomie',
        text: `Przechył ${N(Math.abs(sho), 1)}° (${low(sho)}). Sprawdź, czy klamki są na tej samej wysokości i czy kierownica nie jest skręcona w mostku.` });
      if (ha != null && st.hands && mHa.status !== 'ok') recs.push({ id: 'hands', level: 'info', group: 'Kierownica', title: ha > st.hands[1] ? 'Kierownica jest szeroka względem barków' : 'Kierownica jest wąska względem barków',
        text: `Rozstaw rąk to ${N(ha, 2)} × rozstaw barków; dla ${st.short} przyjmuję ${rng(st.hands, '', 1)}. ` + (ha > st.hands[1] ? 'Węższa kierownica może zmniejszyć opór powietrza; wpływu na barki nie zbadano.' : 'Przy kierownicy szerokości barków mięśnie rąk pracowały trochę mniej (jedna mała praca); o wygodzie decyduje próba.') });
    }

    // czego brakuje do pełnej analizy
    const todo = [];
    if (!sides.length) todo.push('Dodaj zdjęcie z boku — z niego liczę siodło i kierownicę.');
    else {
      if (!sides.some(s => s.m.phase === 'bottom') ) todo.push(sides.some(s => s.m.est.kneeBottom != null) ? 'Zdjęcie z pedałem na dole potwierdzi kąt kolana — teraz jest oszacowany.' : sides.some(s => s.m.phase === 'back') ? 'Z pedału z tyłu nie szacuję wyprostu kolana — dodaj zdjęcie z boku z pedałem na dole, z niego policzę wysokość siodła.' : 'Dodaj zdjęcie z boku z pedałem na dole — z niego policzę wysokość siodła.');
      if (st.kops && !sides.some(s => s.m.phase === 'front') && !sides.some(s => s.m.est.kops != null)) todo.push('Zdjęcie z korbą poziomo z przodu pokaże kolano nad pedałem (tylko do wglądu).');
    }
    if (sides.some(s => s.m.rough && s.m.rough.crank)) todo.unshift('Sprawdź suport i oś pedału (puste kółka na zdjęciu) — dopiero z potwierdzonych oszacuję kolano w innych położeniach korby.');
    if (!fronts.length) todo.push('Zdjęcie z przodu pokaże tor kolan, miednicę i szerokość kierownicy.');
    const plan = sides.length && cfg.plan !== false ? estimate(metrics, per, st, recs, cfg) : null; // plan: false — same kąty (plan to trzy czwarte rachunku)
    if (plan && plan.atLimit.some(Boolean)) recs.push({ id: 'big', level: 'warn', group: 'Pomiar', title: 'Bardzo duża zmiana — sprawdź punkty na zdjęciu',
      text: `Rachunek doszedł do granicy modelu (siodło ${FP.PLAN.lim[0]} mm w pionie i ${FP.PLAN.lim[1]} mm w poziomie, ${st.aero ? 'podłokietniki' : 'kierownica'} ${FP.PLAN.lim[2]} mm), więc to „ile się da”, a nie dokładna liczba. Tak duża różnica zwykle bierze się ze zdjęcia: korba nie jest w najniższym punkcie, jedziesz bez nacisku na pedały albo biodro, kolano, kostka czy dłoń stoją obok. Sprawdź punkty; jeśli leżą dobrze, przestaw i zrób nowe zdjęcie.` });
    // kolejność jak przy ustawianiu roweru: najpierw siodło, potem kierownica
    const rank = { bad: 0, warn: 1, info: 2 }, order = ['Pomiar', 'Siodło', 'Kierownica', 'Stopy i kolana'];
    recs.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || rank[a.level] - rank[b.level]);
    const checked = metrics.filter(m => m.range && m.value != null && !m.soft);
    // priorytety: kąty poza zakresem o więcej niż martwa strefa, od największej kary (waga × przekroczenie)
    const focus = metrics.filter(m => m.w && m.value != null && m.range && !m.est).map(m => ({ id: m.id, label: m.label, w: m.w, soft: !!m.soft, over: excess(m.norm ? m.norm.value : m.value, m.range, m.unit, m.db) }))
      .filter(f => f.over > 0).map(f => Object.assign(f, { penalty: f.w * (f.over / (f.id === 'kops' ? MM_PER_DEG : 1)) })).sort((a, b) => b.penalty - a.penalty);
    return { metrics, recs, per, todo, style: st, focus, plan, allOk: checked.length >= 3 && checked.every(m => m.status === 'ok') };
  }

  // ── estymacja: ile przestawić siodło i kierownicę ──
  // Tu powstaje model 2D z punktów zdjęć, a o ruchu decyduje plan.js (ten sam rachunek co dla filmu). Noga — z kinematyki dwóch odcinków przy
  // pedale obracanym wokół suportu (legAt), biodro przesuwa się z siodłem wzdłuż rury podsiodłowej i poziomo; ręce — tułów obraca się wokół biodra
  // za dłońmi, a łokieć ma stałe ugięcie (to wybór zawodnika): do decyzji z normy, do wartości „po zmianach” — jak teraz.
  // Zwraca { move: {su, sb, bf, bu} mm, now, after, norm, better, near, out, atLimit, locked } albo null.
  const LEG_IDS = ['kneeBottom', 'kneeTop', 'kops'];
  function estimate(metrics, per, st, recs, cfg) {
    cfg = cfg || {};
    const by = {}; metrics.forEach(m => { if (m.value != null && !(m.id in by)) by[m.id] = m; });
    const Ms = per.filter(m => m && m.kind === 'side' && !m.odd);
    const kb = by.kneeBottom, legM = [kb && per[kb.src]].concat(Ms).find(m => m && m.legAt && m.mm && m.Q.hip);
    const said = id => recs.some(r => r.id === id), split = recs.some(r => r.id === 'mode' && r.split);
    const tm = by.torso, armM = !said('style') && !split && tm && per[tm.src] && per[tm.src].mm && ['hip', 'shoulder', 'elbow', 'wrist'].every(k => per[tm.src].Q[k]) ? per[tm.src] : null;
    if (!legM && !armM) return null;
    const seatOf = M => M && M.Q.bb !== undefined && len(M.Q.hip) > 1 ? unit(M.Q.hip) : dir(180 - 73.5); // suport → biodro ≈ rura podsiodłowa
    const seat = seatOf(legM || armM);
    // ręce
    let arm = null, armN = null, eNorm = null, bend = null; // bend(e) — ręce przy innym ugięciu łokcia niż na zdjęciu (przymiarka strzałkami)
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
      // Lemondka: ciężar leży na łokciach, więc z podłokietnikiem przesuwa się łokieć, a przedramię z dłonią razem z nim; tułów ustawia się na ramieniu.
      const pads = (su, sb, bf, bu) => {
        const dH = mul({ x: seat.x * su - sb, y: seat.y * su }, 1 / k), dB = mul({ x: bf, y: bu }, 1 / k), H = add(Q.hip, dH), E = add(Q.elbow, dB), he = dist(H, E); let S = add(Q.shoulder, dH);
        if (Math.abs(Lt - Lu) < he && he < Lt + Lu) { const c2 = two(H, E, Lt, Lu); S = dist(c2[0], S) < dist(c2[1], S) ? c2[0] : c2[1]; }
        return { torso: ang(sub(S, H)), shoulder: angle(H, S, E), shoulderWrist: angle(H, S, add(Q.wrist, dB)), elbow: angle(S, E, add(Q.wrist, dB)) };
      };
      arm = st.aero ? pads : mk(D0); if (!st.aero) bend = e => mk(Math.sqrt(Lu * Lu + Lf * Lf - 2 * Lu * Lf * Math.cos(e / DEG)));
      const en = elbowNorm(armM, st); // łokieć poza normą: do decyzji przycięty do najbliższej granicy (jak w analyze)
      if (en) { armN = mk(en.A.D); eNorm = en.e; }
    }
    // noga (z biodrem przesuniętym o siodło); biodro u góry — z kierunkiem tułowia z modelu rąk
    // Zdjęcie w bezruchu ze stopą na dole poza typowym zakresem (FOOT): opuszczona pięta prostuje kolano, mocno opuszczone palce je zginają. Do decyzji liczę wtedy kolano
    // przy stopie na brzegu tego zakresu — tak samo jak uwaga „kąt kolana wynika z ułożenia stopy”. Do 23.12 rachunek tego nie wiedział: na zdjęciach z
    // postoju z piętą o 7° niżej niż palce kolano 13° (przy typowej stopie 25°, w normie) dawało „siodło 21 mm w dół” pod uwagą „wysokość zostaw”.
    // W jeździe (24.12) nie: tam stopa to sposób pedałowania, a norma dotyczy kolana takiego, jakie jest — kolano 42° przy stopie −10° dostawało „27 mm w górę”, choć jest w normie.
    // rideFix — zdjęcie w bezruchu przeliczone na stopę z jazdy (analyze, ride): cała noga na dole liczy się wtedy z taką stopą — i jak w jeździe, bez przycinania do FOOT: ta stopa to
    // sposób pedałowania. Przycięta dawała inne siodło niż film tej samej osoby (stopa −8°, kolano 10°: „liczę przy −2°, kolano 17°”)
    const rideFix = kb && kb.ride && per[kb.src] === legM ? kb.ride.to - kb.ride.foot : 0;
    const ftM = by.foot, footIs = ftM ? ftM.value : null, footFix = cfg.dynamic !== true && legM && kb && !kb.ride && ftM && !kb.est && !ftM.est && per[kb.src] === legM && ftM.src === kb.src && legM.kneeIfFoot ? clamp(footIs, FOOT[0], FOOT[1]) - footIs : 0;
    const legs = new Map();
    const legAt = (su, sb) => {
      const key = su + ',' + sb; if (legs.has(key)) return legs.get(key);
      const Q = legM.Q, k = legM.mm, H = add(Q.hip, mul({ x: seat.x * su - sb, y: seat.y * su }, 1 / k));
      const b6 = legM.legAt(180, H, rideFix), f3 = legM.legAt(90, H); let near = null; const tops = [];
      for (let d = 300; d <= 400; d += 2) { const r = legM.legAt(d, H); tops.push(r.knee); if (!near || r.reach < near.reach) near = r; }
      const n6 = footFix ? legM.legAt(180, H, rideFix + footFix) : b6;
      const o = { H, kneeBottom: b6.over ? (kb && kb.ride ? 0 : null) : b6.flex, kneeBottomN: n6.over ? (kb && kb.ride ? 0 : null) : n6.flex, // stopa z jazdy przy za wysokim siodle: noga prosta
        kneeTop: near.flex, kops: (f3.knee.x - f3.pedal.x) * k, tops };
      legs.set(key, o); return o;
    };
    const t0 = armM ? armM.v.torso : (by.torso ? by.torso.value : 45);
    // norm — ręce z łokciem w normie i stopa w typowym ułożeniu (do decyzji); bez — jak na zdjęciu (wartości „po zmianach” do wglądu)
    const model = (x, norm, hand) => {
      const o = {}, a0 = hand ? hand(...x) : arm ? arm(...x) : null, a = norm && armN ? armN(...x) : a0;
      if (a) Object.assign(o, a);
      if (legM) { const l = legAt(x[0], x[1]); o.kneeBottom = norm ? l.kneeBottomN : l.kneeBottom; o.kneeTop = l.kneeTop; o.kops = l.kops;
        const S = add(l.H, mul(dir(a ? a.torso : t0), 100)); o.hipTop = Math.min(...l.tops.map(K => angle(S, l.H, K))); }
      return o;
    };
    const zero = [0, 0, 0, 0], base = model(zero), baseN = model(zero, true);
    const hold = !!(arm && !st.aero && by.elbow && by.elbow.value >= elbowFull(by.elbow.range)); // prawie proste ręce
    const reach = arm && !st.aero && by.elbow && by.elbow.range ? armReserve(dist(armM.Q.shoulder, armM.Q.elbow), dist(armM.Q.elbow, armM.Q.wrist), dist(armM.Q.shoulder, armM.Q.wrist), by.elbow.range) * armM.mm : null; // zapas rąk do przodu (mm)
    // Co oceniam: kąty z zakresem i wagą, które model umie przeliczyć. Łokieć i bark do łokcia nie wchodzą do rachunku; tułów, biodro, bark do nadgarstka i kolano
    // na dole — przy łokciu i stopie w normie (v0: wartość do decyzji przed ruchem).
    const terms = [];
    for (const id of ['kneeBottom', 'kneeTop', 'hipTop', 'kops', 'torso', 'shoulderWrist']) {
      const m = by[id], mmK = id === 'kops'; if (!m || !m.range || !m.w || base[id] == null) continue;
      // przód–tył tylko z pomiaru przy 3:00 ze sprawdzoną osią pedału i nie z klatek z jazdy: tam biodro z jednej klatki przesuwa kolano przy 3:00 o
      // 1–2 cm (klatki z filmu 7: −63 mm z biodrem z klatki, −32 mm ze wspólnym, a z całego filmu −53 mm) — tylko do wglądu
      if (mmK && (m.est || m.approx || !st.kops || cfg.dynamic)) continue;
      terms.push({ id, m, leg: LEG_IDS.includes(id), lead: true, lo: m.range[0], hi: m.range[1], side: m.range[2] || 0, v0: m.value + (baseN[id] - base[id]), db: m.db0, w: m.w * (mmK ? 1 / MM_PER_DEG : 1), pm: m.pm || 0, slack: mmK ? m.db0 : 0 });
    }
    if (!terms.length) return null;
    // Kiedy siodła nie ruszam, choć model umiałby coś policzyć (audyt 23.12): nie wiadomo, czy to bezruch, czy jazda (normy kolana różnią się o 8°);
    // zdjęcia z pedałem na dole i u góry nie pasują do siebie; nie ma kolana na dole — z samego kolana u góry albo nad pedałem wychodziło 37–40 mm w
    // górę i noga prosta; pozycja wygląda na aero w stylu szosowym (wtedy tylko bez przodu–tyłu).
    const seatWhy = !legM ? 'model' : split ? 'mode' : said('legfit') ? 'legfit' : !terms.some(t => t.id === 'kneeBottom') ? 'knee' : null;
    // Podłokietniki tylko w pionie, tak jak na filmie: sięgu na lemondce nie mierzy żadna norma, a rachunek składał ramię pod klatkę piersiową (80 mm do tyłu dla 10° biodra)
    const lock = [!!seatWhy, !!seatWhy || said('style') || !terms.some(t => t.id === 'kops'), !arm || !!st.aero, !arm];
    let at = null, mN = null, mS = null; // model liczę raz na ruch, dla wszystkich kątów naraz
    const value = (t, x, seen) => { if (at !== x) { at = x; mN = mS = null; } const q = seen ? mS || (mS = model(x)) : mN || (mN = model(x, true)); return t.m.value + (q[t.id] - base[t.id]); };
    // stopa z jazdy, przy której noga nie sięga pedału nawet po opuszczeniu siodła do granicy: wszędzie 0°, więc rachunek nie widzi poprawy i mówiłby „zostaw”
    const down = [-FP.PLAN.lim[0], 0, 0, 0], prosta = !!(kb && kb.ride) && !lock[0] && base.kneeBottom === 0 && model(down, true).kneeBottom === 0;
    // force, hint — ruch i podpowiedź ustalone przez podwójne sprawdzenie w lustrze (to, co potwierdzają oba przebiegi)
    const noHint = { saddle: !!footFix || (cfg.dynamic === false && !(kb && kb.ride)) }, plan = (force, bar) => FP.solve({ terms, value, lock, hold, reach, force, confirmed: cfg.hint || null, noHint: Object.assign({ bar }, noHint) }); // bez podpowiedzi z kolana przeliczonego na typowe ułożenie stopy
    let R = plan(cfg.force ? cfg.force.map((v, j) => lock[j] ? 0 : v) : prosta ? [down[0], 0, null, null] : null, false), near = null;
    // near: kierownica na granicy normy. Ruch wyszedł, ale kąty, które poprawia, są najwyżej 4° poza normą (DEADBAND.photo), a prawie tyle myli się zdjęcie. Kierownica wtedy stoi, a ten ruch zapamiętuję, żeby strona
    // mogła poprosić o film i powiedzieć, co by wyszło. Gdy ruch poprawia choć o 1° kąt, który jest dalej niż 4°, zostaje cały. Kąt dalej, którego i tak nie poprawia (bark do nadgarstka, gdy ręce są prawie proste), nic tu
    // nie zmienia: inaczej łokieć 163° dawałby milimetry, a 167° na tym samym rowerze „na granicy”. Ruch wstrzymany przez odbicie w lustrze (force) to też granica: jeden przebieg jest na niej, drugi tuż za nią.
    const stop = !!cfg.force && !lock[3] && !R.move[2] && !R.move[3], seatAt = [R.move[0], R.move[1], 0, 0], Y = stop ? plan([seatAt[0], seatAt[1], null, null], true) : cfg.force ? null : R;
    if (Y && (Y.move[2] || Y.move[3]) && terms.some(t => !t.leg && t.m.db > t.m.db0)) {
      const late = terms.filter(t => !t.leg && t.far(value(t, seatAt))), edge = late.filter(t => excess(value(t, seatAt), t.m.range, '°', 0) <= t.m.db); // far (plan.js) pomija bark do nadgarstka przy prostych rękach
      if (stop || (edge.length && late.every(t => edge.includes(t) || t.raw(value(t, seatAt)) - t.raw(value(t, Y.move)) < 1))) {
        near = { x: Y.move, out: (edge.length ? edge : late).map(t => ({ id: t.id, value: value(t, seatAt), range: [t.lo, t.hi] })) }; R = plan(seatAt, true); // na granicy bez drugiej podpowiedzi w milimetrach
      }
    }
    const x = R.move, both = R.hint && x.map((v, j) => v + R.hint[j]);
    // now / after — z łokciem jak teraz (to zobaczysz na zdjęciu po zmianie); norm — wartości do decyzji przy łokciu w normie
    const mod = model(x), modN = model(x, true), now = {}, after = {}, nowN = {}, afterN = {};
    // Zapowiedź „po zmianie”: w jeździe kolano zmienia się tylko o część tego, co wychodzi z geometrii (FP.RESP); w bezruchu o całość. Milimetrów to nie zmienia.
    const still = cfg.dynamic === false && !(kb && kb.ride), resp = id => still ? 1 : FP.RESP[id] || 1;
    for (const t of terms) { now[t.id] = t.m.value; after[t.id] = t.m.value + resp(t.id) * (mod[t.id] - base[t.id]); nowN[t.id] = t.v0; afterN[t.id] = t.v0 + resp(t.id) * (t.m.value + (modN[t.id] - base[t.id]) - t.v0); }
    for (const id of ['kneeTop', 'shoulderWrist', 'shoulder', 'elbow']) if (!(id in now) && by[id] && mod[id] != null && base[id] != null) { now[id] = by[id].value; after[id] = by[id].value + resp(id) * (mod[id] - base[id]); }
    // Siodło nad kierownicą po ruchu: rośnie, gdy kierownica idzie w dół. Bez tego „~5 mm” obok „31 mm w dół” właściciel odczytał jako −25, czyli poza normą (24.12.2026). W tri ruszają się podłokietniki, a nie kierownica.
    const dropAt = q => by.drop.value + seat.y * q[0] - (st.aero ? 0 : q[3]); if (by.drop) { now.drop = by.drop.value; after.drop = dropAt(x); }
    // łokieć prawie prosty, a model go nie zmienia (ugięcie to wybór zawodnika): rada — ugnij łokcie albo kierownica 10 mm bliżej
    const elbowTip = !!(arm && !st.aero && after.elbow != null && after.elbow >= elbowFull(by.elbow && by.elbow.range) && x[2] > -5), mv = q => ({ su: q[0], sb: q[1], bf: q[2], bu: q[3] });
    // list — ruch i podpowiedź jako liczby (mirror.js); geo — kąty po ruchu z samej geometrii (bez FP.RESP); reach — zapas rąk (mm), na którym stanęła kierownica
    // moveTo — kąty po dowolnym ruchu [siodło w górę, do tyłu, kierownica do przodu, w górę] i przy ugięciu łokcia e (null — jak na zdjęciu): z tego liczy przymiarka strzałkami (play.js), tym samym wzorem co „po zmianie”
    const moveTo = (q, e) => { const m = model(q, false, e != null && bend ? bend(e) : null), a = {}; for (const id of Object.keys(now)) if (m[id] != null && base[id] != null) a[id] = now[id] + resp(id) * (m[id] - base[id]);
      if (by.kops && by.kops.value != null && m.kops != null) a.kops = by.kops.value + m.kops - base.kops; if (by.drop) a.drop = dropAt(q); return a; };
    return { moveTo, seat: { x: seat.x, y: seat.y }, elbowTip, armsLock: R.armsLock, reach: R.atReach ? reach : null, move: mv(x), list: [x, R.hint || zero], now, after,
      near: near && (() => { const m = model(near.x), a = {}; for (const id of BAR_ANG) if (id in now && m[id] != null && base[id] != null) a[id] = now[id] + m[id] - base[id]; if (by.drop) a.drop = dropAt(near.x); return { move: mv([0, 0, near.x[2], near.x[3]]), out: near.out, after: a }; })(), geo: Object.fromEntries(terms.map(t => [t.id, value(t, x, true)])),
      penaltyNow: R.penaltyNow, penalty: R.penalty, terms: terms.map(t => t.id),
      norm: eNorm != null ? { elbow: eNorm, now: nowN, after: afterN } : null,
      foot: footFix && nowN.kneeBottom != null ? { value: footIs, to: footIs + footFix, now: nowN.kneeBottom, after: afterN.kneeBottom } : null, // kolano na dole przy typowym ułożeniu stopy
      better: both ? (() => { const m = model(both), a = {}; for (const id of Object.keys(after)) if (m[id] != null && base[id] != null) a[id] = now[id] + resp(id) * (m[id] - base[id]); if (by.drop) a.drop = dropAt(both);
        const g = q => q ? q.map(e => Object.assign({}, e, { after: e.now + resp(e.id) * (e.after - e.now) })) : null; return { move: mv(R.hint), saddle: g(R.gains.saddle), bar: g(R.gains.bar), after: a }; })() : null, // nieobowiązkowa podpowiedź: ruch ponad werdykt, co przybliża do środka normy i kąty po niej
      out: R.out.map(t => t.id), atLimit: R.atLimit, locked: { height: lock[0], fore: lock[1], bar: lock[3], why: seatWhy }, legFrom: legM ? per.indexOf(legM) : null, armFrom: armM ? per.indexOf(armM) : null, cost: R.cost };
  }

  // ── przykład: sylwetka na rowerze szosowym zbudowana z wymiarów (do pokazania strony bez zdjęcia i do testów) ──
  // o: { crankDeg, torso, saddleH, saddleX (przesunięcie siodła do tyłu względem kąta 73,5°), stem, spacers, facing, scale (px/mm) }
  function demo(o) {
    o = Object.assign({ crankDeg: 175, torso: 36, saddleH: 672, saddleX: 0, stem: 120, spacers: 10, facing: 1, scale: 0.5, crank: 172.5, thigh: 425, shank: 430, trunk: 505, arm: 300, forearm: 265 }, o);
    const R = 339, head = 73, B = { bb: { x: 0, y: 0 } };
    const sad = add(mul(dir(180 - 73.5), o.saddleH), { x: -o.saddleX, y: 0 });
    B.saddleBack = add(sad, { x: -135, y: 0 }); B.saddleNose = add(sad, { x: 135, y: -4 });
    const us = { x: -Math.cos(head / DEG), y: Math.sin(head / DEG) };
    B.stemBase = add({ x: 392, y: 580 }, mul(us, o.spacers));
    B.bar = add(B.stemBase, mul(dir(90 - head - 6), o.stem));
    B.pedal = mul({ x: Math.sin(o.crankDeg / DEG), y: Math.cos(o.crankDeg / DEG) }, o.crank);
    // stopa: kostka za i nad osią pedału, palce lekko w dół
    const ft = footTilt(o.crankDeg, o.ride) + (o.foot || 0); // foot: dodatkowe opuszczenie palców (stopnie); ride: stopa obraca się jak w jeździe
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
    const w = 1000, h = 880, ox = o.facing > 0 ? 420 : w - 420, oy = 715, pts = {}, px = q => ({ x: ox + o.facing * q.x * o.scale, y: oy - q.y * o.scale });
    for (const k in B) pts[k] = px(B[k]);
    return { w, h, pts, wheels: [px({ x: -404, y: 70 }), px({ x: 588, y: 70 })], wheelPx: R * o.scale, headPx: 62 * o.scale }; // koła są tylko do narysowania
  }

  const FIT = { NAME, low, leg, footTilt, CAM, camSlack, camYaw, rangesFor, armAt, zoneOf, EV, EV_SAY, ELBOW_FULL, elbowFull, armReserve, WEIGHTS, weightOf, DEADBAND, LEG_ANG, BAR_ANG, excess, pedalCircle, POSE_ANKLE, POSE_SOLE, sole, STYLES, DEFAULTS, SIDE_PTS, FRONT_PTS, PHASES, fromPose, guessBike, saddleAt, pedalAt, legMm, sideMetrics, frontMetrics, analyze, demo, phaseOf, clock, angle, dist, median, N };
  if (typeof module !== 'undefined' && module.exports) module.exports = FIT; else root.FIT = FIT;
})(typeof self !== 'undefined' ? self : this);
