import { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    google: any;
  }
}

/**
 * Bootstrap de Google Identity Services compartido entre `Login.tsx` (sesión del dashboard) y
 * `ConnectorLogin.tsx` (completar el login de Google dentro del flujo OAuth de `/mcp`) — misma
 * carga del script, mismo botón, solo cambia qué se hace con el credential resultante.
 */
export function useGoogleSignIn(onCredential: (credential: string) => void) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [configError, setConfigError] = useState('');

  useEffect(() => {
    let done = false;
    (async () => {
      try {
        const c = await fetch('/api/config').then(r => r.json());
        if (!c.oauthConfigured || !c.googleClientId) {
          setConfigError(c.oauthConfigurationError || 'GOOGLE_CLIENT_ID no está configurado.');
          return;
        }
        const setup = () => {
          if (done || !window.google?.accounts?.id) return;
          try {
            window.google.accounts.id.initialize({
              client_id: c.googleClientId,
              callback: (x: any) => onCredential(x.credential),
            });
            if (buttonRef.current) {
              window.google.accounts.id.renderButton(buttonRef.current, {
                theme: 'outline',
                size: 'large',
                shape: 'pill',
                text: 'continue_with',
                width: 320,
              });
            }
          } catch (e: any) {
            console.error('Error rendering Google Sign-In:', e);
          }
        };

        if (!window.google?.accounts?.id) {
          const s = document.createElement('script');
          s.src = 'https://accounts.google.com/gsi/client';
          s.async = true;
          s.defer = true;
          s.onload = setup;
          document.head.appendChild(s);
        } else {
          setup();
        }
      } catch {
        setConfigError('No se pudo inicializar la configuración de Google Sign-In.');
      }
    })();
    return () => {
      done = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { buttonRef, configError };
}
