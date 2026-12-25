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

## Bike fit — pozycja na rowerze (`/fit/`)

Trzecia strona w tym samym repo. Wrzucasz zdjęcia z boku (3–4: pedał na dole, korba poziomo, pedał u góry, pedał z tyłu; ręce na klamkach), strona stawia punkty, liczy kąty
i mówi, o ile milimetrów przestawić siodło (wysokość) i kierownicę. O korbie, blokach i liniach na sztycy nie mówi nic. Film z jazdy liczy Claude skillem `bikefit-film`
(niżej) — tym samym silnikiem, więc te same klatki dają ten sam wynik.

Wszystko dzieje się w przeglądarce: zdjęcia nigdzie nie są wysyłane (CSP pozwala łączyć się tylko z własnym adresem strony).

### Co robi strona, krok po kroku

1. **Sylwetka.** Dwa modele pozy oglądają każde zdjęcie wprost i w odbiciu lustrzanym, a do wyniku idzie średnia: MediaPipe (bark i cała sylwetka) i RTMPose (łokieć, nadgarstek, kolano,
   kostka, but — `limbs.js`). Gdy zdjęcie i odbicie kłócą się o bark, rozstrzyga RTMPose (`settle` w `detect.js`). Biodro wychodzi z położeń kolana na wszystkich zdjęciach: udo jest sztywne, więc to miejsce, od którego kolano jest zawsze tak samo daleko.
2. **Rower.** Suport ze środka tarczy albo jej osłony (`detect.js`; na zdjęciach z jednego miejsca — z mediany, na której znikają nogi), oś pedału i kąt stopy z buta dopasowanego jako jeden
   sztywny kształt do wszystkich zdjęć (`shoe.js`), mostek z krawędzi. Skala to długość korby, poziom — krawędź zdjęcia, więc aparat musi stać poziomo i prostopadle do roweru.
3. **Wspólne dla serii.** Zdjęcia o tych samych wymiarach z tego samego miejsca mają jeden suport, jedną korbę i jedną długość nogi. Długość korby po wykryciu jest zablokowana — ręcznie zmienia
   się tylko jej kąt. Zdjęcie z innego miejsca albo w innym chwycie liczy się osobno. Zdjęcie z przodu daje tylko obserwacje (tor kolan, przechył miednicy i barków).
4. **Kąty.** Każdy z właściwego ujęcia: kolano na dole przy 6:00, kolano i biodro u góry przy 12:00, kolano nad pedałem przy 3:00. Gdy ujęcia brakuje, strona szacuje je z sąsiedniego
   położenia korby (`~`, najwyżej 60° obok, kolano nad pedałem 45°) i podwaja martwą strefę.
5. **Podwójne sprawdzenie w lustrze** — całość drugi raz na odbitych zdjęciach (niżej). Bez zgody nie ma werdyktu, jest „Popraw punkt”.
6. **Werdykt i animacja** pełnego obrotu, złożona ze zdjęć i z długości nogi.

Stan strony to zdjęcia i ręczne poprawki; reszta liczy się zawsze od zera w tej samej kolejności, więc wynik nie zależy od kolejności zdjęć ani kliknięć. *Bezruch czy jazda* nie ma wartości
domyślnej (norma kolana różni się o 8°); zdjęcia o rozmiarze klatki wideo strona sama uznaje za jazdę. Na zdjęciu pokazują się tylko krótkie informacje.

### Decyzja (`plan.js`, jedna dla zdjęć i dla filmu)

- **Siodło ustawia noga, kierownicę tułów, biodro i bark do nadgarstka.** Najpierw siodło, potem kierownica przy już przestawionym siodle. Dlatego siodło wychodzi tak samo w każdym stylu.
- **Czy ruszać — norma z martwą strefą** (2°, noga na pojedynczych klatkach z jazdy 3°, kolano na dole na zdjęciu w bezruchu 5°, szacunek dwa razy tyle). 2° to próg decyzji, a nie powtarzalność pomiaru: 2–4° poza
  normą film każe potwierdzić drugim filmem, tak samo siodło i kierownicę. Na zdjęciach kierownica rusza dopiero ponad 4° poza normą, a przy 2–4° zamiast milimetrów stoi „Na granicy, sprawdź filmem” (od
  24.12.2026, `DEADBAND.photo`, `plan.near`): przy progu 2° te same zdjęcia dawały „zostaw” przy tułowiu 52° i „31 mm w dół” przy 53°. Ruch, który by wyszedł, jest w „Szczegółach”. Wyjście w martwej strefie nie jest powodem ani do ruchu, ani do
  jego wstrzymania.
