---
name: bikefit-film
description: Analiza filmu albo zdjęć z boku na rowerze lub trenażerze do bike fittingu — pomiar kątów modelami pozy, podwójne sprawdzenie w lustrze, porównanie z poprzednimi filmami i jedna decyzja, co zmienić w ustawieniu roweru (wysokość siodła, kierownica). Użyj zawsze, gdy użytkownik dołącza film, nagranie albo zdjęcia kolarza z boku (mp4, mov, webm, jpg), pisze o bike fittingu, pozycji na rowerze, ustawieniu siodła, kierownicy lub mostka, prosi „sprawdź pozycję", „nagrałem kolejny film", „co zmienić na rowerze", albo wraca po zmianie ustawień i pyta, czy pomogła — także gdy nie pada słowo „fitting". Również do samego wglądu w historię dotychczasowych filmów i zmian na rowerze.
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
| `references/naklejki.md` | nowa osoba, kolano na dole do 4° od granicy normy albo kolorowe kropki na nodze: kalibracja z trzema naklejkami |
| `references/objawy.md` | ktoś mówi o bólu, drętwieniu, osłabieniu, obrzęku, omdleniu albo duszności — **zanim podasz ruch** |
| `references/decyzja.md` | pytanie „dlaczego tyle” albo o normy i wagi, dół pleców, decyzja inna niż z rachunku, lemondka, rower czasowy, rower z kołami, ruch na granicy modelu |

## Film krok po kroku

1. **Znajdź film i ustal, kto na nim jest.** Pliki z rozmowy leżą w `/mnt/user-data/uploads/` (claude.ai) albo `/root/.claude/uploads/<id sesji>/` (Claude Code).
   Bez innej informacji to właściciel historii: korbę i styl skrypty biorą z niej same, a Ty jej jeszcze nie czytaj. Gdy to ktoś inny, zacznij od sekcji „Inna
   osoba”. O zmiany na rowerze, odczucia i moc na filmie zapytaj razem z wynikiem, nie przed nim.
2. **Policz film** — jedno polecenie (uruchom w tle albo daj limit 10 minut; 30 s filmu to ok. 3 minuty, 45–90 s ok. 5 minut):
   `node SK/scripts/analyze.js <film> --out <katalog>`
   `--clipon`, gdy na rowerze szosowym jest lemondka; `--style endurance|race|tri|xc|mtb` (tri — rower czasowy) i `--crank MM` tylko wtedy, gdy mają być inne niż w
   profilu. Styl, korbę albo chwyt poprawisz potem w kilka sekund, bez liczenia modeli: to samo polecenie z `--landmarks <katalog>/landmarks.json`.
   Jazda w lewo, film pionowy i 60 kl./s nie wymagają niczego.
3. **Czy wierzyć liczbom?** W porządku jest: „pomiar pewny”, brak „UWAG DO NAGRANIA”, „WYNIK: ZGODNE” i kolano na dole takie samo we wszystkich chwytach
   (do 3°, bo siodło jest jedno). Inaczej otwórz `references/pomiar.md`. Przy „NIE ZGADZA SIĘ” decyzji nie ma: nie wybieraj ładniejszego przebiegu,
   znajdź na klatkach punkt, który leży źle.
4. **Obejrzyj klatki** z `<katalog>/klatki/`: `…-dol.png` i `…-przod.png` każdego chwytu oraz `suport.png`. Zawsze, bo lustro nie pokaże błędu jednakowego po obu
   stronach. Kątów nie oceniaj „na oko”. Sprawdź cztery rzeczy:
   - bark, łokieć, nadgarstek, biodro, kolano i kostka leżą na stawach, pięta i palce na bucie (punkt obok stawu — `references/punkty.md`);
   - dłonie są tam, gdzie mówi nazwa chwytu — przy jednym chwycie na filmie „Klamki” to założenie: góra kierownicy `--grip tops`, dolny chwyt `--grip drops`;
   - piony w tle (futryna, szafa, róg ściany) są pionowe;
   - linie są na kolarzu, a nie na drugiej osobie w kadrze.
