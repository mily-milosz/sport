# Zdjęcia zamiast filmu

Najlepiej 3–4 zdjęcia z boku z jednego miejsca (statyw): korba na dole, z przodu, u góry i z tyłu, ręce na klamkach. Liczy je ten sam silnik co strona:

`python3 SK/scripts/foto.py <zdjęcia…> --postoj|--jazda --out <katalog> [--bike trainer|road|mtb] [--style endurance|race|tri] [--crank MM] [--history PLIK]`
(korba i styl są z historii właściciela; inna osoba — podaj jej plik przez `--history` albo `--crank` i `--style`)

1. **`--postoj` czy `--jazda`?** Postój: rower stoi, korba ustawiana ręcznie. Jazda: w trakcie pedałowania albo klatki z filmu. Norma kolana różni się o 8°, więc wybierz na
   podstawie zdjęć i słów użytkownika; gdy nie wiadomo, zapytaj.
2. Skrypt otwiera stronę `/fit/` w niewidocznej przeglądarce (Chrome i `playwright`; pliki strony z repozytorium albo z GitHuba, raz ok. 60 MB). Zdjęcia nie opuszczają
   komputera. Trwa kilkanaście sekund, podwójne sprawdzenie w lustrze robi się samo.
3. **Obejrzyj każde `zdjecie-N.png`** — czy punkty leżą na stawach — i dopiero potem czytaj `raport.txt`. „NIE ZGADZA SIĘ” = bez decyzji: powiedz, który punkt jest niepewny.
   Ręcznie poprawia się go na stronie https://mily-milosz.github.io/sport/fit/ (przeciąganie, wynik przelicza się od razu).
4. Odpowiedz jak przy filmie (sekcje „Zasady” i „Odpowiedź” w `SKILL.md`), z obrazkiem `strona.png` albo `zdjecie-N.png`. Do historii filmów zdjęć nie dodawaj, wystarczy wpis
   w dzienniku. Kątów z postoju nie porównuj wprost z filmem.

Jak dokładnie: punkty średnio 7–9 mm od stawów (biodro 12 mm; oceniały agenty AI, nie ludzie), kąty z tej samej klatki co film do 2–3°. Bardzo ciemne zdjęcie z szumem daje błąd do 3°,
a gdy punkty się rozjeżdżają, podwójne sprawdzenie wstrzymuje wynik.

Zdjęcia w bezruchu mówią o kolanie w jeździe tylko w przybliżeniu (różnica u jednych 3°, u innych 13°), więc siodło rusza dopiero kolano ponad 5° poza normą. Powiedz to w odpowiedzi i poproś o film z jazdy.
Kierownicę na zdjęciach rusza dopiero kąt ponad 4° poza normą. Przy 2–4° raport mówi „Na granicy, sprawdź filmem”: nie podawaj wtedy milimetrów jako decyzji, poproś o film, a gdy łokcie są prawie proste, o jazdę z ugiętymi.
Gdy z filmu znasz stopę na dole, wpisz ją na stronie w polu „Stopa w jeździe”: kolano przeliczy się na jazdę (do filmów policzonych przed 24.12.2026 dodaj 5°: tam stopa jest z największego wyprostu, a nie z 6:00). Kolano nad pedałem jest tylko do wglądu, siodło przód–tył zostaje.

Prawie prosta noga jest bardzo czuła na stopę: pięta niżej o 5° prostuje kolano o 6–11°. Gdy stopa na dole na zdjęciu w bezruchu jest poza typowym ułożeniem (−2…28°), strona liczy wysokość
siodła przy stopie na jego brzegu i pisze to w szczegółach. Powiedz wtedy, że najpewniejsze jest zdjęcie ze stopą jak w czasie jazdy albo film.
