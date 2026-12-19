# Klassediagrammen per domein

Gegenereerd uit de TypeScript-bron (`src/`) met de TypeScript compiler API. Legende: `*--` compositie (eigenaar maakt het object), `o--` aggregatie (gedeeld object, elders gemaakt), `-->` associatie met een interface/datatype, `..>` afhankelijkheid (use/create/returns/instance), `<|--` overerving, `<|..` realisatie. Multipliciteit: aantal velden van dat type of `*` voor collecties. Grijze, gestippelde vakken komen uit een ander diagram; gele vakken zijn «module»-vakken met de geëxporteerde functies en constanten van een bestand.

## Overzicht van de domeinen

Kernklassen per domein en de relaties ertussen. De view kent de controller (App → Simulator → KilnWorld); de controller bouwt de wereld uit het model (Plant voor de DCS-laag, RotaryKilnPlant voor de procesfysica); training stuurt scenario's op een KilnWorld. Het model kent geen view of controller.

```mermaid
classDiagram
  direction LR
  namespace model_control {
    class Plant
    class SimClock
    class Journal
    class AlarmManager
    class Historian
    class AnalogInput
    class DiscreteDevice
    class Pid
    class EquipmentModule
    class BurnerSequence
    class LanceSequence
    class SimModule
  }
  namespace model_process {
    class RotaryKilnPlant
    class RotaryKiln
    class SolidWasteFeed
    class OilBurnerSkid
    class GasNetwork
    class GasZone
    class Emissions
    class BasicControl
    class LiquidLance
    class KilnDrive
    class WetAshConveyor
  }
  namespace controller {
    class Simulator
    class KilnWorld
    class BurnerUnit
    class SccUnit
    class LanceUnit
    class AnalyserUnit
    class DcsKit
  }
  namespace view {
    class App
    class WindowManager
    class AlarmBanner
    class AlarmTable
    class Horn
    class DisplayInstance
    class DisplayDef
    class Gem
    class TrendChart
    class View
  }
  namespace training {
    class ScenarioEngine
    class ScenarioDef
    class GuideDef
    class AlarmHelp
  }
  Journal "1" o-- "1" SimClock : clock
  AlarmManager "1" o-- "1" SimClock : clock
  AlarmManager "1" o-- "1" Journal : journal
  SimModule <|.. AnalogInput
  SimModule <|.. DiscreteDevice
  SimModule <|.. EquipmentModule
  SimModule <|.. Pid
  Plant "1" *-- "1" SimClock : clock
  Plant "1" *-- "1" Journal : journal
  Plant "1" *-- "1" AlarmManager : alarms
  Plant "1" *-- "1" Historian : historian
  Plant "1" o-- "*" SimModule : modules, order
  SimModule <|.. BurnerSequence
  RotaryKilnPlant "1" *-- "1" RotaryKiln : kiln
  RotaryKilnPlant "1" *-- "3" GasZone : dc1, dc2, scc
  RotaryKilnPlant "1" *-- "1" WetAshConveyor : wac
  RotaryKilnPlant "1" *-- "1" KilnDrive : drive
  RotaryKilnPlant "1" o-- "*" LiquidLance : lances
  RotaryKilnPlant "1" *-- "1" GasNetwork : net
  RotaryKilnPlant "1" *-- "1" Emissions : emis
  BasicControl "1" o-- "1" RotaryKilnPlant : p
  DcsKit ..> AnalogInput : use
  DcsKit ..> DiscreteDevice : use
  DcsKit ..> Pid : use
  DcsKit ..> EquipmentModule : use
  BurnerUnit "1" o-- "1" OilBurnerSkid : skid
  BurnerUnit "1" *-- "1" BurnerSequence : seq
  BurnerUnit "1" o-- "*" DiscreteDevice : mFan, bmsValves
  BurnerUnit "1" o-- "5" Pid : sic, picas, ficasAir…
  BurnerUnit "1" o-- "*" AnalogInput : ais
  EquipmentModule <|-- LanceSequence
  LanceUnit "1" o-- "3" DiscreteDevice : xvA, xvB, atomXv
  LanceUnit "1" o-- "2" Pid : fica, atomFic
  LanceUnit "1" *-- "1" LanceSequence : em
  SccUnit "1" o-- "6" Pid : ticas, tics, tic04…
  SccUnit "1" o-- "4" DiscreteDevice : mFan, mWac, xvRelease…
  SccUnit "1" o-- "*" AnalogInput : tia04002
  KilnWorld "1" *-- "1" Plant : plant
  KilnWorld "1" *-- "1" RotaryKilnPlant : k
  KilnWorld "1" *-- "1" BasicControl : bc
  KilnWorld "1" *-- "1" SolidWasteFeed : feed
  KilnWorld "1" *-- "2" BurnerUnit : rk, scc
  KilnWorld "1" *-- "1" SccUnit : sccu
  KilnWorld "1" *-- "*" LanceUnit : lances
  KilnWorld "1" o-- "1" BurnerSequence : seq
  ScenarioDef --> "1" GuideDef : guide
  ScenarioDef ..> KilnWorld : use
  ScenarioEngine --> "1" KilnWorld : t
  ScenarioEngine --> "1" ScenarioDef : def
  Simulator "1" *-- "1" KilnWorld : world
  WindowManager ..> View : use
  View <|.. AlarmTable
  AlarmTable "1" o-- "1" App : app
  View <|.. AlarmBanner
  AlarmBanner "1" o-- "1" App : app
  TrendChart "1" o-- "1" App : app
  DisplayInstance --> "*" Gem : gems
  DisplayDef ..> App : use
  DisplayDef ..> DisplayInstance : use
  App "1" *-- "1" Simulator : sim
  App "1" o-- "1" ScenarioEngine : scenario
  App "1" *-- "1" WindowManager : wm
  App "1" o-- "1" AlarmBanner : banner
  App "1" *-- "1" Horn : horn
  App --> "*" Gem : gems
  App --> "1" DisplayInstance : graphic
  App ..> KilnWorld : use
  App ..> Plant : use
  App ..> AlarmManager : use
  class View:::iface
  class GuideDef:::iface
  class Gem:::iface
  class DisplayDef:::iface
  class AlarmHelp:::iface
  class DisplayInstance:::iface
  class SimModule:::iface
  class AnalyserUnit:::iface
  class SccUnit:::iface
  class LanceUnit:::iface
  class ScenarioDef:::iface
  class BurnerUnit:::iface
  class KilnWorld:::iface
  class DcsKit:::iface
  classDef iface fill:#eef5ff,stroke:#4a74b5
```

## Model · Control (DCS-laag)

De DCS-laag: Plant beheert klok, journaal, alarmbeheer en historian en registreert alle modules (AI, DC, PID, EM, SEQ) die SimModule implementeren. BurnerSequence (BMS) en LanceSequence (een EquipmentModule) zijn de sequenties.

