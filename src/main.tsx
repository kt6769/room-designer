import { createRoot } from 'react-dom/client';
import App from './App';
import './keep';
import { showAll } from './ui/fit';

// On its own web address the app installs to the home screen and opens with no signal.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* not allowed here: the app still works online */ });

createRoot(document.getElementById('root')!).render(<App />);
setTimeout(showAll, 300); // a floor plan put back from last time opens in view, not somewhere off screen
