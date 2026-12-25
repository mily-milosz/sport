# Decyzja: normy, wagi i jak liczy się ruch

Normy i wagi ustalił właściciel (audyt 23.12.2026; przegląd badań oraz nowy tułów i biodro 24.12.2026). Są w silniku (`geom.js`: `STYLES`, `WEIGHTS`), a na wydruku stoją przy każdym kącie; tu tylko do czytania.

## Normy — w ruchu, na klamkach (MTB: na kierownicy)

**Noga ma jedną normę na każdym rowerze:** kolano na dole 30–40° (zdjęcie w bezruchu: 22–32°), kolano u góry do 115° (tylko do wglądu), praca kostki do 30°.

| | tułów | biodro u góry | bark do nadgarstka | łokieć | kolano nad pedałem |
|---|---|---|---|---|---|
| szosa endurance | 45–55° | 63–73° | 80–90° | 140–170° | −40…0 mm |
| szosa wyścig | 35–50° | 53–68° | 80–90° | 140–170° | −40…0 mm |
| tri (lemondka) | 15–25° | 41–51° | — | 90–100° | — |
| MTB endurance | 50–60° | 68–78° | — | 140–170° | −40…0 mm |
| MTB wyścig | 45–55° | 63–73° | — | 140–170° | −40…0 mm |

W innych chwytach tułów / biodro: na kierownicy +4° / +4°, dolny chwyt −9° / −8° (zmierzone u 18 kolarzy), aero na klamkach −22° / −21° (zmierzone na dwóch filmach właściciela).

**Ustawia się tułów, biodro wychodzi samo:** na szosie i w MTB to tułów + ok. 18° (o tyle udo opada u góry obrotu; u ludzi 14–22°), w tri z siodłem wysuniętym do przodu ok. +26°. **Biodro ponad normą jest dobre** i niczego nie rusza (na wydruku bez znaku).
**Tri poniżej 15°** ma „~” i nie rusza podłokietników, dopóki biodro ma co najmniej 39°; wydruk każe wtedy poprosić o próbę.

**Kolano liczy się od środka stawu biodrowego, a nie od krętarza** (kości z boku biodra). Udo obraca się wokół stawu, a narzędzie właśnie tego punktu szuka. Od niego ta sama noga jest prostsza średnio o 3°
(u 13 nagranych kolarzy 2,6 ± 2,2°, w laboratorium 4–7°), dlatego norma z badań, 33–43° od krętarza, to tutaj 30–40°. Siodło jest to samo, inna jest tylko liczba. Kto przykłada wynik do książki albo do pomiaru
fittera z markerem na krętarzu, dodaje 3° do liczby z narzędzia. Do normy niczego się nie dodaje.

**Skąd to wiadomo.** Kolano na dole: zalecenie kliniczne z 1994 r. dla nogi w bezruchu (25–35° od krętarza) plus 8° różnicy (średnio 5–8°, u ludzi 3–13°), minus 3° za punkt biodra. Środek (35°) zgadza się z próbami tlenu i
wygody, granic nikt nie sprawdził. Siodło wyraźnie za wysoko kosztuje tlen (pięć zgodnych prób; 3 cm to ok. 2%, przy 1,5 cm różnicy nie było), za nisko raczej wygodę i przód kolana. Granicy 115° i zakresu kolana nad pedałem nie potwierdza żadne badanie.