```mermaid
classDiagram
  direction TB
  class AnalogInput {
    +ro kind : 'AI'
    +pv : number
    +status : Status
    +fault : AiFault
    +ro limits : LimitAlarms
    -filt : number
    -frozen : number
    -drift : number
    -badDef : AlarmDef
    -ctx : SimContext
    +ro tag : string
    +description : string
    +unit : string
    +ro eu : string
    +ro lo : number
    +ro hi : number
    +read : () → number
    -opts : obj
    +constructor(ctx: SimContext, tag: string, description: string, unit: string, eu: …)
    +reset() void
    +setFault(f: AiFault) void
    +update(dt: number) void
  }
  class BannerItem {
    <<interface>>
    +key : string
    +label : string
    +isUnit : boolean
    +top : AlarmState
    +count : number
  }
  class AlarmManager {
    +ro alarms : Map~string, AlarmState~
    +hornEnabled : boolean
    +hornSilenced : boolean
    +consolidateByUnit : boolean
    +ro disabledAreas : Set~string~
    -seq : number
    +user : () → string
    -clock : SimClock
    -journal : Journal
    +constructor(clock: SimClock, journal: Journal)
    +id(def: Pick~AlarmDef, 'module' | 'param'~) string$
    +set(def: AlarmDef, active: boolean, message?: string, value?: number | nu…) void
    -log(a: AlarmState, state: string, user?: string) void
    +ack(id: string) void
    +ackMany(ids: string[]) void
    +ackAllVisible() void
    +shelve(id: string, minutes: number) void
    +unshelve(id: string) void
    +housekeeping() void
    +isSuppressed(a: AlarmState) boolean
    +isAreaHidden(a: AlarmState) boolean
    +visible(filter?: (a: AlarmState) → bo…) AlarmState[]
    +forModule(tag: string) AlarmState[]
    +forUnit(unit: string) AlarmState[]
    +suppressedActive(tagOrNull?: string) number
    +bannerItems() BannerItem[]
    +hardwareTop() AlarmState | null
    +rollup(modules: Set~string~) obj
    +hornState() obj
  }
  class BurnerIo {
    <<interface>>
    +flameA : number
    +flameB : number
    +airFlow : number
    +blowerRunning : boolean
    +pFuelUp : number
    +pFuelDown : number
    +pVps : number
    +pIa : number
    +tChamber : number
    +tChamberHH : boolean
    +tStack : number
    +fvLowFire : boolean
    +fuelValvesClosed : boolean
    +ventsOpen : boolean
    +wasteClosed : boolean
    +pChamberHH : boolean
    +eStop : boolean
    +extTrip? : boolean
    +purgeFlow? : number
    +loopNotCas : string | null
    +out : obj
  }
  class SeqLabels {
    <<interface>>
    +esd : string
    +ia : string
    +blower : string
    +fsll : string
    +pll : string
    +phh : string
    +flame : string
    +tchh : string
    +tsthh : string
    +kphh : string
    +ext : string
    +permValves : string
    +permVents : string
    +permFlame : string
    +permWaste : string
    +permP : string
    +permIa : string
    +permFuel : string
    +fanNoStart : string
    +lowFire : string
    +valves : string
  }
  class BurnerSeqCfg {
    <<interface>>
    +labels? : Partial~SeqLabels~
    +flameMode? : '2oo2' | 'pilotMain'
    +vents? : boolean
    +purgeFlow : number
    +lightOffFlow : number
    +coolFlow : number
    +lowFirePos : number
    +purgeVolume : number
    +purgeMinTime : number
    +fsll : number
    +pFuelLL : number
    +pFuelHH : number
    +pIaL : number
    +tStackHH : number
    +flameOn : number
    +ffrt : number
    +heat : obj
    +wastePermissive : number
    +coolEnd : number
    +ignitionTrials? : number
    +retryWait? : number
    +ignitionRelease? : number
    +heatProfile? : obj
    +onOff? : obj
    +lancePurgeTime? : number
    +vps : obj
  }
  class TripCause {
    <<interface>>
    +id : string
    +text : string
    +active : (io: BurnerIo, s: BurnerSequence) → boolean
  }
  class BurnerSequence {
    +ro kind : 'SEQ'
    +step : number
    +stepTime : number
    +vpsPhase : string
    +vpsResult : 'NOT RUN' | 'RUNNING' | 'PASSED' | 'FAILED'
    +purgedVolume : number
    +purgeTime : number
    +firstOut : string | null
    +lastTrip : obj | null
    +tripped : boolean
    +stopReq : boolean
    +lastReject : string
    +ticRampSp : number
    +trial : number
    +purgeEndT : number
    +mode : 'MOD' | 'ONOFF'
    +onOffCycle : boolean
    +lancePurged : boolean
    +lancePurgeLeft : number
    -heatHoldT : number
    -onOffPos : number
    -flameLostT : number
    -flameSeenIdleT : number
    -causes : TripCause[]
    -tripDef : AlarmDef
    -flameDiscDef : AlarmDef
    -vpsDef : AlarmDef
    -holdDef : AlarmDef
    +extraPermissives : obj[]
    +hold : string | null
    +ro L : SeqLabels
    -ctx : SimContext
    +ro tag : string
    +description : string
    +unit : string
    +ro io : BurnerIo
    +ro cfg : BurnerSeqCfg
    +frozen : boolean
    -vpsT : number
    +constructor(ctx: SimContext, tag: string, description: string, unit: string, io: …)
    +addCause(c: TripCause) void
    +«get» stepName() string
    +«get» released() boolean
    +«get» atTemperature() boolean
    +«get» running() boolean
    +«get» tripCauses() obj[]
    +«get» startPermissives() obj[]
    -reject(t: string) WriteResult
    +start() WriteResult
    +stop() WriteResult
    +reset() WriteResult
    +setMode(m: 'MOD' | 'ONOFF') WriteResult
    +purgeLance() WriteResult
    +trip(text?: string) void
    -resetOutputs() void
    -goto(n: number) void
    -mft(text: string) void
    +update(dt: number) void
    -purge(dt: number) void
    +«get» purgeDone() boolean
    +«get» purgeProgress() number
    -«get» vpsA() string
    -«get» vpsB() string
    -vps(dt: number) void
  }
  class Cause {
    <<interface>>
    +id : string
    +text : string
    +derived? : () → boolean
  }
  class Effect {
    <<interface>>
    +id : string
    +text : string
  }
  class CauseEffect {
    +ro causes : Cause[]
    +ro effects : Effect[]
    -links : Set~string~
    +ro manual : Set~string~
    +ro title : string
    +constructor(title: string)
    +addEffect(id: string, text?: string) this
    +addCause(id: string, text: string, effects: string[], derived?: () → boolean) this
    +linked(cause: string, effect: string) boolean
    +setManual(cause: string, on: boolean) void
    +causeActive(id: string) boolean
    +effectActive(id: string) boolean
    +firstCause(effect: string) string | null
  }
  class SimClock {
    -ms : number
    +elapsed : number
    +constructor(start: number)
    +advance(dtSec: number) void
    +now() number
  }
  class SimContext {
    <<interface>>
    +clock : SimClock
    +alarms : AlarmManager
    +journal : Journal
    +rng : () → number
    +user : () → string
    +area : string
    +node : string
  }
  class Owner_context {
    <<interface>>
    +tag : string
    +description : string
    +unit : string
  }
  class Condition {
    <<interface>>
    +id : string
    +text : string
    +blocking : () → boolean
    +bypassed : boolean
  }
  class DiscreteCfg {
    <<interface>>
    +spNames : [string, string]
    +pvNames : [string, string]
    +states : obj
    +transitTime : number
    +timeLimit : number
    +abnormal : 0 | 1
    +failWord : [string, string]
  }
  class DiscreteDevice {
    +ro kind : 'DC'
    +sp : 0 | 1
    +casSp : 0 | 1
    +target : DcMode
    +normal : DcMode | null
    +position : number
    +accept : boolean
    +conditions : Condition[]
    +firstOut : string | null
    +interlockLatch : boolean
    +lastReject : obj | null
    +elapsed : number
    +failActive : boolean
    +stuck : boolean
    +blockOn : boolean
    +local : boolean
    +modelockOverride : boolean
    +meter : obj | null
    -failDef : AlarmDef
    -ilkDef : AlarmDef
    -ctx : SimContext
    +ro tag : string
    +description : string
    +unit : string
    +ro kindLabel : 'VALVE' | 'MOTOR'
    +ro cfg : DiscreteCfg
    +lockText : (() → string | null) | null
    +constructor(ctx: SimContext, tag: string, description: string, unit: string, kind…)
    +«get» pv() 0 | 1 | null
    +«get» blocking() Condition[]
    +«get» noPermit() boolean
    +«get» interlocked() boolean
    +«get» anyBypassed() boolean
    +«get» abnormalMode() boolean
    +«get» abnormalBoth() boolean
    +«get» deviceState() string
    +«get» failText() string
    +«get» actual() DcActualMode
    -reject(text: string) WriteResult
    +setSp(v: 0 | 1) WriteResult
    +setMode(m: DcMode) WriteResult
    +setBypass(id: string, on: boolean) void
    +resetFail() WriteResult
    +«get» current() number
    +«get» speedRpm() number
    -«get» elapsedClock() number
    +resetFirstOut() WriteResult
    +casCommand(v: 0 | 1) void
    -setModeSilent(m: DcMode) void
    +tripNow() void
    +update(dt: number) void
  }
  class EmStep {
    <<interface>>
    +label : string
    +enter? : () → void
    +done : () → boolean
    +fail? : () → string | null
    +maxTime : number
  }
  class EquipmentModule {
    +ro kind : 'EM'
    +target : string
    +pv : string
    +state : EmState
    +time : number
    +error : number
    +maxTimeExpired : number
    +errorText : string
    +stepIndex : number
    +stepTime : number
    +maxTime : number
    -steps : EmStep[]
    +interrupts : Set~string~
    +onFail : ((msg: string) → void) | null
    -failDef : AlarmDef
    -ctx : SimContext
    +ro tag : string
    +description : string
    +unit : string
    +ro commands : Record~string, EmStep[]~
    +constructor(ctx: SimContext, tag: string, description: string, unit: string, comm…)
    +«get» commandNames() string[]
    +«get» stepLabels() obj[]
    +run(cmd: string) WriteResult
    +restart() WriteResult
    -fail(msg: string) void
    +hold(msg?: string) WriteResult
    +restartStep() WriteResult
    +update(dt: number) void
  }
  class HistParam {
    <<interface>>
    +path : string
    +module : string
    +label : string
    +eu : string
    +lo : number
    +hi : number
    +get : () → number
  }
  class Historian {
    +ro params : Map~string, HistParam~
    +times : number[]
    +ro series : Map~string, number[]~
    -ro max : number
    -stride : number
    -tick : number
    +register(p: HistParam) void
    +sample(t: number) void
    +range(t0: number, t1: number) [number, number]
    +valueAt(path: string, t: number) number
  }
  class JournalRecord {
    <<interface>>
    +seq : number
    +time : number
    +type : string
    +category : string
    +area : string
    +node : string
    +unit : string
    +module : string
    +moduleDesc : string
    +parameter : string
    +state : string
    +level : string
    +desc1 : string
    +desc2 : string
  }
  class Journal {
    +ro records : JournalRecord[]
    -seq : number
    -clock : SimClock
    +constructor(clock: SimClock)
    +add(r: Partial~JournalRecord~ & o…) JournalRecord
  }
  class LanceSeqCond {
    <<interface>>
    +id : string
    +text : string
    +active : () → boolean
  }
  class LanceSeqIo {
    <<interface>>
    +startConds : () → obj[]
    +stopConds : LanceSeqCond[]
    +tripConds : LanceSeqCond[]
    +hasAtom : boolean
    +atomOk : () → boolean
    +blockOpen : () → boolean
    +blockClosed : () → boolean
    +supplyOk : () → boolean
    +flowLow : () → boolean
    +tags : obj
    +out : obj
  }
  class LanceSeqCfg {
    <<interface>>
    +atomTimeout : number
    +blockTimeout : number
    +flowStopTime : number
    +purgeTime : number
  }
  class LanceSequence {
    +step : number
    +purged : boolean
    +firstOut : string | null
    +lastReject : string
    -tripDef : AlarmDef
    -purgeDef : AlarmDef
    +ro io : LanceSeqIo
    +ro cfg : LanceSeqCfg
    +constructor(ctx: SimContext, tag: string, description: string, unit: string, io: …)
    -«get» c() SimContext
    +«get» stepName() string
    +«get» startOk() boolean
    +«get» transitions() obj[]
    +«get» stepLabels() obj[]
    -reject(t: string) WriteResult
    -goto(n: number) void
    -trip(text: string) void
    +run(cmd: string) WriteResult
    -begin(cmd: string) void
    +restart() WriteResult
    +hold(msg?: string) WriteResult
    +restartStep() WriteResult
    +update(dt: number) void
  }
  class LimitSpec {
    <<interface>>
    +param : LimitParam
    +limit : number
    +priority : Priority
  }
  class Owner_limits {
    <<interface>>
    +tag : string
    +description : string
    +unit : string
  }
  class LimitAlarms {
    -defs : Map~LimitParam, AlarmDef~
    -act : Set~LimitParam~
    +gate : (() → boolean) | null
    -ctx : SimContext
    -owner : Owner
    +ro specs : LimitSpec[]
    -eu : string
    -deadband : number
    -decimals : number
    +constructor(ctx: SimContext, owner: Owner, specs: LimitSpec[], eu: string, deadba…)
    +evaluate(value: number, valid: boolean) void
    +limit(param: LimitParam) number | undefined
  }
  class PidCfg {
    <<interface>>
    +kp : number
    +ti : number
    +direct : boolean
    +deadband? : number
    +td? : number
    +tdFilter? : number
    +errDeadband? : number
    +spHi? : number
    +spLo? : number
    +spRateUp? : number
    +spRateDn? : number
    +outRateUp? : number
    +outRateDn? : number
    +ff? : () → number
    +onOff? : boolean
    +onOffHyst? : number
    +devHi? : number
    +devLo? : number
  }
  class Pid {
    +ro kind : 'PID'
    +pv : number
    +sp : number
    +out : number
    +target : Mode
    +actual : Mode
    +normal : Mode
    +primary : Pid | null
    +secondary : Pid | null
    +bypass : boolean
    +casSpProvider : (() → number) | null
    +pvBad : boolean
    +ro limits : LimitAlarms
    +outLo : number
    +outHi : number
    +ix : number
    +track : (() → number | null) | null
    +spw : number
    -ePrev : number
    -dFilt : number
    -devAct : obj
    -devDefs : obj | null
    -ctx : SimContext
    +ro tag : string
    +description : string
    +unit : string
    +ro eu : string
    +ro lo : number
    +ro hi : number
    +pvSource : () → obj
    +ro cfg : PidCfg
    +constructor(ctx: SimContext, tag: string, description: string, unit: string, eu: …)
    +«get» spMin() number
    +«get» spMax() number
    +«get» span() number
    +«get» saturated() -1 | 0 | 1
    +outToSp(outPct: number) number
    +spToOut(sp: number) number
    +setSp(v: number) WriteResult
    +setOut(v: number) WriteResult
    +setMode(m: Mode) WriteResult
    +setBypass(on: boolean) void
    -computeActual() Mode
    +update(dt: number) void
    -evalDeviation() void
  }
  class UnitDef {
    <<interface>>
    +tag : string
    +description : string
    +area : string
    +modules : string[]
  }
  class NodeStatus {
    <<interface>>
    +name : string
    +type : 'Controller' | 'Workstation'
    +primaryOk : boolean
    +secondaryOk : boolean
  }
  class Plant {
    +ro clock : SimClock
    +ro journal : Journal
    +ro alarms : AlarmManager
    +ro historian : Historian
    +ro modules : Map~string, SimModule~
    +ro units : UnitDef[]
    +ro nodes : NodeStatus[]
    +ro areas : string[]
    +ro ctx : SimContext
    +user : string
    -order : SimModule[]
    -pre : ((dt: number) → void)[]
    -post : ((dt: number) → void)[]
    -histAcc : number
    -nodeDefs : Map~string, AlarmDef~
    +ro name : string
    +constructor(name: string, seed: number, area: string, node: string)
    +addModule(m: T) T
    +addNode(n: NodeStatus) void
    +onPre(f: (dt: number) → void) void
    +onPost(f: (dt: number) → void) void
    +mod(tag: string) SimModule | undefined
    +ai(tag: string) AnalogInput
    +dc(tag: string) DiscreteDevice
    +pid(tag: string) Pid
    +em(tag: string) EquipmentModule
    +unitOf(tag: string) UnitDef | undefined
    +tick(dt: number) void
  }
  class AlarmDef {
    <<interface>>
    +module : string
    +param : string
    +description : string
    +unit : string
    +area : string
    +node : string
    +type : AlarmType
    +priority : Priority
  }
  class AlarmState {
    <<interface>>
    +id : string
    +def : AlarmDef
    +active : boolean
    +acked : boolean
    +timeIn : number
    +timeChange : number
    +seq : number
    +message : string
    +value : number | null
    +shelvedUntil : number | null
  }
  class SimModule {
    <<interface>>
    +ro kind : Kind
    +ro tag : string
    +description : string
    +unit : string
    +update(dt: number) void
  }
  class WriteResult {
    <<interface>>
    +ok : boolean
    +reason? : string
  }
  class mod_model_control_ai["ai.ts"] {
    <<module>>
    +type AiFault = 'NONE' | 'BAD' | 'FROZEN' | 'DRIFT'
  }
  class mod_model_control_alarms["alarms.ts"] {
    <<module>>
    +rankCompare(a: AlarmState, b: AlarmState) number
  }
  class mod_model_control_burnerSequence["burnerSequence.ts"] {
    <<module>>
    +const DEFAULT_LABELS : SeqLabels
    +const DEFAULT_SEQ_CFG : BurnerSeqCfg
    +const STEP_NAMES : Record~number, string~
  }
  class mod_model_control_clock["clock.ts"] {
    <<module>>
    +makeRng(seed: number) () → number
    +fmtTime(ms: number, withMs: ?) string
    +fmtDateTime(ms: number) string
  }
  class mod_model_control_context["context.ts"] {
    <<module>>
    +logChange(ctx: SimContext, o: Owner, param: string, from: string | nu…) void
    +logEvent(ctx: SimContext, o: Owner, type: string, param: string, sta…) void
  }
  class mod_model_control_discrete["discrete.ts"] {
    <<module>>
    +type DcMode = 'AUTO' | 'CAS' | 'OOS'
    +type DcActualMode = DcMode | 'LO'
  }
  class mod_model_control_em["em.ts"] {
    <<module>>
    +type EmState = 'Idle' | 'Running' | 'Complete' | 'Fail…
  }
  class mod_model_control_lanceSequence["lanceSequence.ts"] {
    <<module>>
    +const LANCE_SEQ_CFG : LanceSeqCfg
    +const LANCE_STEP_NAMES : Record~number, string~
  }
  class mod_model_control_limits["limits.ts"] {
    <<module>>
    +type LimitParam = 'HI_HI_ALM' | 'HI_ALM' | 'LO_ALM' | 'LO…
  }
  class mod_model_control_types["types.ts"] {
    <<module>>
    +type Priority = 'CRITICAL' | 'WARNING' | 'ADVISORY' | '…
    +type AlarmType = 'PROCESS' | 'DEVICE' | 'HARDWARE'
    +type Status = 'GOOD' | 'BAD'
    +type Mode = 'OOS' | 'IMAN' | 'LO' | 'MAN' | 'AUTO' …
    +type Kind = 'AI' | 'DC' | 'PID' | 'EM' | 'SEQ'
    +const PRIORITY_RANK : Record~Priority, number~
    +const PRIORITY_LEVEL : Record~Priority, string~
    +const clamp
  }
  SimModule <|.. AnalogInput
  AnalogInput "1" *-- "1" LimitAlarms : limits
  AnalogInput --> "1" AlarmDef : badDef
  AnalogInput --> "1" SimContext : ctx
  AnalogInput ..> LimitSpec : use
  BannerItem --> "1" AlarmState : top
  AlarmManager "1" *-- "*" AlarmState : alarms
  AlarmManager "1" o-- "1" SimClock : clock
  AlarmManager "1" o-- "1" Journal : journal
  AlarmManager ..> AlarmDef : use
  AlarmManager ..> BannerItem : use
  BurnerSeqCfg --> "1" SeqLabels : labels
  TripCause ..> BurnerIo : use
  TripCause ..> BurnerSequence : use
  SimModule <|.. BurnerSequence
  BurnerSequence --> "*" TripCause : causes
  BurnerSequence --> "4" AlarmDef : tripDef, flameDiscDef, vpsDef…
  BurnerSequence --> "1" SeqLabels : L
  BurnerSequence --> "1" SimContext : ctx
  BurnerSequence --> "1" BurnerIo : io
  BurnerSequence --> "1" BurnerSeqCfg : cfg
  BurnerSequence ..> WriteResult : use
  CauseEffect --> "*" Cause : causes
  CauseEffect --> "*" Effect : effects
  SimContext "1" o-- "1" SimClock : clock
  SimContext "1" o-- "1" AlarmManager : alarms
  SimContext "1" o-- "1" Journal : journal
  SimModule <|.. DiscreteDevice
  DiscreteDevice --> "*" Condition : conditions
  DiscreteDevice --> "2" AlarmDef : failDef, ilkDef
  DiscreteDevice --> "1" SimContext : ctx
  DiscreteDevice --> "1" DiscreteCfg : cfg
  DiscreteDevice ..> WriteResult : use
  SimModule <|.. EquipmentModule
  EquipmentModule --> "*" EmStep : steps, commands
  EquipmentModule --> "1" AlarmDef : failDef
  EquipmentModule --> "1" SimContext : ctx
  EquipmentModule ..> WriteResult : use
  Historian --> "*" HistParam : params
  Journal --> "*" JournalRecord : records
  Journal "1" o-- "1" SimClock : clock
  LanceSeqIo --> "*" LanceSeqCond : stopConds, tripConds
  EquipmentModule <|-- LanceSequence
  LanceSequence --> "2" AlarmDef : tripDef, purgeDef
  LanceSequence --> "1" LanceSeqIo : io
  LanceSequence --> "1" LanceSeqCfg : cfg
  LanceSequence ..> SimContext : use
  LanceSequence ..> WriteResult : use
  LimitAlarms "1" *-- "*" AlarmDef : defs
  LimitAlarms --> "1" SimContext : ctx
  LimitAlarms --> "1" Owner_limits : owner
  LimitAlarms --> "*" LimitSpec : specs
  SimModule <|.. Pid
  Pid "1" *-- "1" LimitAlarms : limits
  Pid --> "1" SimContext : ctx
  Pid --> "1" PidCfg : cfg
  Pid ..> LimitSpec : use
  Pid ..> WriteResult : use
  Plant "1" *-- "1" SimClock : clock
  Plant "1" *-- "1" Journal : journal
  Plant "1" *-- "1" AlarmManager : alarms
  Plant "1" *-- "1" Historian : historian
  Plant "1" o-- "*" SimModule : modules, order
  Plant --> "*" UnitDef : units
  Plant --> "*" NodeStatus : nodes
  Plant --> "1" SimContext : ctx
  Plant "1" *-- "*" AlarmDef : nodeDefs
  Plant ..> AnalogInput : use
  Plant ..> DiscreteDevice : use
  Plant ..> Pid : use
  Plant ..> EquipmentModule : use
  AlarmState --> "1" AlarmDef : def
  mod_model_control_alarms ..> AlarmState : use
  mod_model_control_burnerSequence ..> SeqLabels : instance
  mod_model_control_burnerSequence ..> BurnerSeqCfg : instance
  mod_model_control_context ..> SimContext : use
  mod_model_control_context ..> Owner_context : use
  mod_model_control_lanceSequence ..> LanceSeqCfg : instance
  class JournalRecord:::iface
  class AlarmDef:::iface
  class AlarmState:::iface
  class SimModule:::iface
  class WriteResult:::iface
  class BannerItem:::iface
  class SimContext:::iface
  class Owner_context:::iface
  class LimitSpec:::iface
  class Owner_limits:::iface
  class Condition:::iface
  class DiscreteCfg:::iface
  class EmStep:::iface
  class HistParam:::iface
  class PidCfg:::iface
  class UnitDef:::iface
  class NodeStatus:::iface
  class BurnerIo:::iface
  class SeqLabels:::iface
  class BurnerSeqCfg:::iface
  class TripCause:::iface
  class LanceSeqCond:::iface
  class LanceSeqIo:::iface
  class LanceSeqCfg:::iface
  class Cause:::iface
  class Effect:::iface
  class mod_model_control_ai:::mod
  class mod_model_control_alarms:::mod
  class mod_model_control_burnerSequence:::mod
  class mod_model_control_clock:::mod
  class mod_model_control_context:::mod
  class mod_model_control_discrete:::mod
  class mod_model_control_em:::mod
  class mod_model_control_lanceSequence:::mod
  class mod_model_control_limits:::mod
  class mod_model_control_types:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```

## Model · Process – thermo, core & wand

Fysische basis: thermodynamica (stofeigenschappen, Shomate), brandstofbibliotheek, straling, splines/geometrie, instrumenten (Transmitter, Switch) en de wandopbouw (Wall/Layer).