- **Ile ruszać — ku środkowi normy.** Siodło do środka normy kolana, kierownica do samej normy i dalej ku środkowi, razem najwyżej 20 mm w poziomie i 30 mm w pionie. Granice modelu: 40 / 30 / 80 / 80 mm.
- **„Można lepiej”** — nieobowiązkowa podpowiedź co 5 mm, gdy nic nie trzeba ruszać: poprawia kąt o co najmniej 2°, nie wyprowadza z normy żadnego kąta tej samej części (siodło pilnuje nogi, kierownica tułowia, biodra i barku) i wychodzi też w lustrze.
- Ruch poniżej 5 mm to „zostaw”; drugi ruch, który prawie nic nie daje, odpada.
- **Kolano u góry nie rusza siodła** (waga 0, od 24.12.2026): granicy 115° nie potwierdza żadne badanie, a u osób 150–160 cm zwykle wypada ponad nią także przy dobrym siodle (u 160–170 cm mniej więcej u co drugiej).
- **Kolano nad pedałem też nie** (waga 0, od 24.12.2026), więc siodła przód–tył narzędzie nie rusza: zakres −40…0 mm to zwyczaj, a przesunięcie siodła prawie nie zmienia docisku rzepki (o 1–4%, Bini i in. 2013;
  bez wzrostu, Ménard i in. 2020; bez związku, Gatti i in. 2021).
- **Zapowiedź „po zmianie”** dla nogi w jeździe to 65% tego, co wychodzi z geometrii: 10 mm siodła zmienia kolano na dole średnio o 2,8° (cztery badania, 75 osób), a na postoju o 4–5°. Milimetrów to nie zmienia.
- **Otwarte biodro nie rusza kierownicy** (od 24.12.2026): powyżej normy jest dobrze, bo w biodrze jest więcej miejsca. Inaczej osoba z udem opadającym o ponad 20° (ok. jedna trzecia) miałaby węższą normę tułowia niż reszta.
  W tri tak samo działa tułów poniżej 15°: żółto i uwaga z próbą, a podłokietniki podnosi dopiero ciasne biodro. W kodzie to trzeci element zakresu (`UP`, `DOWN` w `geom.js`).
- **Łokieć i bark do łokcia nie ruszają roweru** (waga 0): ugięcie rąk to wybór kolarza. Gdy łokieć jest poza normą, tułów, biodro i bark do nadgarstka liczą się tak, jakby był na jej granicy. Prawie proste
  ręce (szosa i MTB: od 165°) blokują kierownicę do przodu — rada to „ugnij łokcie”. Kierownica idzie do przodu najwyżej o zapas rąk do tego kąta (od 155° ok. 9 mm): zmianę zasięgu przejmują w jeździe głównie
  bark i łokieć (Brand i in. 2020), a nie tułów, jak zakłada model.
- Zdjęcie w bezruchu ze stopą na dole poza typowym ułożeniem (−2…28°): wysokość siodła liczy się przy stopie na brzegu tego zakresu, bo na postoju pięta niżej o 1° prostuje kolano o 0,9–1,3° (przy kolanie 22–30°). W jeździe nie: tam stopa to sposób
  pedałowania i liczy się kolano takie, jakie jest.
- Kolano szacowane z innego położenia korby zakłada, że stopa obraca się w jeździe o ±22° (trzy pomiary: Park, Caldwell 2021; Plaza-Bravo i in. 2022; Carpes i in. 2009); do 24.12.2026 było ±9°. Na 20 publicznych filmach typowy błąd szacunku spadł z 3,3 do 2,2°.
- Stopa na dole z filmu jest z tej samej chwili co kolano (6:00). Do 24.12.2026 była z największego wyprostu, czyli o ok. 5° mniejsza.

### Normy (zatwierdzone przez właściciela 22–23.12.2026, przegląd badań oraz nowy tułów i biodro 24.12.2026)

W ruchu, z rękami na klamkach (MTB: na kierownicy). Leżą w jednym miejscu: `STYLES` w `geom.js`.

