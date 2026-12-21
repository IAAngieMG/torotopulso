import { useEffect, useState } from 'react';
import { api, setViewAsEmail, setSeasonPreview, logAccessView, TOKEN_KEY, type Me } from './lib/apiClient.ts';
import type { SeasonalThemeId } from './lib/seasonalTheme.ts';
import Login from './components/Login.tsx';
import Shell from './components/Shell.tsx';
import Dashboard from './components/Dashboard.tsx';
import TeamDetail from './components/TeamDetail.tsx';
import PersonDetail from './components/PersonDetail.tsx';
import FeedbackInbox from './components/FeedbackInbox.tsx';
import PulsoPause from './components/PulsoPause.tsx';
import YearReview from './components/YearReview.tsx';

type View =
  | { name: 'overview' }
  | { name: 'team'; team: string }
  | { name: 'person'; email: string }
  | { name: 'feedback' }
  | { name: 'yearreview' };

/**
 * La vista completa vive en `location.hash` (no solo en estado de React) para que el botón de
 * regresar/adelantar del navegador funcione dentro de la app: cada navegación agrega una entrada
 * de historial real, y `popstate`/`hashchange` reconstruyen el estado al ir hacia atrás o
 * adelante, en vez de sacar a la persona de Pulso Toroto por completo.
 */
function viewToHash(view: View): string {
  switch (view.name) {
    case 'overview':
      return '#/';
    case 'team':
      return `#/team/${encodeURIComponent(view.team)}`;
    case 'person':
      return `#/person/${encodeURIComponent(view.email)}`;
    case 'feedback':
      return '#/feedback';
    case 'yearreview':
      return '#/resumen-del-ano';
  }
}

function describeView(view: View): string {
  switch (view.name) {
    case 'overview':
      return 'General';
    case 'team':
      return `Equipo: ${view.team}`;
    case 'person':
      return `Persona: ${view.email}`;
    case 'feedback':
      return 'Feedback recibido';
    case 'yearreview':
      return 'Resumen del año';
  }
}

function hashToView(hash: string): View {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'team' && parts[1]) return { name: 'team', team: decodeURIComponent(parts[1]) };
  if (parts[0] === 'person' && parts[1]) return { name: 'person', email: decodeURIComponent(parts[1]) };
  if (parts[0] === 'feedback') return { name: 'feedback' };
  if (parts[0] === 'resumen-del-ano') return { name: 'yearreview' };
  return { name: 'overview' };
}

export default function App() {
  // `me` es siempre lo que debe verse en pantalla: la cuenta real, o el perfil que Angie o Karla
  // están simulando con "Ver como" (src/lib/orgPermissions.ts) — el backend calcula todo (alcance,
  // canSeeFeedback, canManageRecognitions) para esa identidad efectiva. `canUseViewAs` y
  // `viewAsOptions` son la única excepción: el backend los calcula siempre a partir de la
  // sesión real, para que el control "Ver como" siga visible aunque se esté viendo como otra
  // persona.
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [view, setView] = useState<View>(() => hashToView(window.location.hash));

  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) {
      setLoading(false);
      return;
    }
    api('/api/me')
      .then(setMe)
      .catch(e => {
        localStorage.removeItem(TOKEN_KEY);
        setAuthError(e.message);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const onHashChange = () => setView(hashToView(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Mientras el Resumen del año esté "en reflector" (las primeras semanas tras su lanzamiento,
  // o durante la vista previa de Angie), aparece solo al entrar o al cambiar de perfil con
  // "Ver como" — sin pisar un enlace directo a otra vista.
  useEffect(() => {
    if (!me?.yearReview) return;
    if (!(me.yearReview.canSeeLeader || me.yearReview.canSeeRh)) return;
    if (!me.yearReview.spotlight) return;
    if (window.location.hash) return;
    navigate({ name: 'yearreview' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.email]);

  // Monitoreo de accesos (src/lib/accessLog.ts): registra qué vista se abrió en cada navegación,
  // incluido entrar/salir de "Ver como" (que siempre redirige a 'overview'). Nunca sobre la
  // pantalla de pausa ni mientras no hay sesión — ahí no hay nada que registrar.
  useEffect(() => {
    if (!me || me.pulsoPaused) return;
    logAccessView(describeView(view));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewToHash(view), me?.email]);

  const navigate = (next: View) => {
    const hash = viewToHash(next);
    if (window.location.hash === hash) {
      setView(next);
    } else {
      window.location.hash = hash;
    }
  };

  const setViewAs = (email: string) => {
    setViewAsEmail(email);
    navigate({ name: 'overview' });
    api('/api/me')
      .then(setMe)
      .catch(() => {});
  };

  const onSetSeasonPreview = (id: SeasonalThemeId | null) => {
    setSeasonPreview(id);
    api('/api/me')
      .then(setMe)
      .catch(() => {});
  };

  if (loading) return null;
  if (!me) return <Login initialError={authError} />;
  if (me.pulsoPaused) return <PulsoPause me={me} />;

  return (
    <Shell me={me} view={view.name} onNavigate={name => navigate({ name } as View)} onSetSeasonPreview={onSetSeasonPreview}>
      {view.name === 'overview' && (
        <Dashboard
          key={me.email}
          me={me}
          onSetViewAs={setViewAs}
          onOpenTeam={team => navigate({ name: 'team', team })}
          onOpenPerson={email => navigate({ name: 'person', email })}
          onOpenYearReview={() => navigate({ name: 'yearreview' })}
        />
      )}
      {view.name === 'team' && (
        <TeamDetail
          me={me}
          onSetViewAs={setViewAs}
          team={view.team}
          onBack={() => navigate({ name: 'overview' })}
          onOpenPerson={email => navigate({ name: 'person', email })}
        />
      )}
      {view.name === 'person' && (
        <PersonDetail me={me} onSetViewAs={setViewAs} email={view.email} onBack={() => navigate({ name: 'overview' })} />
      )}
      {view.name === 'feedback' && me.canSeeFeedback && <FeedbackInbox me={me} />}
      {view.name === 'yearreview' && (
        <YearReview me={me} onSetViewAs={setViewAs} onBack={() => navigate({ name: 'overview' })} onOpenPerson={email => navigate({ name: 'person', email })} />
      )}
    </Shell>
  );
}