**Tułów i biodro (24.12.2026) są z obliczeń**, a nie z badań: jedna próba wygody (35, 45 i 55°: wygrał najbardziej wyprostowany) i model 24 000 osób. Przy tułowiu 50° 87% mężczyzn ma w biodrze miejsce, żeby pochylić miednicę zamiast zginać dół pleców
(przy 40° 58%), a kark zużywa połowę zakresu zamiast 71%. Dokładność ±5°. Wytrenowani szosowcy sami siadają niżej, ok. 42°, więc endurance to zakres pod wygodę. Zakresy wyścigowe (szosa 35–50°, MTB 45–55°) to decyzje właściciela, nie rachunek.
**Tri** waży wiatr, moc i wygodę (90 km, ok. 34 km/h): tułów 20° zamiast 25° daje ok. 70 s (u 8 na 10 osób 15–125 s), 15° zamiast 20° ok. 60 s, ale już nie każdemu, a kasuje to 17–20 minut dłuższego siedzenia prosto. Przy siodle jak na szosie (lemondka na szosówce) wychodzi z tego tułów ok. 25°,
przy siodle wysuniętym do przodu ok. 20°. Zakres barku, łokcia i chwytów to praktyka fitterów.

**Wagi kątów:** kolano na dole 3, tułów 2, biodro u góry 1 (tułów i biodro to ta sama kierownica, razem tyle co kolano; na lemondce po 1,5), bark do nadgarstka 1, kolano u góry, kolano nad pedałem, praca
kostki, łokieć i bark do łokcia 0 (tylko do wglądu). **Wagi chwytów** (jak często się w nich jeździ, nie jak długo na filmie): klamki 5, dolny chwyt 3, na kierownicy 2, aero na klamkach 1.

## Jak liczy się ruch (`simulate.js`; ten sam rachunek co na stronie)

Model 2D z długości ciała i okręgu korby z filmu, osobny dla każdego chwytu. Za dłońmi idzie tułów, łokieć zostaje ugięty jak teraz.

1. **Najpierw siodło** — sama wysokość, z kolana na dole (średnio ze wszystkich chwytów). Dlatego wychodzi takie samo w każdym stylu. Przód–tył zostaje.
2. **Potem kierownica** — tylko z tułowia, biodra i barku do nadgarstka, każdy chwyt ze swoją normą i wagą.
3. **Czy ruszać:** gdy kąt jest poza normą i martwą strefą (2°; w rzadszych chwytach odpowiednio więcej). To próg decyzji, nie dokładność: 2–4° poza normą potwierdź drugim filmem, siodło i kierownicę tak samo (wydruk: „NA GRANICY”). Na zdjęciach kierownica przy 2–4° stoi. **Ile:** siodło od razu na środek normy kolana,
   kierownica do samej normy i dalej ku środkowi, razem do 30 mm w pionie i 20 mm w poziomie.
4. **„Można lepiej”:** gdy tej części roweru nie trzeba ruszać — ruch co 5 mm ku środkowi normy, najwyżej 20 mm siodło, 30 mm kierownica w pionie i 20 mm w poziomie. Musi poprawić
   kąt o co najmniej 2°, nie wyprowadzić z normy żadnego kąta tej samej części i wyjść też w odbiciu. Podpowiedź dla siodła pilnuje tylko nogi.
5. Ruch poniżej 5 mm to „zostaw”. Drugi ruch, który prawie nic nie daje, odpada.

**Łokieć poza normą:** tułów, biodro i bark do nadgarstka liczą się przy łokciu na najbliższej granicy normy (na wydruku obie liczby). Ugięcie rąk to wybór zawodnika.

**Prawie prosty łokieć** (5° przed górną granicą normy, na szosie i w MTB od 165°): kierownica nie idzie do przodu — prostowałyby się tylko ręce. Przy ugiętych łokciach idzie do przodu najwyżej o zapas
rąk do tego kąta (od 155° ok. 9 mm), bo zmianę zasięgu przejmują głównie bark i łokieć, a nie tułów. Rada to „ugnij łokcie”. Gdy bark
do nadgarstka jest przy tym pod normą, nie rusza roweru, bo sama kierownica w dół zmienia go o ok. 1° na 50 mm; wysokość ustalają wtedy tułów i biodro.

**10 mm siodła** zmienia kolano na dole w jeździe średnio o 2,8° (cztery badania, 75 osób), na postoju o 4–5°: w jeździe część przejmują stopa i miednica. Kąt „po zmianie” liczy się z tą poprawką (65% geometrii), a
milimetry nie: większy ruch częściej przestrzela, niż mniejszy nie wystarcza.