| | szosa endurance / wyścig | MTB endurance / wyścig | tri | waga |
|---|---|---|---|---|
| kolano na dole (od środka stawu biodrowego) | 30–40° (w bezruchu 22–32°) | tak samo | tak samo | 3 |
| kolano u góry | do 115° | tak samo | tak samo | 0 (tylko do wglądu) |
| tułów | 45–55° / 35–50° | 50–60° / 45–55° | 15–25° | 2 (tri 1,5) |
| biodro u góry | 63–73° / 53–68° | 68–78° / 63–73° | 41–51° | 1 (tri 1,5) |
| bark do nadgarstka | 80–90° | — | — | 1 |
| kolano nad pedałem | −40…0 mm | −40…0 mm | — | 0 (tylko do wglądu) |
| praca kostki (film) | do 30° | — | — | 0 (tylko do wglądu) |
| łokieć | 140–170° | 140–170° | 90–100° | 0 |

W innych chwytach (tylko film) tułów i biodro zmieniają się tak: na kierownicy +4° i +4°, dolny chwyt −9° i −8° (z pomiarów 18 kolarzy: Skovereng i in. 2020), aero na klamkach −22° i −21° (dwa filmy jednej osoby; do 24.12.2026 umowne −8°). Chwyty ważą tyle, jak często się w nich jeździ: klamki 5, dolny 3, na
kierownicy 2, aero 1.

**Tułów i biodro (24.12.2026).** Ustawia się jedną rzecz, tułów. Biodro to tułów + opadanie uda u góry obrotu: na szosie i w MTB ok. 18° (model: mężczyźni 18 ± 4°, kobiety 15 ± 4°; zmierzone u 18 szosowców 20 ± 3°), na lemondce z siodłem
wysuniętym do przodu ok. 26°. Dlatego oba kąty razem ważą tyle co kolano: tułów 2 (kark, dłonie, wiatr i jedyna próba wygody), biodro 1 (czy miednica ma się gdzie pochylić).

| model 24 000 osób (ANSUR II, zmierzone zakresy biodra i karku) | 40° | 45° | 50° | 55° | 60° |
|---|---|---|---|---|---|
| mężczyźni, którym biodro pozwala zgiąć dół pleców najwyżej o 15° | 58% | 75% | 87% | 94% | 98% |
| to samo na podjeździe 12% | 33% | 51% | 69% | 83% | 92% |
| kark na szosie: zużyta część zakresu | 71% | 62% | 53% | 44% | 35% |

- *Endurance i MTB:* cel 50° i 55°. MTB wyżej, bo podjazd zabiera miejsce w biodrze, a 5° tułowia to w wietrze ok. 1 W przy 18 km/h (szosa, 30 km/h: 3–5 W). Zgadza się z próbą wygody (Priego Quesada i in. 2017: z 35, 45 i 55° wygrał najbardziej
  wyprostowany) i z zakresami, po których 160 osób na MTB miało mniej bólu (Scoz i in. 2021, bez grupy kontrolnej). Wytrenowani szosowcy wybierają niżej, 41,7 ± 5,8° (Jongerius i in. 2022). *Wyścig:* szosa 35–50° i MTB 45–55° to decyzje właściciela, nie rachunek (MTB 5° niżej niż endurance; przedtem 45–65°, czyli wyżej niż ono).
- *Tri:* 20 000 wirtualnych amatorów na 90 km, 34 ± 3 km/h. Moc przy tułowiu 24, 16, 8 i 0° z doktoratu Fintelman (2015), opór 0,5–1,4% na stopień (Fintelman 2015; Heil i in. 2019; Ghasemi i in. 2022). Z 25 na 20° ok. 70 s szybciej (u 8 na 10 osób
  15–125 s), z 20 na 15° ok. 60 s (−5…125 s); zysk kasuje 17–20 minut dłuższego siedzenia prosto. Kark mężczyzny zużywa przy 25, 20, 15 i 10° ok. 70, 80, 90 i 100% zakresu. Biodro ciaśniejsze o 5° to ok. 2% mocy (Too 1991, sprint), czyli ok. 75 s.
  Stąd równe wagi i to, że przy siodle jak na szosie rachunek kończy ok. 25°, a przy wysuniętym do przodu ok. 20°. Trzech obcych kolarzy nagranych w pozycji czasowej ma tułów 15, 19
  i 22° oraz biodro 39, 44 i 48°; żadnemu narzędzie nie rusza podłokietników.
- *Dokładność:* ±5°. Założenia bez badań: najwyżej połowa zakresu karku, 5° zapasu w biodrze, 15° zgięcia dołu pleców (między 12° bez bólu i 17° z bólem: Rodseth 2014, 121 kolarzy; Marineau Belanger i in. 2022 i Bini 2023 związku nie znaleźli).
- *Skutek:* z 14 obcych kolarzy nagranych w jeździe „kierownica w górę” dostaje w endurance 8, a przedtem 2; w wyścigu 2 w górę i 2 w dół zamiast 0 i 5.

