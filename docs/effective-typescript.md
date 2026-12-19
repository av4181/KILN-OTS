# Code-review volgens *Effective TypeScript* (Vanderkam)

Stand van de code: december 2026 (review vóór de opruimronde; zie onderaan wat is uitgevoerd), 123 bronbestanden in `src/` (~27 900 regels), TypeScript 7.0, `strict: true`.

Legende voor de kolom **Aanpassen?**: ✅ = al goed toegepast · 🔧 = aanpassen is nuttig · ➖ = niet van toepassing of niet de moeite.

## Samenvatting

De code volgt het boek al grotendeels:

- `strict` staat aan.
- Er staat geen enkele `any` en geen `@ts-ignore` in de code.
- Er zijn geen `enum`s of `namespace`s.
- Er staan 345 keer `readonly` en 39 keer `as const`.
- Unions van stringliterals worden gebruikt (`Mode`, `Priority`, `Species`).
- `satisfies` wordt gebruikt voor de ontwerpdata.

De zwakke plekken zitten in **type-assertions**:

- 12 keer `as unknown as`, waarvan een paar echte codegeuren zijn;
- ~70 keer `as X`;
- 34 keer een non-null `!`.

Daarnaast zijn een paar types te ruim:

- tags en blend-sleutels zijn gewone `string`s;
- `FuelSpec` is een "interface van unions".

**Aanbevolen aanpassingen, in volgorde van nut:**

1. Verwijder de vier `as unknown as`-hacks die een fout in een type verbergen: `limeUnit` FIC-16021 `ff`, `kilnWorld` PIA-02002, `lanceSequence.c` en de overbodige `Gem`-casts in drie displaybestanden. Laat ook `vite.config.ts` niet langer `as never` doen.
2. Maak van `FuelSpec` een discriminated union op `basis`. Dan verdwijnen de `if (!u) throw` en de casts in `fuel.ts`.
3. Gebruik `Record<FuelId, number>` in plaats van `Record<string, number>` voor `blend` en `lanceSp`.
4. Zet de compiler-optie `noImplicitOverride` aan. Dat geeft vandaag 0 fouten en beschermt de klassenhiërarchie (Sequence → BurnerSequence/LanceSequence).
5. Optioneel, met meer werk: `noUncheckedIndexedAccess` (geeft nu 1277 fouten) en eenheid-"brands" voor °C/K en barg/bara.

---

## 1. TypeScript leren kennen

| Tip | Stand in onze code | Aanpassen? |
|---|---|---|
| Verhouding TypeScript ↔ JavaScript | Er is geen `.js` in `src/`. Vite/esbuild strippen de types; de testen draaien op dezelfde TS-bron via vitest. | ✅ |
| Welke compiler-opties je gebruikt | `strict`, `isolatedModules`, `noEmit`, `target ES2022`. Gemeten met extra opties: `noImplicitOverride` en `noImplicitReturns` geven 0 fouten, `exactOptionalPropertyTypes` 21, `noUnusedLocals/Parameters` 24, `noUncheckedIndexedAccess` 1277. | 🔧 `noImplicitOverride` en `noImplicitReturns` gratis aanzetten. `noUnusedLocals` na een opruimronde. |
| Codegeneratie staat los van types | Geen enkele runtime-logica hangt aan types. Typecontroles gebeuren via `instanceof` (DOM, `Error`) of via een discriminator (`kind: 'pass' \| 'bank'`). | ✅ |
| Structurele typering | Wordt bewust benut: views krijgen smalle interfaces (`Gem`, `SimModule`) in plaats van concrete klassen, en de architectuurtest bewaakt de lagen. Het tegenvoorbeeld zit in `boilerDisplays.ts:27` (en de twee andere displaybestanden): `v as unknown as Gem`. Die cast is overbodig, want `valueBox()` levert `{ el, refresh }` en dat **is** structureel al een `Gem`. | 🔧 De cast schrappen. |
| Beperk het gebruik van `any` | 0 keer `any`. In `dom.ts` staat `Record<string, unknown>` voor attributen. | ✅ |

## 2. Het typesysteem