```mermaid
classDiagram
  direction TB
  class VesselGeom {
    <<interface>>
    +diam : number
    +length : number
    +vertical : boolean
    +sarTop? : number
    +sarBot? : number
  }
  class LevelCurve {
    +ro levels : number[]
    +ro volumes : number[]
    -toVol : Spline
    -toLev : Spline
    +ro geom : VesselGeom
    +constructor(geom: VesselGeom, n: number, mode: 'linear' | 'cubic')
    +«get» maxLevel() number
    +volume(h: number) number
    +level(v: number) number
  }
  class Transmitter {
    -y : number
    -frozen : number
    +bias : number
    +offset : number
    +driftRate : number
    -drift : number
    +fail : FailMode
    +noiseMult : number
    +ro tag : string
    +ro desc : string
    +ro unit : string
    +ro lo : number
    +ro hi : number
    +tau : number
    +noise : number
    +constructor(tag: string, desc: string, unit: string, lo: number, hi: number, tau:…)
    +update(trueValue: number, dt: number) void
    +reset(v: number) void
    +«get» value() number
    +«get» bad() boolean
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class Switch {
    -raw : boolean
    +override : number
    +ro tag : string
    +ro desc : string
    +constructor(tag: string, desc: string)
    +set(v: boolean) void
    +«get» value() boolean
    +malfunctions() MalfunctionDef[]
    +setMalfunction(_id: string, v: number) void
    +getMalfunction() number
  }
  class Spline {
    -y2 : number[]
    +ro x : number[]
    +ro y : number[]
    +ro mode : 'cubic' | 'linear'
    +constructor(x: number[], y: number[], mode: 'cubic' | 'linear')
    +at(v: number) number
    -slope(i: number) number
  }
  class Layer {
    <<interface>>
    +name : string
    +thickness : number
    +k : number
    +rho : number
    +cp : number
    +nodes : number
  }
  class Wall {
    +T : Float64Array
    -C : Float64Array
    -G : Float64Array
    +tShell : number
    +qLoss : number
    +qIn : number
    +ro area : number
    +ro shellType : ShellType
    +ro outerAreaRatio : number
    +tAmb : number
    +constructor(area: number, layers: Layer[], shellType: ShellType, outerAreaRatio: …)
    +«get» tFace() number
    +«get» nodes() number
    +«get» stored() number
    -solveShell(tN: number) number
    +step(qIn: number, dt: number) void
    +setSteady(tFace: number) void
  }
  class Ultimate {
    <<interface>>
    +C : number
    +H : number
    +O : number
    +N : number
    +S : number
    +Cl : number
    +F : number
    +H2O : number
    +ash : number
  }
  class Component {
    <<interface>>
    +formula : string
    +pct : number
    +name? : string
  }
  class FuelSpec {
    <<interface>>
    +id : string
    +name : string
    +phase : Phase
    +basis : 'ultimate' | 'components'
    +ultimate? : Ultimate
    +components? : Component[]
    +ashPct? : number
    +hhvOverride? : number | null
    +fixedCarbon? : number
    +density? : number
    +ashFusionT? : number
    +pyro? : obj
    +T? : number
  }
  class ResolvedFuel {
    <<interface>>
    +spec : FuelSpec
    +w : Record~Element | 'H2O' | 'ash', number~
    +hhv : number
    +lhv : number
    +lhvCalc : number
    +o2Stoich : number
    +airStoichKg : number
    +airStoichNm3 : number
    +charC : number
    +vol : number
    +volProducts : Vec
    +qPyro : number
    +burnProducts : Vec
    +mw : number
    +lhvNm3 : number
    +airStoichNm3PerNm3 : number
    +density : number
    +ashFusionT : number
    +pyro : obj
    +T : number
    +warnings : string[]
  }
  class FuelLibrary {
    -map : Map~string, ResolvedFuel~
    +version : number
    +constructor(specs: FuelSpec[])
    +get(id: string) ResolvedFuel
    +has(id: string) boolean
    +list() ResolvedFuel[]
    +set(spec: FuelSpec) ResolvedFuel
    +update(id: string, patch: Partial~FuelSpec~) ResolvedFuel
    +setFromLHV(id: string, lhvMJ: number, moisturePct: number, ashPct: number) ResolvedFuel
    +specs() FuelSpec[]
  }
  class DustCfg {
    <<interface>>
    +loadNm3 : number
    +dp : number
    +rho : number
  }
  class GasRad {
    <<interface>>
    +xCO2 : number
    +xH2O : number
    +xSoot : number
    +pBar : number
    +S : number
    +dust : DustCfg
    +flame : number
  }
  class Shomate {
    <<interface>>
    +Tmax : number
    +A : number
    +B : number
    +C : number
    +D : number
    +E : number
    +F : number
  }
  class mod_model_process_core_geometry["geometry.ts"] {
    <<module>>
    +totalVolume(g: VesselGeom) number
    +volumeAtLevel(g: VesselGeom, h: number) number
  }
  class mod_model_process_core_instruments["instruments.ts"] {
    <<module>>
    +type FailMode = 0 | 1 | 2 | 3
    +rnd() number
    +resetNoise(s: ?) void
    +trio(tags: [string, string, string], desc: string, unit: string,…) Transmitter[]
  }
  class mod_model_process_core_units["units.ts"] {
    <<module>>
    +const G
    +const P_ATM
    +const BAR
    +const C1
    +const GAL_PER_M3
    +const GPM_PER_M3S
    +const m3sToGpm
    +const gpmToM3s
    +const galToM3
    +const m3ToGal
    +const clamp
    +const T0
    +const R_KJ
    +const NM3_PER_KMOL
    +const cToK
    +const kToC
    +const psig
  }
  class mod_model_process_kiln_wall["wall.ts"] {
    <<module>>
    +type ShellType = 'horizontal' | 'vertical'
    +const DENSE_REFRACTORY
    +const INSULATING
    +const STEEL
    +shellLoss(tS: number, type: ShellType, tA: ?) number
  }
  class mod_model_process_thermo_formula["formula.ts"] {
    <<module>>
    +const ATOMIC : Record~string, number~
    +parseFormula(formula: string) Record~string, number~
    +molarMass(atoms: Record~string, number~) number
    +dbKey(atoms: Record~string, number~) string
    +lookupLhv(formula: string) number | null
  }
  class mod_model_process_thermo_fuel["fuel.ts"] {
    <<module>>
    +type Phase = 'solid' | 'liquid' | 'gas'
    +type Element = (typeof ELEMENTS)[number]
    +const ELEMENTS
    +const DEFAULT_PYRO
    +const DAF_CELLULOSIC
    +const DAF_PLASTIC
    +const gasNm3hToKgs
    +const gasKgsToNm3h
    +hhvChanniwala(d: obj) number
    +lumpElements(m: Partial~Record~Element, number~~) Vec
    +resolveFuel(spec: FuelSpec) ResolvedFuel
    +compositionFromLHV(lhvMJ: number, moisturePct: number, ashPct: number) obj
    +defaultFuels() FuelSpec[]
  }
  class mod_model_process_thermo_radiation["radiation.ts"] {
    <<module>>
    +type Surface = 'slag' | 'alumina' | 'sic' | number
    +const P_ATM_BAR
    +const beamCylinder
    +const NO_DUST : DustCfg
    +const K_SOOT
    +beamLength(volume: number, area: number) number
    +vlem(S: number) number
    +emalo(T: number) number
    +emsic(T: number) number
    +emslak(T: number) number
    +kslak(_T: number) number
    +krw(T: number) number
    +surfaceEmissivity(s: Surface, T: number) number
    +epsgas(pco2: number, ph2o: number, tgas: number, S: number, p: ?) number
    +absgas(pco2: number, ph2o: number, tgas: number, twand: number, S:…) number
    +epsstof(Bp: number, S: number, dp: number, rhop: number) number
    +emissivity(r: GasRad, tg: number) number
    +absorptivity(r: GasRad, tg: number, ts: number) number
    +gasToSurface(r: GasRad, tg: number, ts: number, epsSurface: number) number
  }
  class mod_model_process_thermo_thermo["thermo.ts"] {
    <<module>>
    +type Species = (typeof SPECIES)[number]
    +type Vec = Float64Array
    +const T_REF_C
    +const R_GAS
    +const SIGMA
    +const V_MOL_N
    +const H_FG_WATER
    +const CP_WATER_LIQ
    +const K
    +const SPECIES
    +const NS
    +const I : Record~Species, number~
    +const MW : Record~Species, number~
    +const MW_VEC
    +const LHV_SPECIES : Partial~Record~Species, number~~
    +const O2_DEMAND : Partial~Record~Species, number~~
    +const COMBUSTIBLES : Species[]
    +const vec
    +const nm3h
    +cp(s: Species, tC: number) number
    +hs(s: Species, tC: number) number
    +hsFast(i: number, tC: number) number
    +hFlow(n: ArrayLike~number~, tC: number) number
    +cpFlow(n: ArrayLike~number~, tC: number) number
    +solveT(n: ArrayLike~number~, H: number, loss: (t: number) → number…) number
    +addTo(a: Vec, b: ArrayLike~number~, f: ?) Vec
    +total(n: ArrayLike~number~) number
    +massFlow(n: ArrayLike~number~) number
    +x(n: ArrayLike~number~, s: Species) number
    +xDry(n: ArrayLike~number~, s: Species) number
    +mwMix(n: ArrayLike~number~) number
    +density(mw: number, tC: number, p: ?) number
    +airVec(kmolDry: number, humidity_g_Nm3: ?) Vec
    +airKgToKmolDry(kgs: number, humidity_g_Nm3: ?) number
    +oxidize(n: Vec, eta: number, sootFactor: ?) number
    +o2Demand(n: ArrayLike~number~) number
    +chemFlow(n: ArrayLike~number~) number
    +oxidationEta(o2: number, demand: number, tC: number, mix: ?, tLo: ?, tHi…) number
  }
  class MalfunctionDef
  <<model_gas>> MalfunctionDef
  class MalfunctionDef:::ext
  class Malfunctional
  <<model_gas>> Malfunctional
  class Malfunctional:::ext
  LevelCurve "1" *-- "2" Spline : toVol, toLev
  LevelCurve --> "1" VesselGeom : geom
  Malfunctional <|.. Transmitter
  Transmitter ..> MalfunctionDef : use
  Malfunctional <|.. Switch
  Switch ..> MalfunctionDef : use
  Wall ..> Layer : use
  FuelSpec --> "1" Ultimate : ultimate
  FuelSpec --> "*" Component : components
  ResolvedFuel --> "1" FuelSpec : spec
  FuelLibrary --> "*" ResolvedFuel : map
  FuelLibrary ..> FuelSpec : use
  GasRad --> "1" DustCfg : dust
  mod_model_process_core_geometry ..> VesselGeom : use
  mod_model_process_core_instruments ..> Transmitter : create
  mod_model_process_thermo_fuel ..> ResolvedFuel : returns
  mod_model_process_thermo_fuel ..> FuelSpec : use
  mod_model_process_thermo_radiation ..> GasRad : use
  mod_model_process_thermo_radiation ..> DustCfg : instance
  class Shomate:::iface
  class Ultimate:::iface
  class Component:::iface
  class FuelSpec:::iface
  class ResolvedFuel:::iface
  class Layer:::iface
  class DustCfg:::iface
  class GasRad:::iface
  class VesselGeom:::iface
  class mod_model_process_core_geometry:::mod
  class mod_model_process_core_instruments:::mod
  class mod_model_process_core_units:::mod
  class mod_model_process_kiln_wall:::mod
  class mod_model_process_thermo_formula:::mod
  class mod_model_process_thermo_fuel:::mod
  class mod_model_process_thermo_radiation:::mod
  class mod_model_process_thermo_thermo:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```

## Model · Process – gasnetwerk

Druk-debietnetwerk: knooppunten (PressNode, GasNode, OpenVessel) en stromingselementen (Valve, Opening, Damper, Fan, Source), opgelost door Network/GasNetwork; GasZone is een goed gemengde gaszone.

```mermaid
classDiagram
  direction TB
  class GasNode {
    +constructor(tag: string, p0: number, volume: number, rho: number)
    +«get» kcomp() number
    +«get» mbarg() number
    +malfunctions() MalfunctionDef[]
  }
  class GasElement {
    <<abstract>>
    +from : PressNode
    +to : PressNode
    +zFrom : number
    +zTo : number
    +m : number
    +rhoOverride : number | null
    +ro tag : string
    +constructor(tag: string)
    +connect(from: PressNode, to: PressNode) this
    #rhoUp(dp: number) number
    +prepare(_dt: number) void
    +eval(dp: number) FlowEval
  }
  class Opening {
    +factor : number
    +av : number
    +constructor(tag: string, av: number)
    +eval(dp: number) FlowEval
    +malfunctions() MalfunctionDef[]
    +setMalfunction(_id: string, v: number) void
    +getMalfunction() number
  }
  class Source {
    +mSet : number
    +eval(_dp: number) FlowEval
  }
  class DamperCfg {
    <<interface>>
    +avMax : number
    +charact? : Charact
    +strokeTime? : number
    +failPos? : number
    +avMin? : number
    +avSeries? : number
    +onOff? : boolean
  }
  class Damper {
    +cmd : number
    +pos : number
    +airFail : boolean
    +stuck : boolean
    +leakAv : number
    -cfg : Required~DamperCfg~
    +constructor(tag: string, c: DamperCfg)
    +«get» failPos() number
    +«get» isOpen() boolean
    +«get» isClosed() boolean
    +«get» av() number
    +prepare(dt: number) void
    +eval(dp: number) FlowEval
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class FanCfg {
    <<interface>>
    +qDesign : number
    +dpDesign : number
    +dpShutoff : number
    +rhoRef : number
    +rampTime? : number
    +startDelay? : number
    +minSpeed? : number
    +efficiency? : number
    +ratedPower? : number
    +avStopped? : number
  }
  class Fan {
    +run : boolean
    +speedRef : number
    +speed : number
    +running : boolean
    +tripped : boolean
    +degrade : number
    -tRun : number
    -c : number
    +ro cfg : Required~FanCfg~
    +power : number
    +q : number
    +constructor(tag: string, c: FanCfg)
    +prepare(dt: number) void
    -mOf(dp: number) number
    +eval(dp: number) FlowEval
    +post() void
    +«get» load() number
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class GasNetwork {
    +nodes : PressNode[]
    +elements : FlowElement[]
    +iterations : number
    +residual : number
    +addNode(n: T) T
    +addElement(e: T) T
    +step(dt: number, maxIt?: number, tolKg?: number) void
  }
  class MalfunctionDef {
    <<interface>>
    +id : string
    +label : string
    +min : number
    +max : number
    +default : number
    +unit? : string
  }
  class Malfunctional {
    <<interface>>
    +ro tag : string
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class PressNode {
    +p : number
    +volume : number
    +modulus : number
    +avLeak : number
    +pAmb : number
    +flowLeak : number
    +rho : number
    +fixed : boolean
    +netFlow : number
    +ro tag : string
    +elev : number
    +constructor(tag: string, p0: number, volume: number, elev: number)
    +«get» kcomp() number
    +pressureAt(_z: number) number
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class OpenVessel {
    +mass : number
    +ro curve : LevelCurve
    +extIn : number
    +extOut : number
    +overflow : boolean
    +ro geom : VesselGeom
    +constructor(tag: string, pGas: number, geom: VesselGeom, volLiq0: number)
    +«get» totalVolume() number
    +«get» liqVolume() number
    +«get» level() number
    +pressureAt(z: number) number
    +step(dt: number) void
  }
  class FlowEval {
    <<interface>>
    +m : number
    +g : number
  }
  class FlowElement {
    <<interface>>
    +ro tag : string
    +from : PressNode
    +to : PressNode
    +zFrom : number
    +zTo : number
    +m : number
    +prepare(dt: number) void
    +eval(dp: number) FlowEval
  }
  class Network {
    +nodes : PressNode[]
    +elements : FlowElement[]
    +addNode(n: T) T
    +addElement(e: T) T
    +step(dt: number) void
  }
  class ValveCfg {
    <<interface>>
    +cv : number
    +charact? : Charact
    +cx? : number
    +user? : obj
    +openTime? : number
    +closeTime? : number
    +motion? : ActuatorMotion
    +reverse? : boolean
    +failPos? : number
    +minPos? : number
    +maxPos? : number
    +cvPipe? : number
    +cvBypass? : number
    +fl? : number
    +pVap? : number
    +zFrom? : number
    +zTo? : number
  }
  class Valve {
    +signal : number
    +vsp : number
    +block : number
    +blockSig : number
    +bypass : number
    +m : number
    +from : PressNode
    +to : PressNode
    +zFrom : number
    +zTo : number
    +airFail : boolean
    +stuck : boolean
    +leak : number
    -cfg : Required~Pick~ValveCfg, 'charact' | 'cx' | 'o…
    -userSpline? : Spline
    +av : number
    +critical : boolean
    +ro tag : string
    -c : ValveCfg
    +constructor(tag: string, c: ValveCfg, vsp0: number)
    +«get» required() number
    +«get» op() number
    +«get» cvEff() number
    +prepare(dt: number) void
    +eval(dp: number) FlowEval
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class GasIn {
    <<interface>>
    +n : Vec
    +h : number
  }
  class ZoneCfg {
    <<interface>>
    +name : string
    +volume : number
    +wallArea : number
    +beam : number
    +mix : number
    +wallSurface? : Surface
    +dust? : DustCfg
    +flameRef? : number
    +hConv? : number
  }
  class GasZone {
    +T : number
    +out : Vec
    +qRx : number
    +qWall : number
    +qExtra : number
    +qChemOut : number
    +hOut : number
    +eta : number
    +qAct : number
    +residence : number
    +flame : number
    +epsGas : number
    +ro cfg : ZoneCfg
    +ro wall : Wall
    +constructor(cfg: ZoneCfg, wall: Wall, t0: number)
    +step(ins: GasIn[], dt: number, pAbs?: number, extraLoss?: (t: number) → nu…) void
  }
  class mod_model_process_gas_gasnet["gasnet.ts"] {
    <<module>>
    +gasOrifice(av: number, rho: number, dp: number, dpc: ?) FlowEval
  }
  class mod_model_process_gas_network["network.ts"] {
    <<module>>
    +orifice(av: number, rho: number, dp: number, dPcross: ?, kfgmx: ?) FlowEval
  }
  class mod_model_process_gas_valve["valve.ts"] {
    <<module>>
    +type Charact = 'LINEAR' | 'EQUAL_PCT' | 'QUICK_OPEN' |…
    +type ActuatorMotion = 'RAMP' | 'FIRST_ORDER'
    +opening(charact: Charact, vsp: number, cx: ?, user: Spline) number
  }
  class mod_model_process_gas_zone["zone.ts"] {
    <<module>>
    +liquidToGas(f: ResolvedFuel, kgs: number, tIn: ?) GasIn
    +gasFuelToGas(f: ResolvedFuel, kgs: number, tIn: ?) GasIn
  }
  class DustCfg
  <<model_thermo>> DustCfg
  class DustCfg:::ext
  class LevelCurve
  <<model_thermo>> LevelCurve
  class LevelCurve:::ext
  class ResolvedFuel
  <<model_thermo>> ResolvedFuel
  class ResolvedFuel:::ext
  class Spline
  <<model_thermo>> Spline
  class Spline:::ext
  class VesselGeom
  <<model_thermo>> VesselGeom
  class VesselGeom:::ext
  class Wall
  <<model_thermo>> Wall
  class Wall:::ext
  PressNode <|-- GasNode
  GasNode ..> MalfunctionDef : use
  FlowElement <|.. GasElement
  GasElement "1" o-- "2" PressNode : from, to
  GasElement ..> FlowEval : use
  GasElement <|-- Opening
  Malfunctional <|.. Opening
  Opening ..> FlowEval : use
  Opening ..> MalfunctionDef : use
  GasElement <|-- Source
  Source ..> FlowEval : use
  GasElement <|-- Damper
  Malfunctional <|.. Damper
  Damper --> "1" DamperCfg : cfg
  Damper ..> FlowEval : use
  Damper ..> MalfunctionDef : use
  GasElement <|-- Fan
  Malfunctional <|.. Fan
  Fan --> "1" FanCfg : cfg
  Fan ..> FlowEval : use
  Fan ..> MalfunctionDef : use
  GasNetwork "1" o-- "*" PressNode : nodes
  GasNetwork --> "*" FlowElement : elements
  Malfunctional ..> MalfunctionDef : use
  Malfunctional <|.. PressNode
  PressNode ..> MalfunctionDef : use
  PressNode <|-- OpenVessel
  OpenVessel "1" *-- "1" LevelCurve : curve
  OpenVessel --> "1" VesselGeom : geom
  FlowElement "1" o-- "2" PressNode : from, to
  FlowElement ..> FlowEval : use
  Network "1" o-- "*" PressNode : nodes
  Network --> "*" FlowElement : elements
  FlowElement <|.. Valve
  Malfunctional <|.. Valve
  Valve "1" o-- "2" PressNode : from, to
  Valve --> "2" ValveCfg : cfg, c
  Valve "1" *-- "1" Spline : userSpline
  Valve ..> FlowEval : use
  Valve ..> MalfunctionDef : use
  ZoneCfg --> "1" DustCfg : dust
  GasZone --> "1" ZoneCfg : cfg
  GasZone "1" o-- "1" Wall : wall
  GasZone ..> GasIn : use
  mod_model_process_gas_gasnet ..> FlowEval : returns
  mod_model_process_gas_network ..> FlowEval : returns
  mod_model_process_gas_valve ..> Spline : use
  mod_model_process_gas_zone ..> GasIn : returns
  mod_model_process_gas_zone ..> ResolvedFuel : use
  class GasIn:::iface
  class ZoneCfg:::iface
  class MalfunctionDef:::iface
  class Malfunctional:::iface
  class FlowEval:::iface
  class FlowElement:::iface
  class ValveCfg:::iface
  class DamperCfg:::iface
  class FanCfg:::iface
  class mod_model_process_gas_gasnet:::mod
  class mod_model_process_gas_network:::mod
  class mod_model_process_gas_valve:::mod
  class mod_model_process_gas_zone:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```

