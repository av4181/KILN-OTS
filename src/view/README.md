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