| Tip | Stand in onze code | Aanpassen? |
|---|---|---|
| Gebruik de IDE om types te verkennen | Gaat over de werkwijze, niet over de code. Het grote aandeel afgeleide returntypes maakt hover-info belangrijk. | ➖ |
| Types zijn verzamelingen waarden | Goed toegepast met smalle unions: `Mode = 'OOS'\|'IMAN'\|'LO'\|'MAN'\|'AUTO'\|'CAS'`, `Priority`, `AlarmType`, en `Species = (typeof SPECIES)[number]`. | ✅ |
| Typeruimte of waarderuimte | Patroon `const SPECIES = [...] as const` + `type Species = (typeof SPECIES)[number]`: één bron voor beide ruimtes. `import type` wordt gebruikt waar dat moet (`isolatedModules`). | ✅ |
| Typedeclaratie boven type-assertion | Hier zit de grootste winst. Er staan ~70 keer `as X` en 12 keer `as unknown as`. Echte codegeuren: **`limeUnit.ts:131`** (de PID-cfg met `ff` wordt naar een type zonder `ff` gecast, terwijl `PidCfg.ff` bestaat; een declaratie `const cfg: PidCfg = {...}` volstaat), **`kilnWorld.ts:308`** (`k.fSeal.to as unknown as {mbarg}`), **`lanceSequence.ts:78`** (privé `ctx` van de basisklasse via een cast) en **`vite.config.ts`** (`as never`; `defineConfig` uit `vitest/config` is het correcte type). | 🔧 Hoog: deze vier zijn klein werk en halen echte gaten in de typecontrole weg. |
| Vermijd wrapper-types (`String`, `Number`, …) | Niet gebruikt als type. `String(x)` en `Number(x)` komen alleen voor als conversiefunctie, wat correct is. | ✅ |
| Grenzen van excess property checking | Waar objecten via een tussenvariabele gaan, vangt TS een tikfout in een optionele naam niet op. In `design.ts` lost `satisfies BurnerCfg` dat op. `kit.ai/pid(...)`-opties worden meestal inline doorgegeven en worden dus wél gecontroleerd. | ✅ Waar configs in variabelen staan: `satisfies` toevoegen. |
| Type op de hele functie-expressie | Callbacks zoals `() => number` (getters) en `blockingFn` worden contextueel getypeerd. Herhaalde handtekeningen met een eigen naam bestaan nauwelijks. | ➖ |
| Verschil `type` en `interface` | 214 interfaces voor objectvormen en 71 type-aliassen voor unions en afgeleide types. Dat is de consistente keuze die het boek aanraadt. | ✅ |
| Type-operaties en generics tegen herhaling | 23 keer `Partial`, 12 keer `Pick`/`Omit`, 20 keer `keyof`, `Omit<GuideDef,'steps'>` in `library.ts`. De drie displaybestanden hebben elk een identieke `makeStage/box`-helper. | 🔧 Laag: die drie helpers samenvoegen in `gems.ts` (gelijk met de `Gem`-fix). |
| Index-signaturen voor dynamische data | Geen ruwe `[k: string]`. Wel 51 keer `Record<string, …>`, waarvan een deel eigenlijk vaste sleutels heeft: `blend` (`SW1` …), `lanceSp` (`LHK`, `LLK`, …) en `BOILER_PROJECTS`. | 🔧 Vaste sleutels → `Record<FuelId, …>` / `Record<LanceId, …>`. |
| Arrays, tuples, `ArrayLike` boven numerieke index-signaturen | Geen `[i: number]`. `ArrayLike<number>` wordt correct gebruikt voor `Float64Array` of `number[]` in de FGT-solvers. | ✅ |
| `readonly` tegen mutatiefouten | 345 keer, vooral `readonly` op klasse-eigenschappen. Geëxporteerde constanten (`DESIGN`, `FGT_SIS`, `QW_SP`, `KILN_FRONT`, `TRANSFER`) zijn gewone objecten; een scenario kan ze per ongeluk wijzigen. | 🔧 Gemiddeld: `as const` of `Readonly<…>` op deze setpoint-tabellen. Testen die ze bewust wijzigen moeten dan een kopie gebruiken. |
| Mapped types om waarden in sync te houden | `Record<AnalyserKey, …>` en `Record<AshComponent, number>` dwingen volledigheid af. | ✅ |

## 3. Type-inferentie