5. **Decyzja** to część DECYZJA z wydruku: siodło i kierownica w milimetrach, całość naraz, bez etapów. „Można lepiej (nie trzeba)” podaj zawsze, gdy jest, i
   wyraźnie jako nieobowiązkowe: „zostaw; można lepiej: 5 mm w dół, kolano na dole 32 → 33°, środek normy to 35°”. Gdy tego wiersza nie ma, nie wymyślaj własnej
   podpowiedzi. Gdy Twoja decyzja jest inna (odczucia z jazdy, rower już przestawiony), policz ją: `node SK/scripts/simulate.js <katalog> --saddle-h MM
   --saddle-x MM --bar-h MM --bar-x MM` (plus = w górę / do przodu, minus = w dół / do tyłu, 0 = zostaw) — z tego zapisu korzysta strona z wynikiem.
6. **Dopiero teraz historia:** `node SK/scripts/history.js table` — co się zmieniło od ostatniego filmu i czy prognoza się sprawdziła. Kątów już nie zmieniasz; gdy
   historia albo odczucia zmieniają decyzję, powiedz to i podaj powód. Film już tam jest? Sprawdź w dzienniku, czy rower stoi nadal tak samo; jeśli nie,
   napisz to w odpowiedzi i na stronie z wynikiem. W dzienniku obowiązuje najnowszy wpis, starsze zasady bywają w nim odwołane.
7. **Zrób stronę z wynikiem — główny wynik** (ok. 10 s, ok. 3 MB):
   `node SK/scripts/wynik.js <film> <katalog> [--note "Hasło: zdanie"]`
   Powstaje `<katalog>/wynik.html`, jeden plik z filmem w środku. Użytkownik wybiera chwyt, kręci korbą palcem, przestawia siodło i kierownicę strzałkami co 5 mm i
   widzi nowe kąty (prognoza), a „Porównaj z filmem …” nakłada sylwetkę z poprzedniego filmu z historii. Decyzję bierze z zapisu. Przez `--note` (można kilka razy)
   dopisz to, co wiesz tylko Ty: odczucia, inne obecne ustawienie, uwagę o nagraniu. Na wydruku są rekomendacje ze strony: mają być takie same jak w Twojej odpowiedzi.
   Masz przeglądarkę (np. playwright)? Otwórz stronę w oknie 390 × 844 i obejrzyj: linie na ciele, kafelki poza sylwetką.
   GIF tylko na prośbę albo gdy strony nie da się otworzyć: to samo polecenie z `--gif 1` (ok. pół minuty, ok. 4 MB); przed wysłaniem obejrzyj `<katalog>/wynik-klatki/`.
8. **Odpowiedz** i daj stronę: jako prywatny artefakt narzędziem, które publikuje pliki z dysku (np. `publish_files`), a bez niego jako plik pod czytelną nazwą, np.
   `Wynik filmu 2026-12-22.html` (na claude.ai ma leżeć w `/mnt/user-data/outputs/`). Nigdy publicznie, bo w środku jest film. Gdy pokazujesz ją pierwszy raz, dopisz jedno
   zdanie, jak z niej korzystać.
9. **Zapisz liczby:** `node SK/scripts/history.js add <katalog>/result.json --changes "…" --feel "…" --note "…"` i zrób z plikiem to, co mówi „Historia”.

**Gdy film się nie nadaje** (za krótki, nie otwiera się, bez obrotów, kamera w ręku albo ponad 30° skośnie), skrypt mówi dlaczego i kończy. Nie zgaduj kątów z pojedynczych
klatek. Powiedz jednym zdaniem, czego brakuje, i poproś: „telefon na statywie prosto z boku, poziomo, na wysokości bioder, 3–4 m od roweru; cały rower i jedna osoba w
kadrze, dużo światła, po 10 obrotów w każdym chwycie”. Gdy wywróci się sam skrypt, usuń przyczynę z komunikatu; gdy się nie da, powiedz, co blokuje.

