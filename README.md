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
  nie ma zewnętrznych skryptów, czcionek ani analityki.
- „Zapisz” na karcie Jedzenie to jedyne miejsce, które coś zapisuje w Intervals (makro dnia w wellness).

## Jak to czytać

Strona otwiera się na **odprawie** — jednej kartce, która zaczyna od decyzji, a nie od stanów:

1. **Trening** — co dziś i jak (rada łączy plan z regeneracją), co jutro, ile zostało w tygodniu.
2. **Jedzenie** — ile zostało do celu dnia; tu też wpisuje się makro.
3. **Wymaga uwagi** — tylko to, co odbiega: każdy model strony ma jedno pytanie kontrolne
   (dostępność energii, regeneracja, prognoza wagi na termin, dług tygodnia, obciążenie, plan na 4 tygodnie,
   forma względem ścieżki, ciągłość, kompletność ważeń i jedzenia). Odpowiedź „źle” trafia na listę z powodem,
   zaleceniem i odesłaniem do karty z danymi; odpowiedź „dobrze” — do jednego wiersza „sprawdzone, w normie”.
   Gdy lista jest pusta, odprawa mówi tylko: „Nic. Rób plan.”
4. **Czy zdążę** — dwa cele z terminem: waga (stan → prognoza na termin) i start (forma względem ścieżki).

Wykresy i tabele (**Dzień, Waga, Tydzień, Sezon, Bliźniak**) są warstwą dowodów: wchodzi się do nich z odprawy,
gdy trzeba sprawdzić, skąd wzięła się liczba albo ostrzeżenie. Kropki przy zakładkach powtarzają wynik tych samych kontroli.

## Pliki

| Plik | Rola |
|---|---|
| `index.html` | szkielet strony i kart |
| `css/ironroad.css` | style: odprawa + komponenty kart |
| `js/config.js` | przykładowe stałe (nadpisywane plikiem prywatnym) |
| `js/ir.js` | modele: waga, energia, regeneracja, plan vs wykonanie, prognozy — czyste funkcje |
| `js/store.js` | dane: API Intervals, pamięć podręczna, zapis jedzenia |
| `js/demo.js` | generator danych trybu demo |
| `js/app.js` | odprawa (kontrole i decyzje), karty Dzień / Waga / Tydzień / Sezon, nawigacja, ustawienia |
| `js/twin.js` | Bliźniak: model formy i masy, symulator startu |
| `vendor/d3.min.js` | D3 v7 (licencja ISC, `vendor/d3.LICENSE`) |

### Stałe (`ironroad-prywatne.json` → `config`)

Te same klucze co w `js/config.js`: `SEASON`, `PRE`, `ACTS_FROM`, `W_START`, `GOAL`, `RACE`, `RACE_SIM`, `HR_MAX`,
`FTP_BIKE`, `FFM`, `EA_*`, `PROT`, `FAT`, `PAL`, `HOME`, `OFF`, `MARKS`, `PHASES`… Zmiana = edycja pliku i ponowne
wczytanie w ustawieniach (albo eksport → edycja → import).

### Bliźniak bez Stravy

Poza Claude nie ma konektora Stravy, więc „Odśwież historię” buduje historię tylko z Intervals (ostatnie 365 dni).
Dłuższą historię (ze Stravy) wczytuje się z pliku prywatnego (`twin`).
