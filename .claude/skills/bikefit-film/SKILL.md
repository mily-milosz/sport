---
name: bikefit-film
description: Analiza filmu z jazdy na rowerze lub trenażerze do bike fittingu — pomiar kątów modelem pozy w chmurze, porównanie z poprzednimi filmami i jeden wniosek, co zmienić w ustawieniu roweru (siodło wysokość i przód–tył, kierownica, mostek). Użyj zawsze, gdy użytkownik wgrywa film albo nagranie z jazdy z boku (mp4, mov, webm), pisze o bike fittingu, pozycji na rowerze, ustawieniu siodła, kierownicy lub mostka, prosi „sprawdź pozycję", „nagrałem kolejny film", „co zmienić na rowerze", albo wraca po zmianie ustawień i chce wiedzieć, czy pomogła — także wtedy, gdy nie używa słowa „fitting".
---

# Bike fit z filmu

Strona `/fit/` robi ten sam pomiar w przeglądarce, ale tablet nie udźwignie dłuższego filmu, a wnioski zapisane w kodzie
nie potrafią ocenić, że pomiar jest podejrzany. Tutaj pomiar liczy się w chmurze (ten sam model pozy i te same obliczenia
z `fit/js/`), a ocenę robisz Ty: sprawdzasz nagranie, patrzysz na klatki, porównujesz z historią i mówisz jedną rzecz
naraz. Użytkownik chce krótkiej decyzji, nie raportu.

## Przebieg

1. **Znajdź film.** Wgrane pliki leżą zwykle w `/root/.claude/uploads/<id sesji>/`. Nie blokuj się pytaniami — jeśli nie
   wiesz, co zmieniono na rowerze od poprzedniego filmu, zapytaj o to w odpowiedzi, razem z wynikiem.
2. **Przeczytaj historię:** `node .claude/skills/bikefit-film/scripts/history.js table` oraz `profile.json` z katalogu
   historii (rower, styl, dziennik zmian i odczuć). Katalog historii wskazuje zmienna `BIKEFIT_HISTORY`; gdzie leży,
   mówi sekcja „Historia" niżej.
