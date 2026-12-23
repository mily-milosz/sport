---
name: bikefit-film
description: Analiza filmu albo zdjęć z boku na rowerze lub trenażerze do bike fittingu — pomiar kątów modelami pozy, podwójne sprawdzenie w lustrze, porównanie z poprzednimi filmami i jedna decyzja, co zmienić w ustawieniu roweru (siodło wysokość i przód–tył, kierownica). Użyj zawsze, gdy użytkownik dołącza film, nagranie albo zdjęcia kolarza z boku (mp4, mov, webm, jpg), pisze o bike fittingu, pozycji na rowerze, ustawieniu siodła, kierownicy lub mostka, prosi „sprawdź pozycję", „nagrałem kolejny film", „co zmienić na rowerze", albo wraca po zmianie ustawień i pyta, czy pomogła — także gdy nie pada słowo „fitting". Również do samego wglądu w historię dotychczasowych filmów i zmian na rowerze.
---

# Bike fit z filmu i ze zdjęć

Pomiar i rachunek robią skrypty (dwa modele pozy, ten sam silnik co strona `/fit/`), a ocenę robisz Ty: oglądasz klatki, porównujesz z historią i
podajesz jedną decyzję dla siodła i kierownicy. Użytkownik chce krótkiej decyzji, nie raportu.

`SK` to katalog tego skilla. Potrzebne są `python3`, `node` i `ffmpeg`; biblioteki i modele skrypty pobierają same, raz (ok. 200 MB do
`~/.cache/bikefit-film`).

**Są zdjęcia zamiast filmu — pracuj według `references/zdjecia.md`.** Pozostałe pliki otwieraj tylko wtedy, gdy są potrzebne:

| plik | kiedy |
|---|---|
| `references/pomiar.md` | „UWAGI DO NAGRANIA” albo „NIE ZGADZA SIĘ” na wydruku, porównanie ze starym wpisem, pytanie, skąd są punkty albo jak lepiej nagrać |
| `references/punkty.md` | punkt leży obok stawu i trzeba go poprawić ręcznie |
| `references/decyzja.md` | pytanie „dlaczego tyle” albo o normy i wagi, decyzja inna niż z rachunku, lemondka, rower z kołami, ruch na granicy modelu |

## Film krok po kroku

1. **Znajdź film.** Pliki z rozmowy leżą w `/mnt/user-data/uploads/` (claude.ai) albo `/root/.claude/uploads/<id sesji>/` (Claude Code). O to, co
   zmieniono na rowerze i jak się jechało, zapytaj razem z wynikiem, nie przed nim. Historii jeszcze nie czytaj — korbę i styl skrypty biorą z niej same.
2. **Policz film** — jedno polecenie, ok. cztery minuty na minutę nagrania w Full HD (uruchom w tle albo daj limit 10 minut):
   `node SK/scripts/analyze.js <film> --out <katalog>`
   `--clipon`, gdy na rowerze jest lemondka; `--style endurance|race|tri|xc|mtb` i `--crank MM` tylko wtedy, gdy mają być inne niż w profilu.
   Wydruk ma trzy części: pomiar, PODWÓJNE SPRAWDZENIE na filmie odbitym w lustrze i DECYZJĘ.
3. **Czy wierzyć liczbom?** W porządku jest: „pomiar pewny”, brak „UWAG DO NAGRANIA”, „WYNIK: ZGODNE” i kolano na dole takie samo we wszystkich chwytach
   (do 3°, bo siodło jest jedno). Inaczej otwórz `references/pomiar.md`. Przy „NIE ZGADZA SIĘ” decyzji nie ma: nie wybieraj ładniejszego przebiegu,
   znajdź na klatkach punkt, który leży źle.
4. **Obejrzyj klatki** z `<katalog>/klatki/`: `…-dol.png` i `…-przod.png` każdego chwytu oraz `suport.png`. Bark, łokieć, nadgarstek, biodro, kolano i kostka
   mają leżeć na stawach, pięta i palce na bucie. Lustro nie pokaże błędu jednakowego po obu stronach, więc oglądasz je zawsze. Punkt obok stawu —
   `references/punkty.md`. Kątów nie oceniaj „na oko”.
5. **Decyzja** to część DECYZJA z wydruku: siodło i kierownica w milimetrach, całość naraz, bez etapów. „Można lepiej (nie trzeba)” podaj zawsze, gdy jest, i
   wyraźnie jako nieobowiązkowe: „zostaw; można lepiej: 5 mm w dół, kolano na dole 35 → 38°, środek normy”. Gdy tego wiersza nie ma, nie wymyślaj własnej
   podpowiedzi. Gdy Twoja decyzja jest inna (odczucia z jazdy, rower już przestawiony), policz ją: `node SK/scripts/simulate.js <katalog> --saddle-h MM
   --saddle-x MM --bar-h MM --bar-x MM` (plus = w górę / do przodu, minus = w dół / do tyłu, 0 = zostaw) — z tego zapisu korzysta GIF.
6. **Zapisz odczyt, potem otwórz historię.** Do `<katalog>/odczyt.md` wpisz kąty, ocenę nagrania i decyzję. Dopiero teraz `node SK/scripts/history.js table`: co
   się zmieniło od ostatniego filmu i czy prognoza się sprawdziła. Kątów już nie zmieniasz; gdy historia albo odczucia zmieniają decyzję, powiedz to i podaj powód.
   Ten film już był (ta sama data i kąty)? Sprawdź w dzienniku, czy rower stoi nadal tak samo; jeśli nie, napisz to w odpowiedzi i w GIF-ie.
