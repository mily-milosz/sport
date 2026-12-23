---
name: bikefit-film
description: Analiza filmu albo zdjęć z boku na rowerze lub trenażerze do bike fittingu — pomiar kątów modelami pozy, podwójne sprawdzenie w lustrze, porównanie z poprzednimi filmami i jedna decyzja, co zmienić w ustawieniu roweru (siodło wysokość i przód–tył, kierownica). Użyj zawsze, gdy użytkownik dołącza film, nagranie albo zdjęcia kolarza z boku (mp4, mov, webm, jpg), pisze o bike fittingu, pozycji na rowerze, ustawieniu siodła, kierownicy lub mostka, prosi „sprawdź pozycję", „nagrałem kolejny film", „co zmienić na rowerze", albo wraca po zmianie ustawień i pyta, czy pomogła — także gdy nie pada słowo „fitting". Również do samego wglądu w historię dotychczasowych filmów i zmian na rowerze.
---

# Bike fit z filmu i ze zdjęć

Pomiar robią skrypty z tego skilla (dwa modele pozy i ten sam silnik obliczeń co strona `/fit/`), a ocenę robisz
Ty: sprawdzasz nagranie, patrzysz na klatki, porównujesz z historią i mówisz jedną rzecz naraz. Użytkownik chce krótkiej
decyzji, nie raportu — wcześniejsze automatyczne wnioski zawiodły właśnie dlatego, że nie umiały ocenić, kiedy pomiar
jest podejrzany.

Skrypty leżą w `scripts/` obok tego pliku (`SK` = katalog tego skilla). Potrzebują `python3` i `node`; brakujące
biblioteki Pythona (`mediapipe`, `onnxruntime`, `opencv-python-headless`, `pillow`) doinstalują się same, tak samo `@napi-rs/canvas` z npm dla
obrazka z wynikiem (`wynik.js`; ok. 35 MB, raz, do `~/.cache/bikefit-film/node`). Kroje strony są w skillu (`assets/fonts`).
`picture.py` pisze polskie znaki czcionką systemową (DejaVu, Liberation, Arial); bez niej wychodzi bez ogonków.

Są zdjęcia zamiast filmu — przejdź do sekcji „Zdjęcia”.

## Przebieg

1. **Znajdź film.** W rozmowie na claude.ai dołączone pliki leżą zwykle w `/mnt/user-data/uploads/`, w Claude Code w
   `/root/.claude/uploads/<id sesji>/`. Jeśli filmu tam nie ma, poszukaj po rozszerzeniu (`find / -name "*.mp4" -mmin -60`);
   archiwum zip rozpakuj. Nie blokuj się pytaniami — o to, co zmieniono na rowerze od poprzedniego filmu i jak się
   jechało, zapytaj razem z wynikiem.
