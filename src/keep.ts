// The floor plan is kept on this device after every change and put back when the app opens.
import { useStore } from './store';

const KEY = 'arcada-autosave';
try { const old = localStorage.getItem(KEY); if (old && JSON.parse(old).floors?.length) useStore.getState().load(old); } catch { /* nothing kept, or storage is off */ }

let timer = 0;
const keep = () => { clearTimeout(timer); try { localStorage.setItem(KEY, useStore.getState().save()); } catch { /* storage is off or full */ } };
useStore.subscribe((s, p) => { if (s.floors !== p.floors) { clearTimeout(timer); timer = window.setTimeout(keep, 400); } });
addEventListener('pagehide', keep);
addEventListener('visibilitychange', () => { if (document.hidden) keep(); }); // phones often skip pagehide when an app is swiped away
navigator.storage?.persist?.().catch(() => { /* the browser may still clear storage when the phone is very full */ }); // a change made in the last moment before the page closes