## Inna osoba

- **Osobna historia:** `node SK/scripts/history.js new <plik.json> --who "skrót" --crank MM --style …`, a potem `--history <plik.json>` w `analyze.js`, `wynik.js` i w każdym `history.js`.
  Bez tego film policzy się korbą i stylem właściciela. Tego pliku nie wgrywaj w miejsce `bikefit-historia.json` ani do repozytorium; oddaj go użytkownikowi.
- **Zapytaj raz**, w jednej wiadomości: jaki rower (szosa, czasowy, MTB), na szosie pozycja wygodna (`endurance`) czy sportowa (`race`), jaka korba (liczba wybita na ramieniu),
  co boli albo przeszkadza. Styl rusza tylko kierownicę, ale mocno: te same kąty dają w `race` „zostaw”, a w `endurance` „80 mm w górę”. Korby nikt nie zna? Licz z 172,5: 5 mm
  pomyłki zmienia milimetry o 3%, a kątów wcale.
- **Punkty sprawdzano głównie na jednym kolarzu.** U nowej osoby szczególnie uważnie obejrzyj biodro na klatkach `…-dol.png`: ma leżeć w środku stawu, ok. 1–2 cm przed
  krętarzem (kością z boku biodra). Normy kolana są na to przeliczone, więc niczego do nich nie dodawaj. Gdy kolano jest tuż przy granicy normy, powiedz, że wynik potwierdzi
  drugi film. Masz wątpliwość co do biodra — nieobowiązkowy sprawdzian z naklejkami: `references/naklejki.md`.

## Zasady

- **Tylko siodło i kierownica, tylko w milimetrach.** Nigdy długość korby ani bloki, żadnych kresek ani liter ze sztycy.
- **Wysokość siodła ustawia kolano na dole, kierownicę tułów, biodro i bark do nadgarstka.** Siodło przód–tył zostaje: kolano nad pedałem to zwyczaj, a przesuwanie siodła prawie
  nie zmienia docisku rzepki. Rusz je tylko z powodu odczuć (np. zsuwanie się na ręce). Jeden rower, jedna decyzja — bez osobnych rad dla chwytów.
- **Czy ruszać, mówi norma z martwą strefą, a ile — środek normy.** Do 2° poza normą rower zostaje; 2–4° to granica, przy siodle i przy kierownicy: podaj ruch, ale poproś, żeby najpierw potwierdzić go drugim
  filmem (wydruk: „NA GRANICY”). Poniżej 5 mm — „zostaw”.
- **Porównanie filmów** ma sens przy podobnej mocy i kadencji (moc dopisz w `--note`). Ten sam człowiek ma między dniami kolano inne o 2–3°. Pewna jest dopiero zmiana o 6–8° (w jednej sesji, bez ruszania kamery, ok. 5°); o mniejszej napisz „w granicach
  błędu”, a nie „poprawa”. 10 mm siodła zmienia kolano w jeździe średnio o 3°, więc jedna para filmów zwykle tego nie rozstrzygnie — liczą się też odczucia.
- **Tułów i biodro to jedna decyzja** (waga 2 i 1, na lemondce po 1,5): ustawia się tułów, a biodro mówi, czy miednica ma się gdzie pochylić. Biodro ponad normą jest dobre. Dołu pleców na filmie nie widać: przy bólu krzyża albo pytaniu o wygodę poproś o dwa
  odczyty telefonu (`references/decyzja.md`, „Dół pleców”).
- **Łokieć to sposób trzymania rąk** i nie rusza kierownicy. Gdy jest poza normą, podaj tułów, biodro i bark do nadgarstka jak na wydruku: z filmu i przy łokciu w
  normie. Prawie prosty łokieć: rada brzmi „ugnij łokcie”; „albo 10 mm do tyłu” dodaj tylko, gdy jest na wydruku.