## Model · Process – branders

Branders: OilBurnerSkid en BurnerSkid (kleppen, waakvlam, Flame), GasValve en SupportBurner met eigen klein gasnetwerk.

```mermaid
classDiagram
  direction TB
  class BurnerSkidCfg {
    <<interface>>
    +designKW : number
    +pSupply : number
    +pcvSet : number
    +xvCv : number
    +fcvCv : number
    +nozzleDp : number
    +designNm3h : number
    +pilot : obj
    +iaP : number
    +vpsVolume : number
    +registerNm3h : number
    +afr : number
    +lambda : number
    +coolNm3h : number
  }
  class GasLine {
    +pMid : number
    -kN : number
    +ro mw : number
    +pSupply : number
    +ro T : number
    +constructor(mw: number, pSupply: number, T: number, nozzleDp: number, designNm3h:…)
    +rho(P: number) number
    +massFlow(cv: number, Pf: number) number
  }
  class FrontBurnerIn {
    <<interface>>
    +tFront : number
    +tWall : number
    +pKiln : number
    +airKgs : number
    +airT : number
  }
  class FrontBurnerOut {
    <<interface>>
    +gas : GasIn
    +airKgs : number
    +fuelKgs : number
    +qFire : number
    +pilotAirKgs : number
  }
  class BurnerSkid {
    +ro tag : 'B-02001'
    +ro cfg : BurnerSkidCfg
    +ro burner : Flame
    +ro ngXvA : GasValve
    +ro ngXvB : GasValve
    +ro ngVent : GasValve
    +ro ngFcv : GasValve
    +ro pilotXv : GasValve
    +ro pilotXvB : GasValve
    +ro pilotVent : GasValve
    +igniter : boolean
    +ro ng : GasLine
    +ro pilot : GasLine
    +ro meas : Record~string, Transmitter~
    +ngFlowK : number
    +pilotFlowK : number
    +pilotAirK : number
    +airK : number
    +ngPInter : number
    +pChamber : number
    +unburntKg : number
    +ngPressureLoss : number
    +ngPcvFailOpen : boolean
    +ngPcvFailClosed : boolean
    +iaLoss : boolean
    -ro airMw : number
    -ngFuel : () → ResolvedFuel
    +constructor(cfg: BurnerSkidCfg, ngFuel: () → ResolvedFuel)
    +«get» valves() GasValve[]
    +«get» ngRegulatedP() number
    +«get» iaPressure() number
    +«get» ngNm3h() number
    +«get» firingKW() number
    +step(dt: number, i: FrontBurnerIn) FrontBurnerOut
    -stepVps(dt: number) void
    -updateInstruments(dt: number) void
    +updateInstrumentsNow() void
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
    +malfunctionTargets() Malfunctional[]
  }
  class FlameCfg {
    <<interface>>
    +designKW : number
    +designAir : number
    +pilotMin : number
    +minFire? : number
    +phiLeanCold? : number
    +phiLeanHot? : number
    +phiRich? : number
    +blowOff? : number
    +tAutoIgnition? : number
    +ignitionDelay? : number
    +detection? : 'uv2' | 'ir+ion'
  }
  class FlameIn {
    <<interface>>
    +fuel : ResolvedFuel
    +mainKgs : number
    +pilotKgs : number
    +pilotAirKmol : number
    +airKmol : number
    +airT : number
    +igniter : boolean
    +zoneT : number
  }
  class Flame {
    +pilotFlame : boolean
    +mainFlame : boolean
    +scanners : [number, number]
    +phi : number
    +firingKW : number
    +tFlame : number
    +events : string[]
    +ro cfg : Required~FlameCfg~
    +igniterFail : boolean
    +scannerFail : [boolean, boolean]
    +scannerStuck : [boolean, boolean]
    +pilotPlugged : boolean
    +tipFouling : number
    -ignT : number
    -mainT : number
    -noise : number[]
    +ro tag : string
    +constructor(tag: string, c: FlameCfg)
    +step(dt: number, i: FlameIn) void
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class GasValveCfg {
    <<interface>>
    +cv : number
    +charact? : GasCharact
    +rangeability? : number
    +xT? : number
    +openTime? : number
    +closeTime? : number
    +failPos? : number
    +seatLeak? : number
  }
  class GasValve {
    +signal : number
    +vsp : number
    +airFail : boolean
    +iaLoss : boolean
    +stuck : boolean
    +leak : number
    +ro cfg : Required~GasValveCfg~
    +ro tag : string
    +constructor(tag: string, c: GasValveCfg, vsp0: number)
    +«get» required() number
    +«get» open() boolean
    +«get» closed() boolean
    +step(dt: number) void
    +«get» cv() number
    +flow(p1: number, p2: number, rho1: number, rho2?: number, gamma?: number) number
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class OilSkidCfg {
    <<interface>>
    +tag : string
    +n : '05' | '06'
    +designKW : number
    +pSupplyBarg : number
    +pcvBarg : number
    +xvCv : number
    +tcvCv : number
    +nozzleCv : number
    +pilotCv : number
    +airBarg : number
    +cleanMaxNm3h : number
    +pilotAirMaxNm3h : number
    +vpsVolume : number
    +vpsBulk : number
    +designAirNm3h : number
  }
  class OilBurnerIn {
    <<interface>>
    +tFront : number
    +tWall : number
    +pKiln : number
    +airKgs : number
    +airT : number
  }
  class OilBurnerOut {
    <<interface>>
    +gas : GasIn
    +airKgs : number
    +fuelKgs : number
    +fuel : ResolvedFuel
    +qFire : number
    +pilotAirKgs : number
  }
  class OilBurnerSkid {
    +ro tag : string
    +ro cfg : OilSkidCfg
    +ro burner : Flame
    +ro xvA : GasValve
    +ro xvB : GasValve
    +ro tcv : GasValve
    +ro pilotA : GasValve
    +ro pilotB : GasValve
    +ro airSup : GasValve
    +ro cleanXv : GasValve
    +ro cleanFcv : GasValve
    +ro pilotAirXv : GasValve
    +ro pilotAirFcv : GasValve
    +igniter : boolean
    +ro meas : Record~string, Transmitter~
    +mainKgs : number
    +pilotKgs : number
    +cleanNm3h : number
    +pilotAirNm3h : number
    +airKgs : number
    +pUp : number
    +pMid : number
    +pDown : number
    +pChamber : number
    +unburntKg : number
    +supplyLoss : number
    +pcvFailOpen : boolean
    +iaLoss : boolean
    -oil : () → ResolvedFuel
    +constructor(cfg: OilSkidCfg, oil: () → ResolvedFuel)
    +«get» valves() GasValve[]
    +«get» regulatedP() number
    +«get» airP() number
    +«get» oilKgh() number
    +«get» firingKW() number
    +step(dt: number, i: OilBurnerIn) OilBurnerOut
    -stepMid(dt: number, P1: number, Pf: number, cvDown: number, rho: number) void
    -updateInstruments(dt: number) void
    +updateInstrumentsNow() void
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
    +malfunctionTargets() Malfunctional[]
  }
  class BurnerCfg {
    <<interface>>
    +name : string
    +maxNm3h : number
    +pilotNm3h : number
    +pRegBarg : number
    +vSegment : number
    +lambdaMin : number
    +lambdaMax : number
    +autoIgnitionT : number
  }
  class SupportBurner {
    +ro tag : string
    +ro net : GasNetwork
    +ro sup : GasNode
    +ro v1 : GasNode
    +ro v2 : GasNode
    +ro tip : GasNode
    +ro hv1 : Damper
    +ro hv2 : Damper
    +ro tv : Damper
    +ro hvp1 : Damper
    +ro hvp2 : Damper
    +ignite : boolean
    +pilotFlame : boolean
    +mainFlame : boolean
    -tIgn : number
    +mainKgs : number
    +pilotKgs : number
    +airKgs : number
    +lambda : number
    +qFire : number
    +unburntKg : number
    +intensity : number
    +pilotFail : boolean
    +flameFail : boolean
    +scanner : number
    +pcvFactor : number
    +supplyLost : boolean
    +ro cfg : BurnerCfg
    +ro fuel : () → ResolvedFuel
    +constructor(cfg: BurnerCfg, fuel: () → ResolvedFuel)
    +«get» pSupply() number
    +«get» pV1() number
    +«get» pV2() number
    +«get» flowNm3h() number
    +«get» firing() boolean
    +step(dt: number, chamberT: number, chamberP: number, airT?: number) GasIn
    +«get» pilotDetected() boolean
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class mod_model_process_burner_burnerSkid["burnerSkid.ts"] {
    <<module>>
    +const B02001_CFG : BurnerSkidCfg
  }
  class mod_model_process_burner_gasValve["gasValve.ts"] {
    <<module>>
    +type GasCharact = 'LINEAR' | 'EQUAL_PCT' | 'QUICK_OPEN' |…
    +gasOpening(ch: GasCharact, x: number, R: ?) number
    +gasFlowCv(cv: number, p1: number, p2: number, rho1: number, rho2: ?, …) number
    +cvSeries(cvs: number[]) number
  }
  class mod_model_process_burner_oilSkid["oilSkid.ts"] {
    <<module>>
    +const B02001_OIL : OilSkidCfg
    +const B04001_OIL : OilSkidCfg
    +liquidFlowCv(cv: number, dp: number, rho: number) number
  }
  class Damper
  <<model_gas>> Damper
  class Damper:::ext
  class GasIn
  <<model_gas>> GasIn
  class GasIn:::ext
  class GasNetwork
  <<model_gas>> GasNetwork
  class GasNetwork:::ext
  class GasNode
  <<model_gas>> GasNode
  class GasNode:::ext
  class MalfunctionDef
  <<model_gas>> MalfunctionDef
  class MalfunctionDef:::ext
  class Malfunctional
  <<model_gas>> Malfunctional
  class Malfunctional:::ext
  class ResolvedFuel
  <<model_thermo>> ResolvedFuel
  class ResolvedFuel:::ext
  class Transmitter
  <<model_thermo>> Transmitter
  class Transmitter:::ext
  FrontBurnerOut --> "1" GasIn : gas
  Malfunctional <|.. BurnerSkid
  BurnerSkid --> "1" BurnerSkidCfg : cfg
  BurnerSkid "1" *-- "1" Flame : burner
  BurnerSkid "1" *-- "4" GasValve : ngFcv, pilotXv, pilotXvB…
  BurnerSkid "1" *-- "2" GasLine : ng, pilot
  BurnerSkid "1" o-- "*" Transmitter : meas
  BurnerSkid ..> ResolvedFuel : use
  BurnerSkid ..> FrontBurnerIn : use
  BurnerSkid ..> FrontBurnerOut : use
  BurnerSkid ..> MalfunctionDef : use
  FlameIn --> "1" ResolvedFuel : fuel
  Malfunctional <|.. Flame
  Flame --> "1" FlameCfg : cfg
  Flame ..> FlameIn : use
  Flame ..> MalfunctionDef : use
  Malfunctional <|.. GasValve
  GasValve --> "1" GasValveCfg : cfg
  GasValve ..> MalfunctionDef : use
  OilBurnerOut --> "1" GasIn : gas
  OilBurnerOut --> "1" ResolvedFuel : fuel
  Malfunctional <|.. OilBurnerSkid
  OilBurnerSkid --> "1" OilSkidCfg : cfg
  OilBurnerSkid "1" *-- "1" Flame : burner
  OilBurnerSkid "1" *-- "8" GasValve : tcv, pilotA, pilotB…
  OilBurnerSkid "1" o-- "*" Transmitter : meas
  OilBurnerSkid ..> ResolvedFuel : use
  OilBurnerSkid ..> OilBurnerIn : use
  OilBurnerSkid ..> OilBurnerOut : use
  OilBurnerSkid ..> MalfunctionDef : use
  Malfunctional <|.. SupportBurner
  SupportBurner "1" *-- "1" GasNetwork : net
  SupportBurner "1" *-- "4" GasNode : sup, v1, v2…
  SupportBurner "1" *-- "5" Damper : hv1, hv2, tv…
  SupportBurner --> "1" BurnerCfg : cfg
  SupportBurner ..> ResolvedFuel : use
  SupportBurner ..> GasIn : use
  SupportBurner ..> MalfunctionDef : use
  mod_model_process_burner_burnerSkid ..> BurnerSkidCfg : instance
  mod_model_process_burner_oilSkid ..> OilSkidCfg : instance
  class BurnerCfg:::iface
  class GasValveCfg:::iface
  class FlameCfg:::iface
  class FlameIn:::iface
  class OilSkidCfg:::iface
  class OilBurnerIn:::iface
  class OilBurnerOut:::iface
  class BurnerSkidCfg:::iface
  class FrontBurnerIn:::iface
  class FrontBurnerOut:::iface
  class mod_model_process_burner_burnerSkid:::mod
  class mod_model_process_burner_gasValve:::mod
  class mod_model_process_burner_oilSkid:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```

