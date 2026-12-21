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

## Bike fit — pozycja na rowerze ze zdjęć albo z filmu (`/fit/`)

Trzecia strona w tym samym repo. Wrzucasz zdjęcia z boku i z przodu (kilka naraz) albo jeden film z boku, strona nanosi punkty i linie,
liczy kąty i długości i podpowiada, co zmienić w siodle, mostku, korbach i blokach — zależnie od stylu jazdy.
Wszystko dzieje się w przeglądarce: zdjęcia i film nigdzie nie są wysyłane (CSP pozwala łączyć się tylko z własnym adresem strony).

- **Zdjęcia:** z boku z pedałem na dole, korbą poziomo i pedałem u góry oraz z przodu. Strona sama rozpoznaje bok / przód,
  a z suportu i środka pedału — położenie korby; każdy pomiar bierze z właściwego ujęcia. Gdy jest jedno ujęcie
  z boku, kolano w sąsiednich położeniach korby szacuje (oznaczone `~`) — tylko ze sprawdzonego suportu i pedału, najwyżej
  o 1/3 obrotu; wynik bez sensu nie jest pokazywany wcale. Ujęcie z pedałem z tyłu (ok. 9:00) jest rozpoznawane osobno:
  kąt kolana jest z niego tylko pokazywany, a wyprostu na dole strona z niego nie szacuje.
