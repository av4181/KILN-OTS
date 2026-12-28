# Fase 3a – scenarioscripts als configuratie

Bouwt verder op Levering 1, fase 1 en fase 2. De scenario-engine, de opstartgids, het uitlegpaneel en alle schermen
zijn ongewijzigd. K1–K6 blijven TypeScript; K7 (rondleiding warme installatie) draait nu volledig uit een JSON-bestand.

## Waarom

Elke voorwaarde en actie van een scenario was een stukje TypeScript. Een nieuw scenario, of een scenario voor een
andere installatie, vroeg dus programmeerwerk. Nu is een scenario een bestand dat een procesingenieur of instructeur
kan schrijven en aanpassen: teksten, acties bij de start van een stap en voorwaarden als korte uitdrukkingen op tags.
Dit is de tegenhanger van de K-Spice-scenarioscripts (MCL), bovenop de opstartgids die al bestond.

## Een stap in het script

```json
{ "id": "waste", "phase": "A", "screen": "FEED",
  "title": "Andere afvalsamenstelling: zoek het effect",
  "doit": "…", "why": "…", "caution": "…", "watch": ["FICAS-02001", "FY-08001"],
  "onStart": [
    { "waste": "SW1", "lhv": 20, "moisture": 12, "ash": 8 },
    { "baseline": { "air0": "ema(FICAS-02001:pv, 120)" } } ],
  "conds": [
    { "label": "Venster \"Waste composition\" geopend", "expr": "ui(\"opened:fuels\")" },
    { "label": "Luchtvraag FICAS-02001 > 1500 Nm³/h gestegen", "expr": "ema(FICAS-02001:pv, 120) > base(air0) + 1500" } ] }
```

## Uitdrukkingen (voorwaarden, strafpunten, basiswaarden)

| Schrijfwijze | Betekenis |
|---|---|
| `FICAS-02001:pv`, `PIC-02006:sp`, `FICAS-02001:target` | tag van het model (`BLOK:veld`), zoals in diagrammen en C&E |
| `"CAS"` | tekst |
| `world:fgtu.cleaning.manualRound`, `world:boiler.trip()` | pad in de wereld; `()` roept een functie zonder argumenten op |
| `ema(TAG, 120)` | gefilterde waarde, tijdconstante in s (bijgewerkt elke rekenstap) |
| `base(naam)` | basiswaarde, vastgelegd met de actie `baseline` |
| `peak(naam)` | gevolgde maximum- of minimumwaarde (actie `track`) |
| `ever(x)` | x was sinds de scenariostart ooit waar |
| `ended(x)` | x was waar en is daarna weer onwaar (bv. een reinigingsronde die afliep) |
| `ui("opened:display:FEED")` | wat de trainee in de HMI deed (scherm, faceplate, trendgroep) |
| `steptime()` | seconden sinds het begin van de stap |
| `and or not`, `+ - * /`, `< <= > >= == !=`, `abs() min() max()` | rekenen en vergelijken |

Een voorwaarde met `"latch": true` blijft waar zodra ze één keer waar was.

## Acties (bij de start van een stap, of op de tijdlijn met `at`)

| Actie | Betekenis |
|---|---|
| `{ "set": "BLOK:veld" of "world:pad", "value": … }` | waarde schrijven (bv. stoomvraag van de afnemer) |
| `{ "waste": "SW1", "lhv": 20, "moisture": 12, "ash": 8 }` / `{ "restoreWaste": "SW1" }` | afvalsamenstelling wijzigen en terugzetten |
| `{ "baseline": { "naam": "uitdrukking" } }` | basiswaarden vastleggen |
| `{ "track": { "naam": "uitdrukking" }, "mode": "max" }` / `{ "stopTrack": ["naam"] }` | piek of dal volgen |
| `{ "malfunction": { "tag", "id", "value", "delay", "ramp" } }` / `{ "clearMalfunctions": true }` | storing plannen met vertraging en ramp (fase 2) |

Fouten worden samen gemeld: syntax, onbekende fase, dubbele stap, onbekende actie bij het inlezen; onbekende tags en
world-paden bij de start van het scenario (met de lijst van wat ontbreekt).

## Bestanden

| Bestand | Inhoud |
|---|---|
| `src/training/script.ts` | scripttaal: ontleden, evalueren, filters, basiswaarden, pieken, `ever/ended`, acties; `compileScenario(json)` → `ScenarioDef` |
| `src/training/scripts/k7-tour.json` | K7 als script: 30 stappen, 9 fasen, 4 strafpunten; teksten letterlijk overgenomen |
| `src/training/library.ts` | K7 in de scenariolijst komt nu uit het script; de TypeScript-versie blijft als `K7_TS` voor de vergelijkingstest |
| `tests/scenarioScript.test.ts`, `tests/helpers/k7bot.ts` | 7 tests: uitdrukkingen, acties, foutmeldingen, afvalwissel, en K7 TypeScript ↔ JSON |

## Bewijs dat K7 hetzelfde loopt

Een geautomatiseerde trainee doorloopt K7 op de warme installatie, één keer met de TypeScript-versie en één keer met
het script. Alle 30 stappen worden op exact dezelfde seconde afgevinkt (van 1 s tot 3381,5 s), score 100 % in beide,
geen strafpunten. Teksten, voorwaarden, fasen, strafpunten en punten zijn identiek.

## Wat de omzetting aan het licht bracht (ongewijzigd gelaten, zodat het verloop identiek blijft)

1. **Trommeldruk niet gefilterd.** In de TypeScript-versie stond PICAS-08001B niet in de lijst van gefilterde tags;
   stappen 13–14 gebruiken daardoor de ruwe druk, de andere stappen een gefilterde waarde. In het script is dat één
   woord: `PICAS-08001B:pv` → `ema(PICAS-08001B:pv, 120)`.
2. **Exportstap wordt meteen mee afgevinkt.** "De afnemer neemt weer normaal af" (exportback) is klaar op hetzelfde
   moment als de stap ervoor: de gevolgde piek is de *ruwe* druk en ligt al meer dan 0,5 bar boven de *gefilterde*
   waarde. De trainee ziet het terugzakken dus niet als aparte stap. Oplossing: de piek op de gefilterde waarde volgen
   (`"track": { "peak": "ema(PIC-08008:pv, 120)" }`).
3. **Roetblazen: "± 1 min open" is te kort.** De ketel reinigt pas na 60 s *volledig* open; met de looptijd van
   XV-08005 erbij volstaat 1 min niet. Een trainee die de tekst letterlijk volgt, blijft op deze stap hangen. Tekst
   aanpassen naar "minstens 1,5 min open" of de modelvoorwaarde verlagen.
4. **Meetruis gedeeld tussen werelden.** Het ruiszaad is één gedeelde waarde in het proces; een tweede wereld in
   dezelfde sessie (nieuw scenario starten) begint niet bij hetzelfde zaad. Geen probleem voor de training, wel om
   te weten bij vergelijkingen.