| Tip | Stand in onze code | Aanpassen? |
|---|---|---|
| Geen afleidbare types neerschrijven | Er staat maar 1 keer `const x: number = …`. Returntypes staan expliciet op publieke methodes (`(): void`, `: boolean`), wat het boek bij API's juist aanraadt. | ✅ |
| Verschillende variabelen voor verschillende types | Er is geen hergebruik van een variabele met een ander type gevonden. | ✅ |
| Type-verbreding (widening) | `as const` op tabellen voorkomt verbreding (39 keer). Op de plekken onder `readonly` hierboven gebeurt dat nog niet. | 🔧 Gelijk met het `readonly`-punt. |
| Type-vernauwing (narrowing) | Veel `?.`, `??` en guards. Er staan 34 keer een non-null `!`, meestal `map.get(k)!` (`historian.ts:34`, `boiler.ts:545`) en `textContent!`. | 🔧 Laag: `!` op `Map.get` vervangen door een helper `must(map, k)` die een duidelijke fout gooit. |
| Objecten in één keer aanmaken | Configs en defs worden met spread opgebouwd (`{ ...base, param: 'TRIP' }`). Een uitzondering is `poolMass: Partial<Record<…>> = {}`, dat stapsgewijs wordt gevuld. Dat is hier functioneel. | ✅ |
| Consequent met aliassen | Narrowing op `w.sccu.release` gebeurt soms via een alias en soms rechtstreeks. Geen fouten gevonden. | ➖ |
| `async` in plaats van callbacks | De simulatie is bewust synchroon: een vaste tijdstap en deterministische testen. `setTimeout` staat er alleen voor UI-effecten (toast, HS-test 3 s). | ➖ |
| Context bij type-inferentie | Callbacks aan `kit.cond`, `kit.ai` en `h('input', {onchange})` krijgen hun types uit de context. `as const` wordt gebruikt waar een tuple nodig is (`[p[1], p[2]] as [number, number]`). | ✅ |
| Functionele constructies voor typeflow | Er is veel `map`/`filter`/`reduce`/`Object.fromEntries`. `Object.fromEntries` verliest het sleuteltype, vandaar de casts naar `Record<AshComponent, number>` (`emissions.ts:221`). | ➖ Acceptabel; eventueel een getypeerde helper `fromKeys(keys, fn)`. |

## 4. Typeontwerp

| Tip | Stand in onze code | Aanpassen? |
|---|---|---|
| Types die altijd een geldige toestand voorstellen | **`FuelSpec`** in `fuel.ts:45` heeft `basis: 'ultimate'\|'components'` met de optionele velden `ultimate?` en `components?`. Ongeldige combinaties zijn dus typeerbaar, vandaar `if (!u) throw`. De burner- en release-sequenties gebruiken stapnummers plus latches, wat met de DCS-semantiek overeenkomt. | 🔧 Gemiddeld: `FuelSpec = {basis:'ultimate', ultimate: Ultimate} \| {basis:'components', components: …}`. |
| Ruim aanvaarden, strikt teruggeven | `fgtInlet` en `stepGas` aanvaarden `Vec \| ArrayLike<number>` en geven een vaste `FlueStream` terug. `kit.ai` aanvaardt optionele opties en geeft een volledig `Ai`-blok terug. | ✅ |
| Geen type-informatie herhalen in documentatie | Er zijn 1463 TSDoc-blokken en geen enkele `@param {type}`. Commentaar vermeldt eenheden (kmol/kg, barg) en betekenis, geen types. | ✅ |
| `null` naar de rand van types duwen | 123 keer `\| null`, meestal als volledige waarde (`releaseActive(): string\|null`, `bypass … : null`). Plekken waar twee velden samen null zijn, werden niet gevonden. | ✅ |
| Unie van interfaces boven interface van unies | Dezelfde bevinding als bij `FuelSpec`. De boilersecties doen het al goed (`kind: 'pass'` / `kind: 'bank'` als aparte interfaces). | 🔧 Zie `FuelSpec`. |
| Preciezere alternatieven voor `string` | DCS-tags zijn overal `string` (`tag: string`). Een tikfout in `plant.mod('PIC-08080')` wordt pas tijdens de run zichtbaar. Een template-literaltype (`` `${string}-${number}` ``) helpt weinig. Een unie van alle tags kan wel worden afgeleid, maar de tags worden runtime geregistreerd. | ➖ De kosten zijn hoog en de testen vangen het op. Wel 🔧 voor `blend` en `lanceSp`, zie hierboven. |
| Onvolledig boven onjuist type | De casts naar `{ mbarg: number }` en `{ decimals?: number }` (`gems.ts:96`) beweren structuur die het type niet kent; dat is een onjuist type. `decimals` bestaat wel als constructoroptie van `Ai`, maar is niet publiek. | 🔧 Maak `decimals` een `readonly`-eigenschap van `Ai`. |
| Types uit API's/specs, niet uit data | De projectdata (B14-10980, PD-xxxx) zijn met de hand getypeerd vanuit de specificaties: `BoilerCfg`, `KilnCfg`. Er wordt geen JSON-schema ingeladen. `radiation.vba.json` wordt alleen in een test gebruikt. | ✅ |
| Benoem types in de taal van het domein | `Mode`, `Priority`, `Interlock`, `BurnerSeq`, `Liquor`, `FlueStream`, `Solids`: ISA-88/DCS- en procestermen. | ✅ |
| "Brands" voor nominale typering | Niet gebruikt. Het is wel het meest relevante risico in een fysisch model: °C en K, barg en bara, Nm³/h en kg/h zijn allemaal `number`. Eén verwisseling geeft stil foute fysica. | 🔧 Optioneel en groot werk. Wil je het, begin dan alleen bij de thermo-API (`tPH`, `hTP`, de stoomtabel) met `type Kelvin = number & {__u:'K'}`. |