**Audyt norm (23.12.2026):** 22 źródła, model 8000 typowych sylwetek i silnik strony. Noga ma odtąd jedną normę na każdym rowerze — w badaniu 36 kolarzy szosowych i 19 czasowych (Jongerius i in. 2022)
istotnej różnicy w kolanie nie było. „Kolano u góry do 112°” kłóciło się z kolanem na dole (obie normy naraz mogło spełnić ok. 60% sylwetek, teraz ok. 74%, a u osób 150–160 cm 42%), „biodro 55–65°” liczyło tułów dwa razy (dziś biodro ma zakres, ale rusza tylko z dołu), a kolano nad
pedałem ruszało siodło dopiero ponad 20 mm poza normą (dziś wcale).

**Skąd zakresy.** Najlepiej zbadane jest kolano na dole, ale i ta norma to przeliczone zalecenie kliniczne: 25–35° w bezruchu (Holmes, Pruitt, Whalen 1994) plus 8° różnicy (Millour i in. 2019; Bini, Hume 2016: 8 ± 5°).
Tak wychodzi 33–43° **od krętarza**, bo od niego mierzyły badania. Strona i film szukają **środka stawu biodrowego**, wokół którego obraca się udo, a od niego ta sama noga jest prostsza, więc norma to **30–40°**
(stała `TROCH` = 3° w `geom.js`). Skąd 3°: sam punkt biodra zmienia kolano u 13 nagranych kolarzy o 2,6 ± 2,2°, w laboratorium u 31 osób o 4–7° (Galindo-Martínez i in. 2024).
Środek (35°, w pracach 38°) zgadza się z próbami zużycia tlenu i wygody, a granic nikt nie sprawdził: siodło wyraźnie za wysoko (ok. 3 cm) kosztuje ok. 2% tlenu, za nisko raczej wygodę i przód kolana.
W części prac też stoi „30–40°”, ale to inna miara: od krętarza i w najdalszym wyproście, gdzie kąt jest o ok. 3° mniejszy niż przy 6:00.
Bark, łokieć i tor kolan to widełki fitterów; przeglądy literatury nie znajdują dla nich ustalonych zaleceń, a reguła „kolano nad osią pedału” nie ma podstaw biomechanicznych. Kąt kolana zależy od ułożenia stopy (Millour i in.
2020). Przesunięcie bloku nie zmienia mocy, a węższy rozstaw jest trochę sprawniejszy (małe, zgodne badania); słabe są dowody na kliny i na wpływ na ból (Van Sickle, Hull 2007; Paton 2009; Husband i in. 2024) — stąd brak zaleceń. Strona oznacza każdy zakres jako *badania*, *obliczenia* (tułów i biodro) albo *praktyka*.

### Jak dokładny jest pomiar

Agenci AI (nie ludzie) wskazali każdy staw „w ciemno” na klatkach i zdjęciach, połowę w odbiciu, a ja porównałem z tym punkty silnika. Średni błąd punktu w mm:

| | bark | łokieć | nadgarstek | biodro | kolano | kostka | pięta | czubek buta |
|---|---|---|---|---|---|---|---|---|
| film, sam MediaPipe | 11 | 13 | 18 | 24 | 17 | 23 | 4 | 15 |
| film, teraz | 8 | 8 | 5 | 6 | 7 | 9 | 7 | 7 |
| zdjęcia, sam MediaPipe | 10 | 21 | 13 | 25 | 21 | 24 | 21 | 21 |
| zdjęcia, teraz | 8 | 7 | 7 | 12 | 7 | 9 | 7 | 7 |

(31 obrazów, czterech oceniających; wiersze „sam MediaPipe” oceniali dwaj inni na 26 obrazach.) Ten sam film w pełnym HD, w odbiciu i w małej kopii z komunikatora daje kąty zgodne do 1°. Ta sama klatka na
stronie i w filmie: kolano −1,3 ± 1,6°, biodro ± 1,1°, tułów ± 0,7°. Ten sam człowiek ma między dniami kolano inne o 2–3°, więc pewna jest dopiero zmiana o 6–8° (w jednej sesji ok. 5°); kolano nad pedałem różni się o 2–3 cm. To punkt wyjścia do ustawienia roweru, nie diagnoza.

Drugi model zajmuje ok. 200 MB pamięci. Gdy telefon zamknie przez to kartę, następnym razem strona liczy samym MediaPipe i mówi o tym.

