import { h } from './dom';

export interface View {
  el: HTMLElement;
  refresh(): void;
  dispose?(): void;
}

export interface WinOpts {
  key: string;
  title: string;
  view: View;
  x?: number;
  y?: number;
  w?: number;
  hgt?: number;
  onClose?: () => void;
}

interface Win {
  el: HTMLElement;
  view: View;
  onClose?: () => void;
  /** geometrie vóór maximaliseren */
  restore?: { left: string; top: string; width: string; height: string };
}

/**
 * Zwevende vensters (faceplates, Process History View, trendgroepen, ...). De laag ligt over het hele browservenster,
 * dus ook over alle schermen van een dual- of quad-opstelling: vensters versleep je vrij van het ene scherm naar het
 * andere. Maximaliseren (☐ of dubbelklik op de titel) vult het scherm waarop het midden van het venster staat.
 */
export class WindowManager {
  readonly el = h('div', { class: 'wm' });
  /** rechthoeken van de schermen (displaygebieden) in viewportcoördinaten */
  areas: () => DOMRect[] = () => [new DOMRect(0, 0, window.innerWidth, window.innerHeight)];
  private wins = new Map<string, Win>();
  private z = 10;
  private spawn = 0;

  has(key: string): boolean {
    return this.wins.has(key);
  }

  open(o: WinOpts): View {
    const existing = this.wins.get(o.key);
    if (existing) {
      this.focus(existing.el);
      o.view.dispose?.();
      return existing.view;
    }
    const off = (this.spawn++ % 6) * 26;
    const ico = h('span', { class: 'win-ico' });
    ico.innerHTML = '<svg viewBox="0 0 14 14" width="14" height="14"><rect x="1" y="6" width="3" height="7" fill="#2e8b57"/><rect x="5" y="2" width="3" height="11" fill="#e0a800"/><rect x="9" y="4" width="3" height="9" fill="#2b6cb0"/></svg>';
    const title = h('div', { class: 'win-title' }, ico, h('span', { class: 'win-name' }, o.title));
    const mini = h('button', { class: 'win-btn', title: 'Minimize', onclick: () => { el.classList.toggle('rolled'); } }, '–');
    const maxi = h('button', { class: 'win-btn', title: 'Maximaliseren op dit scherm / herstellen', onclick: () => this.toggleMax(o.key) }, '☐');
    const close = h('button', { class: 'win-btn win-close', title: 'Close', onclick: () => this.close(o.key) }, '✕');
    title.append(mini, maxi, close);
    const body = h('div', { class: 'win-body' }, o.view.el);
    const el = h('div', {
      class: 'win',
      style: `left:${o.x ?? 120 + off}px;top:${o.y ?? 70 + off}px;${o.w ? `width:${o.w}px;` : ''}${o.hgt ? `height:${o.hgt}px;` : ''}z-index:${++this.z}`,
    }, title, body);
    el.addEventListener('mousedown', () => this.focus(el));
    title.addEventListener('dblclick', (e) => { if (!(e.target as HTMLElement).closest('button')) this.toggleMax(o.key); });
    this.drag(el, title, o.key);
    this.el.append(el);
    this.wins.set(o.key, { el, view: o.view, onClose: o.onClose });
    o.view.refresh();
    return o.view;
  }

  private focus(el: HTMLElement): void {
    el.style.zIndex = String(++this.z);
  }

  private drag(el: HTMLElement, handle: HTMLElement, key: string): void {
    handle.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      // een gemaximaliseerd venster eerst herstellen (onder de muis), dan slepen
      const w = this.wins.get(key);
      if (w?.restore) {
        const fx = (e.clientX - el.offsetLeft) / Math.max(1, el.offsetWidth);
        this.toggleMax(key);
        el.style.left = Math.max(0, e.clientX - fx * el.offsetWidth) + 'px';
      }
      const sx = e.clientX - el.offsetLeft;
      const sy = e.clientY - el.offsetTop;
      const move = (ev: MouseEvent) => {
        const maxX = window.innerWidth - 80;
        const maxY = window.innerHeight - 30;
        el.style.left = Math.min(maxX, Math.max(0, ev.clientX - sx)) + 'px';
        el.style.top = Math.min(maxY, Math.max(0, ev.clientY - sy)) + 'px';
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
      e.preventDefault();
    });
  }

  /** maximaliseren op het scherm onder het midden van het venster, of herstellen */
  toggleMax(key: string): void {
    const w = this.wins.get(key);
    if (!w) return;
    const el = w.el;
    if (w.restore) {
      Object.assign(el.style, w.restore);
      w.restore = undefined;
      el.classList.remove('max');
      return;
    }
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + 12;
    const areas = this.areas();
    const a = areas.find((q) => cx >= q.left && cx < q.right && cy >= q.top && cy < q.bottom)
      ?? areas.reduce((best, q) => (dist(q, cx, cy) < dist(best, cx, cy) ? q : best), areas[0]);
    w.restore = { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height };
    Object.assign(el.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
    el.classList.add('max');
    this.focus(el);
  }

  /** na een wijziging van de schermindeling: gemaximaliseerde vensters opnieuw passen, andere binnen beeld houden */
  fitAll(): void {
    for (const [key, w] of this.wins) {
      if (w.restore) { this.toggleMax(key); this.toggleMax(key); continue; }
      const el = w.el;
      el.style.left = Math.min(window.innerWidth - 80, el.offsetLeft) + 'px';
      el.style.top = Math.min(window.innerHeight - 30, el.offsetTop) + 'px';
    }
  }

  close(key: string): void {
    const w = this.wins.get(key);
    if (!w) return;
    w.view.dispose?.();
    w.onClose?.();
    w.el.remove();
    this.wins.delete(key);
  }

  closeAll(): void {
    [...this.wins.keys()].forEach((k) => this.close(k));
  }

  refresh(): void {
    for (const w of this.wins.values()) w.view.refresh();
  }
}

function dist(q: DOMRect, x: number, y: number): number {
  const dx = Math.max(q.left - x, 0, x - q.right);
  const dy = Math.max(q.top - y, 0, y - q.bottom);
  return dx * dx + dy * dy;
}