## Model · Process – kiln, lansen & voeding

De draaitrommeloven zelf (RotaryKiln, KilnDrive), lansen (LiquidLance), de natte ontslakker (WetAshConveyor) en de vaste voeding (SolidWasteFeed met Cylinder/BinLift, RamFeeder).

```mermaid
classDiagram
  direction TB
  class Cylinder {
    +pos : number
    +cmd : 0 | 1
    +stuck : boolean
    +limitHi : number
    +limitLo : number
    +ro name : string
    +time : number
    +ro hydraulic : boolean
    +constructor(name: string, time: number, init: 0 | 1, hydraulic: boolean)
    +«get» atHi() boolean
    +«get» atLo() boolean
    +step(dt: number, power: number, target?: number) void
  }
  class BinLift {
    +queue : number[]
    +binKg : number
    +binPresent : boolean
    +ro tare : 25
    +ro clamp : Cylinder
    +ro lift : Cylinder
    +ro flap : Cylinder
    +safetyOk : boolean
    -arrive : number
    +ro tag : string
    -wasTipped : boolean
    +constructor(tag: string)
    +«get» weight() number
    +step(dt: number, hyd: number, dump: (kg: number) → void) void
  }
  class FeedCfg {
    <<interface>>
    +hopperMaxKg : number
    +apronMaxKgh : number
    +topVolume : number
    +midVolume : number
    +zoneVolume : number
    +flapTime : number
    +ramTime : number
    +hatchTime : number
    +doorTime : number
    +drumRamTime : number
    +ramIntermediate : number
    +avHatch : number
    +avShort : number
  }
  class SolidWasteFeed {
    +ro tag : 'FEED'
    +ro cfg : FeedCfg
    +apronRun : boolean
    +apronSpeed : number
    +apron2Run : boolean
    +sprayValve : boolean
    +steamChute : boolean
    +steamPusher : boolean
    +pumpA : boolean
    +pumpB : boolean
    +drumConveyor : boolean
    +ro upper : Cylinder[]
    +ro lower : Cylinder[]
    +ro ram : Cylinder
    +ro hatch : Cylinder
    +ro door : Cylinder
    +ro drumRam : Cylinder
    +ro drumLift : Cylinder
    +ramToIntermediate : boolean
    +ro bins : BinLift[]
    +craneAuto : boolean
    +blend : Record~string, number~
    +grabKg : number
    +drumQueue : obj[]
    +drumKgDefault : number
    +drumFuel : string
    +binFuel : string
    +hopper : Mix
    +top : Mix
    +mid : Mix
    +zone : Mix
    +hopperWater : number
    +zoneWater : number
    +drumOnPlatform : obj | null
    +drumAtConveyor : boolean
    -drumConvT : number
    +hydP : number
    +oilT : number
    +chuteT : number
    +fire : number
    +delivered : Mix
    +deliveredWater : number
    +pushes : number
    +totalKg : number
    +kilnFrontT : number
    +ambientT : number
    +bridging : boolean
    +chuteFireMalf : boolean
    +pumpAFail : boolean
    +pumpBFail : boolean
    +coolingLoss : boolean
    +hatchJam : boolean
    +craneStopped : boolean
    +wt01001Fail : boolean
    +bulk : (id: string) → number
    +constructor(cfg: FeedCfg)
    +«get» upperOpen() boolean
    +«get» upperClosed() boolean
    +«get» lowerOpen() boolean
    +«get» lowerClosed() boolean
    +«get» ramRetracted() boolean
    +«get» ramForward() boolean
    +«get» hatchOpen() boolean
    +«get» hatchClosed() boolean
    +«get» doorOpen() boolean
    +«get» doorClosed() boolean
    +«get» drumRamRetracted() boolean
    +«get» drumRamForward() boolean
    +«get» drumLiftTop() boolean
    +«get» drumLiftBottom() boolean
    +«get» drumPresent() boolean
    +«get» drumWeight() number
    -vol(m: Mix) number
    +«get» hopperKg() number
    +«get» topKg() number
    +«get» midKg() number
    +«get» zoneKg() number
    +«get» topLevel() number
    +«get» zoneLevel() number
    +«get» hydPressureOk() boolean
    +«get» airAv() number
    +addDrum(id?: string, kg?: number) void
    +addBin(k: 0 | 1, kg?: number) void
    +step(dt: number) void
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
    +initRunning() void
  }
  class RamCfg {
    <<interface>>
    +chuteVolume : number
    +zoneVolume : number
    +doorTime : number
    +pusherTime : number
    +kilnDoorTime : number
    +intermediate : number
    +beltTau : number
    +avKilnDoor : number
    +avShortCircuit : number
  }
  class RamFeeder {
    +ro tag : 'RAM'
    +ro cfg : RamCfg
    +redlerOk : boolean
    +beltOk : boolean
    +chuteOpenCmd : boolean
    +chuteCloseCmd : boolean
    +pusherOutCmd : boolean
    +pusherInCmd : boolean
    +kilnDoorOpenCmd : boolean
    +kilnDoorCloseCmd : boolean
    +pump1 : boolean
    +pump2 : boolean
    +fireValve : boolean
    +feedKgh : number
    +blend : Record~string, number~
    +belt : Mix
    +chute : Mix
    +zone : Mix
    +chuteWater : number
    +zoneWater : number
    +chuteDoor : number
    +pusher : number
    +kilnDoor : number
    +delivered : Mix
    +deliveredWater : number
    +bulk : (id: string) → number
    +fire : boolean
    -fireT : number
    +bridging : boolean
    +lowOil : boolean
    +pump1Fail : boolean
    +pump2Fail : boolean
    +plantWaterLow : boolean
    +chuteFireMalf : boolean
    +doorJam : boolean
    +constructor(cfg: Partial~RamCfg~)
    +«get» hydraulicPressure() boolean
    -vol(m: Mix, water?: number) number
    +«get» chuteVolume() number
    +«get» zoneMass() number
    +«get» beltMass() number
    +«get» chuteOpen() boolean
    +«get» chuteClosed() boolean
    +«get» pusherRetracted() boolean
    +«get» pusherIntermediate() boolean
    +«get» pusherInserted() boolean
    +«get» kilnDoorOpen() boolean
    +«get» kilnDoorClosed() boolean
    +«get» levelLL() boolean
    +«get» levelH() boolean
    +«get» levelHH() boolean
    +«get» fireDetected() boolean
    +«get» airAv() number
    +«get» plantWaterP() number
    +step(dt: number) void
    +addPackage(fuelId: string, kg: number) void
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class KilnDrive {
    +ro tag : 'KILN.DRIVE'
    +run : [boolean, boolean]
    +speedRef : number
    +running : [boolean, boolean]
    +trip : [boolean, boolean]
    +rpm : number
    +axial : number
    +misalign : number
    +detectFail : [boolean, boolean]
    +load : number
    -tRun : [number, number]
    +ro rpmMax : number
    +ro rampTime : number
    +constructor(rpmMax: number, rampTime: number)
    +step(dt: number, torqueRel: number) void
    +«get» rotation() [boolean, boolean]
    +«get» misalignUpper() boolean
    +«get» misalignLower() boolean
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class KilnCfg {
    <<interface>>
    +D : number
    +L : number
    +slopeDeg : number
    +beta : number
    +Z : number
    +nCells : number
    +rpmMax : number
    +layers : Layer[]
    +bulkOrg : number
    +bulkAsh : number
    +wallSurface : Surface
    +bedSurface : Surface
    +dust : DustCfg
    +flameRef : number
    +hConv : number
    +hContact : number
    +mix : number
    +charA : number
    +charE : number
    +kMass : number
    +surfaceFrac : number
    +devolHeatFrac : number
    +hPyro : number
    +recirc : number[]
  }
  class AshOut {
    <<interface>>
    +ash : number
    +char : number
    +org : number
    +water : number
    +slag : number
    +T : number
    +qChem : number
  }
  class RotaryKiln {
    +ro cfg : KilnCfg
    +ro n : number
    +ro dL : number
    +ro aCross : number
    +ro volume : number
    +ro walls : Wall[]
    +water : Float64Array
    +char : Float64Array
    +ash : Float64Array
    +ashFus : Float64Array
    +slag : Float64Array
    +Tb : Float64Array
    +pools : Map~string, Float64Array~ArrayBufferLike~~
    -vap : Float64Array
    +Tg : Float64Array
    +gas : Vec[]
    -xPrev : Vec[]
    -hPrev : Float64Array
    +O2cell : Float64Array
    +flameFrac : Float64Array
    +epsGas : Float64Array
    +gasOut : Vec
    +hOut : number
    +ashOut : AshOut
    +nRelease : number
    +clRelease : number
    +sRelease : number
    +rpm : number
    +qRx : number
    +qBedChar : number
    +qWallLoss : number
    +qToWall : number
    +hotStopTime : number
    -fill : Float64Array
    -qBedPrev : Float64Array
    -devolHeat : Float64Array
    +ringFactor : number
    +flameFront : number
    +constructor(cfg: Partial~KilnCfg~, t0: number)
    +pool(id: string) Float64Array
    +addSolid(f: ResolvedFuel, kg: number, tIn?: number, cell?: number, poolId?: st…) void
    +cap(i: number) number
    -orgMass(i: number) number
    +bedMass(i: number) number
    +bedVolume(i: number) number
    +«get» holdup() number
    +«get» totalBedMass() number
    +«get» residenceMin() number
    -radOf(n: ArrayLike~number~, flame: number, S?: number) GasRad
    +«get» wallMean() number
    +«get» torque() number
    +step(dt: number, front: GasIn, fuels: FuelLibrary, poolFuel?: (id: string)…) void
    +bedChemical(poolFuel: (id: string) → Reso…) number
    +«get» o2Out() number
    +«get» coOut() number
    +«get» chemOut() number
    +«get» lambdaOut() number
    +setHot(tFront: number, tEnd: number) void
  }
  class LanceCfg {
    <<interface>>
    +tag : string
    +fuelId : string
    +target : 'kiln' | 'scc'
    +maxKgh : number
    +pPumpBarg : number
    +atomizing : boolean
    +pAtomNomBarg? : number
    +density : number
    +strokeTime? : number
    +doubleBlock? : boolean
    +atomMaxNm3h? : number
    +alrNom? : number
    +name? : string
  }
  class LiquidLance {
    +ro tag : string
    +pumpRun : boolean
    +pumpRunning : boolean
    +hvCmd : boolean
    +hvPos : number
    +fvCmd : number
    +fvPos : number
    +atomCmd : boolean
    +hv2Cmd : boolean
    +hv2Pos : number
    +atomXvCmd : boolean
    +atomXvPos : number
    +atomFvCmd : number
    +atomFvPos : number
    +atomNm3h : number
    +atomKgs : number
    +kgs : number
    +pLance : number
    +pAtom : number
    +quality : number
    +plug : number
    +pumpTrip : boolean
    +atomLoss : number
    +tankEmpty : boolean
    -avFv : number
    -avNz : number
    +ro cfg : LanceCfg
    +constructor(cfg: LanceCfg)
    +«get» kgh() number
    +step(dt: number, pChamberPa?: number) void
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class WacCfg {
    <<interface>>
    +area : number
    +span : number
    +sealLevel : number
    +overflow : number
    +makeupM3h : number
    +bypassM3h : number
    +capKgh : number
    +containerKg : number
    +openArea : number
    +ashWater : number
    +avSealMax : number
  }
  class WetAshConveyor {
    +ro tag : 'WAC'
    +ro cfg : WacCfg
    +motorRun : boolean
    +speedRef : number
    +lvCmd : boolean
    +bypass : number
    +replaceContainer : boolean
    +level : number
    +ash : number
    +slag : number
    +container : number
    +T : number
    +running : boolean
    +jammed : boolean
    +steamKgs : number
    +makeupKgs : number
    +qRad : number
    +airAv : number
    +drainLeak : number
    +motorTrip : boolean
    +lvStuck : number
    +radarFail : boolean
    -jamT : number
    +constructor(cfg: Partial~WacCfg~, level0: number)
    +«get» lvOpen() boolean
    +«get» containerFull() boolean
    +«get» rotation() boolean
    +«get» load() number
    +step(dt: number, ashKgs: number, slagKgs: number, ashT: number, tChamber: …) void
    +emptyContainer() void
    +clearJam() void
    +malfunctions() MalfunctionDef[]
    +setMalfunction(id: string, v: number) void
    +getMalfunction(id: string) number
  }
  class mod_model_process_feed_feed["feed.ts"] {
    <<module>>
    +const FEED_DEFAULT : FeedCfg
  }
  class mod_model_process_feed_ram["ram.ts"] {
    <<module>>
    +const RAM_DEFAULT : RamCfg
  }
  class mod_model_process_kiln_kiln["kiln.ts"] {
    <<module>>
    +const KILN_DEFAULT : KilnCfg
    +brunnerResidence(beta: number, Z: number, L: number, slopeDeg: number, rpm: …) number
    +holdingRate(feedM3min: number, tauMin: number, volume: number) number
    +segmentAngle(f: number) number
  }
  class mod_model_process_kiln_wac["wac.ts"] {
    <<module>>
    +const WAC_DEFAULT : WacCfg
  }
  class DustCfg
  <<model_thermo>> DustCfg
  class DustCfg:::ext
  class FuelLibrary
  <<model_thermo>> FuelLibrary
  class FuelLibrary:::ext
  class GasIn
  <<model_gas>> GasIn
  class GasIn:::ext
  class GasRad
  <<model_thermo>> GasRad
  class GasRad:::ext
  class Layer
  <<model_thermo>> Layer
  class Layer:::ext
  class MalfunctionDef
  <<model_gas>> MalfunctionDef
  class MalfunctionDef:::ext
  class Malfunctional
  <<model_gas>> Malfunctional
  class Malfunctional:::ext
  class ResolvedFuel
  <<model_thermo>> ResolvedFuel
  class ResolvedFuel:::ext
  class Wall
  <<model_thermo>> Wall
  class Wall:::ext
  BinLift "1" *-- "3" Cylinder : clamp, lift, flap
  Malfunctional <|.. SolidWasteFeed
  SolidWasteFeed --> "1" FeedCfg : cfg
  SolidWasteFeed "1" *-- "5" Cylinder : ram, hatch, door…
  SolidWasteFeed "1" o-- "*" BinLift : bins
  SolidWasteFeed ..> MalfunctionDef : use
  Malfunctional <|.. RamFeeder
  RamFeeder --> "1" RamCfg : cfg
  RamFeeder ..> MalfunctionDef : use
  Malfunctional <|.. KilnDrive
  KilnDrive ..> MalfunctionDef : use
  KilnCfg --> "*" Layer : layers
  KilnCfg --> "1" DustCfg : dust
  RotaryKiln --> "1" KilnCfg : cfg
  RotaryKiln "1" o-- "*" Wall : walls
  RotaryKiln --> "1" AshOut : ashOut
  RotaryKiln ..> ResolvedFuel : use
  RotaryKiln ..> GasRad : use
  RotaryKiln ..> GasIn : use
  RotaryKiln ..> FuelLibrary : use
  Malfunctional <|.. LiquidLance
  LiquidLance --> "1" LanceCfg : cfg
  LiquidLance ..> MalfunctionDef : use
  Malfunctional <|.. WetAshConveyor
  WetAshConveyor --> "1" WacCfg : cfg
  WetAshConveyor ..> MalfunctionDef : use
  mod_model_process_feed_feed ..> FeedCfg : instance
  mod_model_process_feed_ram ..> RamCfg : instance
  mod_model_process_kiln_kiln ..> KilnCfg : instance
  mod_model_process_kiln_wac ..> WacCfg : instance
  class KilnCfg:::iface
  class AshOut:::iface
  class LanceCfg:::iface
  class RamCfg:::iface
  class WacCfg:::iface
  class FeedCfg:::iface
  class mod_model_process_feed_feed:::mod
  class mod_model_process_feed_ram:::mod
  class mod_model_process_kiln_kiln:::mod
  class mod_model_process_kiln_wac:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```