### Podwójne sprawdzenie w lustrze (`mirror.js`)

Odbity kolarz ma te same kąty, więc każda różnica między zdjęciem (filmem) a jego odbiciem to błąd pomiaru. Granice są wspólne dla strony i filmu (`TOL`): kąty 2°, noga na klatkach z jazdy 3°, kolano nad
pedałem 10 mm, ruch 5 mm. Na stronie muszą się zgodzić trzy rzeczy: oba spojrzenia modelu na każde zdjęcie, całe liczenie na odbitych zdjęciach i animacja (kolano w całym obrocie do 4°).

Gdy kąty się zgadzają, a ruchy wychodzą inne, wspólną decyzję wybiera `agree`: osobno dla siodła i osobno dla kierownicy bierze ruch, który potwierdzają oba przebiegi. Zgoda nie znaczy, że punkty leżą
na stawach — błędu jednakowego po obu stronach lustro nie pokaże, dlatego punkty warto obejrzeć.

### Animacja obrotu (`ride.js`)

Strona i film rysują kolarza tym samym kodem: sylwetka w ruchu, kafelki z paskiem normy (gruba kreska — teraz, cienka przerywana — po zmianach), na kącie żółtym postój 3 s z żółtą ramką, na czerwonym 7 s z
ramką i rekomendacją (`STOP`), pierwszy obrót bez postojów. Na stronie korba staje tak jak na zdjęciu, a linie idą przez jego punkty, żeby dało się wyłapać źle postawiony punkt.

### Przymiarka strzałkami (`play.js`, `doll.js`)

Siodło i kierownicę przestawia się dwoma krzyżakami jak na padzie, po 5 mm (przytrzymanie przesuwa dalej), a sylwetka od razu się dopasowuje i pokazuje kąty na tle normy. Korbę kręci palec. Jeden mechanizm działa w trzech
miejscach, różni się tylko źródło:

- *Ludzik na rowerze* (przycisk „Ludzik na rowerze”, odnośnik `fit/#ludzik`): rower i ciało z wymiarów w milimetrach, wzrost 150–200 cm. Kąty liczy tak samo jak ze zdjęć: test robi z niego „zdjęcia”, a strona czyta z nich te same liczby.
- *Osoba ze zdjęć* („Przestaw strzałkami” pod werdyktem): kąty po ruchu z tego samego rachunku co werdykt (`plan.moveTo`), więc „Rada strony” daje dokładnie jej „po zmianie”.
- *Osoba z filmu* (`dotyk.js` w skillu): rachunek `model` z `simulate.js`, wklejony do strony w całości.

Po ruchu to prognoza: zmienia się narysowana sylwetka, zdjęcie albo film pod nią zostaje. Kolano na dole dostaje 65% tego, co wychodzi z geometrii (`RESP`), resztę przejmuje stopa, i tak też jest narysowane. Punktów ciała nie da się tu
przesuwać.

### Film: skill `bikefit-film`

Analiza filmu była kiedyś na stronie i została z niej zdjęta: dłuższe nagranie wieszało tablet, a kod nie oceni, czy pomiar jest wiarygodny. Claude ogląda klatki, porównuje z poprzednimi filmami i podaje jedną
decyzję. Instrukcja jest w `SKILL.md`, szczegóły w `references/`.

- `analyze.js <film> --out <katalog>` — jedno polecenie na cały pomiar: punkty ciała (`pose.py`, `limbs.py`, but śledzony na każdej klatce w `shoe.py`), obroty i chwyty (`motion.js`), film odbity w lustrze
  (`lustro.js`) i decyzja (`simulate.js`). Ok. czterech minut na minutę nagrania w pełnym HD.
  Skos kamery (ze spłaszczenia toru stopy) poszerza martwą strefę, a przy ponad 30° nie ma decyzji; przechył kamery czyta z pionowych krawędzi tła.
- `simulate.js <katalog> --saddle-h … --saddle-x … --bar-h … --bar-x …` — kąty dla innego ustawienia niż z rachunku.
- `wynik.js <film> <katalog>` — wynik dla użytkownika: jedna strona HTML z filmem w środku (`dotyk.js`), w której wybiera się chwyt, kręci korbą palcem, przestawia rower strzałkami i nakłada sylwetkę z poprzedniego filmu.
  Z `--gif 1` także zapętlony GIF, po pięć obrotów na chwyt.
