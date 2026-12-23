# Ironroad

Pulpit treningowy pod triathlon: plan dnia, jedzenie, regeneracja, waga i forma — liczone z danych
[Intervals.icu](https://intervals.icu). Statyczna strona bez serwera i bez kroku budowania.

## Uruchomienie

**GitHub Pages:** Settings → Pages → *Deploy from a branch* → gałąź z tym kodem, katalog `/ (root)`.
Strona pojawi się pod `https://<użytkownik>.github.io/sport/`.

**Lokalnie:** `python3 -m http.server` w katalogu repo i `http://localhost:8000`.

Bez klucza API strona działa w **trybie demo** (fikcyjny sportowiec, dane generowane w przeglądarce).

## Swoje dane

1. ⚙ **Ustawienia → Połączenie z Intervals.icu** — wklej klucz API
   (Intervals: Settings → Developer Settings → API Key).
2. ⚙ **Ustawienia → Plik prywatny** — wczytaj `ironroad-prywatne.json` ze swoimi stałymi
   (cele wagi, start, FTP, tętna, dni wolne) i historią Bliźniaka.

Jedno i drugie robisz raz na przeglądarkę (osobno w telefonie i na komputerze).

### Prywatność

- Klucz API, stałe i dane z Intervals zostają w `localStorage` przeglądarki. Do repozytorium nie trafia nic osobistego —
  w `js/config.js` leży tylko przykład.
  Jedyny wyjątek to historia bike fittingu w `fit/history/`: same kąty i notatki o ustawieniu roweru, bez nagrań i zdjęć
  (świadoma decyzja — patrz „Film przez Claude'a zamiast na tablecie”).
- Strona łączy się wyłącznie z `intervals.icu` (wymusza to nagłówek Content-Security-Policy w `index.html`);
  nie ma zewnętrznych skryptów, czcionek ani analityki.
- „Zapisz” na karcie Jedzenie to jedyne miejsce, które coś zapisuje w Intervals (makro dnia w wellness).

## Jak to czytać

Strona otwiera się na **odprawie** — jednej kartce, która zaczyna od decyzji, a nie od stanów:

1. **Trening** — co dziś i jak (rada łączy plan z regeneracją), co jutro, ile zostało w tygodniu.
2. **Jedzenie** — ile zostało do celu dnia; tu też wpisuje się makro.
3. **Wymaga uwagi** — tylko to, co odbiega: każdy model strony ma jedno pytanie kontrolne
   (dostępność energii, regeneracja, prognoza wagi na termin, dług tygodnia, obciążenie, plan na 4 tygodnie,
   forma względem ścieżki, ciągłość, kompletność ważeń i jedzenia). Odpowiedź „źle” trafia na listę z powodem,
   zaleceniem i odesłaniem do karty z danymi; odpowiedź „dobrze” — do jednego wiersza „sprawdzone, w normie”.
   Gdy lista jest pusta, odprawa mówi tylko: „Nic. Rób plan.”
4. **Czy zdążę** — dwa cele z terminem: waga (stan → prognoza na termin) i start (forma względem ścieżki).

Wykresy i tabele (**Dzień, Waga, Tydzień, Sezon, Bliźniak**) są warstwą dowodów: wchodzi się do nich z odprawy,
gdy trzeba sprawdzić, skąd wzięła się liczba albo ostrzeżenie. Kropki przy zakładkach powtarzają wynik tych samych kontroli.

## Pliki

| Plik | Rola |
|---|---|
| `index.html` | szkielet strony i kart |
| `css/ironroad.css` | style: odprawa + komponenty kart |
| `js/config.js` | przykładowe stałe (nadpisywane plikiem prywatnym) |
| `js/ir.js` | modele: waga, energia, regeneracja, plan vs wykonanie, prognozy — czyste funkcje |
| `js/store.js` | dane: API Intervals, pamięć podręczna, zapis jedzenia |
| `js/demo.js` | generator danych trybu demo |
| `js/app.js` | odprawa (kontrole i decyzje), karty Dzień / Waga / Tydzień / Sezon, nawigacja, ustawienia |
| `js/twin.js` | Bliźniak: model formy i masy, symulator startu |
| `vendor/d3.min.js` | D3 v7 (licencja ISC, `vendor/d3.LICENSE`) |

### Stałe (`ironroad-prywatne.json` → `config`)

Te same klucze co w `js/config.js`: `SEASON`, `PRE`, `ACTS_FROM`, `W_START`, `GOAL`, `RACE`, `RACE_SIM`, `HR_MAX`,
`FTP_BIKE`, `FFM`, `EA_*`, `PROT`, `FAT`, `PAL`, `HOME`, `OFF`, `MARKS`, `PHASES`… Zmiana = edycja pliku i ponowne
wczytanie w ustawieniach (albo eksport → edycja → import).

### Bliźniak bez Stravy

Poza Claude nie ma konektora Stravy, więc „Odśwież historię” buduje historię tylko z Intervals (ostatnie 365 dni).
Dłuższą historię (ze Stravy) wczytuje się z pliku prywatnego (`twin`).

## Trasy — planowanie tras (`/trasy/`)

Druga strona w tym samym repo: mapa do układania tras rowerowych i biegowych. Też statyczna, bez serwera;
trasy liczy w przeglądarce własny silnik na danych [OpenStreetMap](https://www.openstreetmap.org/copyright).

- **Tryby:** rower albo bieg. W *Opcjach trasy* suwak **Nawierzchnia** od asfaltu do terenu: rower na *tylko asfalt*
  wyklucza grunt i szuter (kostka i bruk mocno karane), na *teren* jedzie drogami leśnymi i polnymi, szutrami i ścieżkami
  (asfalt tylko jako łącznik), pośrodku miesza oba profile; bieg — od asfaltu i chodników do ścieżek w terenie.
  Suwak **Rodzaj dróg** od głównych (krajowe i wojewódzkie tanieją) do bocznych (omija ruchliwe).
- **Trasa:** klikasz punkty, linia idzie drogami; punkty da się przeciągać, klik w linię wstawia nowy.
  *Nie powtarzaj dróg* sprawia, że powrót idzie inną drogą.
- **Pętla:** start + dystans + kierunek (8 kawałków „tortu", środek — dowolny kierunek) → trzy pętle naraz na mapie, każda
  w swoim kolorze; klik w pętlę (na mapie albo na liście) pokazuje ją z rodzajami dróg, ponowny klik wraca do wszystkich.
- **Moje ślady** (w Opcjach trasy): import z Intervals.icu (ten sam klucz API co pulpit) i z plików GPX; mapa cieplna; warstwa dróg,
  którymi jeszcze nie jechałeś; suwak *Nowe drogi* prowadzi trasy po nieznanym (albo po znanym).
- **Przewyższenie:** suwak *płasko* (średnie nachylenie trasy, czyli podjazdy ÷ dystans, do 0,5%) · *domyślne* (bez wysokości) · *pagórki* (0,5–1%) · *górzysto* (ponad 1%). Wysokości węzłów z kafli Terrarium (tylko w obszarze trasy, z12 ≈ 23 m,
  dla dużych pętli rzadziej); każda droga dostaje mnożnik kosztu wg nachylenia (zawsze ≥ 1, więc A* zostaje poprawny),
  a pętle — karę za wyjście poza wybrany przedział. Wynik pokazuje średnie nachylenie trasy i każdego wariantu pętli.
- **Mój styl:** porównuje drogi, którymi jeździsz, z tymi, które są w okolicy; *Po mojemu* używa tego przy układaniu.
- **Wynik:** dystans, przewyższenie i profil, czas, udział nowych dróg, pasek nawierzchni; eksport **GPX**, zapis w przeglądarce.

Z czym się łączy (lista jest w nagłówku CSP w `trasy/index.html`): kafle mapy (OpenStreetMap, CyclOSM, zdjęcia Esri),
gotowa mapa dróg z gałęzi `osm-data` tego repozytorium (przez raw.githubusercontent.com), Overpass API (drogi spoza
gotowej mapy), kafle wysokości Terrarium (AWS Open Data), wyszukiwarka Photon, Intervals.icu. Ślady, trasy i ustawienia
zostają w przeglądarce; drogi — w IndexedDB.

**Wersja plików.** Po zmianie czegokolwiek w `trasy/` podbij `VER` w `trasy/js/app.js` i `?v=` w `trasy/index.html` —
GitHub Pages pozwala przeglądarce trzymać pliki 10 minut, a stary silnik z nową stroną potrafi się zaciąć.

**Mapa dróg.** Publiczne serwery Overpass bywają przeciążone, więc sieć dróg jest budowana z góry: workflow
`.github/workflows/trasy-osm.yml` raz w miesiącu pobiera wycinek OSM z download.geofabrik.de (domyślnie cała Polska),
skrypt `trasy/tools/build-tiles.js` tnie go na kafle (~12 × 12 km, zwarty format binarny + gzip) i workflow publikuje
je na gałęzi `osm-data` (jeden commit, bez historii). Inne regiony: *Actions → Trasy: mapa dróg → Run workflow*
i lista regionów Geofabrik, np. `europe/poland europe/germany/sachsen`. Obok pełnych kafli powstaje warstwa
*głównych dróg* (krajowe … gminne, drogi rowerowe, drogi polne z asfaltem; kafle ~48 km): długa trasa szosowa
bierze pełną mapę tylko ~5 km wokół punktów, a pomiędzy jedzie po głównych drogach — 200 km to kilkanaście kafli. Poza gotową mapą i w pasie przy jej granicy
strona pyta Overpass (a gdy ten nie odpowiada, bierze to, co jest w gotowym kaflu).

Aktywności, które Intervals ma tylko ze Stravy, nie są dostępne przez API — te trzeba wczytać z plików GPX
(Strava → *Eksport danych* albo pojedynczo *Eksportuj GPX*).

| Plik | Rola |
|---|---|
| `trasy/index.html`, `trasy/css/trasy.css` | strona i style (kolory i motyw z `css/ironroad.css`) |
| `trasy/js/core.js` | silnik: tagi OSM → profile, graf, A*, pętle, „gdzie już byłem" — czyste funkcje |
| `trasy/js/worker.js` | worker: drogi z gotowej mapy albo z Overpass, pamięć podręczna, liczenie tras poza wątkiem strony |
| `trasy/tools/build-tiles.js` | budowa gotowej mapy dróg z danych OSM (uruchamia workflow `trasy-osm.yml`) |
| `trasy/js/hist.js` | ślady: Intervals, GPX, mapa cieplna |
| `trasy/js/elev.js` | wysokości i profil |
| `trasy/js/app.js` | mapa, edycja trasy, panel |
| `trasy/js/idb.js` | IndexedDB |
| `trasy/vendor/leaflet/` | Leaflet 1.9.4 (licencja BSD-2, `LICENSE` obok) |
| `trasy/test/` | testy silnika na sztucznej siatce ulic: `node trasy/test/core.test.js` |

## Bike fit — pozycja na rowerze ze zdjęć (`/fit/`)

Trzecia strona w tym samym repo. Wrzucasz zdjęcia z boku i z przodu (kilka naraz), strona nanosi punkty i linie,
liczy kąty i długości i podpowiada, co zmienić w siodle (wysokość, przód–tył) i kierownicy (dalej–bliżej, wyżej–niżej) — zależnie od stylu jazdy. O korbie, mostku i blokach nie radzi.
Wszystko dzieje się w przeglądarce: zdjęcia nigdzie nie są wysyłane (CSP pozwala łączyć się tylko z własnym adresem strony).
Strona to szybki podgląd ze zdjęć; film z jazdy analizuje Claude (skill `bikefit-film`, niżej) — strona filmów nie przyjmuje.

- **Zdjęcia:** z boku z pedałem na dole, korbą poziomo i pedałem u góry oraz z przodu. Strona sama rozpoznaje bok / przód,
  a z suportu i środka pedału — położenie korby; każdy pomiar bierze z właściwego ujęcia. Gdy jest jedno ujęcie
  z boku, kolano w sąsiednich położeniach korby szacuje (oznaczone `~`) — tylko ze sprawdzonego suportu i pedału, najwyżej
  o 1/3 obrotu; wynik bez sensu nie jest pokazywany wcale. Ujęcie z pedałem z tyłu (ok. 9:00) jest rozpoznawane osobno:
  kąt kolana jest z niego tylko pokazywany, a wyprostu na dole strona z niego nie szacuje.
  Zdjęcia w jednym zestawie są sprawdzane między sobą: między pedałem u góry a na dole noga wydłuża się o ok. dwie
  długości korby — gdy z kątów kolana wychodzi wyraźnie co innego (częste na rozmytych klatkach z filmu), strona
  nie zaleca zmiany siodła, tylko prosi o sprawdzenie zdjęć; zdjęcie, na którym model pozy zwinął sylwetkę, nie trafia
  do pomiarów. Gdy łokieć jest już prawie prosty (od 165°), strona nie zaleca kierownicy dalej (ruch w górę albo w dół zostaje); w dolnym chwycie ugięty
  łokieć nie jest błędem kierownicy (zakres łokcia 110–168°, barku 55–92°). Gdy do zakresów brakuje kilkunastu
  centymetrów, podaje kierunek i pierwszy krok, a nie całą liczbę. W trybie „Trenażer bez kół” przesunięcie kierownicy
  nie jest przeliczane na długość mostka.
- **Punkty:** stawy znajdują dwa modele pozy — MediaPipe Pose (bark) i RTMPose (łokieć, nadgarstek, kolano, kostka, but; `fit/js/limbs.js`),
  biodro wychodzi z położeń kolana na wszystkich zdjęciach, a koła — z wykrywania okręgów (`fit/js/detect.js`). Resztę roweru strona
  proponuje sama: suport z typowej długości tylnych widełek, środek pedału pod przodem stopy, siodło pod biodrem na linii rury
  podsiodłowej, mostek przy dłoniach. Suport poprawia potem według tarczy albo osłony tarczy: szuka okręgu w pobliżu
  propozycji i bierze jego środek (przerywane kółko wokół suportu). Przy co najmniej trzech zdjęciach z boku o tych samych
  wymiarach (statyw) szuka na medianie zdjęć — nogi są na każdym gdzie indziej, więc znikają; wtedy też promień korby to
  mediana odległości suport–stopa, a pedał leży na tym okręgu w kierunku stopy. Propozycje to puste kółka z dokładnością kilku centymetrów: dobre się zatwierdza
  („Dobrze" nad zdjęciem, „Wszystkie dobrze" pod listą punktów), złe przeciąga; niesprawdzone idą za poprawkami innych punktów, a wymiary z nich mają `~`.
  Sprawdzone punkty roweru przenoszą się na pozostałe zdjęcia z boku o tych samych wymiarach (aparat na statywie).
- **Poziom i skala:** poziom to linia osi kół, skala — promień koła z oponą (w zapasie długość korby), więc wyniki są
  w milimetrach i nie zależą od przechyłu aparatu ani od tego, w którą stronę stoi rower.
- **Trenażer bez kół / rower stacjonarny:** osobne ustawienie. Punktów kół wtedy nie ma, poziom to krawędź zdjęcia (aparat
  musi stać poziomo), skala — długość korby, a suport i pedał strona stawia pod stopą według położenia korby — suport,
  gdy widać tarczę albo jej osłonę, ze środka tarczy (spod stopy chybiał o ok. 4 cm do tyłu).
- **Style:** szosa wyścigowa, endurance, czasówka / triathlon, szosa z lemondką, MTB XC.
  Zakresy leżą w jednej tabeli `STYLES` na początku `fit/js/geom.js`.
  Na kierownicy szosowej wybiera się też **chwyt** ze zdjęcia: klamkomanetki, górny chwyt, dolny chwyt albo aero na klamkach
  (tabela `GRIPS`) — przesuwa on zakresy tułowia, barku i łokcia.
  Gdy na zdjęciu przedramiona leżą poziomo (pozycja aero), a wybrany jest styl szosowy, strona pyta o styl i daje
  przyciski zmiany — zamiast zalecać przebudowę kierownicy według złych zakresów.
- **Stopa i bloki:** strona mierzy pochylenie stopy (pięta → palce) na dole i u góry obrotu. Wysokość siodła ocenia z kolana i stopy razem: gdy stopa na dole jest poza typowym
  zakresem, przelicza kolano na typowe ułożenie stopy (uniesiona pięta zgina kolano, opuszczona prostuje) i dopiero to
  ocenia — potrafi więc wskazać za wysokie siodło przy kolanie „w normie” albo odradzić zmianę, gdy kolano wynika ze stopy.
  Położenie bloku jest tylko pokazywane (oś pedału w % długości buta, z pedału wskazanego na zdjęciu), bez zaleceń.
- **Zalecenia** idą w kolejności ustawiania roweru: siodło (wysokość z kąta kolana, przód–tył), kierownica
  (w milimetrach: do przodu / do tyłu, w górę / w dół; na lemondce — podłokietniki). Wszystko w pełnej wielkości
  z rachunku i naraz (co 5 mm) — potem nowe zdjęcie i korekty mniejszymi krokami. Pochylenie siodła, tor kolan i szerokość kierownicy to tylko obserwacje.
- **Zapis:** obraz PNG z liniami i raport tekstowy do schowka.

**Skąd zakresy.** Potwierdzone w badaniach: zgięcie kolana w dolnym położeniu korby, w badaniach podczas jazdy 30–40° (Ferrer-Roca i in. 2012;
Swart, Holliday 2019), a na zdjęciu w bezruchu o ok. 8° mniej, czyli 22–32° (Bini, Hume 2016; różnica 8 ± 5°),
zgięcie łokcia ok. 20° (Holliday, Swart 2021). Reszta — kąt tułowia, barku, biodra, wysokość kierownicy, tor kolan — to umowne
widełki fitterów; przeglądy literatury nie znajdują dla nich ustalonych zaleceń. Reguła „kolano nad osią pedału" nie ma podstaw
biomechanicznych i jest tylko wskazówką. Kąt kolana zależy od ułożenia stopy (Millour i in. 2020), a narzucona praca kostki
pogarsza sprawność (Cannon i in. 2007); dla położenia bloku przód–tył badania nie znajdują optimum (Van Sickle, Hull 2007;
Paton 2009; przegląd Husband i in. 2024), a dla luzu bloku, klinów i rozstawu pedałów dowody są słabe — stąd brak zaleceń. Strona oznacza każdy zakres jako *badania* albo *praktyka*; czerwoną ocenę w zaleceniach
dają tylko te pierwsze. Jedno płaskie zdjęcie ma dokładność rzędu 3–5° i ok. 1 cm — to punkt wyjścia, nie diagnoza.

**Normy (zatwierdzone przez właściciela 22–23.12.2026).** Punkt wyjścia: zestawienie 22 źródeł (literatura, fitterzy, aplikacje). 23.12 audyt, czy normy
nie przeczą sobie nawzajem, na modelu 8000 typowych sylwetek i na silniku strony. Noga i łokieć mają odtąd te same normy na każdym rowerze:

| podczas jazdy, na klamkach | szosa, MTB | tri | co było nie tak |
|---|---|---|---|
| kolano na dole | 33–43° (w bezruchu 25–35°) | tak samo | pięć zakresów dla jednego stawu; w badaniu 36 kolarzy szosowych i 19 czasowych (Jongerius i in. 2022) różnicy nie było |
| kolano u góry | do 115° | tak samo | „do 112°” kłóciło się z kolanem na dole: obie normy naraz mogło spełnić ok. 60% sylwetek, teraz ok. 90%; dawało „siodło 17 mm w górę” dla filmów 4 i 5 |
| biodro u góry | od 45° | od 35° | to tułów + ok. 17°, więc zakres 55–65° liczył tułów dwa razy; w wyścigu ponad połowa normy tułowia była nieosiągalna |
| łokieć | 140–160° | 90–100° | wyścig 150–160° sam dawał „kierownica 23 mm w dół”, choć łokieć ma nie wpływać na wynik |
| kolano nad pedałem | −40…0 mm | bez normy | reguła umowna: siodło rusza dopiero ponad 20 mm poza normą (na zdjęciach było 10 i 28 mm do przodu) |
| bark do nadgarstka | szosa 80–90° | — | bez zmian |

Od stylu zależy tułów: endurance 40–50°, wyścig 30–45°, tri 15–25°, MTB 50–65° i 45–65°. Praca kostki do 30°, bark do łokcia tylko do wglądu. W innych
chwytach tułów i biodro schodzą o tyle samo (górny +6°, aero −8°, dolny −12°). Te same cztery klatki filmu 7 przed audytem dawały cztery różne rady
(w bezruchu i z jazdy, endurance i wyścig), po nim zawsze „zostaw”.

**Noga przy 6:00 i 3:00 z jednego zdjęcia.** Gdy zdjęcie jest w innym położeniu korby, silnik obraca pedał wokół suportu,
stopę jak u typowego kolarza i z długości uda i podudzia szuka kolana (`sideMetrics` → `est`, `ghost`). Strona rysuje tę nogę
przerywaną linią z opisem „6:00 · kolano ~43°” (korba pionowo w dół, 180°) i „3:00 · kolano +10 mm” (korba poziomo, z pionem
przez oś pedału), a kartę kąta na zdjęciu podpisuje „KOLANO TERAZ”.

**Mostek z obrazu.** Propozycja mostka z sylwetki (pod dłońmi) chybiała zwykle o 1–3 cm w dół. `detect.js → stem` szuka
górnej krawędzi mostka w okolicy propozycji (od 5 cm pod nią do 6 cm nad nią), prowadzi przez nią prostą odporną na kable i
palce, z dolnej krawędzi bierze grubość, a z tylnego końca — oś sterów (ok. 19 mm przed nim). Punkty kładzie na osi mostka.
Działa dla ciemnego i jasnego mostka; gdy krawędzi nie widać, zostaje propozycja.

**Zdjęcia na dole i u góry.** Sprawdzenie, czy kolano na dole i u góry pasują do jednej korby, liczy oczekiwane wydłużenie nogi
dla faktycznych położeń korby na obu zdjęciach (nie zakłada 6:00 i 12:00) i ostrzega dopiero poniżej −15% albo powyżej +20%.
Przerywana noga przy 6:00 i 3:00 pojawia się tylko wtedy, gdy takiego zdjęcia nie ma.

**Uczciwość pomiaru (21.12.2026, po przeglądzie).** Symulacja na silniku: przy punktach postawionych co do 1 cm idealnie
ustawiony kolarz dostawał fałszywą radę w 26% przypadków, przy 2 cm w 78%. Stąd:
- *bezruch czy jazda* nie ma wartości domyślnej — bez wyboru zakres kolana to 22–40° i strona pyta, gdy werdykt od tego zależy;
- odczyt ze zdjęcia zrobionego ponad 5° obok 6:00 / 3:00 / 12:00 jest przeliczany na dokładne położenie (`conv`), a szacunek
  z innego położenia korby działa tylko z bliska: kolano do 60°, kolano nad osią pedału do 45° (`EST_MAX`); rada o siodle
  przód–tył jest tylko z pomiaru przy 3:00;
- dla szacunku martwa strefa jest podwójna (4°); przy każdej liczbie jest ± (`UNCERT`, z filmu rozrzut między obrotami);
- na trenażerze bez kół skala z korby jest sprawdzana (noga 700–1000 mm, siodło 550–850 mm) — gdy się nie zgadza, strona
  pokazuje same kąty zamiast „siodła 933 mm”;
- biodro u góry z jednego zdjęcia to najciaśniejszy kąt w górnej części obrotu, nie kąt przy największym zgięciu kolana.

**But zamiast punktów stopy (skill, `shoe.py`).** Model pozy stawia kostkę, piętę i palce na ciemnym, rozmytym bucie
z błędem 5–8 cm, zależnym od miejsca w obrocie. `shoe.py` śledzi but jako sztywny szablon na wszystkich klatkach, z niego
bierze kostkę, piętę i palce, a oś pedału i suport — ze środka okręgu osi pedału (poziomo z tarczy na tle filmu). Film 5,
bez kliknięć: błąd palców 23 → 2 px, pięty 18 → 4 px, kostki 13 → 5 px; kolano na dole 33° → 43° (ręczna kalibracja
43–44°), kolano nad osią pedału −41 → −27 mm (kalibracja −20), suport 25 → 4 mm od wskazanego ręcznie, rozrzut toru
0,126 → 0,012; czas liczenia 42 → 29 s (tło liczone w tym samym przejściu). Gdy but nie odcina się od tła, skrypt wraca
do punktów modelu. Duży model pozy (`--model heavy`, pobierany do pamięci podręcznej) i kolano z długości odcinków są
tylko do prób — przesuwają łokieć i kolano względem wcześniejszych filmów.

**Drugi model pozy i biodro z kolana (23.12.2026, pytanie właściciela: „biodro, bark i nadgarstek/łokieć chyba nie są lepiej?”).** Nie były.
Niezależni agenci (AI, nie ludzie) wskazali każdy staw „w ciemno” na klatkach i zdjęciach, jedni w obrazie zwykłym, drudzy w odbitym, i z ich średnią
porównałem punkty silnika (pięć rund: ocena → poprawka → sprawdzenie na innym materiale). Od tej wersji:
- *łokieć, nadgarstek, kolano, kostka* — RTMPose (MMPose, Apache-2.0), wprost i w odbiciu: na stronie rtmpose-m z wagami 8-bitowymi (14 MB),
  w filmie rtmpose-l na ok. 4 klatkach na sekundę. Między nimi kolano prowadzi tor z kilku obrotów i ruch z MediaPipe z poprawką — wagi według tego,
  jak każdy sposób trafia w pominięte próbki;
- *biodro* — z kolana: udo jest sztywne, więc biodro to miejsce, od którego kolano jest w całym obrocie tak samo daleko (`limbs.js → hipFromKnee`,
  `limbs.py → hip_from_knee`; proporcja uda do podudzia 0,98 i biodro z obu modeli tylko pomagają wzdłuż uda). Model pozy stawiał je co chwyt
  gdzie indziej — na filmie 4 to samo siodło dawało kolano na dole 37, 41, 45 i 42°, teraz 42–43° w każdym chwycie;
- *stopa bez śledzonego buta* (zdjęcia, ciemny but w filmie) — pięta, czubek podeszwy i oś pedału z punktów RTMPose (`SOLE_RT`);
- *kostka, łokieć, nadgarstek* — przesunięte na oś stawu tam, gdzie model stale stawia je obok (kostka boczna, nadkłykieć, zgięcie przy dłoni; do 1 cm);
- *but na zdjęciach* — szablon szukany w ±15° od linii pięta–palce z RTMPose (przedtem ±30° od MediaPipe): obrót buta względem tego samego buta śledzonego na
  filmie do 3° (było do 14°), kąt korby do 2° (było do 7°).

| średni błąd punktu (mm) | bark | łokieć | nadgarstek | biodro | kolano | kostka | pięta | czubek buta |
|---|---|---|---|---|---|---|---|---|
| film, przedtem | 11 | 13 | 18 | 24 | 17 | 23 | 4 | 15 |
| film, teraz — ci sami oceniający | 11 | 7 | 8 | 9 | 21 | 6 | 4 | 3 |
| film, teraz — czterech innych | 8 | 8 | 5 | 6 | 7 | 9 | 7 | 7 |
| zdjęcia, przedtem | 10 | 21 | 13 | 25 | 21 | 24 | 21 | 21 |
| zdjęcia, teraz — ci sami oceniający | 10 | 10 | 7 | 12 | 15 | 4 | 7 | 9 |
| zdjęcia, teraz — czterech innych | 8 | 7 | 7 | 12 | 7 | 9 | 7 | 7 |

Pierwsi dwaj agenci ocenili 15 klatek filmu 4 i 11 zdjęć przed zmianą, czterej inni na koniec filmy 4, 5 i 7 i zdjęcia (31 obrazów, połowa w odbiciu).
Kolano pierwsi dwaj wskazywali 1–2 cm niżej (przy szparze stawu), ośmiu następnych — tam, gdzie stoi teraz.
Ten sam film w pełnym HD, w odbiciu i w małej kopii z komunikatora daje kąty zgodne do 1° i tę samą decyzję; ta sama klatka na stronie i w filmie —
kolano −1,3 ± 1,6°, biodro ± 1,1°, tułów ± 0,7°.

Strona zajmuje przez drugi model ok. 200 MB pamięci więcej. Gdyby telefon zamknął przez to kartę, następnym razem liczy samym MediaPipe i mówi o tym.

**Podwójne sprawdzenie w lustrze (22.12.2026, decyzja właściciela).** Odbity kolarz ma te same kąty, więc każda różnica między
zdjęciem a jego odbiciem to błąd pomiaru. Film sprawdza `lustro.js`, a stronę `app.js` („podwójne sprawdzenie w lustrze”) — tym samym
porównaniem i tymi samymi granicami (`mirror.js`: kąty 2°, noga na klatkach z jazdy 3°, kolano nad pedałem 10 mm, ruch 5 mm). Strona pokazuje
werdykt, zmiany i animację dopiero, gdy zgodzą się trzy rzeczy:
1. dwa spojrzenia modelu pozy na każde zdjęcie, wprost i w lustrze (do wyniku idzie średnia; granice w `TOL.look`);
2. całe liczenie powtórzone na odbitych zdjęciach: tarcza, but, kąty, ruch siodła i kierownicy;
3. animacja złożona ze zdjęć i z odbić: kolano w całym obrocie do 4°.

Gdy coś się nie zgadza, zamiast werdyktu jest „Popraw punkt” z nazwą punktu i numerem zdjęcia; po poprawce albo „Dobrze” wynik liczy się od
razu. Zgodne kąty przy różnych ruchach: wygrywa ruch, który wychodzi w obu przebiegach (`mirror.js → pick`), tak samo w filmie. Sprawdzenie wykryło
trzy błędy dopasowania buta na zdjęciach, wszystkie poprawione:
- *szablon buta* bywał inny na zdjęciu i na odbiciu (3 z 9 zestawów klatek filmu 7 różniły się o 4°) — teraz wynik to średnia ważona wszystkich
  dobrych dopasowań (`shoe.js → blend`), różnice do 1,4°;
- *komplet trzech zdjęć* (pedał z przodu, na dole, u góry) był odrzucany w 7 z 10 zestawów, bo promień korby porównywałem z odległością
  osłona–kostka; teraz ze skalą nogi. Animacja jest w 9 z 10 zestawów (było w 2), a kolano u góry o 2–3° bliżej wyniku z filmu;
- *sylwetka buta* zlewała się z drugą stopą i bywała obrócona o 20–30° (kolano na dole o 16° za mało) — gdy słabo układa się w okrąg, wygrywa
  szablon z krawędzi, jeśli pasuje lepiej.
Nagrania małe i rozmyte (854×480) zwykle zatrzymują się na „Popraw punkt” — tam oba spojrzenia modelu różnią się o 9–24°.

**Animacja obrotu (`ride.js`).** Strona i wynik z filmu rysują kolarza tym samym kodem: cała sylwetka w ruchu, kafelki z paskiem normy, na kącie
żółtym postój 3 s z żółtą ramką, na czerwonym 7 s z ramką i rekomendacją (`STOP`), pierwszy obrót bez postojów. Na stronie korba staje tak jak na
zdjęciu, zdjęcie się rozjaśnia, a linie idą przez jego punkty, żeby dało się wyłapać źle postawiony punkt. W małym oknie strony widać kolano i
ten kąt, na którym obraz stoi.

**Mostek (`detect.js → stem`).** Próg jest względny do kontrastu, wynik ma pewność `conf` (strona podmienia propozycję od
`STEM_CONF` = 0,5), a krawędź skóry (przedramię nad kierownicą) jest odrzucana. W skillu szuka na tle filmu bez kolarza.

**Jedna decyzja, całość naraz (21.12.2026, decyzja właściciela).** Zamiast kroków 5–10 mm i czekania z kierownicą na
siodło podajemy od razu tyle, ile wychodzi z rachunku, dla siodła i kierownicy jednocześnie; korekty mniejszymi krokami
są po nowym filmie albo zdjęciu. Strona i „Wynik z rachunku" (`motion.js`) liczą jednym strzałem: siodło do 30% w głąb
zakresu kolana, kierownica do celu z `cockpit()`, co 5 mm. Liczby do przestawienia z filmu daje `simulate.py` —
estymacja łączna na modelu 2D wszystkich pozycji, krok po kroku co 1 mm: w każdym kroku sprawdza ruch siodła i kierownicy
i bierze ten, który najbardziej poprawia ważony wynik we wszystkich chwytach (klamki ×1, reszta ×0,5), aż nic nie pomaga.
Wspólne reguły: kolano „na dole” to korba pionowo w dół (6:00), łokieć od 165° kasuje tylko ruch kierownicy do przodu,
zamknięte biodro kasuje ruchy w dół i do przodu i ciągnie kierownicę w górę, dopóki tułów ma zapas. Film 5: siodło
18 mm w górę i 12 mm do przodu, kierownica 80 mm w górę (granica modelu) i 17 mm do przodu. Edytor punktów (`editor.py`)
pokazuje ten werdykt nad klatkami.

**Strona: estymacja łączna (`geom.js → estimate`, `R.plan`).** To samo co `simulate.py`, ale z modelu ze zdjęć: noga
z kinematyki dwóch odcinków przy pedale obracanym wokół suportu (biodro przesuwa się z siodłem), ręce — tułów obraca się
wokół biodra za dłońmi, łokieć zostaje ugięty jak teraz. Co 1 mm sprawdza ruchy siodła i kierownicy, bierze najlepszy
i liczy od nowa (limit 40 / 30 / 80 / 80 mm). Siodło przód–tył tylko przy kolanie nad osią pedału zmierzonym przy 3:00,
kierownica do przodu odpada przy łokciu od 165°, kąty w zakresie nie dryfują ku granicy. Werdykt na stronie pokazuje
tylko „Siodło” i „Kierownica” w milimetrach; kąty po zmianach, to, co zostaje poza zakresem, i etapy liczenia są
w „Szczegółach”. Na paskach w pomiarach i na kartach przy łukach gruba ciągła kreska to stan teraz, cienka przerywana —
po zmianach z werdyktu; żółty cel przy dłoniach pokazuje miejsce z estymacji.

**Trzy zasady estymacji po przeliczeniu filmu 5 (22.12.2026; `geom.js → estimate` i `simulate.py` tak samo).**
1. Kolano na dole pilnuje wysokości siodła: siodło w górę dla kolana u góry nie wpycha kolana na dole w brzeg normy (30% szerokości),
   a martwa strefa działa tylko po stronie, po której kąt już wyszedł. Film 5: było 28 mm w górę i kolano 31° (norma 33–43°), jest 18 mm i 36°.
2. Bez zbędnych ruchów: ruch, bez którego wynik jest prawie tak samo dobry (`PLAN.little`), odpada — film 5: siodło 11 mm do tyłu dla 0,3°.
   Na większy zamieniam go tylko, gdy kąty są po nim wyraźnie bliżej normy (23.12). Ruch poniżej 5 mm to „zostaw”, a reszta liczy się wtedy
   od nowa; wyjątek: mały ruch, który wyrównuje duży (siodło 30 mm do tyłu i 4 mm w dół) — zaokrąglam go do 5 mm.
3. Prawie proste ręce (szosa: łokieć od 155°) blokują kierownicę do przodu i siodło do tyłu (wyjątek: kolano za daleko przed osią pedału), a bark
   do nadgarstka pod normą nie rusza wtedy roweru (`plan.armsLock`). Zdjęcia ze statywu: było „siodło 30 mm do tyłu”, jest „zostaw, ugnij łokcie”.

**Zasady z 23.12.2026.**
1. Siodło ustawia noga, kierownicę — tułów i ręce (uwaga właściciela). Siodło liczy się tylko z kolana na dole, u góry i nad pedałem, a potem kierownica z
   tułowia, biodra i barku do nadgarstka (`geom.js → fitPart`, `simulate.py → fit_part`). Kolano na dole w stylu wyścigowym ma tę samą normę co
   endurance (33–43°; było 33–40°). Siodło wychodzi więc tak samo w obu stylach — na siatce 1440 ustawień różniło się w 952, teraz w żadnym.
   Szukanie zaczyna się też z najlepszego miejsca rzadkiej siatki całego zakresu, bo samo zejście co 1 mm czasem utykało (48 z 1800 ustawień).
2. Martwa strefa to dokładność pomiaru, więc dla tułowia, biodra, barku do nadgarstka i kolana nad pedałem działa po obu stronach normy: wyjście o tyle nie
   jest powodem ani do ruchu, ani do jego wstrzymania (`estimate`, `simulate.py`). Film 4 dawał „17 mm w górę i 11 do przodu” w pełnym HD, a „8 mm w górę” w
   małej kopii (kolano nad pedałem 38 i 41 mm za osią, granica 40); teraz film, jego odbicie i kopia dają 16–17 mm w górę. Kolano na dole i u góry
   zostaje przy strefie tylko po stronie, po której już wyszło.
3. Zdjęcia: gdy stopa na dole jest poza typowym zakresem (`FOOT`, −2…28°), wysokość siodła liczy się przy stopie na brzegu tego zakresu (`plan.foot`) —
   opuszczona pięta prostuje kolano o 6–11° na każde 5°. Do tej pory pod uwagą „wysokość siodła zostaw, kąt kolana wynika z ułożenia stopy” stało „21 mm w dół”.

4. „Można lepiej” (życzenie właściciela: ciągnij do środka normy, nawet gdy człowiek się w niej mieści). Część roweru, którą i tak trzeba ruszyć, idzie od
   razu ku środkowi normy (siodło do środka, kierownica do normy i dalej najwyżej do 30 mm razem). Gdy nic nie trzeba ruszać, werdykt mówi „Zostaw”, a pod
   nim jest nieobowiązkowa podpowiedź co 5 mm: siodło 10 mm w dół, kolano na dole 33 → 38°. Warunki (`PLUS` w `geom.js` i `simulate.py`): poprawa co
   najmniej 2° i poza dokładnością pomiaru, żaden kąt nie wychodzi z normy, wychodzi też w lustrze; siodło z samej nogi, kierownica jednym ruchem, a przy
   prawie prostych rękach wcale (najpierw ugnij łokcie). Kolano nad pedałem ciągnie tylko na zdjęciu w bezruchu i ponad 10 mm poza normą.

**Na zdjęciu tylko krótkie informacje (23.12.2026).** Dymek mówi, co się liczy („Liczę 2 z 4”, „Sprawdzam…”), a po policzeniu znika. Wiadomości mają
najwyżej kilka słów, objaśnienie wybranego punktu jest w panelu pod listą. Dotknięty kafelek w „Kątach i normach” (`S.pick`) dostaje świecącą ramkę
i tak samo świeci jego kafelek na zdjęciu; pomiar, którego zwykle na zdjęciu nie ma (wymiary roweru, stopa, bark do łokcia), pokazuje się tam na
czas zaznaczenia (`EXTRA` w `app.js`). Zdjęcia o rozmiarze klatki wideo (1920×1080, 2560×1440, 3840×2160) strona sama liczy „z jazdy”, dopóki ktoś
nie wybierze inaczej (`frameMode`): te same klatki filmu 7 liczone jak zdjęcia w bezruchu dawały siodło 26–28 mm do przodu, a z jazdy — „zostaw”.

**Werdykt.** Wynik zaczyna się od trzech linijek: siodło — wysokość, siodło — przód–tył, kierownica — każda z jedną decyzją
(„Zostaw”, „Podnieś siodło o ok. 10 mm”…) i jednym zdaniem dlaczego. Pełne zalecenia, priorytety i objaśnienia są zwinięte.
Zalecenia zmieniają tylko siodło i kierownicę — o korbie strona nie mówi. Wynik zależy od suportu i osi pedału — dlatego suport jest z tarczy albo z osi pedału, a „duch”
przesuwa się razem z nimi.

**Strona i wagi.** Na stronie każdy kąt z wagą ma przy nazwie znak ×3 … ×0,5, kolor uwzględnia martwą strefę (do 2° /
20 mm za granicą — żółty, dalej — czerwony), a nad zaleceniami jest lista priorytetów (waga × przekroczenie ponad martwą
strefę). **Suport z osi pedału:** gdy na co najmniej trzech zdjęciach z boku z tego samego miejsca oś pedału jest ustawiona
ręcznie, suport to środek okręgu przez te osie (`geom.js` → `pedalCircle`) — zastępuje propozycję ze środka tarczy.

**Wagi kątów** (`geom.js` → `WEIGHTS`, `DEADBAND`): kolano na dole 3 (jedyny kąt z badań — wysokość siodła), biodro u
góry 2, kolano u góry 1,5, tułów 1,5, łokieć 1, kolano nad osią pedału 1, praca kostki 0,5, bark 0,5. Odchylenie do 2°
(kolano nad pedałem — do 10 mm) to martwa strefa: mieści się w powtarzalności pomiaru i liczy się jako zero. Przy
rozmytej stopie kolano nad pedałem i kostka mają wagę 0. Wagi nie zmieniają zakresów — porządkują decyzje: silnik
podaje `focus` (kąty poza zakresem i martwą strefą, od największej kary waga × przekroczenie), skill wypisuje
priorytety, a symulator siodła i kierownicy szuka najmniejszej ważonej kary.

Na zdjęciu każdy kąt ma wypełniony łuk w kolorze oceny i kartę z wartością i pionowym paskiem normy (zielone — w
zakresie, żółte — granica, czerwone — poza; biały znacznik — wynik), a wokół suportu — przerywany okrąg korby.

**Sprawdzone na zdjęciach z wyścigów.** Zakresy porównałem z kilkoma zdjęciami zawodowców z profilu (czasówka, zjazd
w dolnym chwycie, pozycja aero na klamkach). Czasówka zmieściła się w zakresach w całości. Zdjęcia szosowe pokazały trzy braki,
które są już poprawione: brak rozróżnienia chwytu, zalecenie zmiany siodła o kilka centymetrów z chwilowej pozycji
(teraz strona każe najpierw sprawdzić zdjęcie) i ocenianie „kolana nad pedałem" w pozycji aero. To kilka zdjęć, a nie badanie —
poprawki chwytu są umowne. Na tych samych zdjęciach sprawdzone jest wykrywanie kół i propozycje punktów roweru; na zdjęciu
z prawdziwego trenażera bez kół — jeszcze nie.

**Film — co jest sprawdzone.** Podział na pozycje i średnie są przetestowane na filmie syntetycznym (sylwetka zbudowana
z wymiarów, z szumem, dojściem do roweru i zmianami chwytu) i na pięciu prawdziwych nagraniach z trenażera przeliczonych
skillem; na trzech z nich kamera stała skośnie i silnik to wykrył (tor stopy nie był okręgiem). Progi podziału
(`fit/js/motion.js`) są dobrane na tych nagraniach — inne ustawienie kamery może wymagać strojenia.

**Wersja plików.** Po zmianie czegokolwiek w `fit/` podbij `?v=` w `fit/index.html`.

| Plik | Rola |
|---|---|
| `fit/index.html`, `fit/css/fit.css` | strona i style (kolory i motyw z `css/ironroad.css`) |
| `fit/js/geom.js` | silnik: punkty → kąty i wymiary, zakresy stylów, zalecenia — czyste funkcje |
| `fit/js/detect.js` | wykrywanie kół i tarczy (suportu) na zdjęciu (głosowanie Hougha po krawędziach + dopasowanie okręgu; tarcza także na medianie kilku zdjęć), średnia punktów pozy ze zdjęcia i jego odbicia lustrzanego — czyste funkcje |
| `fit/js/motion.js` | film: klatki z modelu pozy → obroty korby, podział na pozycje, średnie, klatki reprezentatywne, wnioski — czyste funkcje; używa go skill, strona go nie ładuje |
| `fit/js/limbs.js` | drugi model pozy (RTMPose): wycinek, wejście, odczyt, wstawienie punktów i biodro z toru kolana — czyste funkcje; model uruchamia `worker.js` |
| `fit/js/shoe.js` | but na 3–4 zdjęciach jako jeden sztywny kształt: oś pedału, suport, kąt stopy, noga w całym obrocie — czyste funkcje |
| `fit/js/mirror.js` | podwójne sprawdzenie w lustrze: granice i porównanie dwóch przebiegów — wspólne dla strony i filmu (`lustro.js` w skillu) |
| `fit/js/look.js`, `fit/js/tiles.js`, `fit/js/ride.js` | wygląd rysunku (kolory, kroje, kafelek z paskiem normy, linie), miejsca kafelków na zdjęciu i kolarz w ruchu z postojami i rekomendacją — wspólne dla strony i wyniku z filmu (`wynik.js` w skillu) |
| `fit/js/worker.js` | wątek w tle: oba modele pozy i dopasowanie buta, żeby strona się nie zacinała |
| `fit/js/app.js` | zdjęcia, model pozy, rysowanie, przeciąganie punktów, panel |
| `fit/vendor/mediapipe/` | MediaPipe Tasks Vision 1.5.0 (silnik WASM ~14 MB) i modele `pose_landmarker_heavy` (~30 MB, strona) i `pose_landmarker_full` (~9 MB, zapas w skillu), licencja Apache 2.0 (`LICENSE` obok) |
| `fit/vendor/ort/`, `fit/vendor/rtmpose/` | onnxruntime-web 1.18 (silnik WASM ~10 MB, MIT) i model RTMPose-m 384 z wagami 8-bitowymi (14 MB, Apache 2.0; opis w `NOTICE.md`) |
| `fit/test/` | testy silnika na sylwetce zbudowanej z wymiarów: `node fit/test/geom.test.js`; testy filmu na filmie syntetycznym (`synth.js`): `node fit/test/motion.test.js`; wykrywanie tarczy na sztucznych zdjęciach: `node fit/test/detect.test.js`; kafelki, wygląd i zapis GIF: `tiles.test.js`, `look.test.js`; porównanie filmu z odbiciem: `lustro.test.js`; podwójne sprawdzenie zdjęć, postoje i rady: `mirror.test.js`; but: `shoe.test.js` |
| `.claude/skills/bikefit-film/` | skill dla Claude'a: analiza filmu poza tabletem (patrz niżej) |
| `fit/history/bikefit-historia.json` | historia fittingu: same liczby z filmów i notatki o rowerze |

### Film przez Claude'a zamiast na tablecie

Podział pracy: strona `/fit/` służy do szybkiego podglądu ze zdjęć, a film analizuje Claude — w zwykłej rozmowie na
claude.ai (np. w projekcie) albo w Claude Code. Analiza filmu była wcześniej na stronie i została z niej zdjęta: dłuższy
film potrafił zawiesić tablet, a wnioski zapisane w kodzie nie ocenią, czy pomiar jest wiarygodny; Claude ogląda klatki kontrolne, porównuje z poprzednimi filmami i odpowiada jedną
decyzją dla siodła i kierownicy.

Skill `bikefit-film` nie potrzebuje do filmu przeglądarki: punkty ciała liczą MediaPipe i RTMPose w Pythonie (`pose.py`, `shoe.py`, `limbs.py`),
resztę — ten sam silnik `fit/js/geom.js` i `motion.js` uruchomiony w Node.

- `scripts/analyze.js <film>` — punkty ciała (`pose.py`), obroty, pozycje, kąty i wniosek z rachunku; zapisuje liczby
  (`result.json`) i klatki z naniesioną sylwetką. Każdą klatkę model ogląda wprost i w odbiciu lustrzanym (średnia), więc
  wynik nie zależy od strony, z której stoi kamera. Minuta filmu w pełnym HD liczy się ok. cztery minuty.
- `scripts/foto.py <zdjęcia…> --postoj|--jazda --out <katalog>` — to samo dla zdjęć: otwiera stronę `/fit/` w niewidocznej przeglądarce (te same
  pliki, ten sam wynik) i zapisuje raport, liczby, zdjęcia z punktami i obraz całej strony.
- `scripts/lustro.js <film> <katalog>` — obowiązkowe podwójne sprawdzenie: liczy od nowa film odbity w lustrze i porównuje kąty w
  każdym chwycie (do 2°, kolano nad pedałem do 10 mm) oraz estymację siodła i kierownicy (do 5 mm). Bez zgodnego wyniku `wynik.js`
  nie narysuje obrazka.
- `scripts/wynik.js <film> <katalog> --saddle-h … --saddle-x … --bar-h … --bar-x … [--note "Hasło: zdanie"]` — główny wynik
  dla użytkownika: jeden zapętlony GIF w formie strony `/fit/` (po pięć obrotów na chwyt; na kącie żółtym
  film staje na 3 s, na czerwonym na 7 s z rekomendacją; linie i kafelki z normą, werdykt,
  rekomendacje, kąty i normy; przy zmianach także model po przestawieniu). Rysuje kodem strony (`look.js`, `tiles.js`, `ride.js`) na płótnie
  `@napi-rs/canvas`, a plik zapisuje `gif.js`.
- `scripts/picture.py <film> <katalog> --saddle-h … --saddle-x … --bar-h … --bar-x … [--ankle X,Y]` — obrazek z
  decyzją dla użytkownika: łuki kątów z kartami i paskiem normy, tory kolana i biodra w obrocie (z kołysaniem biodra),
  okrąg korby i okrąg kostki (kostka krąży z pedałem; na klatce — przecięcie tego okręgu z okręgiem goleni wokół kolana,
  `--ankle` wskazuje ją ręcznie), strzałki przy siodle i kierownicy, a pod zdjęciem pomiary z górnego położenia korby,
  kolano nad pedałem i praca kostki.
- `scripts/analyze.js <film> --landmarks <katalog>/landmarks.json --calib <punkty.json> --out <nowy katalog>` — kalibracja
  całego filmu punktami użytkownika z edytora: suport i promień korby z okręgu przez osie pedału z trzech klatek, kostka,
  pięta i palce w każdej klatce względem osi pedału (jak je wskazał, interpolowane po kącie korby), kolano o poprawkę z
  klatek, na których je przesunął; potem wszystkie średnie liczą się od nowa.
- `scripts/editor.py <film> <katalog> [--pos N] [--frame dol|gora|przod]` — edytor punktów: strona z klatką filmu, na
  której użytkownik przeciąga albo stawia punkty (bark, łokieć, nadgarstek, biodro, kolano, kostka, pięta, palce, oś
  pedału, suport), z lupą i kątami liczonymi na żywo; „Kopiuj punkty" daje tekst JSON, który `picture.py --points`
  przyjmuje zamiast punktów modelu.
- `scripts/simulate.py <katalog>` — symulacja ustawienia: model 2D z długościami uda, goleni, ramienia i przedramienia
  z filmu (`body` w `result.json`), okręgiem kostki i korbą szuka najmniejszego ruchu, który zeruje ważoną karę (waga × stopnie ponad
  zakres i martwą strefę): najpierw siodła (wysokość, przód–tył) z kątów nogi, potem kierownicy (dalej–bliżej, wyżej–niżej) z tułowia,
  biodra i barku do nadgarstka. Kolano bierze jako średnią ze wszystkich pozycji filmu. Gdy czegoś nie da się poprawić siodłem i kierownicą, mówi dlaczego (np.
  kolano u góry: siodło 10 mm w górę zmienia je o ok. 1,5°, a dół o 5°). Model jest dopasowany do zmierzonego kolana na
  dole i łokcia, więc pewne są zmiany kątów, nie liczby bezwzględne. Korby nie zaleca — tylko siodło i kierownica.
- `scripts/history.js table|add|log|where` — historia w jednym pliku `bikefit-historia.json`: profil roweru, dziennik
  zmian i odczuć, liczby z każdego filmu, zestawienie filmów pozycja po pozycji. W repozytorium plik leży w
  `fit/history/`; w rozmowie na claude.ai — w plikach projektu (skill ma w sobie zalążek).
- `scripts/pack.py [katalog]` — buduje paczkę `bikefit-film.skill` do wgrania na claude.ai (Customize → Skills):
  dokłada silnik, model pozy i bieżącą historię. Po zmianie silnika albo skilla zbuduj i wgraj paczkę od nowa.
- Nagrania i klatki nigdy nie trafiają do repozytorium.

**Jak liczony jest film** (`fit/js/motion.js` i `geom.js`). Jedno nagranie z boku ze statywu, po ok. 30 s w każdym
chwycie; dojście do roweru, wsiadanie i przerwy są pomijane. Z ok. 900 klatek (10–20 na sekundę) silnik wyznacza z kąta
kolana obroty korby i dzieli je na pozycje według położenia dłoni względem biodra i pochylenia tułowia (pozycja to co
najmniej 3 obroty z rękami w jednym miejscu). Kąty kolana, biodra i stopy bierze z przebiegu uśrednionego po fazie
obrotu (szereg Fouriera dopasowany odpornie do klatek wszystkich obrotów pozycji) i podaje z rozrzutem (±); typowy błąd
kąta kolana na jednej klatce powyżej 4° oznacza słabe nagranie. Pozycje nazywa sam: zgięty łokieć i poziome
przedramię to „aero na klamkach” (lemondka tylko przy stylu z lemondką albo czasówce), najniższe dłonie to dolny chwyt,
najbliższe biodra — górny.

- **Suport i skala z korby:** przód stopy stoi na pedale, więc krąży po okręgu o promieniu korby wokół suportu. Okrąg
  dopasowany do klatek wszystkich obrotów daje skalę w milimetrach. Środek tego okręgu wypadał jednak ok. 4 cm za daleko
  do tyłu (model pozy stawia punkty stopy za blisko pięty, najmocniej z tyłu obrotu), więc suport skill bierze ze środka
  tarczy albo osłony tarczy: mediana ok. 120 klatek zostawia sam rower, a na nim okrąg Hougha przy środku toru stopy
  (klatka kontrolna `suport.png`; ręcznie `--bb X,Y`, bez tego `--bb off`). Na rozmytym nagraniu (rozrzut stopy > 0,1)
  stopa bywa wykryta o kilka centymetrów obok buta — kolano nad pedałem jest wtedy niewiarygodne. Spłaszczony albo poszarpany tor oznacza
  kamerę ustawioną skośnie lub rozmytą stopę — gdy tor wyraźnie nie jest okręgiem (stosunek osi poza 0,9–1,1), suport,
  skala i pomiar przód–tył z niego nie są brane.
- **Jedna decyzja dla roweru:** siodło i kierownica są jedne dla wszystkich chwytów, a noga pracuje w każdym tak samo.
  Siodło ma dwie linijki: wysokość (kolano przy pedale na dole, razem ze stopą) i przód–tył (kolano nad osią pedału przy
  korbie poziomo — kolano z prostej dopasowanej do klatek ±35° wokół tego położenia). Przód–tył oceniany jest tylko
  z pozycji na klamkach (w niskich chwytach łokieć zasłania kolano), ma dokładność ok. 2–3 cm i regułę umowną, więc
  zmiana pojawia się dopiero ponad 20 mm poza zakresem i zawsze krokiem 10 mm.
- **Kierownica:** prowadzi pozycja na klamkach, pozostałe sprawdzają kierunek — gdy któraś ciągnie w przeciwną stronę,
  ten kierunek odpada. Krok to najwyżej 30 mm; gdy biodro jest gdzieś na minimum, a ruch je zamyka — 15 mm, a przy
  biodrze dużo poniżej minimum taki ruch odpada. Gdy łokieć jest już prawie prosty (od 165°), kierownica nie idzie dalej — ale w górę albo w dół może. Gdy biodro jest poniżej minimum, a kierownica i tak miała zostać i tułów ma zapas, idzie 10 mm w górę.
- **Spójność:** jedna martwa strefa (2°, kolano nad osią pedału 10 mm) dla kolorów, zaleceń i werdyktu; kolano w niej to „granica”, a nie zalecenie zmiany siodła; gdy biodro jest za ciasne,
  a inne zalecenia zamykają je jeszcze bardziej, wniosek mówi o tym wprost. Film z przodu nie jest obsługiwany.
