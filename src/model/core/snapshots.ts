/**
 * Snapshots en startcondities (handleiding 5.3.1, 6.4.5; Aramco 23-SAMSS-007 7.3.12–14, KGOC 8.4–8.6).
 *
 *  - Automatische snapshots met een instelbaar interval in een ringbuffer: als de buffer vol is, verdwijnt de oudste.
 *  - Handmatige snapshots op elk moment.
 *  - Startcondities (IC's): benoemde snapshots buiten de ringbuffer, optioneel beschermd tegen overschrijven.
 *  - Laden kan alleen als het model bevroren is (zoals in D-SPICE); de beller bevriest eerst.
 *  - Export/import als JSON, met een schemaversie zodat een oud bestand niet stil verkeerd geladen wordt.
 */
import { STATE_SCHEMA_VERSION, type StateImage, type StateRoots } from './state';

export interface SnapshotInfo {
  id: number;
  name: string;
  /** simulatieklok (ms sinds epoch) en verstreken simulatietijd [s] op het moment van opnemen */
  simTime: number;
  elapsed: number;
  kind: 'auto' | 'manual' | 'ic';
  protected: boolean;
}
export interface Snapshot extends SnapshotInfo {
  image: StateImage;
  constants: Map<number, object>;
}

export interface SimTime {
  now(): number;
  readonly elapsed: number;
}

export interface SnapshotFile {
  format: 'kiln-ots-snapshot';
  schemaVersion: number;
  info: SnapshotInfo;
  image: StateImage;
}

export class SnapshotManager {
  private ring: Snapshot[] = [];
  private ics = new Map<string, Snapshot>();
  private nextId = 1;
  private sinceAuto = 0;
  /** ringbuffergrootte en automatisch interval [s procestijd]; 0 = geen automatische snapshots */
  ringSize = 20;
  autoInterval = 300;
  /** wordt na elke herstelling opgeroepen (bv. historian inkorten, journaalregel) */
  readonly afterRestore: ((s: SnapshotInfo) => void)[] = [];

  constructor(
    private roots: StateRoots,
    private time: SimTime,
    private isFrozen: () => boolean,
  ) {}

  private make(name: string, kind: Snapshot['kind'], prot = false): Snapshot {
    const { image, constants } = this.roots.capture();
    return { id: this.nextId++, name, simTime: this.time.now(), elapsed: this.time.elapsed, kind, protected: prot, image, constants };
  }
  private info(s: Snapshot): SnapshotInfo {
    return { id: s.id, name: s.name, simTime: s.simTime, elapsed: s.elapsed, kind: s.kind, protected: s.protected };
  }

  /** handmatige snapshot in de ringbuffer */
  take(name = 'Snapshot'): SnapshotInfo {
    const s = this.make(name, 'manual');
    this.push(s);
    return this.info(s);
  }
  private push(s: Snapshot): void {
    this.ring.push(s);
    while (this.ring.length > this.ringSize) this.ring.shift();
  }
  /** per tijdstap oproepen: neemt een automatische snapshot als het interval verstreken is */
  tick(dt: number): void {
    if (this.autoInterval <= 0) return;
    this.sinceAuto += dt;
    if (this.sinceAuto >= this.autoInterval - 1e-9) {
      this.sinceAuto = 0;
      this.push(this.make('Auto', 'auto'));
    }
  }
  /** snapshots in de ringbuffer, nieuwste eerst */
  list(): SnapshotInfo[] {
    return this.ring.map((s) => this.info(s)).reverse();
  }
  /** startcondities */
  initialConditions(): SnapshotInfo[] {
    return [...this.ics.values()].map((s) => this.info(s));
  }
  /** huidige toestand bewaren als startconditie; een beschermde IC kan niet overschreven worden */
  saveIc(name: string, prot = false): SnapshotInfo {
    const old = this.ics.get(name);
    if (old?.protected) throw new Error(`startconditie ${name} is beschermd`);
    const s = this.make(name, 'ic', prot);
    this.ics.set(name, s);
    return this.info(s);
  }
  deleteIc(name: string): void {
    const s = this.ics.get(name);
    if (s?.protected) throw new Error(`startconditie ${name} is beschermd`);
    this.ics.delete(name);
  }

  private find(id: number): Snapshot | undefined {
    return this.ring.find((s) => s.id === id) ?? [...this.ics.values()].find((s) => s.id === id);
  }
  /** snapshot of IC laden; enkel als het model bevroren is */
  load(id: number): SnapshotInfo {
    if (!this.isFrozen()) throw new Error('model eerst bevriezen voor een snapshot geladen kan worden');
    const s = this.find(id);
    if (!s) throw new Error(`snapshot ${id} bestaat niet`);
    this.roots.restore(s.image, s.constants);
    // snapshots die nieuwer zijn dan de geladen toestand verwijderen (anders springt de tijd heen en weer)
    if (s.kind !== 'ic') this.ring = this.ring.filter((r) => r.elapsed <= s.elapsed);
    this.sinceAuto = 0;
    const info = this.info(s);
    for (const f of this.afterRestore) f(info);
    return info;
  }
  /** terugspoelen: de jongste snapshot die minstens `seconds` procestijd oud is */
  backtrack(seconds: number): SnapshotInfo | null {
    const target = this.time.elapsed - seconds;
    const s = [...this.ring].reverse().find((r) => r.elapsed <= target + 1e-6);
    return s ? this.load(s.id) : null;
  }

  /** naar JSON (bv. om als bestand te bewaren) */
  exportJson(id: number): string {
    const s = this.find(id);
    if (!s) throw new Error(`snapshot ${id} bestaat niet`);
    const f: SnapshotFile = { format: 'kiln-ots-snapshot', schemaVersion: STATE_SCHEMA_VERSION, info: this.info(s), image: s.image };
    return JSON.stringify(f);
  }
  /** JSON inlezen als startconditie (constante objecten blijven de levende) */
  importJson(json: string, asName?: string): SnapshotInfo {
    const f = JSON.parse(json) as SnapshotFile;
    if (f.format !== 'kiln-ots-snapshot') throw new Error('geen KILN-OTS-snapshot');
    if (f.schemaVersion !== STATE_SCHEMA_VERSION) throw new Error(`snapshot schema ${f.schemaVersion} wordt niet ondersteund (verwacht ${STATE_SCHEMA_VERSION})`);
    const name = asName ?? f.info.name;
    const s: Snapshot = { ...f.info, id: this.nextId++, name, kind: 'ic', protected: false, image: f.image, constants: new Map() };
    this.ics.set(name, s);
    return this.info(s);
  }
}
