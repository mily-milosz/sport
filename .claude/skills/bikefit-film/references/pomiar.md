# Pomiar: skąd są liczby, kiedy im wierzyć, jak nagrywać

## Skąd są punkty

Wiersz „Punkty:” na wydruku mówi, co zadziałało.

- **But (pięta, palce), oś pedału i suport** — but śledzony na całym filmie jako sztywny kształt; suport to środek okręgu, po którym krąży oś pedału pod butem
  (poziomo: z tarczy na tle).
- **Łokieć, nadgarstek, kolano i kostka** — drugi model pozy (RTMPose), ok. czterech klatek na sekundę, każda wprost i w odbiciu.
- **Biodro** — z toru kolana: udo jest sztywne, więc biodro to miejsce, od którego kolano jest w całym obrocie tak samo daleko. Pod spodenkami go nie widać.
- **Bark** — duży model MediaPipe, średnia z klatki i jej odbicia. Gdy te dwa spojrzenia się o niego kłócą (model zgubił sylwetkę), rozstrzyga drugi model, a wydruk
  mówi, na ilu klatkach. Pojedyncze klatki nie szkodzą; gdy jest ich więcej niż co dziesiąta, obejrzyj bark na klatkach.

Dokładność (ocena w ciemno na filmach 4, 5 i 7; oceniały cztery agenty AI, nie ludzie): punkty leżą średnio 5–9 mm od stawów, największe pojedyncze błędy to
ok. 2 cm (biodro, bark). Ten sam film w Full HD i w małej kopii z komunikatora różni się o najwyżej 1°.

Biodro i kostka sprawdzone jeszcze raz 25.12.2026 (biodro pięcioma sposobami na 19 obcych kolarzach i na filmach 7 i 8, kostka na ostrych zbliżeniach z filmów 7 i 8):
biodro leży średnio w stawie (0 ± 7 mm w przód–tył, 1 ± 6 mm w pionie), a u jednej osoby myli się o ok. 1 cm, czyli o 1–2° w kolanie na dole; kostka stoi ok. 6 mm od
środka guzka. Punktów nie przesuwać, także gdy pojedyncza ocena „na oko” mówi co innego.

## „UWAGI DO NAGRANIA” — co wtedy

| na wydruku | co to znaczy | co zrobić |
|---|---|---|
| kamera stała lekko skośnie albo za wysoko (spłaszczenie 0,90–0,96) | skos 15–25°: kolano na dole i tułów mylą się do 4–7° | skrypt sam rusza tylko to, co wychodzi dalej; podaj dokładność z wydruku i poproś o następny film prosto z boku |
| kamera stała skośnie (spłaszczenie poza 0,90–1,10) | kąty złe o 7° i więcej, milimetry o 15–20%, kolano nad pedałem bez wartości | podaj najwyżej kierunek; przy skosie ponad 30° skrypt nie podaje nic — potrzebny nowy film |
| kamera przechylona (piony w tle krzywe) | tułów przekłamany o tyle samo, kolano nad pedałem o 11 mm na każdy stopień; tor stopy i lustro tego nie pokażą | sprawdź pion na klatce (futryna, szafa, róg ściany), wyrównaj film poleceniem z wydruku i policz od nowa |
| stopa rozmyta (rozrzut ponad 0,10) | za ciemno albo okno w tle | wysokość siodła oceniaj tylko, gdy wszystkie chwyty wypadają po tej samej stronie normy |
| stopa nie z buta śledzonego szablonem | but zlewa się z tłem | obejrzyj stopę na klatkach; gdy leży obok buta — `punkty.md` |
| bez drugiego modelu albo mniejsza wersja | nie pobrał się | łokieć i kolano mogą być 2–4 cm obok; po 20 minutach skrypt próbuje pobrać go znowu — policz jeszcze raz albo powiedz to w odpowiedzi |
| film urywa się | plik wgrał się nie do końca | poproś o oryginał; decyzja z tego, co jest, tylko gdy obrotów jest co najmniej 10 |
| suport ze środka toru stopy | bywa kilka centymetrów za bardzo z tyłu | odczytaj środek suportu z klatki i policz z `--bb X,Y` (piksele klatek kontrolnych) |
| mniej niż 4 obroty | za mało na średnią | nie opieraj decyzji na tym chwycie |

