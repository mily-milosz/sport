---
name: bikefit-film
description: Analiza filmu z jazdy na rowerze lub trenażerze do bike fittingu — pomiar kątów modelem pozy, porównanie z poprzednimi filmami i jedna decyzja, co zmienić w ustawieniu roweru (siodło wysokość i przód–tył, kierownica, mostek). Użyj zawsze, gdy użytkownik dołącza film albo nagranie z jazdy z boku (mp4, mov, webm), pisze o bike fittingu, pozycji na rowerze, ustawieniu siodła, kierownicy lub mostka, prosi „sprawdź pozycję", „nagrałem kolejny film", „co zmienić na rowerze", albo wraca po zmianie ustawień i pyta, czy pomogła — także gdy nie pada słowo „fitting". Również do samego wglądu w historię dotychczasowych filmów i zmian na rowerze.
---

# Bike fit z filmu

Pomiar robią skrypty z tego skilla (model pozy MediaPipe i ten sam silnik obliczeń co strona `/fit/`), a ocenę robisz
Ty: sprawdzasz nagranie, patrzysz na klatki, porównujesz z historią i mówisz jedną rzecz naraz. Użytkownik chce krótkiej
decyzji, nie raportu — wcześniejsze automatyczne wnioski zawiodły właśnie dlatego, że nie umiały ocenić, kiedy pomiar
jest podejrzany.

Skrypty leżą w `scripts/` obok tego pliku (`SK` = katalog tego skilla). Potrzebują `python3` i `node`; brakujące
biblioteki Pythona (`mediapipe`, `opencv-python-headless`) doinstalują się same.

## Przebieg

1. **Znajdź film.** W rozmowie na claude.ai dołączone pliki leżą zwykle w `/mnt/user-data/uploads/`, w Claude Code w
   `/root/.claude/uploads/<id sesji>/`. Jeśli filmu tam nie ma, poszukaj po rozszerzeniu (`find / -name "*.mp4" -mmin -60`);
   archiwum zip rozpakuj. Nie blokuj się pytaniami — o to, co zmieniono na rowerze od poprzedniego filmu i jak się
   jechało, zapytaj razem z wynikiem.