## 5. Werken met `any`

| Tip | Stand in onze code | Aanpassen? |
|---|---|---|
| Kleinst mogelijke scope voor `any` | Er is geen `any`. De analoge regel voor assertions: `fuel.ts:195-200` cast drie keer dezelfde `u`. | 🔧 Verdwijnt met de `FuelSpec`-fix, of één lokale variabele gebruiken. |
| Preciezere varianten van `any` | `Record<string, unknown>` in `dom.ts`: correct. | ✅ |
| Onveilige assertions verbergen in goed getypeerde functies | `dom.ts:15` doet `el as unknown as Record<string, unknown>` binnen `h()`. Dat is precies dit patroon: de onveilige toewijzing van DOM-eigenschappen zit binnen één helper met een getypeerde buitenkant. | ✅ |
| Evolving `any` | Komt niet voor; lege arrays krijgen een type (`const gems: Gem[] = []`). | ✅ |
| `unknown` in plaats van `any` | Wordt gebruikt voor attributen. Er is geen JSON-parse van onbekende data in de app. | ✅ |
| Typeveilig alternatief voor monkey patching | `main.ts:8` doet `(window as unknown as {__app}).__app = app` voor de testhaak. | 🔧 Laag: `declare global { interface Window { __app: App } }` in `main.ts`. |
| Type-dekking bijhouden | Niet gemeten. Met 0 keer `any` is `type-coverage` vooral zinvol om **assertions** te tellen. | 🔧 Laag: een vitest-check die `as unknown as` telt en faalt bij een stijging (zoals de architectuurtest). |

## 6. Typedeclaraties en `@types`

| Tip | Stand in onze code | Aanpassen? |
|---|---|---|
| TypeScript en `@types` in `devDependencies` | `typescript` en `@types/node` staan in `devDependencies`, en er zijn geen runtime-`dependencies`. | ✅ |
| Drie versies (lib, `@types`, TS) | Er zijn geen bibliotheken met types; alleen `@types/node` ^26 bij TS 7. `types: ["vite/client", "node"]` laat Node-types toe in browsercode. | ➖ Eventueel `node` alleen in een aparte tsconfig voor `tests/` en `scripts/`. |
| Exporteer alle types uit publieke API's | De controllers exporteren hun interfaces (`SccUnit`, `FgtUnit`, …), en de views importeren alleen types. | ✅ |
| TSDoc voor API-commentaar | Er zijn 1463 `/** */`-blokken, in het Nederlands. Weinig `@param`/`@returns` (46), maar de beschrijvingen staan inline bij de velden en worden in de IDE getoond. | ✅ |
| Type voor `this` in callbacks | Er wordt geen `this` in callbacks gebruikt; overal arrow functions. | ➖ |
| Conditionele types boven overloads | Er zijn geen overloads. | ➖ |
| Types spiegelen om afhankelijkheden te knippen | Dat doet de architectuur al: de view ziet alleen controller-interfaces, en de controller ziet modelinterfaces. | ✅ |
| Valkuilen van typetesten | Er zijn geen typetesten (`expectTypeOf`). De architectuurtest controleert importrichtingen, geen types. | ➖ Niet nodig voor een applicatie; dit is vooral voor bibliotheken. |

## 7. Code schrijven en uitvoeren