## Model · Process – installatie (RotaryKilnPlant)

RotaryKilnPlant bundelt alle procesobjecten (kiln, gaszones, gasnetwerk, ventilatoren, kleppen, branders, emissies) en de IO-lijst; BasicControl bevat de lokale PI-regelaars.

```mermaid
classDiagram
  direction TB
  class PI {
    +out : number
    -i : number
    +kp : number
    +ti : number
    +sp : number
    +direct : boolean
    +lo : number
    +hi : number
    +constructor(kp: number, ti: number, sp: number, direct: boolean, lo: number, hi: …)
    +step(pv: number, dt: number) number
    +track(out: number) void
  }
  class BasicControl {
    +enabled : boolean
    +pic2207 : PI
    +pic2317 : PI
    +tic2308 : PI
    +tic2304 : PI
    +fic2214 : PI
    +lambdaKiln : number
    +kcaMin : number
    +kcaMaxCorr : number
    +kcaSp : number
    +qic2321 : PI
    +tic2325 : PI
    +tic2312a : PI
    +tic2304b : PI
    +tic2312b : PI
    +on : obj
    +kilnRpm : number
    +lanceSp : Record~string, number~
    +lanceFic : Record~string, PI~
    +wasteGasFrac : number
    +cycleTime : number
    -ramT : number
    -ramStep : number
    +ramCycles : number
    +burner : Record~'kbu' | 'sbu', obj~
    +ro p : RotaryKilnPlant
    +constructor(p: RotaryKilnPlant)
    +step(dt: number) void
    -burnerStep(k: 'kbu' | 'sbu', base: number, fan: string, tic: PI, pv: number, dt:…) void
    -ramStepFn(dt: number) void
  }
  class GasAnalysis {
    <<interface>>
    +O2 : number
    +CO2 : number
    +N2 : number
    +H2O : number
    +CO : number
    +NO : number
    +NO2 : number
    +SO2 : number
    +HCl : number
    +HF : number
    +NOx : number
    +dryNm3h : number
  }
  class AshAnalysis {
    <<interface>>
    +kgh : number
    +T : number
    +TOC : number
    +LOI : number
    +slag : number
    +comp : Record~AshComponent, number~
    +sources : Record~string, number~
  }
  class Emissions {
    +kiln : GasAnalysis
    +scc : GasAnalysis
    +noKiln : number
    +noScc : number
    +ro ashInv : Map~string, obj~
    +ash : AshAnalysis
    +lastChargeKg : number
    +lastChargeFuel : string
    +lastChargeT : number
    +charges : number
    +chargeKg : number
    +feedKgh : number
    -chargeOpen : boolean
    -chargeMix : Map~string, number~
    +ro CR_MAX : 0.25$
    +ro LFO_NOX : 0.0025$
    +addAsh(f: ResolvedFuel, kg: number, id?: string) void
    +feedTick(dt: number, delivered: Map~string, number~ | Iterable~[string, number…) void
    +update(dt: number, i: obj) void
  }
  class IoPoint {
    <<interface>>
    +tag : string
    +kind : IoKind
    +desc : string
    +unit? : string
    +get : () → number | boolean
    +set? : (v: number | boolean) → void
  }
  class FeedSource {
    <<interface>>
    +delivered : Map~string, number~
    +deliveredWater : number
    +airAv : number
  }
  class FrontBurner {
    <<interface>>
    +step(dt: number, i: obj) obj
  }
  class RotaryKilnPlant {
    +ro ext : obj
    +ro d : Design
    +ro fuels : FuelLibrary
    +t : number
    +ro kiln : RotaryKiln
    +ro dc1 : GasZone
    +ro dc2 : GasZone
    +ro scc : GasZone
    +ro ram : RamFeeder
    +ro wac : WetAshConveyor
    +ro drive : KilnDrive
    +ro kbu : SupportBurner
    +ro sbu : SupportBurner
    +ro lances : LiquidLance[]
    +wasteGas : obj
    +ro net : GasNetwork
    +ro atm : GasNode
    +ro nKiln : GasNode
    +ro nDc : GasNode
    +ro nScc : GasNode
    +ro nIdf : GasNode
    +ro nKca : GasNode
    +ro nSca : GasNode
    +ro nFgr : GasNode
    +ro nFgrSuc : GasNode
    +ro nKbu : GasNode
    +ro nSbu : GasNode
    +ro fKca : Fan
    +ro fSca : Fan
    +ro fFgr : Fan
    +ro fIdf : Fan
    +ro fKbu : Fan
    +ro fSbu : Fan
    +ro fSeal : Fan
    +ro tv2304 : Damper
    +ro hv2313 : Damper
    +ro hv2820 : Damper
    +ro tv2308 : Damper
    +ro tv2312 : Damper
    +ro oSealIn : Opening
    +ro oSealOut : Opening
    +ro oRam : Opening
    +ro oKiln : Opening
    +ro oScaNz : Damper
    +ro xvRelease : Damper
    +ro oSealAir : Opening
    +ro oKbuReg : Damper
    +ro oSbuReg : Damper
    +ro oWac : Opening
    +ro oDcScc : Opening
    +ro oDown : Opening
    +ro sKiln : Source
    +ro sDc : Source
    -fgComp : Vec
    +noseT : number
    +ro acc : obj
    +ro audit : obj
    +thermalInput : number
    +thermalInputAvg : number
    +solidFeedAvg : number
    +ro emis : Emissions
    +ro tx : Map~string, Transmitter~
    +ro sw : Map~string, Switch~
    +ro io : Map~string, IoPoint~
    -dripCache : Map~string, obj~
    +poolFuel : (id: string) → ResolvedFuel
    -trueFns : Map~string, () → number~
    -swFns : Map~string, () → boolean~
    +constructor(design: Design, fuels: FuelSpec[])
    +step(dt: number) void
    -fanHeat(f: Fan) number
    +run(seconds: number, dt?: number, each?: (p: RotaryKilnPlant) →…) void
    +«get» kpi() obj
    -flowNm3h(kgs: number) number
    +«get» fgrNm3h() number
    +«get» holdingRateBrunner() number
    +sccCompliant(minT?: number) boolean
    +«get» ashLOI() number
    +storedEnergy() number
    +resetAudit() void
    +auditError() obj
    +energyBalance() obj
    +preheat(tKilnFront?: number, tKilnEnd?: number, tDc?: number, tScc?: number) void
    -trueValue(tag: string) number
    -addTx(t: Transmitter, fn: () → number) Transmitter
    -addTrio(tags: [string, string, string], desc: string, unit: string, lo: numbe…) void
    -addSw(tag: string, desc: string, fn: () → boolean) void
    -buildInstruments() void
    -updateInstruments(dt: number) void
    -buildIo() void
    +read(tag: string) number | boolean
    +write(tag: string, v: number | boolean) void
    +num(tag: string) number
    +malfunctionables() Malfunctional[]
    +malfunctionList() obj[]
    +setMalfunction(tag: string, id: string, v: number) void
  }
  class mod_model_process_plant_design["design.ts"] {
    <<module>>
    +type Design = typeof DESIGN
    +const DESIGN
  }
  class mod_model_process_plant_emissions["emissions.ts"] {
    <<module>>
    +type AshComponent = (typeof ASH_COMPONENTS)[number]
    +const EMPTY_ANALYSIS : GasAnalysis
    +const ASH_COMPONENTS
    +const ASH_PROFILES : Record~string, Profile~
    +analyse(n: Vec, noKmol: number, no2Frac: ?) GasAnalysis
    +toRefO2(v: number, o2Dry: number, ref: ?) number
  }
  class mod_model_process_plant_modelRuns["modelRuns.ts"] {
    <<module>>
    +coldPlant() obj
    +normalOperation(hours: ?) obj
    +runWith(p: RotaryKilnPlant, c: BasicControl, seconds: number, each:…) void
  }
  class mod_model_process_plant_plant["plant.ts"] {
    <<module>>
    +type IoKind = 'AI' | 'DI' | 'AO' | 'DO'
  }
  class Damper
  <<model_gas>> Damper
  class Damper:::ext
  class Fan
  <<model_gas>> Fan
  class Fan:::ext
  class FuelLibrary
  <<model_thermo>> FuelLibrary
  class FuelLibrary:::ext
  class FuelSpec
  <<model_thermo>> FuelSpec
  class FuelSpec:::ext
  class GasNetwork
  <<model_gas>> GasNetwork
  class GasNetwork:::ext
  class GasNode
  <<model_gas>> GasNode
  class GasNode:::ext
  class GasZone
  <<model_gas>> GasZone
  class GasZone:::ext
  class KilnDrive
  <<model_kiln>> KilnDrive
  class KilnDrive:::ext
  class LiquidLance
  <<model_kiln>> LiquidLance
  class LiquidLance:::ext
  class Malfunctional
  <<model_gas>> Malfunctional
  class Malfunctional:::ext
  class Opening
  <<model_gas>> Opening
  class Opening:::ext
  class RamFeeder
  <<model_kiln>> RamFeeder
  class RamFeeder:::ext
  class ResolvedFuel
  <<model_thermo>> ResolvedFuel
  class ResolvedFuel:::ext
  class RotaryKiln
  <<model_kiln>> RotaryKiln
  class RotaryKiln:::ext
  class Source
  <<model_gas>> Source
  class Source:::ext
  class SupportBurner
  <<model_burner>> SupportBurner
  class SupportBurner:::ext
  class Switch
  <<model_thermo>> Switch
  class Switch:::ext
  class Transmitter
  <<model_thermo>> Transmitter
  class Transmitter:::ext
  class WetAshConveyor
  <<model_kiln>> WetAshConveyor
  class WetAshConveyor:::ext
  BasicControl "1" *-- "*" PI : pic2207, pic2317, tic2308…
  BasicControl "1" o-- "1" RotaryKilnPlant : p
  Emissions --> "2" GasAnalysis : kiln, scc
  Emissions --> "1" AshAnalysis : ash
  Emissions ..> ResolvedFuel : use
  RotaryKilnPlant "1" *-- "1" FuelLibrary : fuels
  RotaryKilnPlant "1" *-- "1" RotaryKiln : kiln
  RotaryKilnPlant "1" *-- "3" GasZone : dc1, dc2, scc
  RotaryKilnPlant "1" *-- "1" RamFeeder : ram
  RotaryKilnPlant "1" *-- "1" WetAshConveyor : wac
  RotaryKilnPlant "1" *-- "1" KilnDrive : drive
  RotaryKilnPlant "1" *-- "2" SupportBurner : kbu, sbu
  RotaryKilnPlant "1" o-- "*" LiquidLance : lances
  RotaryKilnPlant "1" *-- "1" GasNetwork : net
  RotaryKilnPlant "1" *-- "11" GasNode : atm, nKiln, nDc…
  RotaryKilnPlant "1" *-- "7" Fan : fKca, fSca, fFgr…
  RotaryKilnPlant "1" *-- "9" Damper : tv2304, hv2313, hv2820…
  RotaryKilnPlant "1" *-- "8" Opening : oSealIn, oSealOut, oRam…
  RotaryKilnPlant "1" *-- "2" Source : sKiln, sDc
  RotaryKilnPlant "1" *-- "1" Emissions : emis
  RotaryKilnPlant "1" o-- "*" Transmitter : tx
  RotaryKilnPlant "1" o-- "*" Switch : sw
  RotaryKilnPlant --> "*" IoPoint : io
  RotaryKilnPlant ..> FuelSpec : use
  RotaryKilnPlant ..> Malfunctional : use
  RotaryKilnPlant ..> ResolvedFuel : use
  mod_model_process_plant_emissions ..> GasAnalysis : returns
  mod_model_process_plant_modelRuns ..> RotaryKilnPlant : create
  mod_model_process_plant_modelRuns ..> BasicControl : create
  class GasAnalysis:::iface
  class AshAnalysis:::iface
  class IoPoint:::iface
  class FeedSource:::iface
  class FrontBurner:::iface
  class mod_model_process_plant_design:::mod
  class mod_model_process_plant_emissions:::mod
  class mod_model_process_plant_modelRuns:::mod
  class mod_model_process_plant_plant:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```

## Controller

De controllerlaag koppelt DCS-modules aan het procesmodel. buildKilnWorld maakt Plant, RotaryKilnPlant en de units (BurnerUnit ×2, SccUnit, LanceUnit, AnalyserUnit) aan; dcsKit is de fabriek voor AI/DC/PID/EM. Simulator houdt de wereld bij en laat de tijd lopen.

