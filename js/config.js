// Ironroad · konfiguracja: stałe sportowca i sezonu.
// W repo leży tylko PRZYKŁAD (fikcyjny sportowiec, daty liczone od dziś) — używany w trybie demo.
// Prawdziwe wartości trzymasz prywatnie: Ustawienia → „Plik prywatny” zapisuje je w localStorage tej przeglądarki
// (klucz ironroad.config) i nadpisuje nimi przykład. Nic prywatnego nie trafia do repozytorium.
(() => {
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const now = new Date(), T = iso(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const add = (s, n) => iso(Date.parse(s + 'T00:00:00Z') + n * 864e5);
  const mon = s => add(s, -((new Date(s + 'T00:00:00Z').getUTCDay() + 6) % 7));

  const EXAMPLE = {
    TZ: 'Europe/Warsaw',
    SEASON: add(T, -75), PRE: add(T, -105),          // początek sezonu i okres przed nim (wykresy startują od PRE)
    ACTS_FROM: add(T, -170),                          // od kiedy czytać aktywności i kalendarz
    W_START: { date: add(T, -76), kg: 82 },           // start redukcji
    GOAL: { date: add(T, 46), kg: 76 },               // cel wagi
    RACE: { date: add(T, 276), name: 'Triathlon 1/2' },                 // start A
    RACE_SIM: { date: add(T, 276), name: 'Triathlon 1/2', goal: [5 * 3600 + 15 * 60, 5 * 3600 + 40 * 60] }, // symulator Bliźniaka: cel czasu (s)
    HR_MAX: 190, RACE_HR: 160, SICK_RHR: 60,
    TEST_10K: { date: add(T, -35), secs: 2760 },      // ostatni test 10 km (Riegel, gdy brak modelu biegu)
    CTL_GOAL: 60,
    FTP_BIKE: 250, FTP_HIST: [], CSS_SWIM: 115, FFM: 64, HGT: 180, BYR: 1988,
    // energia i redukcja
    BASE_KCAL: 1700, EAT_BACK: 0.80, EA_MIN: 20, EA_AVG: 23, EA_HI: null, CAP_KCAL: 2600, RATE_MAX: 0.007, GAMMA: 0.25, K_PRIOR_SD: 0.08, DEBT_MAX: 250,
    PROT: 170, FAT: 60, KCAL_KG: 7700, PAL: 1.35, RATE_DAYS: 28,
    HRV_BASE: [55, 65],
    HOME: [],                                         // [[od, do], …] pobyty w domu: dzień bez zapisu jedzenia = średnia z dni domowych
    OFF: [add(mon(T), -10)],                          // dni podróży / wolne: nie liczą się jako opuszczone
    PHASES: null,                                     // [[od, do, etykieta], …]; domyślnie: baza + redukcja → budowanie do startu
    MARKS: [
      { from: add(T, -35), to: add(T, -35), label: 'test 10 km', kind: 'race' },
      { from: add(T, 9), to: add(T, 22), label: 'mocniejszy blok', kind: 'push' },
      { from: add(T, 46), to: add(T, 46), label: 'cel wagi', kind: 'goal' },
      { from: add(T, 150), to: add(T, 150), label: 'półmaraton (B)', kind: 'race' },
      { from: add(T, 276), to: add(T, 276), label: 'Triathlon 1/2 (A)', kind: 'race' }
    ]
  };

  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const hasKey = (() => { try { return !!localStorage.getItem('ironroad.key'); } catch (e) { return false; } })();
  const demo = !hasKey || /[?&]demo\b/.test(location.search);
  const priv = demo ? null : read('ironroad.config');
  const C = Object.assign({}, EXAMPLE, priv || {});
  C.OFF = new Set(C.OFF || []);
  C.HOME = C.HOME || []; C.MARKS = C.MARKS || [];
  C.ACTS_FROM = C.ACTS_FROM || C.PRE;
  C.DEMO = demo; C.PRIVATE = !!priv;
  window.IR_CONFIG = C;
  window.IR_CONFIG_KEYS = Object.keys(EXAMPLE);
})();
