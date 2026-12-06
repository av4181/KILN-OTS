import './view/style.css';
import './view/dv.css';
import './view/kiln.css';
import { App } from './view/app';

const root = document.querySelector<HTMLDivElement>('#app')!;
const app = new App(root);
(window as unknown as { __app: App }).__app = app;

window.addEventListener('pointerdown', () => app.unlockAudio(), { once: true });