- **Film z boku:** jedno nagranie ze statywu, w którym kręcisz po kolei w kilku pozycjach (klamki, górny chwyt, dolny chwyt,
  lemondka — po ok. 30 s). Kamerę można włączyć przed wejściem na rower: dojście, wsiadanie i przerwy są pomijane. Strona
  przegląda film klatka po klatce (ok. 900 klatek, 10–20 na sekundę), z kąta kolana wyznacza obroty korby, dzieli je na
  pozycje według położenia dłoni względem biodra i pochylenia tułowia (pozycja to co najmniej 3 obroty z rękami w jednym
  miejscu), a każdy kąt podaje z rozrzutem (±). Kąty kolana, biodra i stopy bierze z przebiegu uśrednionego po fazie
  obrotu (szereg Fouriera dopasowany odpornie do klatek wszystkich obrotów pozycji) — minimum z pojedynczych zaszumionych
  klatek wypada za nisko. Typowy błąd kąta kolana na jednej klatce jest miarą jakości nagrania: powyżej 4° strona ostrzega.
  Pozycje nazywa sama (zgięty łokieć i poziome przedramię to „aero na klamkach”, a lemondka — tylko przy stylu z lemondką
  albo czasówce, bo z samej sylwetki nie da się ich odróżnić; pozostałe — względem siebie: najniższe dłonie
  to dolny chwyt, najbliższe biodra — górny); nazwę można poprawić. Z każdej pozycji zostają trzy klatki (pedał na dole,
  u góry, korba z przodu) z naniesioną sylwetką; punkty roweru zaznacza się na jednej klatce i obowiązują na wszystkich.
  Wynik: na górze kilka linijek „co zrobić” — jedna decyzja dla siodła i jedna dla kierownicy ze wszystkich pozycji
  (siodło i kierownica są na rowerze jedne, a noga pracuje w każdym chwycie tak samo), osobno podłokietniki lemondki,
  do tego biodro, gdy jest poniżej minimum, i ocena nagrania. Siodło ma dwie linijki: wysokość (z kolana przy pedale na
  dole) i przód–tył (kolano nad osią pedału przy korbie poziomo — oś pedału z okręgu korby, kolano z prostej dopasowanej
  do klatek ±35° wokół tego położenia; tylko z pozycji na klamkach i tylko gdy tor stopy nie jest spłaszczony). Pomiar
  przód–tył z filmu ma dokładność ok. 2–3 cm, a sama reguła jest umowna, więc zmiana pojawia się dopiero ponad 20 mm
  poza zakresem i zawsze krokiem 10 mm; w niskich chwytach łokieć zasłania kolano, więc tam pomiaru nie ma. Kierownicę prowadzi pozycja na klamkach, pozostałe
  sprawdzają kierunek: gdy któraś ciągnie w przeciwną stronę, ten kierunek odpada. Krok to najwyżej 30 mm; gdy biodro
  jest gdzieś na minimum, a ruch je zamyka — 15 mm, a przy biodrze dużo poniżej minimum taki ruch odpada. Rachunek
  kierownicy zakłada, że po jej odsunięciu tułów się pochyli, a łokieć zostanie ugięty; gdy łokieć jest już prawie
  prosty (od 155°), tego zapasu nie ma — strona nie zaleca wtedy kierownicy dalej (także na zdjęciach). Reszta jest
  zwinięta: uzasadnienie z rachunkiem każdej pozycji, tabela porównująca pozycje i wyliczenia wybranej pozycji.
  Zdjęcia w jednym zestawie są sprawdzane między sobą: między pedałem u góry a na dole noga wydłuża się o ok. dwie
  długości korby — gdy z kątów kolana wychodzi wyraźnie co innego (częste na rozmytych klatkach z filmu), strona
  nie zaleca zmiany siodła, tylko prosi o sprawdzenie zdjęć; zdjęcie, na którym model pozy zwinął sylwetkę, nie trafia
  do pomiarów. W dolnym chwycie ugięty łokieć nie jest błędem kierownicy (zakres łokcia 110–168°, barku 55–92°).
  Gdy do zakresów brakuje kilkunastu
  centymetrów, strona podaje kierunek i pierwszy krok, a nie całą liczbę. Uzasadnienie zaczyna się od tego, na ile
  filmowi można ufać (tor stopy, szum punktów), i nie mogą się wykluczać: kolano do 2,5° poza zakresem to „granica”,
  a nie zalecenie zmiany siodła; gdy biodro jest za ciasne, a inne zalecenia (siodło w dół, kierownica dalej albo niżej)
  zamykają je jeszcze bardziej, strona mówi o tym wprost. W trybie „Trenażer bez kół” przesunięcie kierownicy nie jest
  przeliczane na długość mostka. Kolano oceniane jest według
  zakresu dla ruchu. Film z przodu nie jest jeszcze obsługiwany.
  **Suport i skala z korby:** przód stopy stoi na pedale, więc krąży po okręgu o promieniu korby wokół suportu. Strona
  dopasowuje ten okrąg do klatek wszystkich obrotów: środek to suport, promień to wpisana długość korby — nie trzeba ich
  klikać, a milimetry dla siodła liczone są z tej skali (leży w płaszczyźnie nogi). Spłaszczony albo
  poszarpany tor oznacza kamerę ustawioną skośnie lub pochyloną — albo stopę rozmytą tak, że model ją gubi; strona
  wtedy ostrzega, a gdy tor wyraźnie nie jest okręgiem, nie bierze z niego suportu ani skali. Ostrzega też, gdy korba z toru stopy nie zgadza się ze skalą koła albo gdy
  długość nogi na obrazie nie zgadza się z wpisanym przekrokiem.
- **Punkty:** stawy znajduje model pozy (MediaPipe Pose), koła — wykrywanie okręgów (`fit/js/detect.js`). Resztę roweru strona
  proponuje sama: suport z typowej długości tylnych widełek, środek pedału pod przodem stopy, siodło pod biodrem na linii rury
  podsiodłowej, mostek przy dłoniach. Propozycje to puste kółka z dokładnością kilku centymetrów: dobre się zatwierdza
  („Dobrze", „Wszystkie dobrze"), złe przeciąga; niesprawdzone idą za poprawkami innych punktów, a wymiary z nich mają `~`.
  Sprawdzone punkty roweru przenoszą się na pozostałe zdjęcia z boku o tych samych wymiarach (aparat na statywie).
- **Poziom i skala:** poziom to linia osi kół, skala — promień koła z oponą (w zapasie długość korby), więc wyniki są
  w milimetrach i nie zależą od przechyłu aparatu ani od tego, w którą stronę stoi rower.
