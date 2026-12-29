import './view/style.css';
import './view/dv.css';
import './view/kiln.css';
import { App } from './view/app';

const root = document.querySelector<HTMLDivElement>('#app')!;

/** fout bij het opstarten: tonen in plaats van een leeg scherm (en in de console) */
function showStartupError(e: unknown): never {
  const err = e instanceof Error ? e : new Error(String(e));
  console.error(err);
  const box = document.createElement('pre');
  box.style.cssText = 'margin:24px;padding:16px;background:#fff;border:2px solid #b91c1c;color:#111;font:12px/1.45 Consolas,monospace;white-space:pre-wrap;max-height:80vh;overflow:auto';
  box.textContent = `De simulator kon niet starten.\n\n${err.name}: ${err.message}\n\n${err.stack ?? ''}`;
  root.replaceChildren(box);
  throw err;
}

let app: App;
try {
  app = new App(root);
} catch (e) {
  showStartupError(e);
}
window.__app = app;

declare global {
  interface Window { __app: App }
}

window.addEventListener('pointerdown', () => app.unlockAudio(), { once: true });
