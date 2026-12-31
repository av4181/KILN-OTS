# Tag-IO van het procesmodel

Gegenereerd met `npm run tags`. AI/DI = lezen (wat de DCS ziet), AO/DO = schrijven (commando's).
Tags volgen de tagnummering van de installatie; tags met "(OTS-tag)" of 145-32xx (lansen) zijn OTS-toewijzingen.

## AI

| Tag | Omschrijving | Eenheid |
|---|---|---|
| `145BT-3025` | Vlamintensiteit KBU | % |
| `145BT-3125` | Vlamintensiteit SBU | % |
| `145FT-2214` | Debiet verbrandingslucht kiln | Nm³/h |
| `145FT-2334` | Debiet secundaire lucht | Nm³/h |
| `145FT-2336` | Debiet rookgasrecirculatie | Nm³/h |
| `145FT-3002` | Debiet aardgas KBU | Nm³/h |
| `145FT-3102` | Debiet aardgas SBU | Nm³/h |
| `145FT-3201` | Debiet LHK (LHC) | kg/h |
| `145FT-3211` | Debiet LLK (LLC) | kg/h |
| `145FT-3221` | Debiet LSK (SLU) | kg/h |
| `145FT-3231` | Debiet LHS (LHC) | kg/h |
| `145FT-3241` | Debiet LLS (LLC) | kg/h |
| `145FT-3251` | Debiet afvalgas SCC | Nm³/h |
| `145LT-2342` | Waterniveau ontslakker (radar) | % |
| `145LT-2343` | Waterniveau ontslakker (druk) | % |
| `145M004.1.LD` | Kiln motor 1 koppel | % |
| `145M004.2.LD` | Kiln motor 2 koppel | % |
| `145M005.1.LD` | Ventilator KBU belasting | % |
| `145M007.1.LD` | KCA-ventilator belasting | % |
| `145M008.1.LD` | Afdichtingskoelventilator kiln belasting | % |
| `145M013.1.LD` | SCA-ventilator belasting | % |
| `145M014.1.LD` | FGR-ventilator belasting | % |
| `145M015.1.LD` | Ontslakker belasting | % |
| `145M017.1.LD` | Ventilator SBU belasting | % |
| `145M112.1.LD` | ID-fan (rand) belasting | % |
| `145PT-2117` | Druk bluswater | barg |
| `145PT-2204` | Druk kiln (1/3) | mbarg |
| `145PT-2205` | Druk kiln (2/3) | mbarg |
| `145PT-2206` | Druk kiln (3/3) | mbarg |
| `145PT-2212` | Druk verbrandingslucht kiln | mbarg |
| `145PT-2213` | Druk afdichtingskoellucht | mbarg |
| `145PT-2314` | Druk rookgasrecirculatie (1/3) | mbarg |
| `145PT-2315` | Druk rookgasrecirculatie (2/3) | mbarg |
| `145PT-2316` | Druk rookgasrecirculatie (3/3) | mbarg |
| `145PT-2326` | Druk uitlaat SCC (OTS-tag) | mbarg |
| `145PT-2335` | Druk secundaire lucht | mbarg |
| `145PT-2346` | Druk ontslakkingskamer / uitlaat kiln (1/3) | mbarg |
| `145PT-2347` | Druk ontslakkingskamer / uitlaat kiln (2/3) | mbarg |
| `145PT-2348` | Druk ontslakkingskamer / uitlaat kiln (3/3) | mbarg |
| `145PT-2823` | Druk inlaat ID-fan (rand) | mbarg |
| `145PT-3003` | Druk aardgas KBU (na PCV) | barg |
| `145PT-3005` | Druk lektest KBU (tussen HV-3004/06) | barg |
| `145PT-3007` | Druk aardgas naar KBU (na HV-3006) | barg |
| `145PT-3030` | Druk verbrandingslucht KBU | mbarg |
| `145PT-3103` | Druk aardgas SBU (na PCV) | barg |
| `145PT-3105` | Druk lektest SBU (tussen HV-3104/06) | barg |
| `145PT-3107` | Druk aardgas naar SBU (na HV-3106) | barg |
| `145PT-3130` | Druk verbrandingslucht SBU | mbarg |
| `145PT-3202` | Druk lans LHK | barg |
| `145PT-3203` | Druk verneveling LHK | barg |
| `145PT-3212` | Druk lans LLK | barg |
| `145PT-3213` | Druk verneveling LLK | barg |
| `145PT-3222` | Druk lans LSK | barg |
| `145PT-3232` | Druk lans LHS | barg |
| `145PT-3233` | Druk verneveling LHS | barg |
| `145PT-3242` | Druk lans LLS | barg |
| `145PT-3243` | Druk verneveling LLS | barg |
| `145QI-2001` | Thermische belasting (20-min gemiddelde) | MWth |
| `145QT-2321` | O2 uitlaat SCC (nat) | vol% |
| `145QT-2321CO` | CO uitlaat SCC (instructeur/CEMS-proxy) | ppm |
| `145SI-2217` | Kiln toerental (OTS-tag) | rpm |
| `145ST-2112` | Snelheid voedingsband | % |
| `145TT-2201` | Temperatuur kiln (frontpaneel) (1/3) | °C |
| `145TT-2202` | Temperatuur kiln (frontpaneel) (2/3) | °C |
| `145TT-2203` | Temperatuur kiln (frontpaneel) (3/3) | °C |
| `145TT-2216` | Temperatuur kiln-neus (OTS-tag) | °C |
| `145TT-2301` | Temperatuur uitlaat kiln / inlaat ontslakkingskamer (1/3) | °C |
| `145TT-2302` | Temperatuur uitlaat kiln / inlaat ontslakkingskamer (2/3) | °C |
| `145TT-2303` | Temperatuur uitlaat kiln / inlaat ontslakkingskamer (3/3) | °C |
| `145TT-2305` | Temperatuur ontslakkingskamer (FGR onder) (1/3) | °C |
| `145TT-2306` | Temperatuur ontslakkingskamer (FGR onder) (2/3) | °C |
| `145TT-2307` | Temperatuur ontslakkingskamer (FGR onder) (3/3) | °C |
| `145TT-2309` | Temperatuur inlaat SCC (vóór SNCR) (1/3) | °C |
| `145TT-2310` | Temperatuur inlaat SCC (vóór SNCR) (2/3) | °C |
| `145TT-2311` | Temperatuur inlaat SCC (vóór SNCR) (3/3) | °C |
| `145TT-2322` | Temperatuur uitlaat SCC (SIS) (1/3) | °C |
| `145TT-2323` | Temperatuur uitlaat SCC (SIS) (2/3) | °C |
| `145TT-2324` | Temperatuur uitlaat SCC (SIS) (3/3) | °C |
| `145TT-2338` | Temperatuur rookgasrecirculatie (SIS) (1/3) | °C |
| `145TT-2339` | Temperatuur rookgasrecirculatie (SIS) (2/3) | °C |
| `145TT-2340` | Temperatuur rookgasrecirculatie (SIS) (3/3) | °C |
| `145WT-2111` | Gewicht voedingsband | kg |
| `145ZI-2304` | Stand TV-2304 | % |
| `145ZI-2308` | Stand TV-2308 (FGR onder) | % |
| `145ZI-2312` | Stand TV-2312 (FGR boven) | % |
| `145ZI-3008` | Stand TV-3008 | % |
| `145ZI-3108` | Stand TV-3108 | % |

## DI

| Tag | Omschrijving | Eenheid |
|---|---|---|
| `145AS-2116` | Branddetectie chute |  |
| `145BS-3026.I` | Vlamdetectie piloot KBU |  |
| `145BS-3126.I` | Vlamdetectie piloot SBU |  |
| `145GS-2208` | Scheefloopdetectie 1 kiln |  |
| `145GS-2209` | Scheefloopdetectie 2 kiln |  |
| `145HV-2313.I1` | Bypass secundaire lucht naar onderste bank open |  |
| `145HV-2313.I2` | Bypass secundaire lucht naar onderste bank dicht |  |
| `145HV-2820.I1` | Afsluiter aanzuig FGR open |  |
| `145HV-2820.I2` | Afsluiter aanzuig FGR dicht |  |
| `145HV-3004.I1` | KBU afsluiter 1 open |  |
| `145HV-3004.I2` | KBU afsluiter 1 dicht |  |
| `145HV-3006.I1` | KBU afsluiter 2 open |  |
| `145HV-3006.I2` | KBU afsluiter 2 dicht |  |
| `145HV-3010.I1` | KBU piloot afsluiter 1 open |  |
| `145HV-3010.I2` | KBU piloot afsluiter 1 dicht |  |
| `145HV-3011.I1` | KBU piloot afsluiter 2 open |  |
| `145HV-3011.I2` | KBU piloot afsluiter 2 dicht |  |
| `145HV-3104.I1` | SBU afsluiter 1 open |  |
| `145HV-3104.I2` | SBU afsluiter 1 dicht |  |
| `145HV-3106.I1` | SBU afsluiter 2 open |  |
| `145HV-3106.I2` | SBU afsluiter 2 dicht |  |
| `145HV-3110.I1` | SBU piloot afsluiter 1 open |  |
| `145HV-3110.I2` | SBU piloot afsluiter 1 dicht |  |
| `145HV-3111.I1` | SBU piloot afsluiter 2 open |  |
| `145HV-3111.I2` | SBU piloot afsluiter 2 dicht |  |
| `145HV-3204.I1` | Afsluiter LHK open |  |
| `145HV-3204.I2` | Afsluiter LHK dicht |  |
| `145HV-3214.I1` | Afsluiter LLK open |  |
| `145HV-3214.I2` | Afsluiter LLK dicht |  |
| `145HV-3224.I1` | Afsluiter LSK open |  |
| `145HV-3224.I2` | Afsluiter LSK dicht |  |
| `145HV-3234.I1` | Afsluiter LHS open |  |
| `145HV-3234.I2` | Afsluiter LHS dicht |  |
| `145HV-3244.I1` | Afsluiter LLS open |  |
| `145HV-3244.I2` | Afsluiter LLS dicht |  |
| `145LS-2108` | Niveau LL chute (afval aanwezig) |  |
| `145LS-2109` | Niveau H chute |  |
| `145LS-2110` | Niveau HH chute |  |
| `145LV-2342.I1` | LV-2342 open |  |
| `145LV-2342.I2` | LV-2342 dicht |  |
| `145M001.I1` | Valdeuren open |  |
| `145M001.I2` | Valdeuren dicht |  |
| `145M002.I1` | Pusher teruggetrokken |  |
| `145M002.I2` | Pusher voorbij intermediate |  |
| `145M002.I3` | Pusher uit (ingevoerd) |  |
| `145M003.I1` | Kiln-deur open |  |
| `145M003.I2` | Kiln-deur dicht |  |
| `145M004.1.mI` | Kiln motor 1 gezond |  |
| `145M004.1.sI` | Kiln motor 1 draait |  |
| `145M004.2.mI` | Kiln motor 2 gezond |  |
| `145M004.2.sI` | Kiln motor 2 draait |  |
| `145M005.1.mI` | Ventilator KBU gezond (geen alarm) |  |
| `145M005.1.sI` | Ventilator KBU draait |  |
| `145M007.1.mI` | KCA-ventilator gezond (geen alarm) |  |
| `145M007.1.sI` | KCA-ventilator draait |  |
| `145M008.1.mI` | Afdichtingskoelventilator kiln gezond (geen alarm) |  |
| `145M008.1.sI` | Afdichtingskoelventilator kiln draait |  |
| `145M013.1.mI` | SCA-ventilator gezond (geen alarm) |  |
| `145M013.1.sI` | SCA-ventilator draait |  |
| `145M014.1.mI` | FGR-ventilator gezond (geen alarm) |  |
| `145M014.1.sI` | FGR-ventilator draait |  |
| `145M015.1.sI` | Ontslakker draait |  |
| `145M017.1.mI` | Ventilator SBU gezond (geen alarm) |  |
| `145M017.1.sI` | Ventilator SBU draait |  |
| `145M112.1.mI` | ID-fan (rand) gezond (geen alarm) |  |
| `145M112.1.sI` | ID-fan (rand) draait |  |
| `145P-3205.sI` | Pomp LHK draait |  |
| `145P-3215.sI` | Pomp LLK draait |  |
| `145P-3225.sI` | Pomp LSK draait |  |
| `145P-3235.sI` | Pomp LHS draait |  |
| `145P-3245.sI` | Pomp LLS draait |  |
| `145PS-2107` | Lage druk hydraulische groep |  |
| `145SS-2210` | Rotatiedetectie 1 kiln |  |
| `145SS-2211` | Rotatiedetectie 2 kiln |  |
| `145SS-2344` | Rotatiedetectie ontslakker |  |
| `145XS-2318` | Container vol (vervangen) |  |

## AO

| Tag | Omschrijving | Eenheid |
|---|---|---|
| `145FV-3201.O` | Regelklep LHK | % |
| `145FV-3211.O` | Regelklep LLK | % |
| `145FV-3221.O` | Regelklep LSK | % |
| `145FV-3231.O` | Regelklep LHS | % |
| `145FV-3241.O` | Regelklep LLS | % |
| `145FV-3251.O` | Regelklep afvalgas SCC | % |
| `145M004.RV` | Kiln snelheid (master) | % |
| `145M005.1.RV` | Ventilator KBU snelheid | % |
| `145M007.1.RV` | KCA-ventilator snelheid | % |
| `145M008.1.RV` | Afdichtingskoelventilator kiln snelheid | % |
| `145M013.1.RV` | SCA-ventilator snelheid | % |
| `145M014.1.RV` | FGR-ventilator snelheid | % |
| `145M017.1.RV` | Ventilator SBU snelheid | % |
| `145M112.1.RV` | ID-fan (rand) snelheid | % |
| `145SIC-2350` | Ontslakker snelheid | % |
| `145TV-2304.O` | KCA-regelklep | % |
| `145TV-2308.O` | FGR-demper onderste bank | % |
| `145TV-2312.O` | FGR-demper bovenste bank | % |
| `145TV-3008.O` | KBU regelklep aardgas | % |
| `145TV-3108.O` | SBU regelklep aardgas | % |
| `REJECTFLOW.SP` | Setpoint afvaldebiet klant | kg/h |

## DO

| Tag | Omschrijving | Eenheid |
|---|---|---|
| `145BS-3026.O` | KBU ontsteking piloot |  |
| `145BS-3126.O` | SBU ontsteking piloot |  |
| `145HV-2313.O` | Bypass secundaire lucht naar onderste bank |  |
| `145HV-2820.O` | Afsluiter aanzuig FGR |  |
| `145HV-3004.O` | KBU afsluiter 1 |  |
| `145HV-3006.O` | KBU afsluiter 2 |  |
| `145HV-3010.O` | KBU piloot afsluiter 1 |  |
| `145HV-3011.O` | KBU piloot afsluiter 2 |  |
| `145HV-3104.O` | SBU afsluiter 1 |  |
| `145HV-3106.O` | SBU afsluiter 2 |  |
| `145HV-3110.O` | SBU piloot afsluiter 1 |  |
| `145HV-3111.O` | SBU piloot afsluiter 2 |  |
| `145HV-3204.O` | Afsluiter LHK |  |
| `145HV-3206.O` | Vernevelingslucht LHK |  |
| `145HV-3214.O` | Afsluiter LLK |  |
| `145HV-3216.O` | Vernevelingslucht LLK |  |
| `145HV-3224.O` | Afsluiter LSK |  |
| `145HV-3234.O` | Afsluiter LHS |  |
| `145HV-3236.O` | Vernevelingslucht LHS |  |
| `145HV-3244.O` | Afsluiter LLS |  |
| `145HV-3246.O` | Vernevelingslucht LLS |  |
| `145HV-3254.O` | Afsluiter afvalgas SCC |  |
| `145HV2115.O` | Bluswaterklep chute |  |
| `145LV-2342.O` | Suppletie water ontslakker |  |
| `145M001.CLOSE` | Valdeuren sluiten |  |
| `145M001.OPEN` | Valdeuren openen |  |
| `145M002.IN` | Pusher in |  |
| `145M002.OUT` | Pusher uit |  |
| `145M003.CLOSE` | Kiln-deur sluiten |  |
| `145M003.OPEN` | Kiln-deur openen |  |
| `145M004.1.O` | Kiln motor 1 start |  |
| `145M004.2.O` | Kiln motor 2 start |  |
| `145M005.1.O` | Ventilator KBU start |  |
| `145M007.1.O` | KCA-ventilator start |  |
| `145M008.1.O` | Afdichtingskoelventilator kiln start |  |
| `145M013.1.O` | SCA-ventilator start |  |
| `145M014.1.O` | FGR-ventilator start |  |
| `145M015.1.O` | Ontslakker start |  |
| `145M017.1.O` | Ventilator SBU start |  |
| `145M112.1.O` | ID-fan (rand) start |  |
| `145P-2121.O` | Hydraulische pomp 1 |  |
| `145P-2122.O` | Hydraulische pomp 2 |  |
| `145P-3205.O` | Pomp LHK |  |
| `145P-3215.O` | Pomp LLK |  |
| `145P-3225.O` | Pomp LSK |  |
| `145P-3235.O` | Pomp LHS |  |
| `145P-3245.O` | Pomp LLS |  |
| `BELT.OK` | Eindband vrijgegeven (naar klant) |  |
| `REDDLER.OK` | Kettingtransporteurs vrijgegeven (naar klant) |  |

## Malfuncties (instructeur)

| Object | Malfunctie | Bereik |
|---|---|---|
| `145TT-2201` | bias: Bias | -800 … 800 °C |
| `145TT-2201` | drift: Drift | -80 … 80 °C/min |
| `145TT-2201` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2201` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2201` | span: Spanfout | -20 … 20 % |
| `145TT-2201` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2201` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2202` | bias: Bias | -800 … 800 °C |
| `145TT-2202` | drift: Drift | -80 … 80 °C/min |
| `145TT-2202` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2202` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2202` | span: Spanfout | -20 … 20 % |
| `145TT-2202` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2202` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2203` | bias: Bias | -800 … 800 °C |
| `145TT-2203` | drift: Drift | -80 … 80 °C/min |
| `145TT-2203` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2203` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2203` | span: Spanfout | -20 … 20 % |
| `145TT-2203` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2203` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2204` | bias: Bias | -10 … 10 mbarg |
| `145PT-2204` | drift: Drift | -1 … 1 mbarg/min |
| `145PT-2204` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2204` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2204` | span: Spanfout | -20 … 20 % |
| `145PT-2204` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2204` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2205` | bias: Bias | -10 … 10 mbarg |
| `145PT-2205` | drift: Drift | -1 … 1 mbarg/min |
| `145PT-2205` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2205` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2205` | span: Spanfout | -20 … 20 % |
| `145PT-2205` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2205` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2206` | bias: Bias | -10 … 10 mbarg |
| `145PT-2206` | drift: Drift | -1 … 1 mbarg/min |
| `145PT-2206` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2206` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2206` | span: Spanfout | -20 … 20 % |
| `145PT-2206` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2206` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2301` | bias: Bias | -800 … 800 °C |
| `145TT-2301` | drift: Drift | -80 … 80 °C/min |
| `145TT-2301` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2301` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2301` | span: Spanfout | -20 … 20 % |
| `145TT-2301` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2301` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2302` | bias: Bias | -800 … 800 °C |
| `145TT-2302` | drift: Drift | -80 … 80 °C/min |
| `145TT-2302` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2302` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2302` | span: Spanfout | -20 … 20 % |
| `145TT-2302` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2302` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2303` | bias: Bias | -800 … 800 °C |
| `145TT-2303` | drift: Drift | -80 … 80 °C/min |
| `145TT-2303` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2303` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2303` | span: Spanfout | -20 … 20 % |
| `145TT-2303` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2303` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2305` | bias: Bias | -800 … 800 °C |
| `145TT-2305` | drift: Drift | -80 … 80 °C/min |
| `145TT-2305` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2305` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2305` | span: Spanfout | -20 … 20 % |
| `145TT-2305` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2305` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2306` | bias: Bias | -800 … 800 °C |
| `145TT-2306` | drift: Drift | -80 … 80 °C/min |
| `145TT-2306` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2306` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2306` | span: Spanfout | -20 … 20 % |
| `145TT-2306` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2306` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2307` | bias: Bias | -800 … 800 °C |
| `145TT-2307` | drift: Drift | -80 … 80 °C/min |
| `145TT-2307` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2307` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2307` | span: Spanfout | -20 … 20 % |
| `145TT-2307` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2307` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2309` | bias: Bias | -800 … 800 °C |
| `145TT-2309` | drift: Drift | -80 … 80 °C/min |
| `145TT-2309` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2309` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2309` | span: Spanfout | -20 … 20 % |
| `145TT-2309` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2309` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2310` | bias: Bias | -800 … 800 °C |
| `145TT-2310` | drift: Drift | -80 … 80 °C/min |
| `145TT-2310` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2310` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2310` | span: Spanfout | -20 … 20 % |
| `145TT-2310` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2310` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2311` | bias: Bias | -800 … 800 °C |
| `145TT-2311` | drift: Drift | -80 … 80 °C/min |
| `145TT-2311` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2311` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2311` | span: Spanfout | -20 … 20 % |
| `145TT-2311` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2311` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2322` | bias: Bias | -800 … 800 °C |
| `145TT-2322` | drift: Drift | -80 … 80 °C/min |
| `145TT-2322` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2322` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2322` | span: Spanfout | -20 … 20 % |
| `145TT-2322` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2322` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2323` | bias: Bias | -800 … 800 °C |
| `145TT-2323` | drift: Drift | -80 … 80 °C/min |
| `145TT-2323` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2323` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2323` | span: Spanfout | -20 … 20 % |
| `145TT-2323` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2323` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2324` | bias: Bias | -800 … 800 °C |
| `145TT-2324` | drift: Drift | -80 … 80 °C/min |
| `145TT-2324` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2324` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2324` | span: Spanfout | -20 … 20 % |
| `145TT-2324` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2324` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2346` | bias: Bias | -10 … 10 mbarg |
| `145PT-2346` | drift: Drift | -1 … 1 mbarg/min |
| `145PT-2346` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2346` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2346` | span: Spanfout | -20 … 20 % |
| `145PT-2346` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2346` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2347` | bias: Bias | -10 … 10 mbarg |
| `145PT-2347` | drift: Drift | -1 … 1 mbarg/min |
| `145PT-2347` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2347` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2347` | span: Spanfout | -20 … 20 % |
| `145PT-2347` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2347` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2348` | bias: Bias | -10 … 10 mbarg |
| `145PT-2348` | drift: Drift | -1 … 1 mbarg/min |
| `145PT-2348` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2348` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2348` | span: Spanfout | -20 … 20 % |
| `145PT-2348` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2348` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2326` | bias: Bias | -15 … 15 mbarg |
| `145PT-2326` | drift: Drift | -1.5 … 1.5 mbarg/min |
| `145PT-2326` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2326` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2326` | span: Spanfout | -20 … 20 % |
| `145PT-2326` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2326` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2823` | bias: Bias | -55 … 55 mbarg |
| `145PT-2823` | drift: Drift | -5.5 … 5.5 mbarg/min |
| `145PT-2823` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2823` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2823` | span: Spanfout | -20 … 20 % |
| `145PT-2823` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2823` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145QT-2321` | bias: Bias | -10.5 … 10.5 vol% |
| `145QT-2321` | drift: Drift | -1.05 … 1.05 vol%/min |
| `145QT-2321` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145QT-2321` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145QT-2321` | span: Spanfout | -20 … 20 % |
| `145QT-2321` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145QT-2321` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145QT-2321CO` | bias: Bias | -2500 … 2500 ppm |
| `145QT-2321CO` | drift: Drift | -250 … 250 ppm/min |
| `145QT-2321CO` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145QT-2321CO` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145QT-2321CO` | span: Spanfout | -20 … 20 % |
| `145QT-2321CO` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145QT-2321CO` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-2214` | bias: Bias | -12500 … 12500 Nm³/h |
| `145FT-2214` | drift: Drift | -1250 … 1250 Nm³/h/min |
| `145FT-2214` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-2214` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-2214` | span: Spanfout | -20 … 20 % |
| `145FT-2214` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-2214` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2212` | bias: Bias | -30 … 30 mbarg |
| `145PT-2212` | drift: Drift | -3 … 3 mbarg/min |
| `145PT-2212` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2212` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2212` | span: Spanfout | -20 … 20 % |
| `145PT-2212` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2212` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145ZI-2304` | bias: Bias | -50 … 50 % |
| `145ZI-2304` | drift: Drift | -5 … 5 %/min |
| `145ZI-2304` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145ZI-2304` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145ZI-2304` | span: Spanfout | -20 … 20 % |
| `145ZI-2304` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145ZI-2304` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2213` | bias: Bias | -30 … 30 mbarg |
| `145PT-2213` | drift: Drift | -3 … 3 mbarg/min |
| `145PT-2213` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2213` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2213` | span: Spanfout | -20 … 20 % |
| `145PT-2213` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2213` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2216` | bias: Bias | -500 … 500 °C |
| `145TT-2216` | drift: Drift | -50 … 50 °C/min |
| `145TT-2216` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2216` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2216` | span: Spanfout | -20 … 20 % |
| `145TT-2216` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2216` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-2334` | bias: Bias | -10000 … 10000 Nm³/h |
| `145FT-2334` | drift: Drift | -1000 … 1000 Nm³/h/min |
| `145FT-2334` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-2334` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-2334` | span: Spanfout | -20 … 20 % |
| `145FT-2334` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-2334` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2335` | bias: Bias | -50 … 50 mbarg |
| `145PT-2335` | drift: Drift | -5 … 5 mbarg/min |
| `145PT-2335` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2335` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2335` | span: Spanfout | -20 … 20 % |
| `145PT-2335` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2335` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-2336` | bias: Bias | -15000 … 15000 Nm³/h |
| `145FT-2336` | drift: Drift | -1500 … 1500 Nm³/h/min |
| `145FT-2336` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-2336` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-2336` | span: Spanfout | -20 … 20 % |
| `145FT-2336` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-2336` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2314` | bias: Bias | -30 … 30 mbarg |
| `145PT-2314` | drift: Drift | -3 … 3 mbarg/min |
| `145PT-2314` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2314` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2314` | span: Spanfout | -20 … 20 % |
| `145PT-2314` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2314` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2315` | bias: Bias | -30 … 30 mbarg |
| `145PT-2315` | drift: Drift | -3 … 3 mbarg/min |
| `145PT-2315` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2315` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2315` | span: Spanfout | -20 … 20 % |
| `145PT-2315` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2315` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2316` | bias: Bias | -30 … 30 mbarg |
| `145PT-2316` | drift: Drift | -3 … 3 mbarg/min |
| `145PT-2316` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2316` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2316` | span: Spanfout | -20 … 20 % |
| `145PT-2316` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2316` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2338` | bias: Bias | -250 … 250 °C |
| `145TT-2338` | drift: Drift | -25 … 25 °C/min |
| `145TT-2338` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2338` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2338` | span: Spanfout | -20 … 20 % |
| `145TT-2338` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2338` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2339` | bias: Bias | -250 … 250 °C |
| `145TT-2339` | drift: Drift | -25 … 25 °C/min |
| `145TT-2339` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2339` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2339` | span: Spanfout | -20 … 20 % |
| `145TT-2339` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2339` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145TT-2340` | bias: Bias | -250 … 250 °C |
| `145TT-2340` | drift: Drift | -25 … 25 °C/min |
| `145TT-2340` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145TT-2340` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145TT-2340` | span: Spanfout | -20 … 20 % |
| `145TT-2340` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145TT-2340` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145ZI-2308` | bias: Bias | -50 … 50 % |
| `145ZI-2308` | drift: Drift | -5 … 5 %/min |
| `145ZI-2308` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145ZI-2308` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145ZI-2308` | span: Spanfout | -20 … 20 % |
| `145ZI-2308` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145ZI-2308` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145ZI-2312` | bias: Bias | -50 … 50 % |
| `145ZI-2312` | drift: Drift | -5 … 5 %/min |
| `145ZI-2312` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145ZI-2312` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145ZI-2312` | span: Spanfout | -20 … 20 % |
| `145ZI-2312` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145ZI-2312` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-3002` | bias: Bias | -250 … 250 Nm³/h |
| `145FT-3002` | drift: Drift | -25 … 25 Nm³/h/min |
| `145FT-3002` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-3002` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-3002` | span: Spanfout | -20 … 20 % |
| `145FT-3002` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-3002` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3003` | bias: Bias | -3 … 3 barg |
| `145PT-3003` | drift: Drift | -0.3 … 0.3 barg/min |
| `145PT-3003` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3003` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3003` | span: Spanfout | -20 … 20 % |
| `145PT-3003` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3003` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3005` | bias: Bias | -3 … 3 barg |
| `145PT-3005` | drift: Drift | -0.3 … 0.3 barg/min |
| `145PT-3005` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3005` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3005` | span: Spanfout | -20 … 20 % |
| `145PT-3005` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3005` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3007` | bias: Bias | -3 … 3 barg |
| `145PT-3007` | drift: Drift | -0.3 … 0.3 barg/min |
| `145PT-3007` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3007` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3007` | span: Spanfout | -20 … 20 % |
| `145PT-3007` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3007` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145BT-3025` | bias: Bias | -50 … 50 % |
| `145BT-3025` | drift: Drift | -5 … 5 %/min |
| `145BT-3025` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145BT-3025` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145BT-3025` | span: Spanfout | -20 … 20 % |
| `145BT-3025` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145BT-3025` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3030` | bias: Bias | -50 … 50 mbarg |
| `145PT-3030` | drift: Drift | -5 … 5 mbarg/min |
| `145PT-3030` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3030` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3030` | span: Spanfout | -20 … 20 % |
| `145PT-3030` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3030` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145ZI-3008` | bias: Bias | -50 … 50 % |
| `145ZI-3008` | drift: Drift | -5 … 5 %/min |
| `145ZI-3008` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145ZI-3008` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145ZI-3008` | span: Spanfout | -20 … 20 % |
| `145ZI-3008` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145ZI-3008` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-3102` | bias: Bias | -250 … 250 Nm³/h |
| `145FT-3102` | drift: Drift | -25 … 25 Nm³/h/min |
| `145FT-3102` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-3102` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-3102` | span: Spanfout | -20 … 20 % |
| `145FT-3102` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-3102` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3103` | bias: Bias | -3 … 3 barg |
| `145PT-3103` | drift: Drift | -0.3 … 0.3 barg/min |
| `145PT-3103` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3103` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3103` | span: Spanfout | -20 … 20 % |
| `145PT-3103` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3103` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3105` | bias: Bias | -3 … 3 barg |
| `145PT-3105` | drift: Drift | -0.3 … 0.3 barg/min |
| `145PT-3105` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3105` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3105` | span: Spanfout | -20 … 20 % |
| `145PT-3105` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3105` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3107` | bias: Bias | -3 … 3 barg |
| `145PT-3107` | drift: Drift | -0.3 … 0.3 barg/min |
| `145PT-3107` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3107` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3107` | span: Spanfout | -20 … 20 % |
| `145PT-3107` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3107` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145BT-3125` | bias: Bias | -50 … 50 % |
| `145BT-3125` | drift: Drift | -5 … 5 %/min |
| `145BT-3125` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145BT-3125` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145BT-3125` | span: Spanfout | -20 … 20 % |
| `145BT-3125` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145BT-3125` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3130` | bias: Bias | -50 … 50 mbarg |
| `145PT-3130` | drift: Drift | -5 … 5 mbarg/min |
| `145PT-3130` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3130` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3130` | span: Spanfout | -20 … 20 % |
| `145PT-3130` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3130` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145ZI-3108` | bias: Bias | -50 … 50 % |
| `145ZI-3108` | drift: Drift | -5 … 5 %/min |
| `145ZI-3108` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145ZI-3108` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145ZI-3108` | span: Spanfout | -20 … 20 % |
| `145ZI-3108` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145ZI-3108` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145LT-2342` | bias: Bias | -50 … 50 % |
| `145LT-2342` | drift: Drift | -5 … 5 %/min |
| `145LT-2342` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145LT-2342` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145LT-2342` | span: Spanfout | -20 … 20 % |
| `145LT-2342` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145LT-2342` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145LT-2343` | bias: Bias | -50 … 50 % |
| `145LT-2343` | drift: Drift | -5 … 5 %/min |
| `145LT-2343` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145LT-2343` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145LT-2343` | span: Spanfout | -20 … 20 % |
| `145LT-2343` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145LT-2343` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-2117` | bias: Bias | -3 … 3 barg |
| `145PT-2117` | drift: Drift | -0.3 … 0.3 barg/min |
| `145PT-2117` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-2117` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-2117` | span: Spanfout | -20 … 20 % |
| `145PT-2117` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-2117` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145WT-2111` | bias: Bias | -1000 … 1000 kg |
| `145WT-2111` | drift: Drift | -100 … 100 kg/min |
| `145WT-2111` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145WT-2111` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145WT-2111` | span: Spanfout | -20 … 20 % |
| `145WT-2111` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145WT-2111` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145ST-2112` | bias: Bias | -50 … 50 % |
| `145ST-2112` | drift: Drift | -5 … 5 %/min |
| `145ST-2112` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145ST-2112` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145ST-2112` | span: Spanfout | -20 … 20 % |
| `145ST-2112` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145ST-2112` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-3201` | bias: Bias | -480 … 480 kg/h |
| `145FT-3201` | drift: Drift | -48 … 48 kg/h/min |
| `145FT-3201` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-3201` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-3201` | span: Spanfout | -20 … 20 % |
| `145FT-3201` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-3201` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3202` | bias: Bias | -15 … 15 barg |
| `145PT-3202` | drift: Drift | -1.5 … 1.5 barg/min |
| `145PT-3202` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3202` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3202` | span: Spanfout | -20 … 20 % |
| `145PT-3202` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3202` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3203` | bias: Bias | -5 … 5 barg |
| `145PT-3203` | drift: Drift | -0.5 … 0.5 barg/min |
| `145PT-3203` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3203` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3203` | span: Spanfout | -20 … 20 % |
| `145PT-3203` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3203` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-3211` | bias: Bias | -480 … 480 kg/h |
| `145FT-3211` | drift: Drift | -48 … 48 kg/h/min |
| `145FT-3211` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-3211` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-3211` | span: Spanfout | -20 … 20 % |
| `145FT-3211` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-3211` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3212` | bias: Bias | -15 … 15 barg |
| `145PT-3212` | drift: Drift | -1.5 … 1.5 barg/min |
| `145PT-3212` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3212` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3212` | span: Spanfout | -20 … 20 % |
| `145PT-3212` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3212` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3213` | bias: Bias | -5 … 5 barg |
| `145PT-3213` | drift: Drift | -0.5 … 0.5 barg/min |
| `145PT-3213` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3213` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3213` | span: Spanfout | -20 … 20 % |
| `145PT-3213` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3213` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-3221` | bias: Bias | -360 … 360 kg/h |
| `145FT-3221` | drift: Drift | -36 … 36 kg/h/min |
| `145FT-3221` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-3221` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-3221` | span: Spanfout | -20 … 20 % |
| `145FT-3221` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-3221` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3222` | bias: Bias | -15 … 15 barg |
| `145PT-3222` | drift: Drift | -1.5 … 1.5 barg/min |
| `145PT-3222` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3222` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3222` | span: Spanfout | -20 … 20 % |
| `145PT-3222` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3222` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-3231` | bias: Bias | -360 … 360 kg/h |
| `145FT-3231` | drift: Drift | -36 … 36 kg/h/min |
| `145FT-3231` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-3231` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-3231` | span: Spanfout | -20 … 20 % |
| `145FT-3231` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-3231` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3232` | bias: Bias | -15 … 15 barg |
| `145PT-3232` | drift: Drift | -1.5 … 1.5 barg/min |
| `145PT-3232` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3232` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3232` | span: Spanfout | -20 … 20 % |
| `145PT-3232` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3232` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3233` | bias: Bias | -5 … 5 barg |
| `145PT-3233` | drift: Drift | -0.5 … 0.5 barg/min |
| `145PT-3233` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3233` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3233` | span: Spanfout | -20 … 20 % |
| `145PT-3233` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3233` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145FT-3241` | bias: Bias | -600 … 600 kg/h |
| `145FT-3241` | drift: Drift | -60 … 60 kg/h/min |
| `145FT-3241` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145FT-3241` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145FT-3241` | span: Spanfout | -20 … 20 % |
| `145FT-3241` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145FT-3241` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3242` | bias: Bias | -15 … 15 barg |
| `145PT-3242` | drift: Drift | -1.5 … 1.5 barg/min |
| `145PT-3242` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3242` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3242` | span: Spanfout | -20 … 20 % |
| `145PT-3242` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3242` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145PT-3243` | bias: Bias | -5 … 5 barg |
| `145PT-3243` | drift: Drift | -0.5 … 0.5 barg/min |
| `145PT-3243` | fail: Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog) | 0 … 3  |
| `145PT-3243` | noise: Ruisvermenigvuldiger | 0 … 20  |
| `145PT-3243` | span: Spanfout | -20 … 20 % |
| `145PT-3243` | deadband: Dode band (vastzittend membraan) | 0 … 10 % |
| `145PT-3243` | delay: Vertraging (verstopte impulsleiding / monsterleiding) | 0 … 300 s |
| `145BS-3026.I` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145BS-3126.I` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145SS-2344` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145XS-2318` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145SS-2210` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145SS-2211` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145GS-2208` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145GS-2209` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145LS-2108` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145LS-2109` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145LS-2110` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145AS-2116` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145PS-2107` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145M001.I1` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145M001.I2` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145M002.I1` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145M002.I2` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145M002.I3` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145M003.I1` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145M003.I2` | stuck: Vast (0 normaal, 1 uit, 2 aan) | 0 … 2  |
| `145M007.1` | trip: Motor/VSD-trip | 0 … 1  |
| `145M007.1` | degrade: Curve-degradatie (vervuiling) | 0.3 … 1  |
| `145M013.1` | trip: Motor/VSD-trip | 0 … 1  |
| `145M013.1` | degrade: Curve-degradatie (vervuiling) | 0.3 … 1  |
| `145M014.1` | trip: Motor/VSD-trip | 0 … 1  |
| `145M014.1` | degrade: Curve-degradatie (vervuiling) | 0.3 … 1  |
| `145M112.1` | trip: Motor/VSD-trip | 0 … 1  |
| `145M112.1` | degrade: Curve-degradatie (vervuiling) | 0.3 … 1  |
| `145M005.1` | trip: Motor/VSD-trip | 0 … 1  |
| `145M005.1` | degrade: Curve-degradatie (vervuiling) | 0.3 … 1  |
| `145M017.1` | trip: Motor/VSD-trip | 0 … 1  |
| `145M017.1` | degrade: Curve-degradatie (vervuiling) | 0.3 … 1  |
| `145M008.1` | trip: Motor/VSD-trip | 0 … 1  |
| `145M008.1` | degrade: Curve-degradatie (vervuiling) | 0.3 … 1  |
| `145TV-2304` | airFail: Instrumentenlucht weg (naar fail-positie) | 0 … 1  |
| `145TV-2304` | stuck: Klep vast | 0 … 1  |
| `145TV-2304` | leak: Inwendig lek (doorlaat dicht) | 0 … 0.015 m² |
| `145TV-2304` | forcedPos: Vast op stand (−1 = uit) | -1 … 100 % |
| `145TV-2304` | slow: Trage aandrijving (slagtijd ×) | 1 … 10  |
| `145TV-2304` | deadband: Stiction / dode band | 0 … 10 % |
| `145TV-2304` | bias: Positionerafwijking | -20 … 20 % |
| `145TV-2308` | airFail: Instrumentenlucht weg (naar fail-positie) | 0 … 1  |
| `145TV-2308` | stuck: Klep vast | 0 … 1  |
| `145TV-2308` | leak: Inwendig lek (doorlaat dicht) | 0 … 0.004 m² |
| `145TV-2308` | forcedPos: Vast op stand (−1 = uit) | -1 … 100 % |
| `145TV-2308` | slow: Trage aandrijving (slagtijd ×) | 1 … 10  |
| `145TV-2308` | deadband: Stiction / dode band | 0 … 10 % |
| `145TV-2308` | bias: Positionerafwijking | -20 … 20 % |
| `145TV-2312` | airFail: Instrumentenlucht weg (naar fail-positie) | 0 … 1  |
| `145TV-2312` | stuck: Klep vast | 0 … 1  |
| `145TV-2312` | leak: Inwendig lek (doorlaat dicht) | 0 … 0.004 m² |
| `145TV-2312` | forcedPos: Vast op stand (−1 = uit) | -1 … 100 % |
| `145TV-2312` | slow: Trage aandrijving (slagtijd ×) | 1 … 10  |
| `145TV-2312` | deadband: Stiction / dode band | 0 … 10 % |
| `145TV-2312` | bias: Positionerafwijking | -20 … 20 % |
| `145HV-2313` | airFail: Instrumentenlucht weg (naar fail-positie) | 0 … 1  |
| `145HV-2313` | stuck: Klep vast | 0 … 1  |
| `145HV-2313` | leak: Inwendig lek (doorlaat dicht) | 0 … 0.0025000000000000005 m² |
| `145HV-2313` | forcedPos: Vast op stand (−1 = uit) | -1 … 100 % |
| `145HV-2313` | slow: Trage aandrijving (slagtijd ×) | 1 … 10  |
| `145HV-2313` | deadband: Stiction / dode band | 0 … 10 % |
| `145HV-2313` | bias: Positionerafwijking | -20 … 20 % |
| `145HV-2820` | airFail: Instrumentenlucht weg (naar fail-positie) | 0 … 1  |
| `145HV-2820` | stuck: Klep vast | 0 … 1  |
| `145HV-2820` | leak: Inwendig lek (doorlaat dicht) | 0 … 0.05 m² |
| `145HV-2820` | forcedPos: Vast op stand (−1 = uit) | -1 … 100 % |
| `145HV-2820` | slow: Trage aandrijving (slagtijd ×) | 1 … 10  |
| `145HV-2820` | deadband: Stiction / dode band | 0 … 10 % |
| `145HV-2820` | bias: Positionerafwijking | -20 … 20 % |
| `SEAL.IN` | factor: Openingsfactor (lek ×) | 0 … 10  |
| `SEAL.OUT` | factor: Openingsfactor (lek ×) | 0 … 10  |
| `KBU` | pilotFail: Piloot ontsteekt niet | 0 … 1  |
| `KBU` | flameFail: Hoofdvlam instabiel / dooft | 0 … 1  |
| `KBU` | scanner: Vlamscanner (0 ok, 1 ziet niets, 2 ziet altijd vlam) | 0 … 2  |
| `KBU` | pcv: Drukregelaar (× setpoint) | 0 … 3  |
| `KBU` | supply: Gastoevoer weg | 0 … 1  |
| `KBU` | leakHV1: Lek eerste afsluiter (HV-x004) | 0 … 0.00002 m² |
| `KBU` | leakHV2: Lek tweede afsluiter (HV-x006) | 0 … 0.00002 m² |
| `KBU` | leakTV: Lek regelklep (TV-x008) | 0 … 0.00002 m² |
| `SBU` | pilotFail: Piloot ontsteekt niet | 0 … 1  |
| `SBU` | flameFail: Hoofdvlam instabiel / dooft | 0 … 1  |
| `SBU` | scanner: Vlamscanner (0 ok, 1 ziet niets, 2 ziet altijd vlam) | 0 … 2  |
| `SBU` | pcv: Drukregelaar (× setpoint) | 0 … 3  |
| `SBU` | supply: Gastoevoer weg | 0 … 1  |
| `SBU` | leakHV1: Lek eerste afsluiter (HV-x004) | 0 … 0.00002 m² |
| `SBU` | leakHV2: Lek tweede afsluiter (HV-x006) | 0 … 0.00002 m² |
| `SBU` | leakTV: Lek regelklep (TV-x008) | 0 … 0.00002 m² |
| `LHK` | plug: Verstopping nozzle | 0 … 1  |
| `LHK` | pumpTrip: Pomp trip | 0 … 1  |
| `LHK` | atomLoss: Verlies vernevelingsdruk | 0 … 1  |
| `LHK` | tankEmpty: Voedingstank leeg | 0 … 1  |
| `LLK` | plug: Verstopping nozzle | 0 … 1  |
| `LLK` | pumpTrip: Pomp trip | 0 … 1  |
| `LLK` | atomLoss: Verlies vernevelingsdruk | 0 … 1  |
| `LLK` | tankEmpty: Voedingstank leeg | 0 … 1  |
| `LSK` | plug: Verstopping nozzle | 0 … 1  |
| `LSK` | pumpTrip: Pomp trip | 0 … 1  |
| `LSK` | atomLoss: Verlies vernevelingsdruk | 0 … 1  |
| `LSK` | tankEmpty: Voedingstank leeg | 0 … 1  |
| `LHS` | plug: Verstopping nozzle | 0 … 1  |
| `LHS` | pumpTrip: Pomp trip | 0 … 1  |
| `LHS` | atomLoss: Verlies vernevelingsdruk | 0 … 1  |
| `LHS` | tankEmpty: Voedingstank leeg | 0 … 1  |
| `LLS` | plug: Verstopping nozzle | 0 … 1  |
| `LLS` | pumpTrip: Pomp trip | 0 … 1  |
| `LLS` | atomLoss: Verlies vernevelingsdruk | 0 … 1  |
| `LLS` | tankEmpty: Voedingstank leeg | 0 … 1  |
| `RAM` | bridging: Prop/brug in de chute | 0 … 1  |
| `RAM` | lowOil: Laag olieniveau hydraulische groep | 0 … 1  |
| `RAM` | pump1Fail: Hydraulische pomp 1 defect | 0 … 1  |
| `RAM` | pump2Fail: Hydraulische pomp 2 defect | 0 … 1  |
| `RAM` | plantWaterLow: Lage bluswaterdruk | 0 … 1  |
| `RAM` | chuteFire: Brand in de chute | 0 … 1  |
| `RAM` | doorJam: Valdeuren geblokkeerd | 0 … 1  |
| `WAC` | drainLeak: Lek / aftap open | 0 … 20 m³/h |
| `WAC` | motorTrip: Kettingmotor trip | 0 … 1  |
| `WAC` | lvStuck: LV-2342 vast (0 normaal, 1 dicht, 2 open) | 0 … 2  |
| `WAC` | jam: Blokkering ketting | 0 … 1  |
| `KILN.DRIVE` | trip1: Motor 1 trip | 0 … 1  |
| `KILN.DRIVE` | trip2: Motor 2 trip | 0 … 1  |
| `KILN.DRIVE` | misalign: Scheefloop (axiale drift) | -1 … 1  |
| `KILN.DRIVE` | det1: Rotatiedetectie 1 defect | 0 … 1  |
| `KILN.DRIVE` | det2: Rotatiedetectie 2 defect | 0 … 1  |
| `KILN` | ring: Ringvorming / aankoeking (verblijftijd ×) | 0 … 2  |
| `KILN` | refr1: Bekleding beschadigd zone 1 (hete plek op de mantel) | 0 … 1  |
| `KILN` | refr2: Bekleding beschadigd zone 2 (hete plek op de mantel) | 0 … 1  |
| `KILN` | refr3: Bekleding beschadigd zone 3 (hete plek op de mantel) | 0 … 1  |
| `KILN` | refr4: Bekleding beschadigd zone 4 (hete plek op de mantel) | 0 … 1  |
| `KILN` | refr5: Bekleding beschadigd zone 5 (hete plek op de mantel) | 0 … 1  |