- **Trenażer bez kół / rower stacjonarny:** osobne ustawienie. Punktów kół wtedy nie ma, poziom to krawędź zdjęcia (aparat
  musi stać poziomo), skala — długość korby, a suport i pedał strona stawia pod stopą według położenia korby.
- **Style:** szosa wyścigowa, endurance, czasówka / triathlon, szosa z lemondką, MTB XC.
  Zakresy leżą w jednej tabeli `STYLES` na początku `fit/js/geom.js`.
  Na kierownicy szosowej wybiera się też **chwyt** ze zdjęcia: klamkomanetki, górny chwyt, dolny chwyt albo aero na klamkach
  (tabela `GRIPS`) — przesuwa on zakresy tułowia, barku i łokcia.
  Gdy na zdjęciu przedramiona leżą poziomo (pozycja aero), a wybrany jest styl szosowy, strona pyta o styl i daje
  przyciski zmiany — zamiast zalecać przebudowę kierownicy według złych zakresów.
- **Stopa i bloki:** strona mierzy pochylenie stopy (pięta → palce) na dole i u góry obrotu, a z filmu także zakres pracy
  kostki — jako średnie z obrotów. Wysokość siodła ocenia z kolana i stopy razem: gdy stopa na dole jest poza typowym
  zakresem, przelicza kolano na typowe ułożenie stopy (uniesiona pięta zgina kolano, opuszczona prostuje) i dopiero to
  ocenia — potrafi więc wskazać za wysokie siodło przy kolanie „w normie” albo odradzić zmianę, gdy kolano wynika ze stopy.
  Położenie bloku jest tylko pokazywane (oś pedału w % długości buta, z pedału wskazanego na zdjęciu), bez zaleceń.
- **Zalecenia** idą w kolejności ustawiania roweru: siodło (wysokość z kąta kolana, przód–tył, pochylenie), kierownica
  (przesunięcie chwytu przeliczone na długość mostka i podkładki; na lemondce — przesunięcie podłokietników), korby, bloki.
- **Zapis:** obraz PNG z liniami i raport tekstowy do schowka.

**Skąd zakresy.** Potwierdzone w badaniach: zgięcie kolana 25–35° w dolnym położeniu korby mierzone w bezruchu
(Holmes, Pruitt, Whalen 1994; przegląd Bini, Hume, Croft 2011), w ruchu ok. 8° więcej (Bini, Hume 2016; Ferrer-Roca i in. 2012),
zgięcie łokcia ok. 20° (Holliday, Swart 2021). Reszta — kąt tułowia, barku, biodra, wysokość kierownicy, tor kolan — to umowne
widełki fitterów; przeglądy literatury nie znajdują dla nich ustalonych zaleceń. Reguła „kolano nad osią pedału" nie ma podstaw
biomechanicznych i jest tylko wskazówką. Kąt kolana zależy od ułożenia stopy (Millour i in. 2020), a narzucona praca kostki
pogarsza sprawność (Cannon i in. 2007); dla położenia bloku przód–tył badania nie znajdują optimum (Van Sickle, Hull 2007;
Paton 2009; przegląd Husband i in. 2024), a dla luzu bloku, klinów i rozstawu pedałów dowody są słabe — stąd brak zaleceń. Strona oznacza każdy zakres jako *badania* albo *praktyka*; czerwoną ocenę w zaleceniach
dają tylko te pierwsze. Jedno płaskie zdjęcie ma dokładność rzędu 3–5° i ok. 1 cm — to punkt wyjścia, nie diagnoza.

**Sprawdzone na zdjęciach z wyścigów.** Zakresy porównałem z kilkoma zdjęciami zawodowców z profilu (czasówka, zjazd
w dolnym chwycie, pozycja aero na klamkach). Czasówka zmieściła się w zakresach w całości. Zdjęcia szosowe pokazały trzy braki,
które są już poprawione: brak rozróżnienia chwytu, zalecenie zmiany siodła o kilka centymetrów z chwilowej pozycji
(teraz strona każe najpierw sprawdzić zdjęcie) i ocenianie „kolana nad pedałem" w pozycji aero. To kilka zdjęć, a nie badanie —
poprawki chwytu są umowne. Na tych samych zdjęciach sprawdzone jest wykrywanie kół i propozycje punktów roweru; na zdjęciu
z prawdziwego trenażera bez kół — jeszcze nie.

