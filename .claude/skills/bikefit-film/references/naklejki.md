# Trzy naklejki: ile dodać do kolana na dole u tej osoby

**Po co.** Norma 33–43° pochodzi najpewniej z pomiarów, w których biodro to krętarz, czyli twardy guzek z boku biodra. Narzędzie szuka środka stawu, więc ta sama noga wychodzi u niego prostsza: na tym samym nagraniu
średnio o 4–7°, u pojedynczych osób od 0,6 do 13° (31 kolarzy, Galindo-Martínez i in. 2024). To połowa szerokości normy. Kropki mierzą tę różnicę raz na osobę, a potem skrypty dodają ją same. Najwięcej daje to u nowej
osoby i przy kolanie do 4° od granicy normy.

## Gdzie nakleić

Kropki okrągłe, 1,5–2 cm, matowe, jaskrawe, w kolorze, którego nie ma na stroju, butach ani rowerze. **Najlepsze są zielone** (na 15 nagraniach prawie nic ich nie udawało), dobre też żółte, różowe i pomarańczowe. **Białych nie używaj:**
paski na spodenkach, napisy i odblaski wyglądają tak samo.

Naklejaj na nodze od strony kamery, gdy kolarz siedzi na rowerze z **pedałem na dole**. Skóra i spodenki jeżdżą po kości o kilka centymetrów, a kropka ma leżeć na kości właśnie wtedy, gdy czytam kąt.

1. **Biodro: krętarz.** Najpierw na stojąco: palce z boku biodra, ok. dłoń poniżej brzegu miednicy, a kolarz skręca nogę do środka i na zewnątrz — guzek przesuwa się pod palcami. Potem znajdź go jeszcze raz na rowerze i
   przyklej kropkę na spodenkach dokładnie naprzeciw jego środka.
2. **Kolano: z boku, na wysokości szpary stawu** (tuż nad główką strzałki, małą kostką z boku pod kolanem), **w połowie szerokości kolana** widzianego z boku. Wysokość prawie nic nie zmienia, za to 1 cm do przodu albo do tyłu
   to 2,5°.
3. **Kostka boczna:** środek najbardziej wystającej kości po zewnętrznej stronie stopy; na skarpecie albo bucie naprzeciw niej.

Na koniec, dalej z pedałem na dole, naciśnij każdą kropkę palcem: pod spodem ma być to miejsce. Gdy uciekła, przyklej ją jeszcze raz.

## Film i polecenia

Film jak zwykle (`pomiar.md`, „Jak nagrać”), ale w jednym chwycie, co najmniej 30 obrotów i w mocnym świetle, bo kropka na kostce rozmazuje się pierwsza. Kamera prosto z boku: od ok. 16° skosu skrypt liczby nie poda.

1. `node SK/scripts/analyze.js <film> --out <katalog>` — potrzebne „pomiar pewny” i „WYNIK: ZGODNE”.
2. `python3 SK/scripts/naklejki.py <film> <katalog>` — kilka sekund. Kolor rozpoznaje sam; gdy się pomyli: `--kolor zielony|żółty|pomarańczowy|różowy`.
3. **Obejrzyj `<katalog>/naklejki-kontrola.png`:** w każdym białym kółku ma być naklejka. Czerwony krzyżyk to punkt narzędzia.
4. `node SK/scripts/history.js calib <katalog>` (inna osoba: z `--history`), a potem policz film jeszcze raz z `--landmarks`. Plik historii zapisz tak samo jak po `add` (`SKILL.md`,
   „Historia”). Drugi pomiar zastępuje pierwszy; żeby poprawkę usunąć, skasuj `calib` w profilu.

## Co znaczy wynik

**„Różnica +3,5°: biodro +2,5°, kolano z kostką +1,0°”** — tyle kolano na dole jest bardziej zgięte od naklejek niż w odczycie. Po zapisie z normą porównuje się odczyt + poprawka, wszędzie ta sama liczba: „kolano na dole
38,8° + 3,5° z naklejek = 42,3°”. Milimetry i wpływ 10 mm siodła liczą się z odczytu. W historii filmów też zostaje sam odczyt, żeby filmy dało się porównać.

**Dokładność: ok. ±2°.** Samo liczenie myli się o mniej niż 0,5°, resztę robi przyklejanie: kropka na biodrze albo kostce 1 cm obok to do 1,4°, na kolanie 2,5°. Dlatego gdy kolano z kostką robią ponad 2° różnicy, najpierw
sprawdź kropkę na kolanie. Najpewniej: odklej, przyklej i nagraj drugi raz; wyniki powinny się zgodzić do 2°. Wynik ujemny jest nietypowy — kropka na biodrze leży pewnie przed krętarzem.

**„WYNIK NIEPEWNY”** — liczby nie ma i `calib` jej nie zapisze. Powód stoi na wydruku:

| powód | co zrobić |
|---|---|
| kropkę widać na za małej części klatek | więcej światła, większe kropki, inny kolor; sprawdź, czy ręka albo koszulka jej nie zasłania |
| dwie podobne plamki, różna wielkość | na stroju albo rowerze jest coś w tym kolorze: zmień kolor kropek albo to zakryj |
| plamka daleko od stawu, większość różnicy z kolana albo kostki, ponad 10° | kropka przyklejona nie tam: przyklej jeszcze raz według listy wyżej |
| kamera skośnie, brak zgodnego lustra, za mało obrotów | nagraj film od nowa |

**Czego nie dotyczy:** kolana u góry, biodra u góry, zdjęć, filmu policzonego bez drugiego modelu pozy oraz biodra i kolana poprawionych ręcznie w edytorze (wtedy skrypt sam jej nie dodaje). Po zmianie siodła, butów albo stroju
nie trzeba jej powtarzać; trzeba, gdy zmieni się sposób, w jaki narzędzie szuka biodra (`limbs.py`).

Stan na 24.12.2026: sprawdzone na 13 nagraniach z dorysowanymi kropkami, na prawdziwych naklejkach jeszcze nie. Pierwszy wynik obejrzyj szczególnie dokładnie.