```mermaid
classDiagram
  direction TB
  class AnalyserSet {
    <<interface>>
    +id : 'kiln' | 'scc'
    +qt : string
    +title : string
    +tags : Record~AnalyserKey, string~
  }
  class AnalyserUnit {
    <<interface>>
    +modules : string[]
    +pre(dt: number) void
  }
  class BurnerUnitOpts {
    <<interface>>
    +plant : Plant
    +k : RotaryKilnPlant
    +skid : OilBurnerSkid
    +n : '05' | '06'
    +unit : string
    +fanUnit : string
    +fan : Fan
    +fanIo : string
    +damper : Damper
    +airTag : string
    +seqCfg : BurnerSeqCfg
    +seqTag : string
    +chamber : obj
    +airFlow : () → number
    +purgeFlow? : () → number
    +blowerExtra? : () → boolean
    +demand : () → number
    +airForceToBurner : boolean
    +trips? : obj[]
  }
  class BurnerUnit {
    <<interface>>
    +n : '05' | '06'
    +unit : string
    +skid : OilBurnerSkid
    +seq : BurnerSequence
    +io : BurnerIo
    +mFan : DiscreteDevice
    +sic : Pid
    +picas : Pid
    +ficasAir : Pid
    +ficasClean : Pid
    +ficasPilot : Pid
    +bmsValves : [DiscreteDevice, GasValve, keyof BurnerIo['ou…
    +aux : obj
    +ais : Record~string, AnalogInput~
    +modules : string[]
    +fanModules : string[]
    +pre(dt: number) void
    +post() void
    +airNm3h() number
    +lambda() number
  }
  class DcsKit {
    <<interface>>
    +ai(tag: string, desc: string, unit: string, eu: string, lo: number, hi: …) AnalogInput
    +dc(tag: string, desc: string, unit: string, kind: 'VALVE' | 'MOTOR', c: …) DiscreteDevice
    +cond(d: DiscreteDevice, id: string, text: string, blocking: () → boolean) void
    +pid(tag: string, desc: string, unit: string, eu: string, lo: number, hi: …) Pid
    +em(tag: string, desc: string, unit: string, cmds: Record~string, EmStep[…) EquipmentModule
  }
  class KilnWorld {
    <<interface>>
    +plant : Plant
    +k : RotaryKilnPlant
    +bc : BasicControl
    +feed : SolidWasteFeed
    +rk : BurnerUnit
    +scc : BurnerUnit
    +sccu : SccUnit
    +lances : LanceUnit[]
    +seq : BurnerSequence
    +io : BurnerIo
    +esd : obj
    +feedAuto : obj
    +notes : Record~string, number | boolean~
    +feedBlockReason(hardOnly?: boolean) string | null
  }
  class LanceLine {
    <<interface>>
    +id : string
    +lance : string
    +name : string
    +pid : '0003' | '0005' | '0006'
    +lanceObj : LiquidLance
    +tags : obj
    +atom? : obj
    +em : string
    +permissive : () → string | null
    +casSp : () → number
    +eStop : () → boolean
  }
  class LanceUnit {
    <<interface>>
    +line : LanceLine
    +xvA : DiscreteDevice
    +xvB : DiscreteDevice
    +fica : Pid
    +atomXv? : DiscreteDevice
    +atomFic? : Pid
    +em : LanceSequence
    +partner? : LanceUnit
    +modules : string[]
    +atomReq() boolean
    +inService() boolean
    +pre(dt?: number) void
    +post() void
  }
  class SccUnit {
    <<interface>>
    +ticas : Pid
    +tics : Pid
    +tic04 : Pid
    +sic04 : Pid
    +aic04 : Pid
    +sicWac : Pid
    +mFan : DiscreteDevice
    +mWac : DiscreteDevice
    +xvRelease : DiscreteDevice
    +xvWater : DiscreteDevice
    +tia04002 : AnalogInput[]
    +release : obj
    +units : obj
    +sccTemp() obj
    +kilnOutTemp() obj
    +tChamberHH() boolean
    +sccHH() boolean
    +pre(dt: number) void
    +post() void
  }
  class Simulator {
    +world : KilnWorld
    +speed : number
    +paused : boolean
    +ro frameMs : 100
    -timer : ReturnType~typeof setInterval~ | null
    +constructor(state: PlantState)
    +load(state: PlantState) KilnWorld
    +setWorld(w: KilnWorld) void
    +«get» maxStep() number
    +advance(realDt: number) void
    +start(onFrame: () → void) void
    +stop() void
  }
  class mod_controller_analyzerUnit["analyzerUnit.ts"] {
    <<module>>
    +type AnalyserKey = (typeof ANALYSER_KEYS)[number]
    +const ANALYSER_KEYS
    +const ANALYSERS : AnalyserSet[]
    +buildAnalysers(plant: Plant, k: ProcessPlant, unit: string) AnalyserUnit
  }
  class mod_controller_burnerUnit["burnerUnit.ts"] {
    <<module>>
    +const LAMBDA_BURNER
    +buildBurnerUnit(o: BurnerUnitOpts) BurnerUnit
  }
  class mod_controller_dcsKit["dcsKit.ts"] {
    <<module>>
    +const VALVE_CFG : DiscreteCfg
    +const VENT_CFG : DiscreteCfg
    +const MOTOR_CFG : DiscreteCfg
    +const IGN_CFG : DiscreteCfg
    +const CYL_CFG : DiscreteCfg
    +const RAM_CFG : DiscreteCfg
    +const LIFT_CFG : DiscreteCfg
    +const CLAMP_CFG : DiscreteCfg
    +const med3
    +const W
    +dcsKit(plant: Plant) DcsKit
  }
  class mod_controller_kilnWorld["kilnWorld.ts"] {
    <<module>>
    +const LAMBDA_WASTE
    +const AIR_EXTRA_MAX
    +const AIR_MIN
    +const FIC_SPLIT
    +const FAN_MIN
    +const KILN_SEQ_CFG : BurnerSeqCfg
    +const SCC_SEQ_CFG : BurnerSeqCfg
    +const PLANT_LANCES : LanceCfg[]
    +const PLANT_DESIGN : Design
    +buildKilnWorld(state: 'cold' | 'hot') KilnWorld
    +resetAis(w: KilnWorld) void
    +initColdKiln(w: KilnWorld) void
    +initHotKiln(w: KilnWorld, settleS: ?) void
  }
  class mod_controller_lanceUnit["lanceUnit.ts"] {
    <<module>>
    +buildLanceUnit(plant: Plant, L: LanceLine, shared: LanceUnit) LanceUnit
  }
  class mod_controller_sccUnit["sccUnit.ts"] {
    <<module>>
    +buildSccUnit(plant: Plant, k: RotaryKilnPlant, o: obj) SccUnit
  }
  class mod_controller_simulator["simulator.ts"] {
    <<module>>
    +type PlantState = 'cold' | 'hot'
  }
  class AnalogInput
  <<model_control>> AnalogInput
  class AnalogInput:::ext
  class BasicControl
  <<model_plant>> BasicControl
  class BasicControl:::ext
  class BurnerIo
  <<model_control>> BurnerIo
  class BurnerIo:::ext
  class BurnerSeqCfg
  <<model_control>> BurnerSeqCfg
  class BurnerSeqCfg:::ext
  class BurnerSequence
  <<model_control>> BurnerSequence
  class BurnerSequence:::ext
  class Damper
  <<model_gas>> Damper
  class Damper:::ext
  class DiscreteCfg
  <<model_control>> DiscreteCfg
  class DiscreteCfg:::ext
  class DiscreteDevice
  <<model_control>> DiscreteDevice
  class DiscreteDevice:::ext
  class EmStep
  <<model_control>> EmStep
  class EmStep:::ext
  class EquipmentModule
  <<model_control>> EquipmentModule
  class EquipmentModule:::ext
  class Fan
  <<model_gas>> Fan
  class Fan:::ext
  class GasValve
  <<model_burner>> GasValve
  class GasValve:::ext
  class LanceCfg
  <<model_kiln>> LanceCfg
  class LanceCfg:::ext
  class LanceSequence
  <<model_control>> LanceSequence
  class LanceSequence:::ext
  class LimitSpec
  <<model_control>> LimitSpec
  class LimitSpec:::ext
  class LiquidLance
  <<model_kiln>> LiquidLance
  class LiquidLance:::ext
  class OilBurnerSkid
  <<model_burner>> OilBurnerSkid
  class OilBurnerSkid:::ext
  class Pid
  <<model_control>> Pid
  class Pid:::ext
  class Plant
  <<model_control>> Plant
  class Plant:::ext
  class RotaryKilnPlant
  <<model_plant>> RotaryKilnPlant
  class RotaryKilnPlant:::ext
  class SolidWasteFeed
  <<model_kiln>> SolidWasteFeed
  class SolidWasteFeed:::ext
  BurnerUnitOpts "1" o-- "1" Plant : plant
  BurnerUnitOpts "1" o-- "1" RotaryKilnPlant : k
  BurnerUnitOpts "1" o-- "1" OilBurnerSkid : skid
  BurnerUnitOpts "1" o-- "1" Fan : fan
  BurnerUnitOpts "1" o-- "1" Damper : damper
  BurnerUnitOpts --> "1" BurnerSeqCfg : seqCfg
  BurnerUnit "1" o-- "1" OilBurnerSkid : skid
  BurnerUnit "1" *-- "1" BurnerSequence : seq
  BurnerUnit --> "*" BurnerIo : io, bmsValves
  BurnerUnit "1" o-- "*" DiscreteDevice : mFan, bmsValves
  BurnerUnit "1" o-- "5" Pid : sic, picas, ficasAir…
  BurnerUnit "1" o-- "*" GasValve : bmsValves
  BurnerUnit "1" o-- "*" AnalogInput : ais
  DcsKit ..> LimitSpec : use
  DcsKit ..> AnalogInput : use
  DcsKit ..> DiscreteCfg : use
  DcsKit ..> DiscreteDevice : use
  DcsKit ..> Pid : use
  DcsKit ..> EmStep : use
  DcsKit ..> EquipmentModule : use
  KilnWorld "1" *-- "1" Plant : plant
  KilnWorld "1" *-- "1" RotaryKilnPlant : k
  KilnWorld "1" *-- "1" BasicControl : bc
  KilnWorld "1" *-- "1" SolidWasteFeed : feed
  KilnWorld "1" *-- "2" BurnerUnit : rk, scc
  KilnWorld "1" *-- "1" SccUnit : sccu
  KilnWorld "1" *-- "*" LanceUnit : lances
  KilnWorld "1" o-- "1" BurnerSequence : seq
  KilnWorld --> "1" BurnerIo : io
  LanceLine "1" o-- "1" LiquidLance : lanceObj
  LanceUnit --> "1" LanceLine : line
  LanceUnit "1" o-- "3" DiscreteDevice : xvA, xvB, atomXv
  LanceUnit "1" o-- "2" Pid : fica, atomFic
  LanceUnit "1" *-- "1" LanceSequence : em
  SccUnit "1" o-- "6" Pid : ticas, tics, tic04…
  SccUnit "1" o-- "4" DiscreteDevice : mFan, mWac, xvRelease…
  SccUnit "1" o-- "*" AnalogInput : tia04002
  Simulator "1" *-- "1" KilnWorld : world
  mod_controller_analyzerUnit ..> AnalogInput : create
  mod_controller_analyzerUnit ..> AnalyserUnit : returns
  mod_controller_analyzerUnit ..> Plant : use
  mod_controller_analyzerUnit ..> AnalyserSet : instance
  mod_controller_burnerUnit ..> BurnerSequence : create
  mod_controller_burnerUnit ..> BurnerUnit : returns
  mod_controller_burnerUnit ..> BurnerUnitOpts : use
  mod_controller_dcsKit ..> AnalogInput : create
  mod_controller_dcsKit ..> DiscreteDevice : create
  mod_controller_dcsKit ..> Pid : create
  mod_controller_dcsKit ..> EquipmentModule : create
  mod_controller_dcsKit ..> DcsKit : returns
  mod_controller_dcsKit ..> Plant : use
  mod_controller_dcsKit ..> DiscreteCfg : instance
  mod_controller_kilnWorld ..> Plant : create
  mod_controller_kilnWorld ..> RotaryKilnPlant : create
  mod_controller_kilnWorld ..> BasicControl : create
  mod_controller_kilnWorld ..> OilBurnerSkid : create
  mod_controller_kilnWorld ..> SolidWasteFeed : create
  mod_controller_kilnWorld ..> KilnWorld : returns
  mod_controller_kilnWorld ..> BurnerSeqCfg : instance
  mod_controller_kilnWorld ..> LanceCfg : instance
  mod_controller_lanceUnit ..> LanceSequence : create
  mod_controller_lanceUnit ..> LanceUnit : returns
  mod_controller_lanceUnit ..> Plant : use
  mod_controller_lanceUnit ..> LanceLine : use
  mod_controller_sccUnit ..> SccUnit : returns
  mod_controller_sccUnit ..> Plant : use
  mod_controller_sccUnit ..> RotaryKilnPlant : use
  class DcsKit:::iface
  class BurnerUnitOpts:::iface
  class BurnerUnit:::iface
  class LanceLine:::iface
  class LanceUnit:::iface
  class AnalyserSet:::iface
  class AnalyserUnit:::iface
  class SccUnit:::iface
  class KilnWorld:::iface
  class mod_controller_analyzerUnit:::mod
  class mod_controller_burnerUnit:::mod
  class mod_controller_dcsKit:::mod
  class mod_controller_kilnWorld:::mod
  class mod_controller_lanceUnit:::mod
  class mod_controller_sccUnit:::mod
  class mod_controller_simulator:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```

## View · kern (App, vensters, alarmen, trends)

De applicatie: App (toolbar, navigatie, displays, faceplates), WindowManager met View-vensters, alarmbanner en -lijst, trends, hoorn, en de panelen voor scenario's, gids en brandstoffen.

```mermaid
classDiagram
  direction TB
  class Row {
    <<interface>>
    +tr : HTMLTableRowElement
    +cells : Map~Col, HTMLElement~
    +id : string
  }
  class AlarmTable {
    +ro el : HTMLElement
    +selected : string | null
    -body : HTMLTableSectionElement
    -rows : Map~string, Row~
    -empty : HTMLTableRowElement
    -app : App
    -getList : () → AlarmState[]
    -cols : Col[]
    -opts : obj
    +constructor(app: App, getList: () → AlarmState[], cols: Col[], opts: obj)
    +«get» current() AlarmState | null
    -makeRow(a: AlarmState) Row
    +refresh() void
    -cellText(c: Col, a: AlarmState) string
  }
  class AlarmBanner {
    +ro el : HTMLElement
    -pills : obj[]
    -items : (BannerItem | null)[]
    -ackBtn : HTMLButtonElement
    -silenceBtn : HTMLButtonElement
    -hornBtn : HTMLButtonElement
    -tip : HTMLElement
    -nodeBtn : HTMLElement
    -flagsEl : HTMLElement
    -moreEl : HTMLElement
    -cells : HTMLElement[]
    -toggles : Record~'help' | 'faceplate' | 'primary', HTML…
    -app : App
    +constructor(app: App)
    -showTip(i: number, anchor: HTMLElement) void
    -click(i: number) void
    +refresh() void
  }
  class ListState {
    <<interface>>
    +prio : 'ALL' | Priority
    +type : 'ALL' | AlarmType
    +mins : number
    +area : string
    +sort : 'RANK' | 'TIME' | 'CHANGE' | 'ID'
  }
  class App {
    +ro root : HTMLElement
    +ro sim : Simulator
    +role : Role
    +scenario : ScenarioEngine | null
    -guide : obj | null
    +ro flags : Set~string~
    +ro directAccess : obj
    -wm : WindowManager
    -banner : AlarmBanner
    -horn : Horn
    -gems : Gem[]
    -watchTags : Set~string~
    -clockEl : HTMLElement
    -watchBody : HTMLElement
    -instructorDrawer : HTMLElement
    -instructorBtn? : HTMLElement
    -graphic : DisplayInstance | null
    -graphicHost : HTMLElement
    -workspaceEl : HTMLElement
    -watchBox : HTMLElement
    -userEl : HTMLElement
    -dtEl : HTMLElement
    -tabsEl : HTMLElement
    -tabEls : Map~string, obj~
    +theme : 'silver' | 'night'
    +displayId : string
    -navHistory : string[]
    -navPos : number
    +«get» cat() KilnWorld
    +«get» speed() number
    +«get» paused() boolean
    +constructor(container: HTMLElement)
    +«get» plant() Plant
    +«get» alarms() AlarmManager
    +plantOfUnit(unit?: string) Plant | undefined
    +can(_p: Privilege) boolean
    +«get» isInstructor() boolean
    +logInstructor(param: string, value: string | number | bool…) void
    -setRole(role: Role) boolean
    +flag(name: string) void
    +startScenario(id: string) void
    +stopScenario() void
    +openFuelEditor(start?: string) void
    +openScenarioPanel() void
    +loadScenario(state?: 'cold' | 'hot') void
    -renderShell() void
    -buildTabs() void
    -toolsMenu(e: MouseEvent) void
    +setTheme(t: 'silver' | 'night') void
    -searchModule() void
    +showDisplay(id: string, record?: boolean) void
    -navUp() void
    -navBack() void
    -navForward() void
    -renderWatchArea() void
    -buildInstructorDrawer() HTMLElement
    +openFaceplate(tag: string) void
    +openDetail(tag: string) void
    +openUnit(unit: string) void
    +openAlarmList(preset?: obj) void
    +openAreaFilter() void
    +openDiagnostics() void
    +openTrendGroups(id?: string) void
    +openPhv(opts?: obj) void
    +openAlarmHelp(id: string) void
    +openAlarmTarget(id: string) void
    +gotoModule(tag: string) void
    +gemMenu(tag: string, x: number, y: number) void
    -startLoop() void
    +refresh() void
    +unlockAudio() void
  }
  class MenuItem {
    <<interface>>
    +label : string
    +onClick : () → void
    +disabled? : boolean
  }
  class NumField {
    +ro el : HTMLInputElement
    -get : () → number
    -commit : (v: number) → void
    -opts : obj
    +constructor(get: () → number, commit: (v: number) → void, opts: obj)
    +refresh() void
  }
  class FaceplateDef {
    <<interface>>
    +title : string
    +view : View
    +w? : number
  }
  class Horn {
    -ctx : AudioContext | null
    -timer : number | null
    -last : number
    +priority : Priority | null
    +sounding : boolean
    +unlock() void
    +set(sounding: boolean, priority: Priority | null) void
    -beep(freq: number, dur: number) void
    -tick() void
  }
  class TrendChart {
    +ro el : HTMLElement
    -canvas : HTMLCanvasElement
    -ro : ResizeObserver
    +span : number
    -axes : boolean
    +scales : Record~string, [number, number]~
    +dashed : Set~string~
    -app : App
    +paths : string[]
    +constructor(app: App, paths: string[], opts: obj, [number, number]~; dashed?: Set…)
    +draw() void
    +dispose() void
  }
  class Pen {
    <<interface>>
    +tag : string
    +kind : 'AI' | 'PV' | 'SP' | 'OUT'
    +label : string
    +lo : number
    +hi : number
  }
  class TrendGroup {
    <<interface>>
    +id : string
    +title : string
    +note : string
    +span : number
    +pens : Pen[]
  }
  class View {
    <<interface>>
    +el : HTMLElement
    +refresh() void
    +dispose() void
  }
  class WinOpts {
    <<interface>>
    +key : string
    +title : string
    +view : View
    +x? : number
    +y? : number
    +w? : number
    +hgt? : number
    +onClose? : () → void
  }
  class Win {
    <<interface>>
    +el : HTMLElement
    +view : View
    +onClose? : () → void
  }
  class WindowManager {
    +ro el : HTMLDivElement
    -wins : Map~string, Win~
    -z : number
    -spawn : number
    +has(key: string) boolean
    +open(o: WinOpts) View
    -focus(el: HTMLElement) void
    -drag(el: HTMLElement, handle: HTMLElement) void
    +close(key: string) void
    +closeAll() void
    +refresh() void
  }
  class mod_view_alarmUi["alarmUi.ts"] {
    <<module>>
    +type Col = 'ack' | 'time' | 'unit' | 'module' | 'd…
    +const pClass
    +const ICON : Record~Priority, string~
    +ackSymbol(a: AlarmState) string
    +buildAlarmList(app: App, preset: Partial~ListState~) View
    +buildAreaFilter(app: App) View
    +buildAlarmHelp(app: App, id: string) View
    +buildUnitFaceplate(app: App, unit: string) View
    +buildDiagnostics(app: App) View
  }
  class mod_view_app["app.ts"] {
    <<module>>
    +type Role = 'OPERATOR' | 'SUPERVISOR' | 'INSTRUCTOR'
    +type Privilege = 'shelve' | 'areafilter' | 'helpedit' | …
  }
  class mod_view_config["config.ts"] {
    <<module>>
    +const CREDENTIALS
  }
  class mod_view_dom["dom.ts"] {
    <<module>>
    +type Child = Node | string | number | null | undefin…
    +const fmt
    +h(tag: K, attrs: Attrs, kids: Child[]) HTMLElementTagNameMap[K]
    +s(tag: string, attrs: Attrs, kids: Child[]) SVGElement
    +clear(el: Element) void
    +showMenu(x: number, y: number, items: MenuItem[]) void
    +hideMenu() void
    +toast(text: string, kind: 'info' | 'error') void
    +confirmButton(label: string, title: string, action: () → void, opts: obj) HTMLButtonElement
    +makeStage(w: number, ht: number) obj
  }
  class mod_view_faceplates["faceplates.ts"] {
    <<module>>
    +buildFaceplate(app: App, tag: string) FaceplateDef | null
    +buildMotorDetail(app: App, tag: string) View
    +buildPidDetail(app: App, tag: string) View
  }
  class mod_view_fuelEditor["fuelEditor.ts"] {
    <<module>>
    +buildFuelEditor(app: App, start: string) View
  }
  class mod_view_guidePanel["guidePanel.ts"] {
    <<module>>
    +readTag(app: App, tag: string) string
    +buildGuide(app: App) obj
  }
  class mod_view_icons["icons.ts"] {
    <<module>>
    +const ICONS : Record~string, string~
  }
  class mod_view_scenarioPanel["scenarioPanel.ts"] {
    <<module>>
    +buildScenarioPanel(app: App) View
  }
  class mod_view_trend["trend.ts"] {
    <<module>>
    +const COLORS
    +penPaths(app: App, moduleTag: string) string[]
    +buildPhv(app: App, presetModule: string) View
  }
  class mod_view_trendGroups["trendGroups.ts"] {
    <<module>>
    +const penPath
    +const TREND_GROUPS : TrendGroup[]
    +buildTrendGroups(app: App, start: ?) View
  }
  class AlarmManager
  <<model_control>> AlarmManager
  class AlarmManager:::ext
  class AlarmState
  <<model_control>> AlarmState
  class AlarmState:::ext
  class BannerItem
  <<model_control>> BannerItem
  class BannerItem:::ext
  class DisplayInstance
  <<view_displays>> DisplayInstance
  class DisplayInstance:::ext
  class Gem
  <<view_displays>> Gem
  class Gem:::ext
  class KilnWorld
  <<controller>> KilnWorld
  class KilnWorld:::ext
  class Plant
  <<model_control>> Plant
  class Plant:::ext
  class ScenarioEngine
  <<training>> ScenarioEngine
  class ScenarioEngine:::ext
  class Simulator
  <<controller>> Simulator
  class Simulator:::ext
  View <|.. AlarmTable
  AlarmTable "1" *-- "*" Row : rows
  AlarmTable "1" o-- "1" App : app
  AlarmTable ..> AlarmState : use
  View <|.. AlarmBanner
  AlarmBanner --> "*" BannerItem : items
  AlarmBanner "1" o-- "1" App : app
  App "1" *-- "1" Simulator : sim
  App "1" o-- "1" ScenarioEngine : scenario
  App "1" *-- "1" WindowManager : wm
  App "1" o-- "1" AlarmBanner : banner
  App "1" *-- "1" Horn : horn
  App --> "*" Gem : gems
  App --> "1" DisplayInstance : graphic
  App ..> KilnWorld : use
  App ..> Plant : use
  App ..> AlarmManager : use
  FaceplateDef "1" *-- "1" View : view
  TrendChart "1" o-- "1" App : app
  TrendGroup --> "*" Pen : pens
  WinOpts --> "1" View : view
  Win --> "1" View : view
  WindowManager "1" *-- "*" Win : wins
  WindowManager ..> WinOpts : use
  WindowManager ..> View : use
  mod_view_alarmUi ..> AlarmState : use
  mod_view_alarmUi ..> AlarmTable : create
  mod_view_alarmUi ..> View : returns
  mod_view_alarmUi ..> App : use
  mod_view_alarmUi ..> ListState : use
  mod_view_dom ..> MenuItem : use
  mod_view_faceplates ..> FaceplateDef : returns
  mod_view_faceplates ..> App : use
  mod_view_faceplates ..> View : returns
  mod_view_fuelEditor ..> View : returns
  mod_view_fuelEditor ..> App : use
  mod_view_guidePanel ..> App : use
  mod_view_scenarioPanel ..> View : returns
  mod_view_scenarioPanel ..> App : use
  mod_view_trend ..> App : use
  mod_view_trend ..> TrendChart : create
  mod_view_trend ..> View : returns
  mod_view_trendGroups ..> TrendChart : create
  mod_view_trendGroups ..> View : returns
  mod_view_trendGroups ..> App : use
  mod_view_trendGroups ..> TrendGroup : instance
  class MenuItem:::iface
  class View:::iface
  class WinOpts:::iface
  class Win:::iface
  class Row:::iface
  class ListState:::iface
  class FaceplateDef:::iface
  class Pen:::iface
  class TrendGroup:::iface
  class mod_view_alarmUi:::mod
  class mod_view_app:::mod
  class mod_view_config:::mod
  class mod_view_dom:::mod
  class mod_view_faceplates:::mod
  class mod_view_fuelEditor:::mod
  class mod_view_guidePanel:::mod
  class mod_view_icons:::mod
  class mod_view_scenarioPanel:::mod
  class mod_view_trend:::mod
  class mod_view_trendGroups:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```