**Film — co jest sprawdzone.** Podział na pozycje i średnie są przetestowane na filmie syntetycznym (sylwetka zbudowana
z wymiarów, z szumem, dojściem do roweru i zmianami chwytu) oraz w przeglądarce na nagraniu testowym z podstawionymi punktami.
Na prawdziwym nagraniu pedałowania i na tablecie — jeszcze nie; progi podziału (`fit/js/motion.js`) mogą wymagać strojenia.

**Wersja plików.** Po zmianie czegokolwiek w `fit/` podbij `?v=` w `fit/index.html`.

| Plik | Rola |
|---|---|
| `fit/index.html`, `fit/css/fit.css` | strona i style (kolory i motyw z `css/ironroad.css`) |
| `fit/js/geom.js` | silnik: punkty → kąty i wymiary, zakresy stylów, zalecenia — czyste funkcje |
| `fit/js/detect.js` | wykrywanie kół na zdjęciu (głosowanie Hougha po krawędziach + dopasowanie okręgu) — czysta funkcja |
| `fit/js/motion.js` | film: klatki z modelu pozy → obroty korby, podział na pozycje, średnie, klatki reprezentatywne, wnioski — czyste funkcje |
| `fit/js/app.js` | zdjęcia i film, model pozy, rysowanie, przeciąganie punktów, panel |
| `fit/vendor/mediapipe/` | MediaPipe Tasks Vision 1.5.0 (silnik WASM ~14 MB) i model `pose_landmarker_full` (~9 MB), licencja Apache 2.0 (`LICENSE` obok) |
| `fit/test/` | testy silnika na sylwetce zbudowanej z wymiarów: `node fit/test/geom.test.js`; testy filmu na filmie syntetycznym (`synth.js`): `node fit/test/motion.test.js` |
| `.claude/skills/bikefit-film/` | skill dla Claude'a: analiza filmu poza tabletem (patrz niżej) |
| `fit/history/bikefit-historia.json` | historia fittingu: same liczby z filmów i notatki o rowerze |

### Film przez Claude'a zamiast na tablecie

Podział pracy: strona `/fit/` służy do szybkiego podglądu ze zdjęć, a film analizuje Claude — w zwykłej rozmowie na
claude.ai (np. w projekcie) albo w Claude Code. Dłuższy film potrafi zawiesić tablet, a wnioski zapisane w kodzie nie
ocenią, czy pomiar jest wiarygodny; Claude ogląda klatki kontrolne, porównuje z poprzednimi filmami i odpowiada jedną
decyzją dla siodła i kierownicy.

Skill `bikefit-film` nie potrzebuje przeglądarki: punkty ciała liczy MediaPipe w Pythonie (ten sam model co strona),
resztę — ten sam silnik `fit/js/geom.js` i `motion.js` uruchomiony w Node.

- `scripts/analyze.js <film>` — punkty ciała (`pose.py`), obroty, pozycje, kąty i wniosek z rachunku; zapisuje liczby
  (`result.json`) i klatki z naniesioną sylwetką. Minuta filmu liczy się ok. pół minuty.
- `scripts/history.js table|add|log|where` — historia w jednym pliku `bikefit-historia.json`: profil roweru, dziennik
  zmian i odczuć, liczby z każdego filmu, zestawienie filmów pozycja po pozycji. W repozytorium plik leży w
  `fit/history/`; w rozmowie na claude.ai — w plikach projektu (skill ma w sobie zalążek).
- `scripts/pack.py [katalog]` — buduje paczkę `bikefit-film.skill` do wgrania na claude.ai (Customize → Skills):
  dokłada silnik, model pozy i bieżącą historię. Po zmianie silnika albo skilla zbuduj i wgraj paczkę od nowa.
- Nagrania i klatki nigdy nie trafiają do repozytorium.