2. **Przeczytaj historię:** `node SK/scripts/history.js table` — profil roweru, wszystkie dotychczasowe filmy pozycja po
   pozycji, dziennik zmian i odczuć. Pierwsza linia mówi, z którego pliku pochodzi (patrz „Historia").
3. **Policz film** (ok. pół minuty na minutę nagrania):
   `node SK/scripts/analyze.js <film> --out <katalog roboczy>`
   Dodaj `--clipon`, gdy na rowerze jest lemondka (wtedy najniższa pozycja to podłokietniki, nie „aero na klamkach").
   Styl i długość korby biorą się z profilu w historii; `--style race|endurance` i `--crank MM` je zmieniają.
4. **Oceń nagranie, zanim uwierzysz liczbom** — pierwsze linie wydruku: okrąg korby i liczba obrotów.
5. **Obejrzyj klatki kontrolne** z `<katalog>/klatki/` (co najmniej `…-dol.png` i `…-przod.png` każdej pozycji): czy
   szkielet leży na ciele, czy kolano, kostka i biodro są tam, gdzie trzeba. Model czasem gubi stopę albo myli kolano z
   łokciem — wtedy powiedz to wprost i nie opieraj na tej pozycji decyzji.
6. **Zinterpretuj** według zasad niżej, zawsze na tle historii: co się zmieniło od ostatniego filmu i czy zmiana na
   rowerze dała to, czego się spodziewaliśmy. „Wynik z rachunku" na wydruku to podpowiedź silnika, nie gotowa odpowiedź.
7. **Odpowiedz** w formacie z sekcji „Odpowiedź".
8. **Zapisz liczby:** `node SK/scripts/history.js add <katalog>/result.json --changes "…" --feel "…" --note "…"`
   i postępuj z plikiem tak, jak mówi sekcja „Historia". Zmianę na rowerze albo odczucia zgłoszone bez filmu dopisz
   przez `history.js log --text "…"`.

Jeśli skrypt się wywróci, przeczytaj komunikat i napraw przyczynę (brak pakietu, nieczytelny film). Nie zastępuj
pomiaru ocenianiem kątów „na oko" z klatek — dokładności 2–3° tak się nie uzyska. Gdy się nie da, powiedz, co blokuje.

## Jak czytać liczby

Przy jeździe: kolano przy pedale na dole 33–43°, u góry najwyżej 115°, biodro u góry nie mniej niż minimum dla pozycji
(wydruk oznacza przekroczenia wykrzyknikiem, a zakres i powód podaje w `result.json` → `recs`). Zakresy i ich źródła są
w silniku: `geom.js` (`STYLES`, `GRIPS`, `DYNAMIC`, `ELBOW_FULL`).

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
prostują się tylko ręce i ciężar idzie na dłonie. Niższą pozycję daje obniżenie kierownicy po 5–10 mm albo ugięcie
łokci, nie odsuwanie. Sprawdź w historii („dłoń przed suportem" a „tułów"), czy wcześniejsze przesunięcia kierownicy w
ogóle zmieniły kąt tułowia.

**Biodro.** Ciasne biodro w niskich pozycjach to cena niskiej kierownicy i niskiego siodła. Pomaga kierownica wyżej albo
krótsza korba. Obniżenie siodła zamyka biodro jeszcze bardziej — nie dawaj dwóch rad, które się znoszą.

**Styl.** Jeśli tułów na klamkach od kilku filmów siedzi w zakresie endurance, a rachunek stylem wyścigowym wciąż chce
„kierownicy dalej", to problemem jest wybrany styl, nie rower.

**Trenażer bez kół.** Skala pochodzi z długości korby (z profilu), poziom z krawędzi kadru — kamera musi stać poziomo,
prostopadle do roweru, na wysokości bioder, z mocnym światłem na rower.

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

Decyzja to konkret: „zostaw", „5 mm w dół", „najpierw X, potem nowy film". Najwyżej jedna–dwie zmiany naraz — inaczej
nie da się ocenić, która pomogła. Tabelę liczb dawaj tylko na prośbę albo gdy uzasadnia decyzję.

## Historia

Jeden plik `bikefit-historia.json`: profil roweru (korba, styl), dziennik zmian i odczuć, liczby z każdego filmu.
`history.js` sam go znajduje — najnowszy plik o tej nazwie wśród plików roboczych, wgranych i projektu; potem
`fit/history/` w repozytorium; na końcu zalążek dołączony do skilla (`assets/`). `history.js where` pokazuje, który.

- **Rozmowa na claude.ai (projekt):** źródłem prawdy jest plik w plikach projektu. Jeśli `where` pokazuje zalążek ze
  skilla, a projekt ma swój plik, znajdź go (`find / -name "bikefit-historia*.json"`) albo zapisz jego treść do pliku i
  podaj przez `--history`. Po `add` skrypt zapisuje nową wersję do katalogu plików wyjściowych — udostępnij ją
  użytkownikowi i poproś jednym zdaniem, żeby podmienił plik w projekcie. Bez tego następna rozmowa nie zobaczy tego
  filmu.
- **Claude Code w repozytorium `sport`:** plik leży w `fit/history/` (decyzja właściciela — repozytorium jest publiczne,
  więc trafiają tam wyłącznie liczby i rzeczowe notatki o rowerze). Po `add` zrób commit na gałęzi roboczej.

Do historii nie wkładaj nazwisk, nagrań, klatek ani punktów ciała klatka po klatce.

## Granice

- Nie rozpoznawaj osób na nagraniach; opisuj sylwetkę i ustawienie roweru.
- Film, klatki i `landmarks.json` zostają w katalogu roboczym.
- To nie jest porada medyczna: przy bólu, który nie mija po korekcie, odeślij do fizjoterapeuty albo fittera.
