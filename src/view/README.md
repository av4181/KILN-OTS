# src/view – DeltaV Live HMI voor de rotary kiln Struga (de "view" in MVC)

De shell (werkbalk, navigatie, alarmbanner, faceplates, Watch Area, trendgroepen, instructeur, scenariopaneel) komt uit
thermal-oxidizer-ots. De procesdisplays zijn nieuw:

| Display | Bestand | Inhoud |
|---|---|---|
| KILN (home) | kilnDisplays.ts | P&ID 0002: kiln H-02001, B-02001, F-02001/F-02002, aandrijving, noodstoppen, kiln-uitlaat (PID 0004 ref.) |
| FEED | kilnDisplays.ts | P&ID 0001: apron feeder, chute, pusher/luik, vatenlader, bakkenliften, hydrauliek, EM's en automatische voeding |
| BMS | bmsDisplay.ts | SEQ-02001 (= SEQ-101 van TO-101, hertagd) |
| TRENDS | displays.ts | drie vaste trends |

Klik op een gem → faceplate; rechtermuisklik → menu; SEQ-02001 opent het BMS-display. Eindschakelaars (ZSO/ZC/ZSH/…) zijn lampjes.

## Meerdere schermen (dual / quad)

Knoppen ▢ / ▢▢ / ⊞ in de OTS-balk: 1, 2 (naast elkaar) of 4 (2 × 2) schermen. Rek het browservenster uit over de
monitoren. Dan is elk deel één scherm met een eigen navigatiebalk (← → ↑ ⌂ + tabs), een eigen display en een eigen
geschiedenis. Het scherm waarin je laatst klikte is actief (blauwe rand): navigatie vanuit displays en faceplates gaat
daarheen. De keuze wordt bewaard (localStorage `ots.layout`).

Vensters (faceplates, trendgroepen, alarmlijst, …) zweven over alle schermen en versleep je vrij. ☐ of een dubbelklik op
de titel maximaliseert een venster op het scherm onder het midden ervan; een trend groeit dan mee. Opnieuw ☐ of
wegslepen herstelt het venster.