**Kolano u góry** nie rusza siodła: 10 mm zmienia je o ok. 1,5°. U osób do ok. 170 cm na zwykłej korbie często ma ponad 115° także przy dobrze ustawionym siodle.

**Granica modelu** (siodło 40 mm w pionie i 30 mm w poziomie, kierownica 80 mm): to „ile się da”, nie dokładna liczba. Obejrzyj klatki jeszcze raz i powiedz to wprost.

**Stopa na dole poza typowym ułożeniem** (−2…28°): pięta niżej o 1° prostuje kolano o ok. 0,6° w jeździe (kolano 35°) i o 0,9–1,3° na postoju (22–30°). Na zdjęciu w bezruchu wysokość siodła liczy się wtedy przy stopie na brzegu tego zakresu. Na filmie nie: tam stopa to
sposób pedałowania, a norma dotyczy kolana takiego, jakie jest.

Prognoza nogi jest pewniejsza niż tułowia i rąk: model zakłada, że zawodnik siedzi i trzyma ręce tak samo jak na filmie.

## Dół pleców (nieobowiązkowy pomiar telefonem)

Ten sam tułów da się zrobić pochyloną miednicą albo zgiętymi plecami, a z filmu tego nie widać. Gdy boli krzyż albo ktoś pyta o wygodę, poproś o dwa odczyty poziomicy z telefonu: kolarz siedzi nieruchomo, ręce na klamkach, telefon raz ok. 3 cm nad
linią dołeczków nad pośladkami, raz na końcu żeber. **Różnica do 15° jest w porządku.** To propozycja, nie norma z badań: 121 kolarzy miało średnio 12° bez bólu i 17° z bólem (Rodseth 2014), a dwa inne badania związku nie znalazły.
Na samej kości krzyżowej, niżej, wychodzi ok. 10° więcej i ta granica nie pasuje.

Ponad 15°: najpierw niech kolarz spróbuje pochylić samą miednicę przy tych samych rękach i zmierzy jeszcze raz. Wyższa kierownica pomaga mało (10° tułowia prostuje dół pleców o 2–6°), ale robi miejsce w biodrze: gdy biodro u góry jest
w dolnej połowie normy, celuj z kierownicą w górną. Liczby dopisz przez `--note`. Przy bólu obowiązuje `objawy.md`.

## Przypadki szczególne

- **Decyzja inna niż z rachunku** (odczucia, „zostaw”, rower już przestawiony): `node SK/scripts/simulate.js <katalog> --saddle-h MM --saddle-x MM --bar-h MM --bar-x MM`.
  Kąty po zmianie i strona z wynikiem liczą się dla niej. Bez opcji milimetrów wraca decyzja z rachunku.
- **Rower z kołami:** `simulate.js <katalog> --bike road` (albo `mtb`) dopisuje w nawiasie, czym ruszyć kierownicę: podkładki pod/nad mostek, krótszy/dłuższy mostek. Milimetry
  zostają na pierwszym miejscu.
- **Lemondka** (`--clipon`): pozycja na podłokietnikach ma normy tri, ale nie rusza kierownicy, bo podłokietniki ustawia się osobno. Na filmie samej pozycji na lemondce
  „kierownica” to podłokietniki.
- **Rower czasowy** (`--style tri`): siodło i podłokietniki ustawia tylko pozycja na lemondce, podłokietniki tylko w pionie. Chwyt na kierownicy bazowej jest do wglądu, bo nie ma dla niego
  normy. Bez lemondki na filmie jest tylko ocena siodła.
- **Zsuwanie się na ręce:** sprawdź najpierw, czy nos siodła nie opada. Kolano przed pedałem nie jest powodem do cofania siodła.
- **Styl:** gdy tułów od kilku filmów siedzi w normie endurance, a rachunek w stylu wyścigowym wciąż obniża kierownicę, zły jest wybrany styl, nie rower.