| Tip | Stand in onze code | Aanpassen? |
|---|---|---|
| ECMAScript-features boven TS-features | Er zijn geen `enum`, `namespace` of decorators. Er staan wel veel **parameter properties** (`constructor(readonly io: …)`), die niet compatibel zijn met Node's "erasable syntax only". | ➖ Werkt met Vite en vitest; alleen relevant bij een overstap naar Node type-stripping. |
| Itereren over objecten | `Object.keys(x) as (keyof T)[]` staat in de FGT-modellen (`scrubber.ts`, `baghouse.ts`). Dat is veilig omdat de objecten volledig bekend zijn. Er is geen `for…in`. | ✅ Eventueel één helper `keysOf<T>(o)`. |
| DOM-hiërarchie begrijpen | `querySelector<HTMLDivElement>` wordt correct gebruikt. Er staan nog 5 keer `as HTMLElement` en 3 keer `as HTMLInputElement`; `h()` geeft vaak al het juiste element terug. | 🔧 Laag: `h` generiek maken (`h<K extends keyof HTMLElementTagNameMap>`), zodat `h('input')` meteen `HTMLInputElement` is. |
| Niet op `private` vertrouwen voor afscherming | 323 keer `private` en 0 keer `#`. `lanceSequence.ts:78` leest de `private ctx` van de basisklasse via een cast; dat bewijst het punt. `CREDENTIALS` is terecht gedocumenteerd als "geen beveiliging". | 🔧 Gelijk met de assertion-fix: `ctx` in de basisklasse `protected` maken. Een overstap naar `#` is niet nodig. |
| Source maps gebruiken | Vite dev levert source maps. `vite build` doet dat niet (`build.sourcemap` staat niet aan). | 🔧 Laag: `build: { sourcemap: true }` helpt bij fouten op het trainingsscherm. |

## 8. Migreren naar TypeScript

| Tip | Stand in onze code | Aanpassen? |
|---|---|---|
| Schrijf modern JavaScript | ES2022: klassen, ES-modules, `??`, `?.`, spread. | ✅ |
| `@ts-check` en JSDoc | Niet van toepassing; het project is vanaf het begin in TS geschreven. | ➖ |
| `allowJs` om te mengen | Er is geen JS. | ➖ |
| Module per module langs de afhankelijkheden | Niet van toepassing; het patroon model → controller → view komt wel overeen met de lagen die de architectuurtest bewaakt. | ➖ |
| Migratie pas klaar met `noImplicitAny` | Zit in `strict` en staat aan sinds het begin. | ✅ |

---

## Voorstel voor een opruimronde (≈ 1–2 uur, geen gedragswijziging)

1. `tsconfig`: voeg `noImplicitOverride` en `noImplicitReturns` toe.
2. Assertions weghalen: `limeUnit` FIC-16021 (`PidCfg`), `kilnWorld` PIA-02002, `lanceSequence` (`protected ctx`), `gems.ts` (`Ai.decimals` publiek), overbodige `as unknown as Gem` schrappen, `main.ts` (`declare global`), `vite.config.ts` (`vitest/config`).
3. `FuelSpec` als discriminated union.
4. `Record<string, …>` → sleutelunies voor `blend` en `lanceSp`.
5. Setpoint-tabellen (`KILN_FRONT`, `FGT_SIS`, `QW_SP`, `TRANSFER`, `DESIGN`) `as const` / `Readonly`.
6. `build.sourcemap: true`.
7. Een test die het aantal `as unknown as` begrenst.

Te overwegen, met meer werk: `noUncheckedIndexedAccess` (1277 meldingen, vooral indexering in `Float64Array`s van de solvers) en eenheid-brands in de thermo-API.

---

## Uitgevoerd (19/12/2026)

- `tsconfig`: `noImplicitOverride` en `noImplicitReturns` aan.
- `kit.pid(…, tune: PidCfg, …)`: FIC-16021 geeft zijn feedforward nu zonder cast door.
- `RotaryKilnPlant.nSeal: GasNode`: PIA-02002 leest `k.nSeal.mbarg`.
- `EquipmentModule.ctx` is `protected readonly`: de cast-getter in `LanceSequence` is weg.
- `Ai.decimals` is publiek `readonly`: de cast in `gems.ts` is weg.
- De overbodige `as unknown as Gem` in drie displaybestanden is geschrapt.
- `declare global { interface Window { __app: App } }` in `main.ts`.
- `fuel.ts`: `u[k]` zonder cast (de sleutels zijn al `keyof Ultimate`).
- `vite.config.ts`: `defineConfig` komt uit `vitest/config`, zonder `as never`, en `build.sourcemap: true`.
- `FGT_SIS`, `QW_SP` en `KILN_FRONT` zijn `as const`.
- `tests/architecture.test.ts` bewaakt nu: geen `any` of `@ts-ignore`, en `as unknown as` alleen in `view/dom.ts`. Van de 12 dubbele casts is er 1 over.

**Ingetrokken na een proef:**

- **`FuelSpec` als discriminated union.** De brandstofeditor en `FuelLibrary.update()` werken met gedeeltelijke patches en wisselen van basis ("copy composition from LHV"). De union gaf fouten in zes bestanden voor weinig winst. Het huidige type is ruim maar juist.
- **`lanceSp` en `blend` met vaste sleutels.** De sleutels komen uit de configuratie (`LanceCfg.tag`) en uit de brandstofbibliotheek. Ze zijn dus echt dynamisch, en `Record<string, …>` is het juiste type.
