import { render } from 'preact';
import { App } from './ui/app';
import './ui/styles.css';

render(<App />, document.getElementById('app')!);

// Service worker: cache controlado e versionado (ver public/sw.js). Atualização é aplicada
// na próxima abertura; nunca baixa ou executa código fora da origem do app.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        sw?.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) {
            document.dispatchEvent(new CustomEvent('forge-update-ready'));
          }
        });
      });
    }).catch(() => { /* offline-first opcional: o app segue funcionando sem SW */ });
  });
}