- **Kolano u góry jest tylko do wglądu:** siodło prawie go nie zmienia, a u niższych osób często jest ponad 115° także przy dobrym siodle. **Kolano nad pedałem** też
  (dokładność 2–3 cm, 11 mm na każdy stopień przechyłu aparatu).
- **Pomiar nie zależy od prognoz.** Inny sposób liczenia albo poprawka punktu tylko z powodu widocznego na klatce, nigdy dlatego, że liczba nie pasuje. Gdy pewny
  pomiar przeczy prognozie albo poprzedniej radzie, wygrywa pomiar.
- **Zakres wyklucza błędy, a odczucie wybiera miejsce w zakresie.** Ból, ucisk na dłonie, drętwienie, zsuwanie się z siodła to dane. Gdy liczby mówią „dobrze”, a użytkownik czuje „źle”,
  szukaj przyczyny. Gdy się pomylisz, sprostuj wprost.

## Odpowiedź

Po polsku, krótko, bez tabel (chyba że użytkownik poprosi). Mów „kierownica”, nie „chwyt”.

```
**Wynik**
- Siodło — wysokość: <mm albo „zostaw”> — <jedno zdanie dlaczego>
- Kierownica: <…>
- Można lepiej (nie trzeba): <ruch> — <kąt teraz → po, środek normy>

**Co się zmieniło od poprzedniego filmu** — 2–4 punkty z liczbami; pierwszy film tej osoby: pomiń
**Prognoza a pomiar** — tylko gdy była prognoza: kąt, prognoza, pomiar, różnica
**Nagranie** — jedno zdanie: czemu wolno wierzyć („film i jego odbicie zgodne do 0,3°”), z jaką dokładnością, i co poprawić następnym razem
```

Strona ma ten sam werdykt i te same milimetry co tekst; gdy zmienisz tekst, zrób ją od nowa. Bez decyzji (nagranie do powtórki) strony nie rób.

## Historia

Jeden plik na osobę: profil roweru, dziennik zmian i odczuć, liczby i decyzje z filmów. Właściciel ma `bikefit-historia.json`; `history.js where` pokazuje, który jest używany.

- `history.js log --text "…"` — wpis bez filmu (zmiana na rowerze, odczucie). Prognozę zapisz jako osobny wpis „PROGNOZA: …”. Ten sam film w lepszej
  jakości zastępuje stary: `history.js add … --id film-05`.
- **claude.ai z projektem:** źródłem prawdy jest plik w projekcie (w kontenerze zwykle `/mnt/project/claude_bikefit-historia.json`). Po `add` zapisz nową wersję sam:
  przeczytaj plik wynikowy w całości (Read), potem Projects `project_write` z `path: claude/bikefit-historia.json` i `local_path`. Nie masz tego narzędzia —
  daj plik użytkownikowi i poproś o podmianę; bez tego następna rozmowa nie zobaczy filmu. Dotyczy tylko właściciela, nigdy innej osoby.
- **Repozytorium `sport`:** plik leży w `fit/history/` i jest publiczny: tylko liczby i rzeczowe notatki o rowerze. Pliku z projektu tam nie kopiuj, film i wpis
  dopisz osobno (`--history`).
- Nigdy: nazwiska, nagrania, klatki, punkty ciała.

## Granice

- Nie rozpoznawaj osób na nagraniach; opisuj sylwetkę i ustawienie roweru.
- Film, klatki i punkty ciała zostają w katalogu roboczym; strona z wynikiem i GIF idą tylko do użytkownika, a artefakt zostaje prywatny.
- To nie jest porada medyczna: objawy z `references/objawy.md` wstrzymują radę, a przy bólu, który nie mija po korekcie, odeślij do fizjoterapeuty albo lekarza.
- Nie obiecuj watów ani mniejszej liczby kontuzji: dla mocy zysku nie wykazano, a na mniej urazów nie ma dowodu. Uczciwa obietnica to wygoda, i to do sprawdzenia.
