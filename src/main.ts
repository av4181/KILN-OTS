import './view/style.css';
import './view/dv.css';
import './view/kiln.css';
import { App } from './view/app';

const root = document.querySelector<HTMLDivElement>('#app')!;
const app = new App(root);
window.__app = app;

declare global {
  interface Window { __app: App }
}

window.addEventListener('pointerdown', () => app.unlockAudio(), { once: true });