2. **Historii i prognoz jeszcze nie czytaj.** Sprawdź tylko `node SK/scripts/history.js where`, czy plik historii jest na
   miejscu (patrz „Historia") — korbę i styl `analyze.js` bierze z niego sam. Porównania i prognozy dopiero po własnym
   odczycie filmu (krok 6 i „Analiza niezależna od prognoz").
3. **Policz film** (ok. cztery minuty na minutę nagrania w pełnym HD, półtorej minuty przy małym nagraniu):
   `node SK/scripts/analyze.js <film> --out <katalog roboczy>`
   Dodaj `--clipon`, gdy na rowerze jest lemondka (wtedy najniższa pozycja to podłokietniki, nie „aero na klamkach"; liczona zakresami tri).
   Styl i długość korby biorą się z profilu w historii; `--style race|endurance` i `--crank MM` je zmieniają.
   **Skąd są punkty** (wiersz „Punkty:” na wydruku mówi, co zadziałało):
   - But (pięta, palce), oś pedału i suport — `shoe.py`: but śledzony na całym filmie jako sztywny kształt, suport to środek okręgu, po którym
     krąży oś pedału pod butem (poziomo: z tarczy na tle).
   - Łokieć, nadgarstek, kolano i kostka — `limbs.py` (od 23.12.2026): drugi model pozy, RTMPose, na ok. czterech klatkach na sekundę, każda
     wprost i w odbiciu; między nimi prowadzi je tor z wielu obrotów i ruch z pierwszego modelu. Plik (113 MB) pobiera się raz do
     `~/.cache/bikefit-film`; gdy się nie da, skrypt bierze mniejszy z GitHuba.
   - Biodro — z toru kolana: udo jest sztywne, więc biodro to miejsce, od którego kolano jest w całym obrocie tak samo daleko. Pod
     spodenkami biodra nie widać i model pozy stawiał je w każdym chwycie gdzie indziej (2–4 cm). Przez to jedno i to samo siodło dawało na
     filmie 4 kolano na dole 37, 41, 45 i 42°, a teraz 42–43° we wszystkich czterech chwytach.
   - Bark — duży model MediaPipe (od 21.12), średnia z klatki i jej odbicia.
   **Jak dokładnie** — sprawdzone w ciemno (23.12.2026): czterech niezależnych agentów (AI, nie ludzie) wskazało stawy na klatkach filmów 4, 5 i 7,
   w obrazie zwykłym i w odbiciu. Średnia odległość punktu od stawu w mm, w nawiasie poprzedni zestaw punktów: bark 8 (11), łokieć 8 (13),
   nadgarstek 5 (18), biodro 6 (24), kolano 7 (17), kostka 9 (23), pięta i czubek buta 7 (4 i 15). Największe pojedyncze błędy ok. 2 cm: biodro
   pod spodenkami i bark. Kolano na dole wychodzi w każdym chwycie tak samo (do 1,6°), a ten sam film w pełnym HD i w małej kopii z
   komunikatora (854×480) różni się o najwyżej 1° i daje tę samą decyzję.
   Zapasowo: gdy but nie odcina się od tła albo jego tor jest poszarpany, stopa zostaje z modelu pozy (wydruk pisze dlaczego) — obejrzyj ją
   wtedy na klatkach i zrób kalibrację punktami (krok 5). Gdy drugi model się nie wczyta albo jego punkty wychodzą inaczej wprost i w odbiciu,
   zostają punkty MediaPipe z dawnymi poprawkami (kolano i łokieć z długości odcinków) i błędem 2–4 cm: powiedz to w odpowiedzi.
   Wyłączniki do prób: `--limbs off`, `--shoe off`, `--model full`, `--elbow model`.
   **Porównanie ze starszymi wpisami historii:** wpisy bez `limbs` w `quality` liczył starszy zestaw punktów — kolano na dole potrafi się przez to
   różnić o 4–5°, biodro i tułów o 3–5°, łokieć o kilka stopni, przy tym samym ustawieniu roweru (filmy 4, 5 i 7 są przeliczone nową wersją).
   Powiedz to wprost, zamiast tłumaczyć różnicę zmianą na rowerze. Obok `landmarks.json` powstaje `tlo.gray` (tło filmu bez kolarza).
4. **Oceń nagranie i sprawdź je drugi raz w lustrze, zanim uwierzysz liczbom.** Najpierw pierwsze linie wydruku: okrąg korby,
   liczba obrotów i skąd jest suport. Potem **za każdym razem** (ustalenie właściciela, 22.12.2026) podwójne sprawdzenie:
   `node SK/scripts/lustro.js <film> <katalog>`
   Liczy od nowa ten sam film odbity w lustrze, z tymi samymi opcjami (trwa tyle co pierwszy przebieg; daj limit 10 minut), i
   porównuje kąty w każdym chwycie oraz estymację siodła i kierownicy. Odbity kolarz ma te same kąty, więc każda różnica to błąd
   pomiaru. Zgodne: kąty z wagą do 2°, kolano nad pedałem do 10 mm, ruchy do 5 mm, te same chwyty. Film 7 po poprawce: różnica
   0,4° i ta sama decyzja; przed poprawką kolano na dole 34,5° i 38,7° — taki błąd widać dopiero w lustrze.
   Gdy kąty są zgodne, a estymacje różnią się ruchem na granicy opłacalności, skrypt podaje **decyzję wspólną** (ruch, który wychodzi w obu
   przebiegach) i gotowe polecenie `simulate.py …` — policz nim kąty po zmianie i tę decyzję podaj.
   Trzecie sprawdzenie w tym samym wydruku: **kolano na dole w chwytach**. Siodło jest jedno, więc noga powinna być wszędzie zgięta tak samo
   (dobrze do 3°; filmy 4, 5 i 7: 0,6, 0,8 i 1,6°). Większy rozrzut to najczęściej źle postawione biodro w jednym chwycie — obejrzyj jego
   klatki, zanim podasz wysokość siodła.
   Zgodność nie znaczy, że kąty są dokładne: błędu jednakowego po obu stronach (punkt obok stawu, rozmyty but) lustro nie pokaże —
   klatki z kroku 5 oglądasz zawsze.
   - „ZGODNE” — idź dalej; wynik zapisuje się w `lustro.json` i w `result.json` (`quality.mirrorCheck`), a stąd w historii.
   - „NIE ZGADZA SIĘ” — nie podawaj decyzji i nie wybieraj ładniejszego przebiegu. Porównaj `klatki/` i `lustro/klatki/` (a także oba
     `suport.png`), znajdź, który punkt leży źle, popraw przyczynę (`--bb`, kalibracja punktami, lepsze nagranie) i powtórz oba przebiegi.
     Gdy się nie da, powiedz wprost, które liczby są niepewne.
   - Kalibrację punktami (krok 5) rób po tym sprawdzeniu; na katalogu po kalibracji nie trzeba go powtarzać.
   Bez zgodnego sprawdzenia `wynik.js` nie zrobi GIF-a. Nie obchodź tego (`--bez-lustra`, `--mimo-lustra` są do prób skryptu i do
   sytuacji, gdy przyczyna różnicy jest znana i opisana w odpowiedzi).
5. **Obejrzyj klatki kontrolne** z `<katalog>/klatki/` (co najmniej `…-dol.png` i `…-przod.png` każdej pozycji): czy
   szkielet leży na ciele, czy kolano, kostka i biodro są tam, gdzie trzeba. Model czasem gubi stopę albo myli kolano z
   łokciem — wtedy powiedz to wprost i nie opieraj na tej pozycji decyzji.
   Obejrzyj też `suport.png` (tło filmu bez nóg): zielony okrąg ma leżeć na tarczy albo osłonie tarczy, a zielony krzyż
   w jej środku; niebieski to środek toru stopy. Suport ze środka tarczy jest domyślny, bo tor stopy wypada zwykle
   kilka centymetrów za daleko do tyłu (model stawia punkty stopy za blisko pięty, najmocniej z tyłu obrotu). Gdy
   zielony okrąg trafił w coś innego (koło zamachowe trenażera, piasta) albo tarczy nie znaleziono, policz film jeszcze
   raz z `--bb X,Y` — środek suportu w pikselach klatek kontrolnych, odczytany z klatki — albo powiedz, że oś pedału i
   milimetry względem suportu są niepewne.
   Środek suportu z buta leży ok. 2,5 cm niżej niż środek czarnej osłony tarczy — to perspektywa (pedał i stopa są bliżej
   aparatu niż osłona), a nie błąd. Dla stopy, kostki i osi pedału właściwy jest okrąg z buta; tak też krążą osie pedału
   wskazane ręcznie przez użytkownika. Gdy ktoś pyta, czemu kropka suportu nie leży w środku osłony — to jest powód.
   **Kalibracja punktami użytkownika** — gdy but nie dał się śledzić, stopa jest rozmyta albo użytkownik mówi, że punkt jest obok stawu (od 23.12
   już nie przy każdym filmie: punkty leżą średnio 5–9 mm od stawów, czyli tyle, ile wynosi dokładność wskazania palcem). Zrób edytor
   (`editor.py`, patrz krok 8) dla pozycji na klamkach i poproś o poprawienie kostki, pięty, palców i osi pedału na
   czterech klatkach (korba na dole, z przodu, u góry, z tyłu; minimum trzy z osią pedału), w razie potrzeby kolana. Wklejony tekst zapisz do pliku i policz
   film jeszcze raz: `node SK/scripts/analyze.js <film> --out <nowy katalog> --landmarks <katalog>/landmarks.json --calib <plik>`
   (bez ponownego MediaPipe). Edytor rób zawsze z przebiegu bez kalibracji — kalibracja szuka klatek po czasie. Suport i
   promień korby biorą się z okręgu przez osie pedału (mediana z trójek) (na filmie 5 środek
   tarczy był o 2,4 cm za wysoko), a kostka, pięta i palce w każdej klatce — z położenia względem osi pedału, jakie
   wskazał użytkownik (między klatkami interpolowane po kącie korby; punkt niezmieniony = zaakceptowany). Wszystkie
   średnie, kolano nad osią pedału i praca kostki liczą się wtedy od nowa — to wynik do decyzji, nie poprawka z jednej
   klatki. Na filmie 5 kalibracja zmieniła kolano na dole z 33° na 41° (średnio z chwytów 42°), a kolano nad pedałem z
   −41 ± 16 mm na −9 ± 10 mm.
   **Po skalibrowanej analizie zrób filmik nogi:** `python3 SK/scripts/anim.py <film> <katalog po kalibracji>`
   (`--pos N` inna pozycja, `--revs` liczba obrotów, `--slow` zwolnienie). Powstają `noga.gif` i `noga.mp4`: wycinek
   filmu z narysowaną nogą, korbą, przerywaną nogą przy 6:00 i kątem kolana na żywo (zielony w normie, pomarańczowy
   poza nią przy dole obrotu). Obejrzyj kilka klatek (np. `ffmpeg -ss 0.5 -i noga.mp4 -frames:v 1 x.png`) — kreski mają
   leżeć na nodze — i wyślij użytkownikowi GIF razem z wynikiem (MP4 dodatkowo, gdy GIF jest duży). Bez kalibracji też
   działa, ale wtedy stopa bywa przesunięta.
   Na filmiku kolano, kostka i biodro idą zmierzonym torem (od 23.12), więc kreski pokazują to samo, co liczby. Tylko bez drugiego modelu
   kolano wynika jak dawniej z długości uda i podudzia.
6. **Zinterpretuj** według zasad niżej, najpierw tylko z tego filmu: zapisz do `<katalog>/odczyt.md` kąty, ocenę nagrania
   i decyzję z kroków 6–7. Dopiero potem otwórz historię (`node SK/scripts/history.js table` — profil, filmy pozycja po
   pozycji, dziennik) i powiedz, co się zmieniło od ostatniego filmu i czy prognoza się sprawdziła. Zapisanych kątów
   historia nie zmienia; gdy zmienia decyzję (np. odczucia z jazdy), powiedz to wprost i podaj powód.
   „Wynik z rachunku" na wydruku to podpowiedź silnika, nie gotowa odpowiedź.
   **Film, który już był** (data w nazwie pliku i kąty jak w historii): policz go od nowa i pokaż wynik, ale sprawdź w dzienniku, czy
   rower stoi jeszcze tak samo. Gdy nie, napisz w odpowiedzi i w GIF-ie (`--note "Stary film: …"`), żeby nie ustawiać teraz roweru
   według niego. Drugi raz go do historii nie dodawaj — wystarczy wpis w dzienniku, co zmieniło przeliczenie. Gdy to ta sama jazda w
   lepszej jakości (oryginał z telefonu zamiast kopii z komunikatora — porównaj czas trwania, datę w metadanych i kilka klatek),
   zastąp liczby starego wpisu: `history.js add … --id film-05 --date …`. Film 5 z WhatsAppa (854×480) i oryginał Full HD różnią się
   w kątach do 1°, a decyzja jest ta sama (siodło 17 mm w górę).
7. **Policz, co dadzą siodło i kierownica:** `python3 SK/scripts/simulate.py <katalog>`
   To jest ESTYMACJA ŁĄCZNA — z niej bierzesz liczby do przestawienia. Symulacja buduje model 2D każdej pozycji z filmu
   (długości odcinków ciała, okrąg kostki, korba; kolano na dole przy 6:00; tułów idzie za kierownicą) i szuka ustawienia co 1 mm.
   **Siodło ustawia noga, kierownicę — tułów i ręce** (ustalenie właściciela, 23.12: „to głównie noga, a pozycja wyścigowa wiąże się bardziej z
   tułowiem i rękami”). Najpierw siodło (góra/dół, przód/tył) tylko z kolana na dole, kolana u góry i kolana nad pedałem, potem kierownica (góra/dół,
   dalej/bliżej) z tułowia, biodra i barku do nadgarstka. Dlatego siodło wychodzi takie samo w stylu endurance i wyścigowym. Przedtem kąty
   liczyły się razem i siodło szło w górę także po to, żeby obniżyć tułów (klatki z filmu 7 w stylu wyścigowym: 15 mm w górę, kolano 33 → 27°).
   W każdej części bierze ruch, który najbardziej poprawia wynik we wszystkich pozycjach naraz (pozycje z wagą czasu jazdy, wagi kątów jak w
   „Wagi kątów"). Czy trzeba coś ruszyć, rozstrzyga norma z martwą strefą: wyjście poza normę o dokładność pomiaru (kąty 2°, kolano nad pedałem 20 mm) nie
   jest powodem do ruchu. **Ile ruszyć — ku środkowi normy** (życzenie właściciela, 23.12: „ciągnij do środka normy, czyli maksymalnie ulepszaj, nawet jak
   człowiek jest w normie; może nie zmieniać, ale jak zmieni o tyle, poprawi sobie widełki”):
   - *Trzeba ruszyć siodło albo kierownicę* → siodło idzie od razu do środka normy kolana, kierownica do samej normy i dalej ku środkowi, najwyżej do 30 mm razem.
   - *Nic nie trzeba ruszać* → werdykt „zostaw”, a wydruk ma wiersz **„MOŻNA LEPIEJ (nie trzeba)”**: ruch co 5 mm i kąty, które przybliża do środka normy
     (`better` w symulacja.json). Podaj go zawsze, gdy jest, wyraźnie jako nieobowiązkowy: „zostaw; można lepiej: 5 mm w dół, kolano na dole 35 → 38°,
     środek normy”. Gdy go nie ma, powiedz, że kąty są blisko środka. Nie wymyślaj podpowiedzi sam i nie zamieniaj jej w zalecenie.
     Warunki: poprawa co najmniej 2°, żaden kąt nie wychodzi z normy, siodło tylko z nogi, kierownica jednym ruchem (przy prawie prostych rękach wcale —
     najpierw ugnij łokcie), kolano nad pedałem z filmu nie ciągnie (dokładność 2–3 cm). Musi wyjść też w odbiciu — lustro.js zapisuje wspólną część w
     lustro.json, a simulate.py bierze ją stamtąd sam, dlatego uruchom go po kroku 4. Gdy odczucia mówią co innego (np. nacisk na dłonie), odczucia ważą więcej.
   Łokieć i bark do łokcia nie liczą się wcale;
   ruch kierownicy do przodu odpada przy łokciu 5° przed górną granicą jego zakresu (szosa: 155°). Wydruk: stan teraz, wpływ pojedynczych ruchów o 10 mm, etapy
   dojścia i wiersz „ESTYMACJA ŁĄCZNA" — suma ruchów do przestawienia naraz, kąty po zmianie w każdej pozycji i to, co
   zostaje poza zakresem. Gdy któryś ruch dojdzie do granicy modelu (siodło 40/30 mm, kierownica 80 mm), wydruk mówi to
   wprost: to znaczy „ile się da", a nie dokładna liczba — powiedz to użytkownikowi. Kierownicę symulacja rusza tylko
   wtedy, gdy tułów, biodro albo bark do nadgarstka są poza normą (po ruchu siodła) — nie
   dla barku do łokcia ani łokcia (waga 0 — ugięcie to wybór zawodnika) ani kąta, który już jest w normie; taki kąt daje najwyżej podpowiedź (filmy 6 i 7:
   76–80 mm do przodu tylko dla barku do łokcia; klatki z filmu 7 na stronie: 80 mm w górę i 68 do przodu dla tułowia
   43 → 46° w normie i łokcia). Łokieć poza normą: tułów i bark do nadgarstka symulacja liczy przy łokciu przyciętym do
   najbliższej granicy (wydruk: „przy łokciu 140°: …”, w symulacja.json `nowForDecision`, `elbowNorm`; kąty jak na filmie
   — `afterAsFilmed`). Właściciel chce przestawiać od razu całość z estymacji, a potem korygować mniejszymi krokami na nowym filmie; nie dziel zmian na etapy i nie każ czekać
   z kierownicą na siodło. „Wynik z rachunku" z analyze.js liczy jednym strzałem i bez modelu — gdy się różni, powiedz to
   jednym zdaniem i podaj estymację. Wynik idzie też do `<katalog>/symulacja.json` (z niego korzystają edytor i filmiki).
   Ruch poniżej 5 mm estymacja zeruje (to „zostaw"): mniej niż podziałka kierownicy i dokładność pomiaru; resztę liczy wtedy od nowa. Wyjątek:
   mały ruch, który wyrównuje duży (siodło 30 mm do tyłu wydłuża nogę, więc 4 mm w dół są potrzebne), zaokrągla do 5 mm (od 23.12).
   Trzy zasady dołożone 22.12 po przeliczeniu filmu 5 (strona liczy tak samo):
   - **Kolano na dole pilnuje wysokości siodła.** Siodło w górę dla kolana u góry nie może wepchnąć kolana na dole w brzeg normy (30%
     szerokości), a jego martwa strefa działa tylko po tej stronie, po której kąt już wyszedł. Przedtem film 5 dostawał 28 mm w górę i kolano
     31° przy normie 33–43°; teraz 17 mm i 36°.
   - **Bez zbędnych ruchów.** Drugi ruch, który prawie nic nie poprawia (film 5: siodło 11 mm do tyłu dla 0,3° u góry), odpada. Na większy
     zamieniam go tylko wtedy, gdy kąty są po nim wyraźnie bliżej normy (do 23.12 krótki film dostawał 30 mm do przodu zamiast 3 mm w dół,
     czyli zamiast „zostaw”).
   - **Proste ręce** (łokieć jak wyżej) blokują też siodło do tyłu — chyba że kolano jest za daleko przed osią pedału — a bark do
     nadgarstka pod normą nie rusza wtedy roweru (`armsLock` w symulacja.json): kierownica w dół daje ok. 1° na 50 mm i tułów 5° niżej.
     Rada to samo „ugnij łokcie”, bez „10 mm do tyłu”.
   **Gdy decyzja jest inna niż estymacja** (także „zostaw") albo użytkownik przestawił rower po swojemu, policz to
   ustawienie przed edytorem i filmikami: `simulate.py <katalog> --saddle-h MM --saddle-x MM --bar-h MM --bar-x MM` —
   paski „po zmianach" pokazują wtedy kąty dla decyzji. Model zakłada, że zawodnik siedzi i trzyma ręce tak jak na filmie,
   więc prognoza nogi jest pewniejsza niż łokcia, tułowia i kolana nad pedałem (film 7: noga ±2°, łokieć −30°).
8. **Narysuj decyzję na obrazku z sylwetką:**
   `python3 SK/scripts/picture.py <film> <katalog> --saddle-h MM --saddle-x MM --bar-h MM --bar-x MM`
   Milimetry to Twoja decyzja z kroków 6–7, nie „wynik z rachunku": plus = w górę / do przodu, minus = w dół / do tyłu,
   0 = zostaw. Podawaj zawsze wszystkie cztery (pominięty parametr wyjdzie jako „nie oceniano"); zakres w rodzaju
   „1–2 mm" podaj jako środek (1.5). `--note "…"` dopisuje pod spodem jedno zdanie, np. „najpierw siodło, potem nowy
   film". Domyślnie klamki z pedałem na dole; `--frame przod|gora` i `--pos N` wybierają inną klatkę. Powstaje
   `<katalog>/zalecenia.png`: przygaszony kadr z sylwetką; wypełnione łuki kątów (kolano, tułów, bark, łokieć) z kartą
   — wartość i pionowy pasek normy; tory kolana i biodra w obrocie (uśrednione ze wszystkich obrotów) z kołysaniem
   biodra w mm; okrąg korby i okrąg kostki; stopa jako trójkąt kostka–pięta–palce (but), a oś pedału osobno, na końcu
   ramienia korby, pod przodem stopy — kostka nie leży na osi pedału, tylko nad piętą; strzałka przy siodle i przy
   kierownicy (kierunek zgodny z proporcją zmian, długość nie w skali; zielone „zostaw", gdy bez zmian); pod zdjęciem
   pomiary spoza tej klatki na paskach normy (kolano i biodro u góry, kolano względem osi pedału, praca kostki) i podpis
   z decyzją. Kostka na klatce to przecięcie okręgu kostki (kostka krąży z pedałem po okręgu o promieniu korby) z
   okręgiem goleni wokół kolana — trafia lepiej niż model, ale na rozmytym filmie z przodu i z tyłu obrotu potrafi wyjść
   1,5–2 cm za wysoko. Gdy użytkownik wskaże, gdzie jest kostka, albo widzisz to na klatce, narysuj od nowa z
   `--ankle X,Y` (piksele klatek kontrolnych). Kąty na kartach to średnie z obrotów, nie z tej jednej klatki.
   **Ręczna poprawka punktów:** `python3 SK/scripts/editor.py <film> <katalog> [--pos N] [--frame dol|gora|przod]`
   robi `<katalog>/edytor.html` — na górze werdykt (estymacja łączna z `symulacja.json`, więc najpierw krok 7), niżej cztery klatki pozycji (korba na dole, z przodu, u góry, z tyłu) z punktami do przeciągania
   (działa na telefonie: wybór punktu i stuknięcie w miejsce, lupa, przesuwanie o pół piksela), z łukami kątów w kolorze
   oceny, paskami norm z wagami (średnia z obrotów poprawiona o różnicę Twoje punkty − model) i przyciskiem „Kopiuj
   punkty". Klatki bierze dokładnie te, na których liczył model (czytanie filmu po kolei, klatka round(t·fps)) —
   przewijanie (ffmpeg -ss) trafia o 1–2 klatki dalej, a stopa przesuwa się wtedy o ok. 4 cm. Na claude.ai
   utwórz z niego artefakt (stronę) i podaj link; gdzie się nie da — wyślij plik. Gdy stopa jest rozmyta albo
   użytkownik mówi, że punkt jest nie tam, zaproponuj edytor od razu. Wklejony tekst zapisz do pliku i narysuj od nowa z
   `--points <plik>`: poprawione punkty (także suport i oś pedału) zastępują model na tej klatce, a karty pokazują
   średnią z obrotów poprawioną o różnicę (znak ✎). Tabela w edytorze
   pokazuje, o ile kąty z punktów użytkownika różnią się od modelu na tej samej klatce — taka różnica przy rozmytej
   stopie jest błędem modelu na całym nagraniu, więc uwzględnij ją w ocenie średnich (np. kolano na dole).
   **Obejrzyj go przed wysłaniem:** strzałki mają stać przy siodle i kierownicy i mówić dokładnie to samo co tekst,
   karty nie mogą zasłaniać stawów, a kostka ma leżeć na stawie.
9. **Zrób wynik jako jeden GIF w formie strony `/fit/` (to jest główny wynik analizy — ustalenie właściciela, 22.12.2026):**
   `node SK/scripts/wynik.js <film> <katalog> --saddle-h MM --saddle-x MM --bar-h MM --bar-x MM [--note "Hasło: zdanie"]` (te same
   milimetry co w kroku 8; po kalibracji punktami — na katalogu po kalibracji; ok. 20 s). Powstaje `<katalog>/wynik.gif` (ok. 4 MB, ok. 40 s,
   przy wielu czerwonych kątach nawet 2 minuty, zapętlony; większy niż 4,6 MB rysuje się sam jeszcze raz w mniejszej skali — 5 MB nie otwierało się w telefonie) i `wynik.mp4`
   z tych samych klatek. Układ jak na stronie: u góry chwyty z filmu (z wagą), pod nimi film z liniami, łukami i kafelkami
   z paskiem normy, niżej werdykt (siodło, kierownica), rekomendacje oraz kąty i normy — najpierw te poza normą.
   - Ruch (życzenia właściciela, 22.12.2026): w każdym chwycie **pięć kolejnych obrotów** (`--revs N` zmienia). Film staje tylko tam,
     gdzie kąt jest poza normą, w tym miejscu obrotu, w którym go widać: **żółty na 3 s** z żółtą ramką kafelka, **czerwony na 7 s** z
     czerwoną ramką i paskiem z rekomendacją na zdjęciu. Każdy czerwony kąt ma własne zatrzymanie, żółte z tego samego miejsca stoją
     razem; kąt w normie nie zatrzymuje. Żółty = do 2° za granicą (kolano nad pedałem do 20 mm, bo tyle wynosi dokładność z filmu).
   - Na kafelkach stoją średnie ze wszystkich obrotów chwytu, kąt kolana w ruchu — na żywo. W „Kąty i normy” kolano to średnia ważona
     ze wszystkich chwytów (ta do decyzji), więc może się różnić o 1–2° od kafelka na zdjęciu.
   - Gdy coś zmieniasz, dochodzi obraz „Po zmianach” (model po przestawieniu siodła i kierownicy na zdjęciu, obecna pozycja
     przerywaną), a na paskach obok grubej kreski (teraz) stoi cienka przerywana (po zmianach). Kąty „po zmianach” są z
     symulacja.json: gdy decyzja jest inna niż estymacja, policz najpierw `simulate.py` z tymi samymi milimetrami.
   - Podpowiedź „Można lepiej” pojawia się sama pod werdyktem, w rekomendacjach i na paskach (cienka przerywana kreska), gdy decyzja jest ta sama co estymacja.
   - Rekomendacje pisze skrypt (siodło, kierownica, łokcie, co zostaje poza normą). To, co wiesz tylko Ty — odczucia, inne obecne
     ustawienie roweru, uwaga o nagraniu — dopisz przez `--note` (można kilka razy, jedno–dwa krótkie zdania każda).
   - Rysuje ten sam kod co strona (`look.js`, `tiles.js`, `ride.js`), więc zmiana wyglądu strony zmienia też wynik z filmu — nie poprawiaj
     wyglądu tylko w skrypcie. Strona robi ze zdjęć taką samą animację i też pokazuje wynik dopiero po sprawdzeniu w lustrze.
   Wydruk „Zatrzymania:” wymienia każdy kąt poza normą z rekomendacją, którą zobaczy użytkownik — sprawdź, czy nie przeczy Twojej
   decyzji i odpowiedzi.
   **Obejrzyj przed wysłaniem** klatki z `<katalog>/wynik-klatki/` (po jednej z każdego zatrzymania): kreski na ciele, kafelki nie
   zasłaniają sylwetki, werdykt i milimetry zgodne z krokami 6–7. Wydruk podaje kolano, tułów i łokieć z linii przy 6:00 obok
   pomiaru — różnica do 2–3° to jeden obrót wobec średniej, większa znaczy, że linie nie leżą na ciele.
   Gdy `@napi-rs/canvas` nie da się zainstalować (brak dostępu do npm), zostaje `python3 SK/scripts/wynik.py …` z tymi samymi
   parametrami: ta sama treść w dawnym wyglądzie, w dwóch plikach (`wynik.gif`, `po-zmianach.gif`).
10. **Odpowiedz** w formacie z sekcji „Odpowiedź" i dołącz `wynik.gif` skopiowany pod czytelną nazwą, np. `Wynik filmu 2026-12-22.gif`
   (na claude.ai narzędziem do przekazywania plików, SendUserFile, do pokazania od razu; w Claude Code podaj ścieżkę). `wynik.mp4`,
   `zalecenia.png` i `noga.gif` — gdy użytkownik o nie prosi albo GIF u niego nie działa.
11. **Zapisz liczby:** `node SK/scripts/history.js add <katalog>/result.json --changes "…" --feel "…" --note "…"`
    i postępuj z plikiem tak, jak mówi sekcja „Historia". Zmianę na rowerze albo odczucia zgłoszone bez filmu dopisz
    przez `history.js log --text "…"`. Prognozę zapisuj osobnym wpisem zaczynającym się od „PROGNOZA:".

Jeśli skrypt się wywróci, przeczytaj komunikat i napraw przyczynę (brak pakietu, nieczytelny film). Nie zastępuj
pomiaru ocenianiem kątów „na oko" z klatek — dokładności 2–3° tak się nie uzyska. Gdy się nie da, powiedz, co blokuje.

## Zdjęcia

Zdjęcia (2–4 z jednego miejsca z boku: korba na dole, z przodu, u góry, z tyłu) ocenia ten sam silnik co strona:
`python3 SK/scripts/foto.py <zdjęcia…> --postoj|--jazda --out <katalog> [--bike trainer|road|mtb] [--style endurance|race|tri] [--crank MM]`

- `--postoj` — rower stoi i korba jest ustawiana ręcznie; `--jazda` — w trakcie pedałowania albo klatki z filmu. Normy kolana różnią się o 8°,
  więc wybierz na podstawie zdjęć i słów użytkownika; gdy nie wiadomo, zapytaj.
- Skrypt otwiera stronę `/fit/` w niewidocznej przeglądarce (Chrome i `playwright`; pliki strony z repozytorium albo z GitHuba, raz ok. 60 MB) —
  zdjęcia nie opuszczają komputera. Trwa ok. pół minuty. Podwójne sprawdzenie w lustrze robi się samo.
- **Obejrzyj każde `zdjecie-N.png`** (punkty na stawach?), a dopiero potem czytaj `raport.txt`. „NIE ZGADZA SIĘ” = bez decyzji; powiedz, który punkt
  jest niepewny. Ręcznie punkty poprawia się na stronie (https://mily-milosz.github.io/sport/fit/ — przeciąganie, wynik przelicza się od razu).
- Odpowiedź jak przy filmie (sekcja „Odpowiedź”), z obrazkiem `strona.png` albo `zdjecie-N.png`. Do historii filmów zdjęć nie dodawaj —
  wystarczy wpis w dzienniku. Na zdjęciach z postoju kąty są o kilka stopni inne niż w ruchu, więc nie porównuj ich wprost z filmem.
- Dokładność (te same oceny w ciemno, 15 zdjęć i odbić): punkty średnio 7–9 mm od stawów, biodro 12 mm. Ta sama klatka na stronie i w analizie filmu:
  kolano −1,3 ± 1,6°, biodro ± 1,1°, tułów ± 0,7°, bark do nadgarstka ± 1,1°. Zdjęcie szerokie na 900 px, prześwietlone albo mocno skompresowane jeszcze
  wystarcza (kąty do 2°). Bardzo ciemne z szumem daje kąty do 3°, a gdy punkty się rozjeżdżają, podwójne sprawdzenie wstrzymuje wynik i nazywa punkt.
- Kolano na dole przy prawie prostej nodze jest bardzo czułe na ułożenie stopy: opuszczenie pięty o 5° prostuje je o 6–11°. Gdy stopa na dole jest poza
  typowym zakresem (−2…28°), strona liczy wysokość siodła tak, jakby stała na jego brzegu, i pisze to w szczegółach. Powiedz wtedy, że najpewniejsze
  jest zdjęcie ze stopą jak w czasie jazdy albo film.

## Analiza niezależna od prognoz

Ustalenie właściciela (22.12.2026): każdy film oceniasz od zera, z tego, co na nim widać. Prognoza z modelu i wcześniejsze
liczby służą tylko do porównania po fakcie — prognoza jest po to, żeby sprawdzić model, więc dopasowany do niej pomiar
niczego nie sprawdza.

- **Kąty bierzesz ze skryptu takie, jakie wyszły.** Nie zaokrąglaj ich w stronę prognozy i nie uśredniaj z nią.
- **Ten sam sposób liczenia, niezależnie od wyniku.** Drugi przebieg, `--bb`, `--shoe off`, `--model`, inny podział na
  pozycje albo poprawka punktu są dozwolone tylko z powodu widocznego na klatkach (punkt poza stawem, okrąg nie na
  korbie, źle nazwany chwyt) — nigdy dlatego, że liczba nie zgadza się z prognozą. Klatki sprawdzaj tak samo dokładnie,
  gdy wynik się zgadza.
- **Prognoza znana z tej samej rozmowy** też nie wchodzi do oceny: najpierw zapisz odczyt (krok 6), potem zestaw liczby.
- **W odpowiedzi** po „Wyniku" dodaj „Prognoza a pomiar": kąt, prognoza, pomiar, różnica. Różnica do 2–3° (kolano nad osią
  pedału do 10 mm) mieści się w powtarzalności. Większą podaj wprost, bez tłumaczenia na siłę; możliwe przyczyny (inne
  przestawienie roweru, kadencja, kamera, błąd modelu) nazwij przypuszczeniami, dopóki klatki ich nie potwierdzą.
- **Decyzja wynika z pomiaru.** Gdy pomiar przeczy prognozie albo poprzedniej radzie, wygrywa pomiar z pewnego nagrania.

## Jak czytać liczby

Zakresy zależą od roweru i są w silniku: `geom.js` (`STYLES`, `GRIPS`, `DYNAMIC`, `elbowFull`). Ustalił je właściciel 22.12.2026
na podstawie zestawienia 22 źródeł (literatura, fitterzy, aplikacje). W ruchu, na klamkach:

| | kolano na dole | kolano u góry | biodro u góry | tułów | bark do nadgarstka | bark do łokcia | łokieć | kolano nad pedałem |
|---|---|---|---|---|---|---|---|---|
| szosa endurance | 33–43° | do 115° | od 45° | 40–50° | 80–90° | 65–90° | 140–160° | −40…0 mm |
| szosa wyścig | 33–43° | do 115° | od 45° | 30–45° | 80–90° | 65–90° | 140–160° | −40…0 mm |
| tri (lemondka) | 33–43° | do 115° | od 35° | 15–25° | — | 75–90° | 90–100° | — |
| MTB endurance | 33–43° | do 115° | od 45° | 50–65° | — | 60–90° | 140–160° | −40…0 mm |
| MTB wyścig (XC) | 33–43° | do 115° | od 45° | 45–65° | — | 60–90° | 140–160° | −40…0 mm |

**Audyt norm (23.12, zatwierdzony przez właściciela):** noga i łokieć mają te same normy na każdym rowerze, od stylu zależy tułów. Stare normy przeczyły
sobie: kolano u góry do 112° z kolanem na dole mogło spełnić naraz ok. 60% sylwetek (przy 115° ok. 90%), biodro u góry to tułów + ok. 17°, więc zakres
55–65° liczył tułów dwa razy, a łokieć 150–160° w wyścigu sam obniżał kierownicę o 23 mm. Rada „siodło 17 mm w górę” dla filmów 4 i 5 wynikała tylko z
granicy 112° — nie powołuj się na nią. Kolano nie zależy od roweru także w badaniach (szosa i czasówka bez istotnej różnicy, Jongerius i in. 2022).
Kostka pracuje do 30°. Na zdjęciu w bezruchu kolano na dole ma o 8° mniej (25–35°). Dla barku, biodra i łokcia badania
nie mają zaleceń — to praktyka fitterów. W niższych chwytach tułów i biodro schodzą o tyle samo (górny +6°, aero −8°,
dolny −12°). Pozycja na lemondce (`--clipon`) liczy się zakresami tri — osobnego stylu „szosa z lemondką” już nie ma.

**Ręce (ustalenia właściciela 22.12).** Bark mierzę pod pachą na dwa sposoby: do nadgarstka (biodro–bark–nadgarstek) i do łokcia
(biodro–bark–łokieć). Z rąk o kierownicy decyduje tylko bark do nadgarstka — mówi o wysięgu (szosa 80–90°, Motionysis; tylko na
klamkach, w innych chwytach bez zakresu). Bark do łokcia to w praktyce bark do nadgarstka minus połowa ugięcia łokcia,
(180 − łokieć) / 2 — jest tylko do wglądu, bo liczony osobno dodawałby łokieć drugi raz (stąd była rada „kierownica 90 mm do
przodu i 100 mm w górę”). Łokieć to sposób trzymania rąk: tylko podpowiedź i blokada „kierownica dalej” przy prawie prostych
rękach. Żeby łokieć nie wpływał na wynik, tułów i bark do nadgarstka do decyzji liczę tak, jakby łokieć był w normie (poza nią —
przy najbliższej granicy; film 7: łokieć 124° → przy 140° tułów 42 → 46°, bark do nadgarstka 88 → 84°). Mów wtedy obie liczby:
jak na filmie i przy łokciu w normie. Biodro u góry liczę na razie tak, jak jest na filmie (przeliczanie go przy łokciu w normie
czeka na decyzję właściciela — na filmie 7 dawałoby kierownicę 27 mm w dół i 27 do przodu zamiast 5 i 4).

**Wagi kątów** (`geom.js` → `WEIGHTS`) — ustalone z użytkownikiem; decydują, co jest ważniejsze, gdy kąty się kłócą:

| kąt | waga | dlaczego |
|---|---|---|
| kolano na dole | 3 | jedyny kąt z badań — wysokość siodła |
| biodro u góry | 2 | ciasne biodro: ból i utrata mocy |
| kolano u góry | 1,5 | obciąża kolano, ale siodłem prawie go nie zmienisz |
| tułów | 1,5 | aero i komfort, zależy od celu |
| bark do nadgarstka | 1 | wysięg kierownicy; wytyczna fitterów |
| kolano nad osią pedału | 1 | reguła umowna |
| praca kostki | 0,5 | tylko świadek wysokości siodła |
| łokieć, bark do łokcia | 0 | sposób trzymania rąk, nie ustawienie roweru — tylko do wglądu |

Martwa strefa: odchylenie do 2° (kolano nad pedałem — do 20 mm, na zdjęciach tak samo) mieści się w powtarzalności pomiaru i nie jest
powodem ani do ruchu, ani do jego wstrzymania — ta sama strefa decyduje o kolorze na stronie, o zaleceniu i o werdykcie. Kolano nad osią pedału
z filmu i praca kostki są w silniku tylko informacją (nie trafiają do priorytetów); symulacja liczy kolano nad osią
pedału tylko przy pewnym torze stopy, a kostki wcale. Wydruk `analyze.js` oznacza `!` kąt
poza zakresem i martwą strefą, `~` — tuż za granicą, w martwej strefie, a wiersz „priorytety" układa przekroczenia od
największej kary (waga × stopnie). Decyzje bierz z góry tej listy; kąt z wagą 0,5 nie wygrywa z kątem z wagą 3.
Kolano (dół i góra) oceniaj średnio ze wszystkich pozycji filmu — siodło jest jedno, a noga pracuje w każdym chwycie tak
samo; pojedyncza pozycja o 1–2° za granicą to nie powód do zmiany.

**Kolano u góry.** Siodło przesuwa oba końce ruchu naraz, ale nierówno: 10 mm w górę to ok. 4–5° mniej zgięcia na dole
i tylko ok. 1,5° u góry, więc kolana u góry nie naprawisz siodłem bez wyprowadzenia dołu z zakresu. Wysokość siodła
rozstrzyga kolano na dole; kolano u góry ponad zakres przy dobrym dole zostaje do obserwacji.

**Tylko siodło i kierownica.** Zalecasz wyłącznie ruchy siodła (wysokość, przód–tył) i kierownicy (dalej–bliżej,
wyżej–niżej), w milimetrach — tak ustalił użytkownik. O korbie, blokach, mostku i podkładkach nie mówisz wcale, także
„informacyjnie": czym ustawić kierownicę, to sprawa roweru. Gdy kąta nie da się wprowadzić w zakres siodłem
i kierownicą (symulacja mówi wtedy „Dlaczego"), powiedz to wprost jednym zdaniem i zostaw.

**Waga pozycji = jak często jeździ się w niej na co dzień, w terenie i na zawodach — nie długość ujęcia na filmie** (ustalenie właściciela, 22.12.2026): klamki 5, dolny chwyt 3, na kierownicy 2,
aero na klamkach 1. Kolano na dole to średnia ważona, a biodro i tułów danej pozycji liczą się z tą wagą —
w aero na klamkach kąt musi wyjść ok. 10° za granicę, żeby ruszać kierownicę (motion.js `POS_W`, simulate.py `POS_W`).

**Jeden rower, jedna decyzja.** Siodło i kierownica są jedne dla wszystkich pozycji, a noga pracuje w każdym chwycie
tak samo. Nie podawaj osobnych zaleceń dla każdej pozycji — prowadzi pozycja na klamkach, pozostałe sprawdzają kierunek.

**Jakość nagrania decyduje o tym, czemu wolno wierzyć.**
- Spłaszczenie okręgu korby poza 0,90–1,10 = kamera stała skośnie: milimetry są przekłamane o 15–20%, kolano nad pedałem
  bez wartości; kąty ucierpią mniej. Ten sam film potrafi dać 1,08 w jednym przebiegu i 1,13 w drugim — wynik blisko
  progu traktuj jako niepewny, zamiast powtarzać przebieg, aż przejdzie.
- Rozrzut stopy powyżej 0,10 = rozmyty but (słabe światło, okno w tle): kierunek pewny, milimetry orientacyjne.
  Kąty z małego nagrania (854×480) są wiarygodne (film 5: do 1° od oryginału), ale kolano nad pedałem tylko do 1–2 cm, więc przy dużym
  rozrzucie **nie opieraj na nim decyzji przód–tył** — decyduje odczucie, a ruch siodła najwyżej 5 mm na próbę. Gdy liczą same punkty
  MediaPipe (brak drugiego modelu), stopa bywa kilka centymetrów obok buta, a kolano na dole o 3–5° inne: ocenę wysokości dawaj wtedy tylko, gdy
  wszystkie pozycje wypadają po tej samej stronie zakresu. Na klatkach kontrolnych sprawdzaj, czy kostka leży na stawie (kostka boczna), a
  palce na czubku buta.
- Mniej niż 4 obroty w pozycji = za mało na średnią.
- Film i jego odbicie różnią się o więcej niż 2° albo dają inną decyzję (krok 4) = jeden z przebiegów jest błędny; dopóki nie wiesz
  który, nie ma decyzji.
- Powtarzalność kątów między przebiegami i filmami to 2–3°. Mniejsza różnica nie jest zmianą.

**Siodło — wysokość.** Z kolana przy korbie pionowo w dół (6:00), średnio ze wszystkich pozycji — tak samo liczy strona
ze zdjęć. To nie jest największy wyprost w obrocie: ten wypada 10–15° wcześniej i jest o 1–2° prostszy (`result.json`
podaje oba: `m.kneeBottom` i `kneeMinExt`; `kneeAt` mówi, które wzięto — bez pewnego okręgu korby zostaje wyprost).
Ile przestawić — z estymacji łącznej (krok 7), całość naraz. Drugim świadkiem jest kostka: gdy
zakres jej pracy przekracza ok. 30° i palce są mocno w dół, stopa „sięga" po pedał (siodło za wysoko), a kolano w
różnych chwytach różni się wtedy o 10–18°. Przy dobrej wysokości pozycje zgadzają się co do 2–3°. Po zmianie
nowy film i korekty mniejszymi krokami.

**Siodło — przód–tył.** Kolano nad osią pedału przy korbie poziomo — tylko z pozycji na klamkach, z dokładnością 2–3 cm,
a sama reguła jest umowna. Zmianę podpowiadaj dopiero ponad 20 mm poza zakresem, a najpierw porównaj z pozycją
na kierownicy i z biodrem za suportem: gdy tylko na klamkach kolano jest daleko za pedałem, a biodro bardziej z tyłu,
zawodnik po prostu usiadł dalej na siodle (film 7). W niskich chwytach łokieć zasłania
kolano z przodu obrotu i pomiar jest fałszywy. Odczucie „zsuwam się na ręce" waży tu więcej niż milimetry. Cofnięcie
siodła wydłuża drogę do pedału: na 10 mm do tyłu ok. 3 mm w dół. Oś pedału liczy się od suportu: suport przesunięty o
4 cm do tyłu daje kolano o 4 cm „za bardzo z przodu". Dlatego tę liczbę i milimetry względem suportu porównuj tylko
między filmami z tym samym źródłem suportu (wiersz „suport z" w historii); kąty porównuj zawsze. Zsuwanie się na ręce
przy kolanie daleko za osią pedału nie jest powodem do cofania siodła — sprawdź najpierw, czy nos siodła nie opada.

**Najpierw siodło — na każdym rowerze.** Siodło wynika tylko z nogi (kolano na dole, u góry, nad pedałem), a kierownica z tułowia, biodra i
barku do nadgarstka: do normy i dalej ku jej środkowi, najwyżej do 30 mm razem. Nie tłumacz ruchu siodła tułowiem ani stylem jazdy. Strona liczy tak samo. Na rowerze z kołami (szosa, MTB) kierownicę
zmienia się podkładkami pod mostkiem albo innym mostkiem: uruchom wtedy `simulate.py … --bike road` (albo `mtb`)
i opisuj kierownicę jako „podkładki pod/nad mostek” i „krótszy/dłuższy mostek”.

**Kierownica.** Gdy łokieć na klamkach jest 5° przed górną granicą zakresu lub dalej (szosa: 155°), nie zalecaj kierownicy
dalej: tułów się od tego nie pochyla, prostują się tylko ręce i ciężar idzie na dłonie. Ta blokada dotyczy wyłącznie
ruchu do przodu — ruch w górę albo w dół zostaje (kierownica 10 cm za nisko przy prostym łokciu to dalej „w górę",
nie „zostaw"). Sprawdź w historii („dłoń przed suportem" a „tułów"), czy wcześniejsze przesunięcia kierownicy w ogóle
zmieniły kąt tułowia.

Łokieć przy górnej granicy to też rada sama w sobie, nawet w normie. Model trzyma ugięcie łokcia
stałe (to wybór zawodnika — kilka stopni to tylko kilka mm bliżej bark–dłoń; do decyzji z normy), więc dopisz do kierownicy
„ugnij łokcie i rozluźnij barki; jeśli się nie da — 10 mm do tyłu" (`elbowTip` w symulacja.json). Gdy bark do nadgarstka
jest przy tym pod normą (`armsLock`), zostaje samo „ugnij łokcie”: kierownica bliżej jeszcze by go zmniejszyła.

**Biodro.** Ciasne biodro w niskich pozycjach to cena niskiej kierownicy. Gdy biodro jest poniżej minimum o więcej niż
martwą strefę: kierownica nie idzie w dół ani do przodu, a jeśli i tak miała zostać i tułów w każdej pozycji ma zapas
do górnej granicy — idzie 10 mm w górę (ok. 1° w biodrze i w tułowiu). Gdy zapasu nie ma, zostaw i powiedz dlaczego.
Obniżenie siodła zamyka biodro jeszcze bardziej — nie dawaj dwóch rad, które się znoszą.

**Styl.** Jeśli tułów na klamkach od kilku filmów siedzi w zakresie endurance, a rachunek stylem wyścigowym wciąż chce
„kierownicy dalej", to problemem jest wybrany styl, nie rower.

**Trenażer bez kół.** Skala pochodzi z długości korby (z profilu), poziom z krawędzi kadru — kamera musi stać poziomo,
prostopadle do roweru, na wysokości bioder, z mocnym światłem na rower. Środek suportu — z osłony tarczy (na Zwift Ride
to czarne kółko przy korbie). Najlepiej nagrywaj w 1080p albo 4K i wysyłaj oryginał z telefonu, nie kopię z komunikatora
(854×480 wystarcza do kątów, do milimetrów mniej), z mocnym światłem skierowanym na buty (krótszy czas naświetlania = mniej rozmycia), najlepiej z jasnym tłem za korbą;
pomaga też jasna naklejka na kostce bocznej i na bucie przy pięcie i palcach.

**Odczucia ważą więcej niż zakresy.** Ból, ucisk na dłonie, drętwienie, zsuwanie się z siodła — to są dane. Jeśli liczby
mówią „dobrze", a użytkownik czuje „źle", wierz użytkownikowi i szukaj przyczyny.

**Sprawdź, zanim podasz liczbę do wykonania.** Milimetry z pobieżnego rachunku potrafią być błędne o kilka centymetrów.
Zanim powiesz „przesuń o X", upewnij się, że pomiar jest powtarzalny między filmami, a gdy się pomylisz — sprostuj
wprost.

## Odpowiedź

Po polsku, krótko. Mów „kierownica", nie „chwyt". Układ:

```
**Wynik**
- Siodło — wysokość: <decyzja> — <jedno zdanie dlaczego>
- Siodło — przód–tył: <decyzja> — <…>
- Kierownica: <decyzja> — <…>
- Można lepiej (nie trzeba): <ruch z wiersza „MOŻNA LEPIEJ”> — <kąt teraz → po, środek normy>
- (Biodro / inne — tylko gdy jest o czym mówić)

**Co się zmieniło od poprzedniego filmu** — 2–4 punkty z liczbami

**Nagranie** — jedno zdanie: czemu wolno wierzyć (z wynikiem podwójnego sprawdzenia: „film i jego odbicie zgodne do 0,4°, decyzja
ta sama”) i co poprawić przy następnym
```

Decyzja to konkret w milimetrach z estymacji łącznej: „siodło 18 mm w górę i 12 mm do przodu, kierownica 40 mm w górę",
albo „zostaw". Podawaj całość naraz dla siodła i kierownicy — użytkownik woli przestawić od razu tyle, ile wychodzi,
i korygować mniejszymi krokami po nowym filmie. Gdy ruch doszedł do granicy modelu albo jest większy, niż pozwala
rower, powiedz to wprost. Tabelę liczb dawaj tylko na prośbę albo gdy uzasadnia decyzję.

Do każdej odpowiedzi z decyzją dołącz GIF z kroku 9 — użytkownik chce dostać wynik w tej samej formie co strona, z rekomendacjami:
swoją sylwetkę w ruchu z kątami, werdykt i normy. Werdykt na obrazku musi się zgadzać z punktami „Wynik" co do kierunku
i milimetrów; gdy coś poprawisz w tekście, zrób GIF od nowa. Skoro GIF ma już werdykt i liczby, tekst odpowiedzi niech będzie krótki.
Gdy nie ma decyzji (nagranie do powtórki), GIF-a nie rób.

## Historia

Jeden plik `bikefit-historia.json`: profil roweru (korba, styl), dziennik zmian i odczuć, liczby z każdego filmu.
`history.js` sam go znajduje — najnowszy plik o tej nazwie wśród plików roboczych, wgranych i projektu; potem
`fit/history/` w repozytorium; na końcu zalążek dołączony do skilla (`assets/`). `history.js where` pokazuje, który.

- **Rozmowa na claude.ai (projekt):** źródłem prawdy jest plik w plikach projektu (w kontenerze zwykle
  `/mnt/project/claude_bikefit-historia.json`; skrypt znajduje go sam). Jeśli `where` pokazuje zalążek ze
  skilla, a projekt ma swój plik, znajdź go (`find / -name "*bikefit-historia*.json"`) albo zapisz jego treść do pliku i
  podaj przez `--history`. Po `add` skrypt zapisuje nową wersję do katalogu plików wyjściowych. Gdy masz narzędzie do
  dokumentów projektu (Projects), zapisz ją tam sam: przeczytaj nowy plik w całości (Read — bez tego narzędzie odmówi), a potem
  `project_write` z `path: claude/bikefit-historia.json` i `local_path` do tego pliku. Gdy nie — udostępnij ją użytkownikowi i poproś jednym zdaniem, żeby podmienił plik w projekcie. Bez tego
  następna rozmowa nie zobaczy tego filmu.
- **Claude Code w repozytorium `sport`:** plik leży w `fit/history/` (decyzja właściciela — repozytorium jest publiczne,
  więc trafiają tam wyłącznie liczby i rzeczowe notatki o rowerze). Po `add` zrób commit na gałęzi roboczej. Całego pliku z
  projektu tam nie kopiuj, bo jego dziennik może mieć wpisy nie do publikacji — film i wpis dopisz osobno (`--history`).

Do historii nie wkładaj nazwisk, nagrań, klatek ani punktów ciała klatka po klatce.

## Granice

- Nie rozpoznawaj osób na nagraniach; opisuj sylwetkę i ustawienie roweru.
- Film, klatki i `landmarks.json` zostają w katalogu roboczym. Obrazek z zaleceniami idzie tylko do użytkownika — nie do
  historii ani do repozytorium.
- To nie jest porada medyczna: przy bólu, który nie mija po korekcie, odeślij do fizjoterapeuty albo fittera.
