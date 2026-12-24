# Trzy naklejki: sprawdzian punktu biodra (nieobowiązkowy)

**Po co.** Narzędzie szuka środka stawu biodrowego, a pod spodenkami go nie widać. Krętarz, czyli twardy guzek z boku biodra, da się za to wyczuć palcem. Od krętarza ta sama noga wychodzi zwykle o 0–6° bardziej zgięta, średnio o 3°
(13 nagranych kolarzy: 2,6 ± 2,2°; w laboratorium u 31 osób 4–7°, Galindo-Martínez i in. 2024). Kropki pokazują tę różnicę u jednej osoby. Gdy jest zwyczajna, biodro stoi dobrze.

**Wyniku nigdzie się nie dodaje.** Norma 30–40° jest już przeliczona z krętarza na środek stawu. Dodanie różnicy do odczytu policzyłoby ją drugi raz i podniosło siodło bez powodu.

Rób to tylko wtedy, gdy biodro na klatkach `…-dol.png` budzi wątpliwość. Do zwykłego filmu naklejki nie są potrzebne.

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

## Co znaczy wynik

**„Różnica +3,5°: biodro +2,5°, kolano z kostką +1,0°”** — tyle kolano na dole jest bardziej zgięte od naklejek niż w odczycie.

| różnica | co robisz |
|---|---|
| 0–6° | nic: biodro stoi dobrze, liczy się zwykły odczyt i norma 30–40° |
| ponad 6° | obejrzyj biodro na klatkach `…-dol.png`. Gdy punkt narzędzia leży wyraźnie przed stawem, popraw go (`punkty.md`). Gdy leży dobrze, zostaw: krętarz bywa daleko z tyłu |
| ujemna | nietypowa. Kropka na biodrze leży pewnie przed krętarzem: przyklej ją jeszcze raz |

**Dokładność: ok. ±2°.** Samo liczenie myli się o mniej niż 0,5°, resztę robi przyklejanie: kropka na biodrze albo kostce 1 cm obok to do 1,4°, na kolanie 2,5°. Dlatego gdy kolano z kostką robią ponad 2° różnicy, najpierw
sprawdź kropkę na kolanie. Najpewniej: odklej, przyklej i nagraj drugi raz; wyniki powinny się zgodzić do 2°.

**„WYNIK NIEPEWNY”** — liczby nie ma. Powód stoi na wydruku:

| powód | co zrobić |
|---|---|
| kropkę widać na za małej części klatek | więcej światła, większe kropki, inny kolor; sprawdź, czy ręka albo koszulka jej nie zasłania |
| dwie podobne plamki, różna wielkość | na stroju albo rowerze jest coś w tym kolorze: zmień kolor kropek albo to zakryj |
| plamka daleko od stawu, większość różnicy z kolana albo kostki, ponad 10° | kropka przyklejona nie tam: przyklej jeszcze raz według listy wyżej |
| kamera skośnie, brak zgodnego lustra, za mało obrotów | nagraj film od nowa |

Stan na 24.12.2026: sprawdzone na 13 nagraniach z dorysowanymi kropkami, na prawdziwych naklejkach jeszcze nie. Pierwszy wynik obejrzyj szczególnie dokładnie.