`suport.png`: zielony okrąg ma leżeć na tarczy albo jej osłonie. Suport 2–3 cm niżej niż środek osłony to perspektywa (pedał jest bliżej aparatu), a nie błąd. Gdy
okrąg trafił w coś innego (koło zamachowe trenażera), użyj `--bb X,Y`.

## „NIE ZGADZA SIĘ”

Rower i zawodnik w odbiciu są ci sami, więc kąty muszą wyjść takie same: z wagą do 2°, kolano nad pedałem do 10 mm, te same chwyty. Różnica znaczy, że któryś
przebieg się pomylił.

1. Wydruk mówi, który kąt i w którym chwycie. Otwórz tę samą klatkę z `klatki/` i `lustro/klatki/` i znajdź punkt, okrąg korby albo chwyt, który jest gdzie indziej.
2. Usuń przyczynę: `--bb X,Y`, punkty poprawione ręcznie (`punkty.md`) albo lepsze nagranie, i policz film jeszcze raz.
3. Gdy się nie da, powiedz wprost, które liczby są niepewne. Decyzji i strony z wynikiem wtedy nie ma. `--mimo-lustra` w `wynik.js` jest tylko na sytuację, gdy przyczyna jest
   znana i opisana w odpowiedzi.

Gdy nie zgadza się tylko kolano nad pedałem, decyzja jest taka sama (to kąt do wglądu); `--bb X,Y` poprawia suport. Gdy zgadzają się kąty, a ruchy wychodzą inne, rachunek stoi na granicy opłacalności: skrypt sam bierze to, co potwierdzają oba przebiegi („DECYZJA WSPÓLNA”).

**Kolano na dole różne w chwytach** o więcej niż 3°: w którymś chwycie biodro albo kolano leży źle, albo zawodnik przesunął się na siodle. Obejrzyj klatki `…-dol.png`,
zanim podasz wysokość siodła.

## Porównanie z poprzednimi filmami

- Wpisy bez `limbs` w `quality` liczył starszy zestaw punktów: kolano na dole, biodro i tułów potrafią się przez to różnić o 3–5° przy tym samym rowerze. Powiedz to
  wprost, zamiast tłumaczyć różnicę zmianą ustawienia.
- Kolano nad pedałem i milimetry względem suportu porównuj tylko między filmami z tym samym źródłem suportu (wiersz „suport z” w historii). Kąty porównuj zawsze, z wyjątkiem stopy na dole:
  w filmach policzonych przed 24.12.2026 jest o ok. 5° mniejsza (z największego wyprostu, nie z 6:00).
- Kolano daleko za pedałem tylko na klamkach, z biodrem bardziej z tyłu niż w innych chwytach: zawodnik usiadł dalej na siodle.
- Palce wyraźnie niżej niż przed podniesieniem siodła: stopa sięga po pedał i siodło może być za wysoko (wskazówka, bez progu).

## Jak nagrać

Kamera na statywie, prostopadle do roweru, poziomo, na wysokości bioder, 3–4 m od roweru; w kadrze cały rower, jedna osoba i coś pionowego w tle po obu stronach (futryna, szafa,
rogi ścian) — po tym widać przechył. Mocne światło na rower i buty, jasne tło za korbą. Full HD albo 4K, w pionie albo w poziomie, oryginał z telefonu, nie kopia z komunikatora. W każdym chwycie co najmniej 10 obrotów ze stałą kadencją, zmiany chwytu bez zatrzymywania.
