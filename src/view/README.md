# src/view – operator-HMI voor de rotary kiln (de "view" in MVC)

De shell bestaat uit werkbalk, navigatie, alarmbanner, faceplates, Watch Area, trendgroepen, instructeur en scenariopaneel.
Procesdisplays (een greep):

| Display | Bestand | Inhoud |
|---|---|---|
| KILN (home) | kilnDisplays.ts | kiln H-02001, B-02001, F-02001/F-02002, aandrijving, noodstoppen, kiln-uitlaat |
| FEED | kilnDisplays.ts | apron feeder, chute, pusher/luik, vatenlader, bakkenliften, hydrauliek, EM's en automatische voeding |
| BMS | bmsDisplay.ts | brandersequentie SEQ-02001 |
| TRENDS | displays.ts | drie vaste trends |

Klik op een gem → faceplate; rechtermuisklik → menu; SEQ-02001 opent het BMS-display. Eindschakelaars (ZSO/ZC/ZSH/…) zijn lampjes.

Faceplate-knop **primary control display**: het actieve scherm springt naar het display van die module (het display
waaruit je de faceplate opende, anders het display waarop de module staat) en de module knippert even. Zo kan je met
een open faceplate rondkijken en toch terugkeren. De knop **Trend History** toont alleen de pennen van de module
als chips (✕ = weg) met een zoekveld om pennen toe te voegen (max. 6). Alarmhoorn (`horn.ts`): eigen klank per
prioriteit (critical: dalende drieklank, warning: ding-dong, advisory: zachte ping); beluisteren via Tools → *Test alarm
sound*.

## Meerdere schermen (dual / quad)

Knoppen ▢ / ▢▢ / ⊞ in de OTS-balk: 1, 2 (naast elkaar) of 4 (2 × 2) schermen. Rek het browservenster uit over de
monitoren. Dan is elk deel één scherm met een eigen navigatiebalk (← → ↑ ⌂ + tabs), een eigen display en een eigen
geschiedenis. Het scherm waarin je laatst klikte is actief (blauwe rand): navigatie vanuit displays en faceplates gaat
daarheen. De keuze wordt bewaard (localStorage `ots.layout`).

Vensters (faceplates, trendgroepen, alarmlijst, …) zweven over alle schermen en versleep je vrij. ☐ of een dubbelklik op
de titel maximaliseert een venster op het scherm onder het midden ervan; een trend groeit dan mee. Opnieuw ☐ of
wegslepen herstelt het venster.