## View · displays & GEM's

Displays zijn functies die een DisplayInstance bouwen uit GEM's (aiGem, valveGem, pidGem, …) en tekenhulpen (draw.ts). DISPLAYS in displays.ts is het register met het hiërarchieniveau (L1–L4).

```mermaid
classDiagram
  direction LR
  class DisplayInstance {
    <<interface>>
    +el : HTMLElement
    +gems : Gem[]
    +update() void
    +dispose() void
  }
  class DisplayDef {
    <<interface>>
    +id : string
    +nav : string
    +title : string
    +revisions : string[]
    +unit? : string
    +units? : string[]
    +level : 1 | 2 | 3 | 4
    +parent? : string
    +build(app: App) DisplayInstance
  }
  class Gem {
    <<interface>>
    +el : HTMLElement
    +refresh() void
  }
  class LanceRowDef {
    <<interface>>
    +id : string
    +area : string
    +from : string
    +to : string
    +cool : string
    +conns : [string, string][]
  }
  class mod_view_analysisDisplay["analysisDisplay.ts"] {
    <<module>>
    +const analysisDisplay : DisplayDef
  }
  class mod_view_bmsDisplay["bmsDisplay.ts"] {
    <<module>>
    +const bmsDisplay
    +const bmsSccDisplay
    +makeBmsDisplay(which: 'rk' | 'scc') DisplayDef
  }
  class mod_view_displays["displays.ts"] {
    <<module>>
    +const DISPLAYS : DisplayDef[]
    +const DISPLAY_SET
    +const displayChildren
  }
  class mod_view_draw["draw.ts"] {
    <<module>>
    +const pts
    +const sig
    +const text
    +const title
    +const fmtT
    +line(p: number[], cls: ?, arrow: ?) SVGElement
    +area(x: number, y: number, w: number, ht: number, label: string) SVGElement
    +connector(app: App, x: number, y: number, w: number, label: string, t…) SVGElement
    +heat(tC: number) string
    +valueBox(x: number, y: number, w: number, label: string, get: () → s…) obj
    +panel(x: number, y: number, w: number, ht: number, head: string, …) HTMLElement
    +lamp(textStr: string) obj
    +bar(w: number, lo: number, hi: number, marks: obj[]) obj
  }
  class mod_view_gems["gems.ts"] {
    <<module>>
    +type MachineKind = 'pump' | 'fan' | 'motor'
    +type FlowDir = 'right' | 'left' | 'up' | 'down'
    +base(app: App, tag: string, cls: string, x: number, y: number, w…) obj
    +aiGem(app: App, tag: string, x: number, y: number) Gem
    +valveGem(app: App, tag: string, x: number, y: number, opts: obj) Gem
    +motorGem(app: App, tag: string, x: number, y: number, kind: MachineK…) Gem
    +lineMachineGem(app: App, tag: string, cx: number, cy: number, kind: 'pump'…) Gem
    +pidGem(app: App, tag: string, x: number, y: number) Gem
    +selectorGem(app: App, tag: string, x: number, y: number, branches: [str…) Gem
    +controlValveGem(app: App, tag: string, x: number, y: number, opts: obj) Gem
    +emGem(app: App, tag: string, x: number, y: number) Gem
    +lineValveGem(app: App, tag: string, cx: number, cy: number, vertical: bo…) Gem
    +lineControlValveGem(app: App, ref: string, cx: number, cy: number, vertical: bo…) Gem
  }
  class mod_view_homeDisplay["homeDisplay.ts"] {
    <<module>>
    +const homeDisplay : DisplayDef
  }
  class mod_view_kilnDisplays["kilnDisplays.ts"] {
    <<module>>
    +const feedDisplay : DisplayDef
    +const kilnDisplay : DisplayDef
    +seqGem(app: App, x: number, y: number, w: ?, which: 'rk' | 'scc') Gem
    +zs(tag: string, x: number, y: number, get: () → boolean, tip: …) Gem
  }
  class mod_view_lanceSeqDisplay["lanceSeqDisplay.ts"] {
    <<module>>
    +const LANCE_SEQ_DISPLAYS : DisplayDef[]
    +makeLanceSeqDisplay(lineId: string, parent: string) DisplayDef
  }
  class mod_view_pidDisplays["pidDisplays.ts"] {
    <<module>>
    +const lancesDisplay
    +const rkLancesDisplay
    +const sccLancesDisplay
    +const sccDisplay : DisplayDef
    +const rkBurnerDisplay
    +const sccBurnerDisplay
  }
  class App
  <<view_core>> App
  class App:::ext
  DisplayInstance --> "*" Gem : gems
  DisplayDef ..> App : use
  DisplayDef ..> DisplayInstance : use
  mod_view_analysisDisplay ..> DisplayDef : instance
  mod_view_bmsDisplay ..> DisplayDef : returns
  mod_view_displays ..> DisplayDef : instance
  mod_view_draw ..> App : use
  mod_view_gems ..> App : use
  mod_view_gems ..> Gem : returns
  mod_view_homeDisplay ..> DisplayDef : instance
  mod_view_kilnDisplays ..> Gem : returns
  mod_view_kilnDisplays ..> App : use
  mod_view_kilnDisplays ..> DisplayDef : instance
  mod_view_lanceSeqDisplay ..> DisplayDef : returns
  mod_view_pidDisplays ..> DisplayDef : instance
  class Gem:::iface
  class LanceRowDef:::iface
  class DisplayInstance:::iface
  class DisplayDef:::iface
  class mod_view_analysisDisplay:::mod
  class mod_view_bmsDisplay:::mod
  class mod_view_displays:::mod
  class mod_view_draw:::mod
  class mod_view_gems:::mod
  class mod_view_homeDisplay:::mod
  class mod_view_kilnDisplays:::mod
  class mod_view_lanceSeqDisplay:::mod
  class mod_view_pidDisplays:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```

## Training

ScenarioEngine voert een ScenarioDef uit: tijdlijn met gebeurtenissen, verwachte acties met controle, strafpunten en een stapsgewijze gids. library.ts bevat de scenario's, alarmHelp.ts de alarmhulp.

```mermaid
classDiagram
  direction TB
  class AlarmHelp {
    <<interface>>
    +description : string
    +probableCause : string
    +consequence : string
    +action : string
    +design : string
    +responseTime : string
  }
  class TimelineEvent {
    <<interface>>
    +at : number
    +ramp? : number
    +label : string
    +apply : (t: World, frac: number) → void
  }
  class ExpectedAction {
    <<interface>>
    +id : string
    +text : string
    +hint : string
    +from : number
    +until : number
    +points : number
    +check : (t: World, e?: ScenarioEngine) → boolean
    +why : string
  }
  class Penalty {
    <<interface>>
    +id : string
    +text : string
    +points : number
    +check : (t: World) → boolean
  }
  class GuideStep {
    <<interface>>
    +id : string
    +phase : string
    +title : string
    +doit : string
    +why : string
    +watch? : string[]
    +screen? : string
    +caution? : string
    +ref? : string
    +confirm? : boolean
    +check? : (t: World, e: ScenarioEngine) → boolean
    +conds? : obj[]
    +points? : number
  }
  class GuidePhase {
    <<interface>>
    +id : string
    +title : string
    +why : string
  }
  class GuideDef {
    <<interface>>
    +title? : string
    +strict? : boolean
    +intro : string
    +phases : GuidePhase[]
    +sheet : obj[]
    +steps : GuideStep[]
    +keyTags : string[]
  }
  class ScenarioDef {
    <<interface>>
    +id : string
    +title : string
    +level : 'basis' | 'gevorderd' | 'opstart'
    +initial? : 'cold' | 'hot'
    +setup? : (t: World) → void
    +guide? : GuideDef
    +briefing : string
    +instructorNote : string
    +timeline : TimelineEvent[]
    +actions : ExpectedAction[]
    +penalties : Penalty[]
    +maxTime : number
    +speedHint? : number
  }
  class ActionResult {
    <<interface>>
    +id : string
    +doneAt : number | null
    +earned : number
    +late : boolean
  }
  class ScenarioEngine {
    +t : World
    +elapsed : number
    +finished : boolean
    +ro results : ActionResult[]
    +ro penaltyHits : Map~string, number~
    +ro log : obj[]
    +ro confirmed : Set~string~
    -fired : Set~number~
    -ramping : Map~number, number~
    -acc : number
    +ro def : ScenarioDef
    +constructor(def: ScenarioDef, t: World)
    -logLine(text: string) void
    +«get» maxScore() number
    +«get» score() number
    +«get» percent() number
    +update(dt: number) void
    +«get» current() number
    +confirm(id: string) void
    +debrief() string[]
  }
  class mod_training_alarmHelp["alarmHelp.ts"] {
    <<module>>
    +const ALARM_HELP : Record~string, AlarmHelp~
    +getHelp(id: string) AlarmHelp | null
    +saveHelp(id: string, help: AlarmHelp) void
  }
  class mod_training_engine["engine.ts"] {
    <<module>>
    +type World = KilnWorld
  }
  class mod_training_library["library.ts"] {
    <<module>>
    +const SCENARIOS : ScenarioDef[]
  }
  class KilnWorld
  <<controller>> KilnWorld
  class KilnWorld:::ext
  TimelineEvent ..> KilnWorld : use
  ExpectedAction ..> KilnWorld : use
  ExpectedAction ..> ScenarioEngine : use
  Penalty ..> KilnWorld : use
  GuideStep ..> KilnWorld : use
  GuideStep ..> ScenarioEngine : use
  GuideDef --> "*" GuidePhase : phases
  GuideDef --> "*" GuideStep : steps
  ScenarioDef --> "1" GuideDef : guide
  ScenarioDef --> "*" TimelineEvent : timeline
  ScenarioDef --> "*" ExpectedAction : actions
  ScenarioDef --> "*" Penalty : penalties
  ScenarioDef ..> KilnWorld : use
  ScenarioEngine --> "1" KilnWorld : t
  ScenarioEngine --> "*" ActionResult : results
  ScenarioEngine --> "1" ScenarioDef : def
  mod_training_alarmHelp ..> AlarmHelp : returns
  mod_training_library ..> ScenarioDef : instance
  class TimelineEvent:::iface
  class ExpectedAction:::iface
  class Penalty:::iface
  class GuideStep:::iface
  class GuidePhase:::iface
  class GuideDef:::iface
  class ScenarioDef:::iface
  class ActionResult:::iface
  class AlarmHelp:::iface
  class mod_training_alarmHelp:::mod
  class mod_training_engine:::mod
  class mod_training_library:::mod
  classDef ext fill:#eeeeee,stroke:#999,stroke-dasharray:4 3,color:#555
  classDef iface fill:#eef5ff,stroke:#4a74b5
  classDef mod fill:#fff8e6,stroke:#c49a2c
```
