import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import ConnectorLogin from './components/ConnectorLogin.tsx';
import './index.css';

// `/oauth/login` es una ruta de verdad (no un hash de la SPA): el backend redirige ahí a media
// autorización OAuth de `/mcp` (ver `oauthProvider.ts`), antes de que exista cualquier sesión del
// dashboard. Vive aparte del árbol normal de `App`, que siempre asume que ya hay (o puede haber)
// una sesión.
const isConnectorLogin = location.pathname.startsWith('/oauth/login');

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isConnectorLogin ? <ConnectorLogin /> : <App />}</StrictMode>,
);