- `editor.py <film> <katalog>` — strona do poprawienia punktów na czterech klatkach; `analyze.js … --calib` liczy z nich cały film od nowa.
- `naklejki.py <film> <katalog>` — nieobowiązkowy sprawdzian punktu biodra z trzema kolorowymi naklejkami (krętarz, kolano, kostka): o ile kolano od krętarza różni się u tej osoby od kolana z narzędzia. Zwykle o 0–6°. Tej różnicy
  nigdzie się nie dodaje, bo norma jest już przeliczona. Niepewny pomiar nie podaje liczby.
- `foto.py <zdjęcia…> --postoj|--jazda --out <katalog>` — zdjęcia: otwiera stronę `/fit/` w niewidocznej przeglądarce i zapisuje raport, liczby i obrazy.
- `history.js table|add|log|where|new` — historia w jednym pliku na osobę (`new` i `--history` dla innej osoby niż właściciel). Plik właściciela to `bikefit-historia.json`: tu w `fit/history/`, w rozmowie na claude.ai w plikach projektu.
- `pack.py [katalog]` — buduje paczkę `bikefit-film.skill` do wgrania na claude.ai: dokłada silnik strony, kroje i historię. Po zmianie silnika albo skilla zbuduj ją od nowa.

Nagrania, klatki i punkty ciała nigdy nie trafiają do repozytorium.

### Gdzie co jest — jedno miejsce na każdą regułę

Do 23.12.2026 te same reguły żyły w kilku kopiach (strona, skill w Pythonie, skill w JS) i rozjeżdżały się po każdej zmianie. Teraz zmienia się je tylko tu:

| Co zmieniasz | Gdzie |
|---|---|
| normy, wagi kątów, martwa strefa, nazwy pomiarów | `geom.js` → `STYLES`, `GRIPS`, `WEIGHTS`, `DEADBAND`, `NAME` |
| ile i kiedy przestawiać, „można lepiej” | `plan.js` → `PLAN`, `PLUS`, `solve` |
| granice zgodności z odbiciem, wspólna decyzja | `mirror.js` → `TOL`, `compare`, `agree` |
| wagi i nazwy chwytów na filmie | `motion.js` → `POS_W`, `KINDS` |
| postoje animacji, rekomendacje na rysunku | `ride.js` → `STOP` |
| krok strzałek, granice przestawiania | `play.js` → `STEP`, `person` (`lim`); ludzik — `doll.js` → `LIM`, `KIND`, `BODY` |
| kolory, kroje, kafelki | `look.js` → `TL`; miejsca kafelków — `tiles.js` |

| Plik | Rola |
|---|---|
| `fit/index.html`, `fit/css/fit.css` | strona i style (kolory i motyw z `css/ironroad.css`) |
| `fit/js/geom.js` | silnik: punkty → kąty i wymiary, normy, uwagi do pomiaru |
| `fit/js/plan.js` | decyzja: ile przestawić siodło i kierownicę — wspólna dla zdjęć i filmu |
| `fit/js/mirror.js` | porównanie z odbiciem — wspólne dla zdjęć i filmu |
| `fit/js/look.js`, `tiles.js`, `ride.js` | wygląd rysunku, miejsca kafelków, kolarz w ruchu — wspólne dla strony i filmu |
| `fit/js/play.js`, `fit/css/play.css` | przymiarka strzałkami: sterowanie, sylwetka po ruchu, zdania pod strzałkami — wspólne dla ludzika, zdjęć i filmu |
| `fit/js/doll.js`, `dollart.js` | ludzik na rowerze: model i liczby; sam rysunek |
| `fit/js/limbs.js`, `shoe.js`, `detect.js` | drugi model pozy i biodro, but, tarcza i mostek |
| `fit/js/worker.js` | wątek w tle: modele pozy i but, żeby strona się nie zacinała |
| `fit/js/app.js` | strona: zdjęcia, rysowanie, przeciąganie punktów, panel |
| `fit/js/motion.js` | film: obroty, chwyty, średnie; używa go skill, strona go nie ładuje |
| `fit/vendor/` | MediaPipe Tasks Vision (Apache 2.0), onnxruntime-web (MIT), RTMPose-m (Apache 2.0), kroje Saira (OFL); licencje obok plików |
| `fit/history/bikefit-historia.json` | historia fittingu: same liczby i notatki o rowerze |
| `fit/test/*.test.js` | testy; każdy uruchamia się osobno: `node fit/test/geom.test.js` |

Po zmianie czegokolwiek w `fit/` podbij `?v=` w `fit/index.html`.
