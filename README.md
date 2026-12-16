# Ironroad

Pulpit treningowy pod triathlon: plan dnia, jedzenie, regeneracja, waga i forma — liczone z danych
[Intervals.icu](https://intervals.icu). Statyczna strona bez serwera i bez kroku budowania.

## Uruchomienie

**GitHub Pages:** Settings → Pages → *Deploy from a branch* → gałąź z tym kodem, katalog `/ (root)`.
Strona pojawi się pod `https://<użytkownik>.github.io/sport/`.

**Lokalnie:** `python3 -m http.server` w katalogu repo i `http://localhost:8000`.

Bez klucza API strona działa w **trybie demo** (fikcyjny sportowiec, dane generowane w przeglądarce).

## Swoje dane

1. ⚙ **Ustawienia → Połączenie z Intervals.icu** — wklej klucz API
   (Intervals: Settings → Developer Settings → API Key).
2. ⚙ **Ustawienia → Plik prywatny** — wczytaj `ironroad-prywatne.json` ze swoimi stałymi
   (cele wagi, start, FTP, tętna, dni wolne) i historią Bliźniaka.

Jedno i drugie robisz raz na przeglądarkę (osobno w telefonie i na komputerze).

### Prywatność

- Klucz API, stałe i dane z Intervals zostają w `localStorage` przeglądarki. Do repozytorium nie trafia nic osobistego —
  w `js/config.js` leży tylko przykład.
- Strona łączy się wyłącznie z `intervals.icu` (wymusza to nagłówek Content-Security-Policy w `index.html`);
  nie ma zewnętrznych skryptów, czcionek ani analityki (D3 i krój pisma leżą w `vendor/`).
- „Zapisz” na karcie Jedzenie to jedyne miejsce, które coś zapisuje w Intervals (makro dnia w wellness).

## Interfejsy

Przełącznik w nagłówku i w ustawieniach (albo `?ui=droga|kokpit|dziennik|lab` w adresie).

**Droga** (domyślna) to inny sposób czytania tych samych danych: zamiast kart — jedna trasa od dziś do startu.
Na górze odliczanie i oś sezonu, niżej sześć przystanków, a każdy odpowiada na jedno pytanie jednym słowem,
jednym zdaniem i jednym rysunkiem: Trening, Bufet (z wpisywaniem jedzenia), Serwis (regeneracja), Waga, Tydzień, Forma.
Kolor znaku przy przystanku to światło: zielone, żółte, czerwone. Liczby i metoda są o jedno kliknięcie dalej;
„← Droga” (albo wstecz w przeglądarce) wraca w to samo miejsce trasy.

Pozostałe trzy to te same karty w innym układzie:

| Interfejs | Dla kogo | Układ |
|---|---|---|
| **Kokpit** | codzienne użycie, komputer i telefon | zakładki u góry, siatka kart |
| **Dziennik** | telefon | jedna kolumna, duża typografia, dolny pasek |
| **Lab** | przegląd tygodnia na dużym ekranie | wszystko na jednej stronie, panel boczny, gęsto |

W tych trzech nad kartami widać **puls dnia** — cztery odpowiedzi: trening, jedzenie, regeneracja, waga —
a kropki przy zakładkach pokazują, gdzie coś wymaga uwagi.

## Pliki

| Plik | Rola |
|---|---|
| `index.html` | szkielet strony i kart |
| `css/ironroad.css` | style: żetony interfejsów, Droga, wspólne komponenty |
| `js/config.js` | przykładowe stałe (nadpisywane plikiem prywatnym) |
| `js/ir.js` | modele: waga, energia, regeneracja, plan vs wykonanie, prognozy — czyste funkcje |
| `js/store.js` | dane: API Intervals, pamięć podręczna, zapis jedzenia |
| `js/demo.js` | generator danych trybu demo |
| `js/app.js` | widoki Dziś / Waga / Tydzień / Sezon, puls, nawigacja, ustawienia |
| `js/twin.js` | Bliźniak: model formy i masy, symulator startu |
| `vendor/d3.min.js` | D3 v7 (licencja ISC, `vendor/d3.LICENSE`) |
| `vendor/fonts/` | Big Shoulders — krój nagłówków Drogi, trzymany lokalnie (licencja OFL 1.1) |

### Stałe (`ironroad-prywatne.json` → `config`)

Te same klucze co w `js/config.js`: `SEASON`, `PRE`, `ACTS_FROM`, `W_START`, `GOAL`, `RACE`, `RACE_SIM`, `HR_MAX`,
`FTP_BIKE`, `FFM`, `EA_*`, `PROT`, `FAT`, `PAL`, `HOME`, `OFF`, `MARKS`, `PHASES`… Zmiana = edycja pliku i ponowne
wczytanie w ustawieniach (albo eksport → edycja → import).

### Bliźniak bez Stravy

Poza Claude nie ma konektora Stravy, więc „Odśwież historię” buduje historię tylko z Intervals (ostatnie 365 dni).
Dłuższą historię (ze Stravy) wczytuje się z pliku prywatnego (`twin`).
