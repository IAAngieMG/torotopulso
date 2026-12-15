import { useEffect, useState } from 'react';
import { useGoogleSignIn } from '../lib/useGoogleSignIn.ts';

/**
 * Página que ve una persona al hacer "Connect" en un conector MCP personalizado apuntando a
 * `/mcp` (ver `oauthProvider.ts`, `authorize()`): el servidor la redirige aquí con `?code=...`
 * antes de regresar a Claude, para que inicie sesión con su Google @toroto.mx — mismo botón que
 * `Login.tsx`, pero el destino es `/api/oauth/complete`, no `/api/auth/google`: aquí no se crea
 * una sesión del dashboard, se completa la autorización OAuth y se regresa a quien la pidió.
 */
export default function ConnectorLogin() {
  const code = new URLSearchParams(location.search).get('code') || '';
  const [pending, setPending] = useState<{ clientName: string } | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!code) {
      setNotFound(true);
      return;
    }
    fetch(`/api/oauth/pending?code=${encodeURIComponent(code)}`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(d => setPending(d))
      .catch(() => setNotFound(true));
  }, [code]);

  const { buttonRef, configError } = useGoogleSignIn(async credential => {
    setLoading(true);
    setError('');
    try {
      const r = await fetch('/api/oauth/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, credential }),
      });
      const d = await r.json();
      if (!r.ok) {
        setError(d.error || 'No fue posible completar la conexión.');
        setLoading(false);
        return;
      }
      location.href = d.redirectTo;
    } catch {
      setError('Error de conexión al validar con el servidor.');
      setLoading(false);
    }
  });

  return (
    <div className="min-h-screen flex items-center justify-center p-8 bg-toroto-surface">
      <div className="w-full max-w-sm bg-white rounded-xl border border-toroto-border p-8 shadow-sm">
        <div className="flex items-center gap-2 mb-6">
          <img src="/toroto-logo-blue.png" alt="Toroto" width={52} height={24} className="h-6 w-auto" />
          <span className="text-sm text-slate-500">Pulso</span>
        </div>

        {notFound ? (
          <>
            <h2 className="font-display text-xl font-semibold mb-2">Enlace vencido</h2>
            <p className="text-sm text-slate-500">
              Este enlace de conexión ya no es válido — probablemente pasó demasiado tiempo o ya se usó. Vuelve a
              intentar "Connect" desde donde estabas conectando el conector.
            </p>
          </>
        ) : (
          <>
            <h2 className="font-display text-xl font-semibold mb-2">Conectar {pending?.clientName || '…'}</h2>
            <p className="text-sm text-slate-500 mb-6">
              Inicia sesión con tu cuenta institucional <span className="font-medium text-slate-700">@toroto.mx</span>{' '}
              para que {pending?.clientName || 'esta herramienta'} pueda leer tu brief de Pulso — con el mismo
              alcance que ya ves en el dashboard, nada más.
            </p>

            {(error || configError) && (
              <div className="rounded-lg bg-toroto-critical-bg border border-red-200 text-red-700 text-sm p-3 mb-4">
                <p className="font-semibold mb-0.5">Error de acceso</p>
                <p>{error || configError}</p>
              </div>
            )}

            <div ref={buttonRef} className="flex justify-center min-h-[44px]" />
            {loading && <p className="text-sm text-slate-500 mt-3 text-center">Validando…</p>}
          </>
        )}
      </div>
    </div>
  );
}
