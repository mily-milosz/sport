# Punkty poprawiane ręcznie

Gdy but nie dał się śledzić, stopa jest rozmyta, punkt leży obok stawu albo użytkownik mówi, że „kropka jest nie tam”. Nie rób tego przy każdym filmie: punkty
leżą zwykle 5–9 mm od stawów, czyli tak dokładnie, jak da się je wskazać palcem.

1. **Edytor:** `python3 SK/scripts/editor.py <film> <katalog> [--pos N] [--frame dol|przod|gora]` robi `<katalog>/edytor.html`: cztery klatki chwytu (domyślnie klamki) z
   punktami do przesuwania. Działa na telefonie. Na claude.ai opublikuj go jako artefakt i podaj link, gdzie indziej wyślij plik. Edytor zawsze z przebiegu bez
   wcześniejszej kalibracji.
2. **Poproś** o ustawienie kostki, pięty, palców i osi pedału na czterech klatkach (najmniej na trzech), w razie potrzeby kolana, i o wklejenie tekstu z przycisku
   „Kopiuj punkty”. Punkt nieruszony = zaakceptowany. **Biodro** ustawia się w środku stawu, ok. 1–2 cm przed krętarzem (twardą kością z boku biodra), w stronę kierownicy:
   postawione na krętarzu zgina kolano średnio o 3° bardziej, a norma jest od środka stawu.
3. **Policz film od nowa** z tymi punktami, bez liczenia modeli:
   `node SK/scripts/analyze.js <film> --out <nowy katalog> --landmarks <katalog>/landmarks.json --calib <plik z wklejonym tekstem>`
   Suport i korba biorą się wtedy z okręgu przez wskazane osie pedału, a stopa w każdej klatce z położenia względem pedału, jakie wskazał użytkownik. Zmieniają
   się więc wszystkie średnie, nie tylko te cztery klatki.
4. Dalej jak zwykle: DECYZJA jest na końcu wydruku, `wynik.js` uruchom na nowym katalogu. Podwójne sprawdzenie w lustrze robi się na katalogu sprzed kalibracji i nie
   trzeba go powtarzać.
