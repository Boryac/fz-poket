import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

window.addEventListener('message', (event) => {
  if (
    event.origin !== location.origin ||
    event.source !== window.parent ||
    event.data?.type !== 'caizong:visible' ||
    typeof event.data.active !== 'boolean'
  )
    return;
  document.documentElement.classList.toggle('cz-paused', !event.data.active);
  window.dispatchEvent(new CustomEvent('cz-visibility', { detail: event.data.active }));
});