7. **Zrób GIF w formie strony — główny wynik** (ok. pół minuty, ok. 4 MB):
   `node SK/scripts/wynik.js <film> <katalog> [--note "Hasło: zdanie"]`
   Decyzję bierze z zapisu. Przez `--note` (można kilka razy) dopisz to, co wiesz tylko Ty: odczucia, inne obecne ustawienie, uwagę o nagraniu. Obejrzyj
   `<katalog>/wynik-klatki/`: kreski na ciele, kafelki poza sylwetką, werdykt i rekomendacje takie same jak w Twojej odpowiedzi.
8. **Odpowiedz** i dołącz GIF pod czytelną nazwą, np. `Wynik filmu 2026-12-22.gif` (na claude.ai przez SendUserFile, w Claude Code ścieżka).
9. **Zapisz liczby:** `node SK/scripts/history.js add <katalog>/result.json --changes "…" --feel "…" --note "…"` i zrób z plikiem to, co mówi „Historia”.

Gdy skrypt się wywróci, przeczytaj komunikat i usuń przyczynę. Gdy się nie da, powiedz, co blokuje.

## Zasady

- **Tylko siodło i kierownica, tylko w milimetrach.** Nigdy długość korby ani bloki. Nie podawaj podziałki konkretnego roweru (liter, kresek na sztycy):
  dla innego roweru nic nie znaczy.
- **Siodło ustawia noga, kierownicę tułów, biodro i bark do nadgarstka.** Ruchu siodła nie tłumacz tułowiem ani stylem jazdy. Jeden rower, jedna decyzja — bez
  osobnych rad dla chwytów.
- **Czy ruszać, mówi norma z martwą strefą, a ile — środek normy.** Do 2° poza normą (kolano nad pedałem 20 mm) to dokładność pomiaru, nie powód do ruchu.
  Poniżej 5 mm — „zostaw”. Powtarzalność między filmami to 2–3°; mniejsza różnica nie jest zmianą.
- **Łokieć to sposób trzymania rąk** i nie rusza kierownicy. Gdy jest poza normą, podaj tułów i bark do nadgarstka jak na wydruku: z filmu i przy łokciu w
  normie. Prawie prosty łokieć: rada brzmi „ugnij łokcie”; „albo 10 mm do tyłu” dodaj tylko, gdy jest na wydruku.
- **Kolano u góry** ponad normą przy dobrym kolanie na dole zostaje do obserwacji: siodłem go nie naprawisz. **Kolano nad pedałem** z filmu ma dokładność 2–3 cm.
- **Pomiar nie zależy od prognoz.** Kąty bierzesz takie, jakie wyszły. Inny sposób liczenia albo poprawka punktu tylko z powodu widocznego na klatce, nigdy
  dlatego, że liczba nie pasuje. Gdy pewny pomiar przeczy prognozie albo poprzedniej radzie, wygrywa pomiar.
- **Odczucia ważą więcej niż zakresy.** Ból, ucisk na dłonie, drętwienie, zsuwanie się z siodła to dane. Gdy liczby mówią „dobrze”, a użytkownik czuje „źle”,
  szukaj przyczyny. Gdy się pomylisz, sprostuj wprost.

## Odpowiedź

Po polsku, krótko, bez tabel (chyba że użytkownik poprosi). Mów „kierownica”, nie „chwyt”.

```
**Wynik**
- Siodło — wysokość: <mm albo „zostaw”> — <jedno zdanie dlaczego>
- Siodło — przód–tył: <…>
- Kierownica: <…>
- Można lepiej (nie trzeba): <ruch> — <kąt teraz → po, środek normy>

**Co się zmieniło od poprzedniego filmu** — 2–4 punkty z liczbami
**Prognoza a pomiar** — tylko gdy była prognoza: kąt, prognoza, pomiar, różnica
**Nagranie** — jedno zdanie: czemu wolno wierzyć („film i jego odbicie zgodne do 0,3°”) i co poprawić następnym razem
```

GIF ma ten sam werdykt i te same milimetry co tekst; gdy zmienisz tekst, zrób go od nowa. Bez decyzji (nagranie do powtórki) GIF-a nie rób.

## Historia

Jeden plik `bikefit-historia.json`: profil roweru, dziennik zmian i odczuć, liczby i decyzje z filmów. `history.js where` pokazuje, który jest używany.

- `history.js log --text "…"` — wpis bez filmu (zmiana na rowerze, odczucie). Prognozę zapisz jako osobny wpis „PROGNOZA: …”. Ten sam film w lepszej
  jakości zastępuje stary: `history.js add … --id film-05`.
- **claude.ai z projektem:** źródłem prawdy jest plik w projekcie (w kontenerze zwykle `/mnt/project/claude_bikefit-historia.json`). Po `add` zapisz nową wersję sam:
  przeczytaj plik wynikowy w całości (Read), potem Projects `project_write` z `path: claude/bikefit-historia.json` i `local_path`. Nie masz tego narzędzia —
  daj plik użytkownikowi i poproś o podmianę; bez tego następna rozmowa nie zobaczy filmu.
- **Repozytorium `sport`:** plik leży w `fit/history/` i jest publiczny: tylko liczby i rzeczowe notatki o rowerze. Pliku z projektu tam nie kopiuj, film i wpis
  dopisz osobno (`--history`).
- Nigdy: nazwiska, nagrania, klatki, punkty ciała.

## Granice

- Nie rozpoznawaj osób na nagraniach; opisuj sylwetkę i ustawienie roweru.
- Film, klatki i punkty ciała zostają w katalogu roboczym; GIF idzie tylko do użytkownika.
- To nie jest porada medyczna: przy bólu, który nie mija po korekcie, odeślij do fizjoterapeuty albo fittera.