3. **Policz film** (3–5 minut na minutę nagrania, puść w tle):
   `node .claude/skills/bikefit-film/scripts/analyze.js <film> --out <scratchpad>/bikefit/<nazwa>`
   Dodaj `--clipon`, gdy na rowerze jest lemondka (wtedy najniższa pozycja to podłokietniki, nie „aero na klamkach").
   Styl bierze się z profilu; `--style race|endurance` go zmienia.
4. **Oceń nagranie, zanim uwierzysz liczbom** — pierwsze dwie linijki wydruku (okrąg korby, liczba obrotów).
5. **Obejrzyj klatki kontrolne** z katalogu `klatki/` (co najmniej „dol" i „przod" każdej pozycji): czy szkielet leży na
   ciele, czy kolano, kostka i biodro są tam, gdzie trzeba. Model czasem gubi stopę albo myli kolano z łokciem — wtedy
   powiedz to wprost i nie opieraj na tej pozycji decyzji.
6. **Zinterpretuj** według zasad niżej, zawsze na tle historii: co się zmieniło od ostatniego filmu i czy zmiana na
   rowerze dała to, czego się spodziewaliśmy.
7. **Odpowiedz** w formacie z sekcji „Odpowiedź".
8. **Zapisz liczby:** `history.js add <out>/result.json --changes "…" --feel "…" --note "…"`, dopisz zmianę roweru albo
   odczucia do dziennika w `profile.json`. Film, klatki i `landmarks.json` zostają w katalogu tymczasowym — do
   repozytorium nie trafiają nigdy.

Jeśli skrypt się wywróci, przeczytaj błąd: brak `ffmpeg` → `apt-get install -y ffmpeg`; Playwright i Chromium są w
obrazie sesji. Nie zastępuj pomiaru ocenianiem kątów „na oko" z klatek — dokładność 2–3° tak nie wyjdzie. Powiedz, co
jest zablokowane.

## Jak czytać liczby

Zakresy i ich źródła są w `fit/js/geom.js` (`STYLES`, `GRIPS`, `DYNAMIC`, `ELBOW_FULL`) i w README, sekcja „Bike fit".
Najważniejsze przy jeździe (film): kolano przy pedale na dole 33–43°, u góry najwyżej 115°, biodro u góry nie mniej niż
minimum dla pozycji (wydruk oznacza przekroczenia wykrzyknikiem).

**Jeden rower, jedna decyzja.** Siodło i kierownica są jedne dla wszystkich pozycji, a noga pracuje w każdym chwycie
tak samo. Nie podawaj osobnych zaleceń dla każdej pozycji — prowadzi pozycja na klamkach, pozostałe sprawdzają kierunek.

**Jakość nagrania decyduje o tym, czemu wolno wierzyć.**
- Spłaszczenie okręgu korby poza 0,90–1,10 = kamera stała skośnie: milimetry są przekłamane o 15–20%, kolano nad pedałem
  bez wartości; kąty ucierpią mniej. Ten sam film potrafi dać 1,08 w jednym przebiegu i 1,13 w drugim — wynik blisko
  progu traktuj jako niepewny, zamiast powtarzać przebieg, aż przejdzie.
- Rozrzut stopy powyżej 0,10 = rozmyty but (słabe światło, okno w tle): kierunek pewny, milimetry orientacyjne.
- Mniej niż 4 obroty w pozycji = za mało na średnią.
- Powtarzalność kątów między przebiegami i filmami to 2–3°. Mniejsza różnica nie jest zmianą.

**Siodło — wysokość.** Z kolana przy pedale na dole, średnio ze wszystkich pozycji. Drugim świadkiem jest kostka: gdy
zakres jej pracy przekracza ok. 30° i palce są mocno w dół, stopa „sięga" po pedał (siodło za wysoko), a kolano w
różnych chwytach różni się wtedy o 10–18°. Przy dobrej wysokości pozycje zgadzają się co do 2–3°. Zmiany krokami
najwyżej 10 mm, po każdej nowy film.

**Siodło — przód–tył.** Kolano nad osią pedału przy korbie poziomo — tylko z pozycji na klamkach, z dokładnością 2–3 cm,
a sama reguła jest umowna. Zmianę podpowiadaj dopiero ponad 20 mm poza zakresem. W niskich chwytach łokieć zasłania
kolano z przodu obrotu i pomiar jest fałszywy. Odczucie „zsuwam się na ręce" waży tu więcej niż milimetry. Cofnięcie
siodła wydłuża drogę do pedału: na 10 mm do tyłu ok. 3 mm w dół.

**Kierownica.** Gdy łokieć na klamkach ma 155° lub więcej, nie zalecaj kierownicy dalej: tułów się od tego nie pochyla,
prostują się tylko ręce i ciężar idzie na dłonie (użytkownik to przerobił). Niższą pozycję daje obniżenie kierownicy
po 5–10 mm albo ugięcie łokci, nie odsuwanie. Sprawdź w historii, czy wcześniejsze przesunięcia kierownicy w ogóle
zmieniły kąt tułowia.

**Biodro.** Ciasne biodro w niskich pozycjach to cena niskiej kierownicy i niskiego siodła. Pomaga kierownica wyżej albo
krótsza korba. Obniżenie siodła zamyka biodro jeszcze bardziej — nie dawaj dwóch rad, które się znoszą.

**Styl.** Jeśli tułów na klamkach od kilku filmów siedzi w zakresie endurance, a strona liczona stylem wyścigowym wciąż
chce „kierownicy dalej", to problemem jest wybrany styl, nie rower.

**Trenażer bez kół.** Skala pochodzi z długości korby (z profilu), poziom z krawędzi kadru — kamera musi stać poziomo,
prostopadle do roweru, na wysokości bioder.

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
- (Biodro / inne — tylko gdy jest o czym mówić)

**Co się zmieniło od poprzedniego filmu** — 2–4 punkty z liczbami

**Nagranie** — jedno zdanie: czemu wolno wierzyć i co poprawić przy następnym
```

Tabelę liczb dawaj tylko na prośbę albo gdy uzasadnia decyzję. Decyzja to konkret: „zostaw", „5 mm w dół", „najpierw
X, potem nowy film". Najwyżej jedna–dwie zmiany naraz — inaczej nie da się ocenić, która pomogła.

## Historia

Jeden plik `film-NN.json` na film (kąty z odchyleniami, położenie dłoni i biodra względem suportu, jakość nagrania,
wynik) i `profile.json` (rower, styl, długość korby, dziennik zmian i odczuć). `history.js table` zestawia wszystkie
filmy pozycja po pozycji.

Repozytorium jest publiczne i z założenia nie zawiera nic osobistego (README, „Prywatność"). Dlatego historia leży tam,
gdzie wskazał użytkownik — sprawdź `.claude/skills/bikefit-film/historia.md`; jeśli tego pliku nie ma, zapytaj, zanim
cokolwiek zapiszesz w repozytorium.

## Granice

- Nie rozpoznawaj osób na nagraniach; opisuj sylwetkę i ustawienie roweru.
- Zmiany w kodzie strony i pull requesty tylko na wyraźną prośbę.
- To nie jest porada medyczna: przy bólu, który nie mija po korekcie, odeślij do fizjoterapeuty albo fittera.
