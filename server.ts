import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { getStore } from '@netlify/blobs';
import { signSession, verifySession, type SignedSession } from './src/lib/sessionToken.ts';
import {
  API_TOKEN_PREFIX,
  canCreateMoreTokens,
  cleanLabel,
  findApiTokenByRaw,
  generateApiToken,
  isReadOnlyPulseRoute,
  type ApiTokenRecord,
} from './src/lib/apiTokens.ts';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { createPulsoMcpServer } from './src/lib/mcpServer.ts';
import { PulsoOAuthProvider } from './src/lib/oauthProvider.ts';
import { emptyOAuthState, type OAuthState } from './src/lib/oauthStore.ts';
import { createMcpTokenVerifier } from './src/lib/mcpTokenVerifier.ts';
import { fetchSheetRows } from './src/lib/sheets.ts';
import {
  parseRespuestas,
  parsePreguntas,
  currentQuestionFor,
  ANIV7_QCODE,
  type ResponseRecord,
  type QuestionTemplate,
} from './src/lib/pulseData.ts';
import { isAnniversaryCardVisible, computeAnniversarySummaryByTeam } from './src/lib/anniversary.ts';
import { ORG_TEAMS, allTeamNames, fullNameFor, firstNameFor, rosterEmailsForTeam, rosterForTeams, teamByName } from './src/lib/orgChart.ts';
import {
  resolveOrgAccess,
  scopedTeamNames,
  allViewAsTargets,
  FEEDBACK_INBOX_EMAILS,
  VIEW_AS_MANAGER_EMAILS,
} from './src/lib/orgPermissions.ts';
import { computeRedFlagsForPerson, computeRedFlagsForRoster, computeVacationStatusForRoster } from './src/lib/redFlags.ts';
import { activeVacation, vacationLabel, filterVacationingEmails } from './src/lib/vacations.ts';
import { incidentNotesForRange } from './src/lib/incidents.ts';
import { pulsoPauseNoteForRange } from './src/lib/yearReview.ts';
import { pollyHistoryFor } from './src/lib/pollyHistory.ts';
import {
  computeKpis,
  computeWeeklySeries,
  computeEnergyDistribution,
  buildAutoInsight,
  inRange,
  rangeWindow,
  applySignalFilter,
  kpisForPersonInRange,
  type RangeFilter,
} from './src/lib/scoring.ts';
import { buildNotification, notificationsFor, type NotificationEntry, type NotificationType } from './src/lib/notifications.ts';
import { sendNotificationEmail } from './src/lib/email.ts';
import {
  isPulsoPaused,
  yearReviewAccess,
  computeAnnualStats,
  computeTeamOpportunity,
  rankPersonOpportunities,
  buildWishes,
  groupResponsesByEmail,
  YEAR_REVIEW_YEAR,
  YEAR_REVIEW_PREVIEW_EMAILS,
} from './src/lib/yearReview.ts';
import { logAccessEvent } from './src/lib/accessLog.ts';
import { resolveSeasonalTheme, canPreviewSeasonalThemes, SEASONAL_THEME_IDS, type SeasonalThemeId } from './src/lib/seasonalTheme.ts';

const clean = (v: unknown, n = 5000) => String(v ?? '').trim().slice(0, n);

const googleClientId = clean(process.env.GOOGLE_CLIENT_ID, 300).replace(/^['"]|['"]$/g, '');
const googleClientIdValid = /^\d+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleClientId);
const sessionSecret = clean(process.env.SESSION_SECRET, 500);
const SHEET_ID = clean(process.env.SHEET_ID, 200);

function createSessionToken(session: SignedSession) {
  return signSession(session, sessionSecret);
}
function verifySessionToken(token: string) {
  return verifySession(token, sessionSecret);
}

// --- Sheet data cache --------------------------------------------------------
// El organigrama (equipos, líderes, permisos) ya no vive en el Sheet — es estático, ver
// src/lib/orgChart.ts. Solo `Respuestas` y `Preguntas` siguen viniendo en vivo del Sheet.
interface PulseData {
  /** Respuestas normales (BD/AL/BT/Viernes) — nunca incluye la encuesta de aniversario "7 años Toroto". */
  responses: ResponseRecord[];
  /** Solo las respuestas de la encuesta "7 años Toroto" (qCode ANIV7) — separadas de los KPIs normales. */
  anniversaryResponses: ResponseRecord[];
  preguntas: QuestionTemplate[];
}

const CACHE_TTL_MS = 90_000;
let cache: { data: PulseData; fetchedAt: number } | null = null;
let inflight: Promise<PulseData> | null = null;

async function loadPulseData(): Promise<PulseData> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.data;
  if (!inflight) {
    inflight = (async () => {
      const [respuestasRows, preguntasRows] = await Promise.all([
        fetchSheetRows(SHEET_ID, 'Respuestas'),
        fetchSheetRows(SHEET_ID, 'Preguntas'),
      ]);
      const allResponses = parseRespuestas(respuestasRows);
      const data: PulseData = {
        responses: allResponses.filter(r => r.qCode !== ANIV7_QCODE),
        anniversaryResponses: allResponses.filter(r => r.qCode === ANIV7_QCODE),
        preguntas: parsePreguntas(preguntasRows),
      };
      cache = { data, fetchedAt: Date.now() };
      return data;
    })().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

/**
 * Identidad "efectiva" para las rutas de pulso: normalmente la del token de sesión, pero si
 * Angie o Karla mandaron el header `X-View-As` con el correo de cualquier perfil que de verdad
 * tenga acceso otorgado, se calculan alcance y saludo como si fueran esa persona — sin tocar su
 * sesión real. Feedback ignora esto a propósito y siempre usa la sesión real.
 */
function effectiveIdentity(req: Request, session: SignedSession): { email: string; name: string; isViewingAs: boolean } {
  const viewAs = clean(req.header('x-view-as') || '', 320).toLowerCase();
  if (viewAs && VIEW_AS_MANAGER_EMAILS.includes(session.email)) {
    const access = resolveOrgAccess(viewAs);
    if (access.granted) {
      return { email: viewAs, name: firstNameFor(viewAs) || access.fullName.split(' ')[0] || viewAs, isViewingAs: true };
    }
  }
  return { email: session.email, name: session.name, isViewingAs: false };
}

// --- Netlify Blobs (feedback storage), with the same fallback we needed in Auditor Toroto ---
const useNetlifyBlobs = Boolean(process.env.NETLIFY || process.env.NETLIFY_SITE_ID);
const feedbackFile = path.resolve(process.env.FEEDBACK_FILE || './data/pulso-feedback.json');

function blobsStore(name: string) {
  const siteID = process.env.NETLIFY_SITE_ID;
  const token = process.env.NETLIFY_AUTH_TOKEN;
  return siteID && token ? getStore({ name, siteID, token }) : getStore(name);
}

interface FeedbackReply {
  id: string;
  message: string;
  authorName: string;
  authorEmail: string;
  createdAt: string;
  editedAt?: string;
}

interface FeedbackEntry {
  id: string;
  message: string;
  authorName: string;
  authorEmail: string;
  view: string;
  createdAt: string;
  replies: FeedbackReply[];
}

/**
 * Quién puede ver y responder el hilo de un feedback: el buzón (Karla, Samantha, Angie) y la
 * persona que lo dejó. Deja esto como único punto de verdad para no desalinear GET/POST.
 */
function canAccessFeedbackThread(email: string, entry: FeedbackEntry): boolean {
  return FEEDBACK_INBOX_EMAILS.includes(email) || entry.authorEmail === email;
}

// Se llama cada vez que se crea una respuesta en un hilo de feedback: avisa (campanita + correo)
// a quien no escribió esta respuesta — el buzón (menos quien respondió, si es parte de él) y,
// aparte, a la autora/el autor original del feedback si no es ya parte del buzón y no fue quien
// respondió. El buzón recibe un link a "Feedback recibido"; el autor, a la vista donde deja
// feedback (no tiene una vista de "mi feedback" propia — ver FeedbackWidget).
function onFeedbackReplyCreated(entry: FeedbackEntry, reply: FeedbackReply) {
  const preview = reply.message.length > 140 ? `${reply.message.slice(0, 140)}…` : reply.message;
  const title = 'Nueva respuesta en un hilo de feedback';
  const body = `${reply.authorName} respondió: "${preview}"`;

  pushNotifications(FEEDBACK_INBOX_EMAILS.filter(e => e !== reply.authorEmail), {
    type: 'feedback_reply',
    title,
    body,
    link: '#/feedback',
  }).catch(() => {});

  if (entry.authorEmail !== reply.authorEmail && !FEEDBACK_INBOX_EMAILS.includes(entry.authorEmail)) {
    pushNotifications([entry.authorEmail], { type: 'feedback_reply', title, body, link: '#/' }).catch(() => {});
  }
}

async function loadFeedback(): Promise<FeedbackEntry[]> {
  let entries: any[];
  if (useNetlifyBlobs) {
    const remote = await blobsStore('pulso-toroto').get('feedback', { type: 'json' });
    entries = Array.isArray(remote) ? remote : [];
  } else {
    try {
      entries = JSON.parse(fs.readFileSync(feedbackFile, 'utf8'));
    } catch {
      entries = [];
    }
  }
  // Compatibilidad con entradas guardadas antes de que existiera el hilo de respuestas.
  return entries.map(e => ({ ...e, replies: Array.isArray(e.replies) ? e.replies : [] }));
}

async function saveFeedback(entries: FeedbackEntry[]) {
  if (useNetlifyBlobs) {
    await blobsStore('pulso-toroto').setJSON('feedback', entries);
    return;
  }
  fs.mkdirSync(path.dirname(feedbackFile), { recursive: true });
  fs.writeFileSync(feedbackFile, JSON.stringify(entries, null, 2));
}

// --- Notificaciones (campanita + correo) ------------------------------------
const notificationsFile = path.resolve(process.env.NOTIFICATIONS_FILE || './data/pulso-notifications.json');

async function loadNotifications(): Promise<NotificationEntry[]> {
  if (useNetlifyBlobs) {
    const remote = await blobsStore('pulso-toroto').get('notifications', { type: 'json' });
    return Array.isArray(remote) ? (remote as NotificationEntry[]) : [];
  }
  try {
    return JSON.parse(fs.readFileSync(notificationsFile, 'utf8'));
  } catch {
    return [];
  }
}

async function saveNotifications(entries: NotificationEntry[]) {
  if (useNetlifyBlobs) {
    await blobsStore('pulso-toroto').setJSON('notifications', entries);
    return;
  }
  fs.mkdirSync(path.dirname(notificationsFile), { recursive: true });
  fs.writeFileSync(notificationsFile, JSON.stringify(entries, null, 2));
}

/**
 * Crea una o más notificaciones (campanita) de un solo golpe — un solo load+save, para no perder
 * ninguna por una carrera entre lecturas/escrituras concurrentes si se notifica a varios
 * destinatarios a la vez (ej. todo el buzón de feedback) — y, si hay un proveedor de correo
 * configurado (`RESEND_API_KEY`, ver src/lib/email.ts), manda el correo de cada una con un botón
 * directo al dashboard. El envío del correo nunca bloquea ni tira la petición que lo originó.
 */
async function pushNotifications(
  recipients: string[],
  base: { type: NotificationType; title: string; body: string; link: string; meta?: string },
) {
  if (recipients.length === 0) return;
  const entries = await loadNotifications();
  const created = recipients.map(email => buildNotification({ ...base, email }));
  await saveNotifications([...entries, ...created]);
  const appOrigin = process.env.APP_ORIGIN || '';
  for (const entry of created) {
    sendNotificationEmail({
      to: entry.email,
      subject: entry.title,
      heading: entry.title,
      body: entry.body,
      button: { label: 'Ver en Pulso Toroto', url: `${appOrigin}/${entry.link}` },
    }).catch(() => {});
  }
}

// --- Tokens personales de API: permiten que una persona conecte su propio Claude/herramienta a
// sus datos de Pulso (solo lectura: GET /api/me y GET /api/pulse/*), con el mismo alcance que ya
// ve en el dashboard (resolveOrgAccess por su correo) — ver auth() y isReadOnlyPulseRoute(). ---
const apiTokensFile = path.resolve(process.env.API_TOKENS_FILE || './data/pulso-api-tokens.json');

async function loadApiTokens(): Promise<Record<string, ApiTokenRecord>> {
  if (useNetlifyBlobs) {
    const remote = await blobsStore('pulso-toroto').get('apiTokens', { type: 'json' });
    return remote && typeof remote === 'object' ? (remote as Record<string, ApiTokenRecord>) : {};
  }
  try {
    return JSON.parse(fs.readFileSync(apiTokensFile, 'utf8'));
  } catch {
    return {};
  }
}

async function saveApiTokens(tokens: Record<string, ApiTokenRecord>) {
  if (useNetlifyBlobs) {
    await blobsStore('pulso-toroto').setJSON('apiTokens', tokens);
    return;
  }
  fs.mkdirSync(path.dirname(apiTokensFile), { recursive: true });
  fs.writeFileSync(apiTokensFile, JSON.stringify(tokens, null, 2));
}

// --- Estado del servidor de autorización OAuth de `/mcp` (clientes registrados, códigos de
// autorización pendientes/usados, access/refresh tokens): mismo patrón de persistencia que los
// tokens de API de arriba, porque las funciones de Netlify no comparten memoria entre invocaciones
// y el flujo OAuth cruza varias peticiones separadas (/authorize → login con Google → /token). ---
const oauthStateFile = path.resolve(process.env.OAUTH_STATE_FILE || './data/pulso-oauth-state.json');

async function loadOAuthState(): Promise<OAuthState> {
  if (useNetlifyBlobs) {
    const remote = await blobsStore('pulso-toroto').get('oauthState', { type: 'json' });
    return remote && typeof remote === 'object' ? (remote as OAuthState) : emptyOAuthState();
  }
  try {
    return JSON.parse(fs.readFileSync(oauthStateFile, 'utf8'));
  } catch {
    return emptyOAuthState();
  }
}

async function saveOAuthState(state: OAuthState) {
  if (useNetlifyBlobs) {
    await blobsStore('pulso-toroto').setJSON('oauthState', state);
    return;
  }
  fs.mkdirSync(path.dirname(oauthStateFile), { recursive: true });
  fs.writeFileSync(oauthStateFile, JSON.stringify(state, null, 2));
}

const MCP_OAUTH_SCOPE = 'pulso:brief';
const oauthProvider = new PulsoOAuthProvider({ loadState: loadOAuthState, saveState: saveOAuthState, scope: MCP_OAUTH_SCOPE });
const appOrigin = clean(process.env.APP_ORIGIN || process.env.URL || 'http://localhost:3001', 300);
const mcpResourceServerUrl = new URL('/mcp', appOrigin);
const mcpResourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(mcpResourceServerUrl);

const mcpTokenVerifier = createMcpTokenVerifier({
  loadApiTokens,
  saveApiTokens,
  verifyOAuthAccessToken: token => oauthProvider.verifyAccessToken(token),
  scope: MCP_OAUTH_SCOPE,
});

interface GoogleCredentialResult {
  ok: boolean;
  status: number;
  error: string;
  email: string;
  name: string;
}

async function verifyGoogleCredential(credential: string): Promise<GoogleCredentialResult> {
  const fail = (status: number, error: string): GoogleCredentialResult => ({ ok: false, status, error, email: '', name: '' });
  if (!googleClientIdValid) return fail(503, 'Google OAuth no está configurado en el servidor.');
  if (!credential) return fail(400, 'Credencial de Google no recibida.');

  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  if (!r.ok) return fail(401, 'Credencial de Google inválida.');
  const p: any = await r.json();
  const email = clean(p.email, 320).toLowerCase();
  const name = clean(p.name, 200);
  const verified = String(p.email_verified) === 'true' || p.email_verified === true;
  if (p.aud !== googleClientId && p.azp !== googleClientId) return fail(401, 'La credencial no corresponde a este Client ID.');
  if (!verified) return fail(401, 'El correo electrónico no está verificado en Google.');
  if (!email.endsWith('@toroto.mx')) {
    return fail(403, `Acceso restringido: el correo ${email} no pertenece al dominio @toroto.mx.`);
  }
  return { ok: true, status: 200, error: '', email, name };
}

// --- Express app -------------------------------------------------------------
async function auth(req: Request, res: Response, next: NextFunction) {
  const t = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (t.startsWith(API_TOKEN_PREFIX)) {
    // req.path es relativo al punto de montaje ('/api'), ej. '/pulse/overview' o '/me'.
    if (!isReadOnlyPulseRoute(req.method, req.path)) {
      return res.status(403).json({ error: 'Este token de API solo puede leer datos de Pulso (GET /api/pulse/* y /api/me).' });
    }
    try {
      const tokens = await loadApiTokens();
      const record = findApiTokenByRaw(tokens, t);
      if (!record) return res.status(401).json({ error: 'Token de API inválido o revocado.' });
      (req as any).session = { email: record.email, name: record.label || record.email, expiresAt: Infinity } as SignedSession;
      (req as any).isApiToken = true;
      tokens[record.id] = { ...record, lastUsedAt: new Date().toISOString() };
      saveApiTokens(tokens).catch(() => {});
      return next();
    } catch {
      return res.status(502).json({ error: 'No fue posible validar el token de API.' });
    }
  }
  const s = verifySessionToken(t);
  if (!s) return res.status(401).json({ error: 'Sesión requerida o expirada.' });
  (req as any).session = s;
  next();
}

export async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.use((req, res, next) => {
    const allowed = new Set([process.env.APP_ORIGIN, process.env.URL, 'http://localhost:3001'].filter(Boolean));
    const o = req.headers.origin;
    if (o && allowed.has(o)) {
      res.setHeader('Access-Control-Allow-Origin', o);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  app.get('/api/config', (_req, res) =>
    res.json({
      googleClientId: googleClientIdValid ? googleClientId : '',
      oauthConfigured: googleClientIdValid,
      oauthConfigurationError: googleClientIdValid
        ? ''
        : 'GOOGLE_CLIENT_ID no está configurado o no tiene el formato de un cliente OAuth Web.',
      sessionConfigured: sessionSecret.length >= 64,
      appOrigin: process.env.APP_ORIGIN || '',
      domain: 'toroto.mx',
    }),
  );

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

  app.post('/api/auth/google', async (req, res) => {
    try {
      const credential = clean(req.body?.credential, 10000);
      const v = await verifyGoogleCredential(credential);
      if (!v.ok) return res.status(v.status).json({ error: v.error });

      const access = resolveOrgAccess(v.email);
      if (!access.granted) {
        return res.status(403).json({
          error: 'Tu cuenta no tiene un rol de liderazgo asignado en Pulso Toroto. Pide que te agreguen al organigrama.',
        });
      }

      const displayName = firstNameFor(v.email) || v.name.split(' ')[0] || v.email.split('@')[0];
      const session: SignedSession = { email: v.email, name: displayName, expiresAt: Date.now() + 8 * 3600000 };
      logAccessEvent({ type: 'login', email: v.email, name: displayName });
      res.json({ sessionToken: createSessionToken(session) });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible validar la sesión con Google.' });
    }
  });

  // Página intermedia de login (`/oauth/login?code=...`) para cuando una cuenta externa (ej. el
  // Claude de alguien, agregado como conector personalizado remoto a `/mcp`) necesita que su dueño
  // inicie sesión con su Google de Toroto antes de completar la autorización OAuth — ver
  // `PulsoOAuthProvider.authorize()`/`completeAuthorization()` en src/lib/oauthProvider.ts.
  app.get('/api/oauth/pending', async (req, res) => {
    const code = clean(req.query.code, 500);
    if (!code) return res.status(400).json({ error: 'Falta el parámetro code.' });
    const pending = await oauthProvider.getPendingAuthorization(code);
    if (!pending) return res.status(404).json({ error: 'Código de autorización inválido o vencido.' });
    res.json(pending);
  });

  app.post('/api/oauth/complete', async (req, res) => {
    try {
      const code = clean(req.body?.code, 500);
      if (!code) return res.status(400).json({ error: 'Falta el parámetro code.' });
      const credential = clean(req.body?.credential, 10000);
      const v = await verifyGoogleCredential(credential);
      if (!v.ok) return res.status(v.status).json({ error: v.error });

      const access = resolveOrgAccess(v.email);
      if (!access.granted) {
        return res.status(403).json({
          error: 'Tu cuenta no tiene un rol de liderazgo asignado en Pulso Toroto. Pide que te agreguen al organigrama.',
        });
      }

      const result = await oauthProvider.completeAuthorization(code, v.email);
      if (!result) return res.status(404).json({ error: 'Código de autorización inválido o vencido.' });
      logAccessEvent({ type: 'login', email: v.email, name: firstNameFor(v.email) || v.name.split(' ')[0] || v.email });
      res.json(result);
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible completar la conexión.' });
    }
  });

  app.use('/api', auth);

  app.get('/api/me', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const access = resolveOrgAccess(effective.email);
    if (!access.granted) return res.status(403).json({ error: 'Acceso revocado.' });
    const canUseViewAs = VIEW_AS_MANAGER_EMAILS.includes(session.email);
    const now = new Date();
    const yr = yearReviewAccess(session.email, effective.email, now);
    // La pausa general nunca bloquea a quien tiene acceso de vista previa (Angie): sigue
    // necesitando ver la app con normalidad durante esa semana para revisar el resumen del año.
    const pulsoPaused = isPulsoPaused(now) && !YEAR_REVIEW_PREVIEW_EMAILS.includes(session.email);
    const seasonPreviewHeader = clean(req.header('x-preview-season') || '', 40) as SeasonalThemeId | '';
    const seasonPreview = SEASONAL_THEME_IDS.includes(seasonPreviewHeader as SeasonalThemeId) ? (seasonPreviewHeader as SeasonalThemeId) : null;
    res.json({
      email: effective.email,
      name: effective.name,
      visionGlobal: access.visionGlobal,
      teams: scopedTeamNames(access),
      primaryTeam: access.primaryTeam,
      secondaryTeams: access.secondaryTeams,
      canSeeFeedback: FEEDBACK_INBOX_EMAILS.includes(effective.email),
      canDeleteFeedback: effective.email === 'ti@toroto.mx',
      isViewingAs: effective.isViewingAs,
      canUseViewAs,
      viewAsOptions: canUseViewAs ? allViewAsTargets([session.email]) : [],
      pulsoPaused,
      yearReview: yr.unlocked ? { preview: yr.preview, canSeeLeader: yr.canSeeLeader, canSeeRh: yr.canSeeRh, spotlight: yr.spotlight } : null,
      seasonalTheme: {
        current: resolveSeasonalTheme(session.email, now, seasonPreview),
        canPreview: canPreviewSeasonalThemes(session.email),
      },
    });
  });

  // El front llama esto una vez por navegación (ver App.tsx) para que el monitoreo de accesos
  // (src/lib/accessLog.ts) registre qué vista abrió cada quien — siempre sobre la sesión real,
  // nunca sobre el perfil simulado con "Ver como".
  app.post('/api/access-log', (req, res) => {
    const session = (req as any).session as SignedSession;
    const view = clean(req.body?.view, 200);
    if (view) logAccessEvent({ type: 'view', email: session.email, name: session.name, view });
    res.json({ ok: true });
  });

  // Autoservicio para conectar herramientas externas (ej. un asistente personal) a los propios
  // datos de Pulso de alguien, sin compartir su sesión de Google. Un token de API no puede crear
  // ni listar otros tokens (auth() ya lo bloquea por no ser una ruta de solo lectura de Pulso).
  app.post('/api/tokens', async (req, res) => {
    const session = (req as any).session as SignedSession;
    try {
      const label = cleanLabel(req.body?.label) || 'Token sin nombre';
      const tokens = await loadApiTokens();
      if (!canCreateMoreTokens(tokens, session.email)) {
        return res.status(400).json({ error: 'Ya tienes el máximo de tokens activos. Revoca alguno antes de crear otro.' });
      }
      const { raw, hash } = generateApiToken();
      const id = `tok-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const record: ApiTokenRecord = { id, email: session.email, label, tokenHash: hash, createdAt: new Date().toISOString(), lastUsedAt: null };
      tokens[id] = record;
      await saveApiTokens(tokens);
      res.status(201).json({ id, label, token: raw, createdAt: record.createdAt });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible crear el token.' });
    }
  });

  app.get('/api/tokens', async (req, res) => {
    const session = (req as any).session as SignedSession;
    try {
      const tokens = await loadApiTokens();
      const mine = Object.values(tokens)
        .filter(t => t.email === session.email)
        .map(({ tokenHash: _tokenHash, ...rest }) => rest)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ tokens: mine });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible cargar tus tokens.' });
    }
  });

  app.delete('/api/tokens/:id', async (req, res) => {
    const session = (req as any).session as SignedSession;
    try {
      const id = clean(req.params.id, 100);
      const tokens = await loadApiTokens();
      const record = tokens[id];
      if (!record || record.email !== session.email) return res.status(404).json({ error: 'Token no encontrado.' });
      delete tokens[id];
      await saveApiTokens(tokens);
      res.json({ ok: true });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible revocar el token.' });
    }
  });

  app.get('/api/pulse/overview', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const data = await loadPulseData();
    const access = resolveOrgAccess(effective.email);
    if (!access.granted) return res.status(403).json({ error: 'Acceso revocado.' });

    const myTeams = scopedTeamNames(access);
    const requestedTeam = clean(req.query.team as string, 200);
    if (requestedTeam && !myTeams.includes(requestedTeam)) {
      return res.status(403).json({ error: 'No tienes acceso a ese equipo.' });
    }
    const teamsInScope = requestedTeam ? [requestedTeam] : myTeams;
    const allRosterEmails = new Set<string>();
    for (const t of teamsInScope) for (const e of rosterEmailsForTeam(t)) allRosterEmails.add(e);

    const range = (clean(req.query.range as string) || 'week') as RangeFilter['range'];
    const signal = clean(req.query.signal as string).toUpperCase() || 'ALL';

    // Quien esté de vacaciones (o exento de ese signal puntual, ej. David sin Encuesta Viernes)
    // no cuenta como "esperado sin responder" en la participación.
    const rosterEmails = new Set(filterVacationingEmails(allRosterEmails, signal));

    const records = applySignalFilter(data.responses.filter(r => rosterEmails.has(r.email) && inRange(r, { range })), signal);

    const kpis = computeKpis(records, rosterEmails.size);
    const weeklySeries = computeWeeklySeries(records, new Date(), range);
    const { start: rangeStart, end: rangeEnd } = rangeWindow(range, new Date());
    res.json({
      teams: teamsInScope,
      availableTeams: myTeams,
      kpis,
      weeklySeries,
      energyDistribution: computeEnergyDistribution(records),
      insight: buildAutoInsight(
        kpis,
        weeklySeries,
        requestedTeam || (access.dataScope === 'all' ? 'toda la tropa' : 'tus equipos'),
        records,
        false,
        [...incidentNotesForRange(rangeStart, rangeEnd), ...pulsoPauseNoteForRange(rangeStart, rangeEnd)],
      ),
      questions: {
        BD: currentQuestionFor(data.preguntas, 'BD'),
        AL: currentQuestionFor(data.preguntas, 'AL'),
        BT: currentQuestionFor(data.preguntas, 'BT'),
        VIERNES: currentQuestionFor(data.preguntas, 'VIERNES'),
      },
    });
  });

  app.get('/api/pulse/red-flags', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const data = await loadPulseData();
    const access = resolveOrgAccess(effective.email);
    if (!access.granted) return res.status(403).json({ error: 'Acceso revocado.' });

    const myTeams = scopedTeamNames(access);
    const requestedTeam = clean(req.query.team as string, 200);
    if (requestedTeam && !myTeams.includes(requestedTeam)) {
      return res.status(403).json({ error: 'No tienes acceso a ese equipo.' });
    }

    // En el inicio del dashboard, cada líder solo ve red flags de su propio equipo — los
    // equipos secundarios (y el resto de la tropa, para visión global) solo aparecen al entrar
    // a ese equipo puntual desde los filtros (`?team=`). Iván Castro es la única excepción: en
    // su inicio ve su equipo principal y los secundarios juntos.
    const homeTeams = effective.email === 'ivancastro@toroto.mx' || !access.primaryTeam ? myTeams : [access.primaryTeam];
    const teamsInScope = requestedTeam ? [requestedTeam] : homeTeams;

    // Ningún líder ve su propia fila en la lista de red flags — solo la gente de su equipo.
    // Santiago es la única excepción.
    const excludeEmail = effective.email === 'santiago@toroto.mx' ? null : effective.email;

    const roster = rosterForTeams(teamsInScope, { excludeEmail });
    const people = computeRedFlagsForRoster(roster, data.responses, new Date());
    const vacations = computeVacationStatusForRoster(roster, new Date());
    res.json({ people, vacations });
  });

  // Tarjeta "7 años Toroto" (aniversario) — separada de las métricas normales, ver
  // src/lib/anniversary.ts. Mismo criterio de alcance que /api/pulse/red-flags: en el inicio del
  // dashboard cada líder ve solo su(s) equipo(s) de casa; dentro del detalle de un equipo se
  // acota a ese equipo con `?team=`.
  app.get('/api/pulse/anniversary', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const access = resolveOrgAccess(effective.email);
    if (!access.granted) return res.status(403).json({ error: 'Acceso revocado.' });

    const visible = isAnniversaryCardVisible(new Date());
    if (!visible) return res.json({ visible: false, teams: [] });

    const data = await loadPulseData();
    const myTeams = scopedTeamNames(access);
    const requestedTeam = clean(req.query.team as string, 200);
    if (requestedTeam && !myTeams.includes(requestedTeam)) {
      return res.status(403).json({ error: 'No tienes acceso a ese equipo.' });
    }

    const homeTeams = effective.email === 'ivancastro@toroto.mx' || !access.primaryTeam ? myTeams : [access.primaryTeam];
    const teamsInScope = requestedTeam ? [requestedTeam] : homeTeams;

    const roster = rosterForTeams(teamsInScope);
    const teams = computeAnniversarySummaryByTeam(roster, data.anniversaryResponses);
    res.json({ visible: true, teams });
  });

  app.get('/api/pulse/teams-summary', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const data = await loadPulseData();
    const access = resolveOrgAccess(effective.email);
    if (!access.granted) return res.status(403).json({ error: 'Acceso revocado.' });

    const range = (clean(req.query.range as string) || 'week') as RangeFilter['range'];
    const signal = clean(req.query.signal as string) || 'ALL';
    const myTeams = scopedTeamNames(access);
    const summary = myTeams.map(teamName => {
      const team = teamByName(teamName)!;
      const rosterEmails = new Set(filterVacationingEmails(rosterEmailsForTeam(teamName), signal));
      const records = applySignalFilter(data.responses.filter(r => rosterEmails.has(r.email) && inRange(r, { range })), signal);
      const previous = applySignalFilter(
        data.responses.filter(r => rosterEmails.has(r.email) && inRange(r, { range: range === 'week' ? 'lastWeek' : range })),
        signal,
      );
      const kpis = computeKpis(records, rosterEmails.size);
      const previousKpis = range === 'week' ? computeKpis(previous, rosterEmails.size) : null;
      // La tendencia refleja ánimo, así que se basa en moodAverage (Cierre del día y, desde que
      // pasó a la misma escala 1-5, Inicio del día) — el check-in viejo de botones nunca mueve
      // este indicador, porque no aporta a moodAverage (ver scoring.ts).
      const trend =
        previousKpis?.moodAverage != null && kpis.moodAverage != null
          ? kpis.moodAverage > previousKpis.moodAverage
            ? 'up'
            : kpis.moodAverage < previousKpis.moodAverage
              ? 'down'
              : 'flat'
          : 'flat';
      return { team: team.name, leader: team.leader.name, kpis, trend };
    });
    res.json({ teams: summary, primaryTeam: access.primaryTeam, secondaryTeams: access.secondaryTeams });
  });

  app.get('/api/pulse/people', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const data = await loadPulseData();
    const access = resolveOrgAccess(effective.email);
    if (!access.granted) return res.status(403).json({ error: 'Acceso revocado.' });

    const range = (clean(req.query.range as string) || 'week') as RangeFilter['range'];
    const signal = clean(req.query.signal as string) || 'ALL';
    const myTeams = scopedTeamNames(access);
    const onlyLeaders = clean(req.query.leaders as string) === 'true';

    const roster = rosterForTeams(myTeams, { onlyLeaders });
    const now = new Date();
    const people = roster.map(person => {
      const records = applySignalFilter(data.responses.filter(r => r.email === person.email && inRange(r, { range })), signal);
      const vacation = activeVacation(person.email, now);
      return { ...person, kpis: computeKpis(records, 1), vacationLabel: vacation ? vacationLabel(vacation) : null };
    });
    res.json({ people });
  });

  app.get('/api/pulse/team/:team', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const data = await loadPulseData();
    const access = resolveOrgAccess(effective.email);
    if (!access.granted) return res.status(403).json({ error: 'Acceso revocado.' });

    const teamName = clean(req.params.team, 200);
    const myTeams = scopedTeamNames(access);
    if (!myTeams.includes(teamName)) return res.status(403).json({ error: 'No tienes acceso a ese equipo.' });

    const team = teamByName(teamName);
    if (!team) return res.status(404).json({ error: 'Equipo no encontrado.' });

    const now = new Date();
    const range = (clean(req.query.range as string) || 'week') as RangeFilter['range'];
    const signal = clean(req.query.signal as string) || 'ALL';

    // Las tarjetas de miembro deben reflejar el mismo rango y señal que el resto de la página
    // (gráfica y KPIs de equipo): antes se congelaban siempre en la semana en curso, así que un
    // líder viendo "semana pasada" veía un número ahí que no correspondía al resto de la vista.
    const members = [team.leader, ...team.members]
      .filter(person => person.email)
      .map(person => {
        const vacation = activeVacation(person.email as string, now);
        return {
          fullName: person.name,
          email: person.email as string,
          isLeader: person === team.leader,
          kpis: kpisForPersonInRange(data.responses, person.email as string, { range }, signal),
          vacationLabel: vacation ? vacationLabel(vacation) : null,
        };
      });

    const rosterEmails = new Set(filterVacationingEmails(members.map(m => m.email), signal));
    const records = applySignalFilter(data.responses.filter(r => rosterEmails.has(r.email) && inRange(r, { range })), signal);

    res.json({
      team: team.name,
      leader: team.leader.name,
      kpis: computeKpis(records, rosterEmails.size),
      weeklySeries: computeWeeklySeries(records, new Date(), range),
      energyDistribution: computeEnergyDistribution(records),
      members,
    });
  });

  app.get('/api/pulse/person/:email', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const data = await loadPulseData();
    const access = resolveOrgAccess(effective.email);
    if (!access.granted) return res.status(403).json({ error: 'Acceso revocado.' });

    const targetEmail = clean(req.params.email, 320).toLowerCase();
    const myTeams = scopedTeamNames(access);
    const personTeams = ORG_TEAMS.filter(t => t.leader.email === targetEmail || t.members.some(mem => mem.email === targetEmail)).map(t => t.name);
    const isSelf = targetEmail === effective.email;
    if (!isSelf && !personTeams.some(t => myTeams.includes(t))) {
      return res.status(403).json({ error: 'No tienes acceso a esta persona.' });
    }

    const range = (clean(req.query.range as string) || 'week') as RangeFilter['range'];
    const signal = clean(req.query.signal as string) || 'ALL';
    const records = applySignalFilter(
      data.responses.filter(r => r.email === targetEmail && inRange(r, { range })),
      signal,
    ).sort((a, b) => a.timestamp.localeCompare(b.timestamp));

    const allPersonRecords = data.responses.filter(r => r.email === targetEmail);
    const vacation = activeVacation(targetEmail);

    // Análisis de la semana pasada para esta persona, fijo (no sigue el rango/señal elegidos en la
    // UI): reemplaza el listado de respuesta por respuesta con algo más productivo de leer.
    const now = new Date();
    const lastWeekRecords = allPersonRecords.filter(r => inRange(r, { range: 'lastWeek', now }));
    const lastWeekKpis = computeKpis(lastWeekRecords, 1);
    const lastWeekSeries = computeWeeklySeries(lastWeekRecords, now, 'lastWeek');
    const { start: lastWeekStart, end: lastWeekEnd } = rangeWindow('lastWeek', now);

    res.json({
      email: targetEmail,
      fullName: fullNameFor(targetEmail),
      teams: personTeams,
      kpis: computeKpis(records, 1),
      responses: records,
      redFlags: computeRedFlagsForPerson(targetEmail, allPersonRecords, new Date()),
      vacationLabel: vacation ? vacationLabel(vacation) : null,
      pollyHistory: pollyHistoryFor(targetEmail),
      lastWeekInsight: buildAutoInsight(
        lastWeekKpis,
        lastWeekSeries,
        fullNameFor(targetEmail),
        lastWeekRecords,
        true,
        [...incidentNotesForRange(lastWeekStart, lastWeekEnd), ...pulsoPauseNoteForRange(lastWeekStart, lastWeekEnd)],
      ),
    });
  });

  app.get('/api/pulse/year-review', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const now = new Date();
    const yr = yearReviewAccess(session.email, effective.email, now);
    if (!yr.unlocked || !yr.canSeeLeader) {
      return res.status(403).json({ error: 'El resumen del año todavía no está disponible.' });
    }
    const access = resolveOrgAccess(effective.email);
    if (!access.granted) return res.status(403).json({ error: 'Acceso revocado.' });

    const data = await loadPulseData();
    // El resumen del año se corta a la semana pasada completa, nunca a la semana en curso a
    // medias (Angie lo previsualiza en diciembre, antes de que termine el año): mostrar la
    // semana de hoy incompleta daría una lectura engañosa de "cómo va" el año.
    const { end: throughLastWeek } = rangeWindow('lastWeek', now);
    const responsesThroughLastWeek = data.responses.filter(r => new Date(r.timestamp) < throughLastWeek);
    const teams = scopedTeamNames(access);
    const roster = rosterForTeams(teams);
    const rosterEmails = new Set(roster.map(p => p.email));
    const byEmail = groupResponsesByEmail(responsesThroughLastWeek.filter(r => rosterEmails.has(r.email)));

    const teamOpportunities = teams.map(name => computeTeamOpportunity(teamByName(name)!, byEmail, YEAR_REVIEW_YEAR));
    const personRoster = rosterForTeams(teams, { excludeEmail: effective.email });
    const { opportunities, highlights } = rankPersonOpportunities(personRoster, byEmail, YEAR_REVIEW_YEAR);
    const records = responsesThroughLastWeek.filter(r => rosterEmails.has(r.email));

    res.json({
      preview: yr.preview,
      year: YEAR_REVIEW_YEAR,
      name: effective.name,
      teams,
      stats: computeAnnualStats(records, rosterEmails.size, YEAR_REVIEW_YEAR),
      teamOpportunities,
      personOpportunities: opportunities,
      personHighlights: highlights,
      wishes: buildWishes(teamOpportunities),
    });
  });

  app.get('/api/pulse/year-review-rh', async (req, res) => {
    const session = (req as any).session as SignedSession;
    const effective = effectiveIdentity(req, session);
    const now = new Date();
    const yr = yearReviewAccess(session.email, effective.email, now);
    if (!yr.unlocked || !yr.canSeeRh) {
      return res.status(403).json({ error: 'El resumen del año todavía no está disponible.' });
    }

    const data = await loadPulseData();
    // Mismo corte a la semana pasada completa que /api/pulse/year-review (ver ahí el por qué).
    const { end: throughLastWeekRh } = rangeWindow('lastWeek', now);
    const responsesThroughLastWeekRh = data.responses.filter(r => new Date(r.timestamp) < throughLastWeekRh);
    const allTeams = allTeamNames();
    const roster = rosterForTeams(allTeams);
    const rosterEmails = new Set(roster.map(p => p.email));
    const byEmail = groupResponsesByEmail(responsesThroughLastWeekRh.filter(r => rosterEmails.has(r.email)));

    const teamOpportunities = allTeams.map(name => computeTeamOpportunity(teamByName(name)!, byEmail, YEAR_REVIEW_YEAR));
    const teamsGood = teamOpportunities.filter(t => t.status === 'good').sort((a, b) => (b.avgScore ?? 0) - (a.avgScore ?? 0));
    const teamsNeedReview = teamOpportunities.filter(t => t.status === 'warn').sort((a, b) => (a.avgScore ?? 0) - (b.avgScore ?? 0));

    // Un líder puede encabezar más de un equipo (ej. Luis) — se queda con su equipo de peor
    // desempeño, y solo aparece si de verdad tiene una oportunidad pendiente.
    const worstByLeader = new Map<string, (typeof teamOpportunities)[number]>();
    for (const opp of teamOpportunities) {
      if (opp.status !== 'warn' || !opp.leaderEmail) continue;
      const current = worstByLeader.get(opp.leaderEmail);
      if (!current || (opp.avgScore ?? 0) < (current.avgScore ?? 0)) worstByLeader.set(opp.leaderEmail, opp);
    }
    const leaderOpportunities = [...worstByLeader.values()]
      .sort((a, b) => (a.avgScore ?? 0) - (b.avgScore ?? 0))
      .map(opp => ({ leader: opp.leader, leaderEmail: opp.leaderEmail, team: opp.team, note: opp.note }));

    const records = responsesThroughLastWeekRh.filter(r => rosterEmails.has(r.email));

    res.json({
      preview: yr.preview,
      year: YEAR_REVIEW_YEAR,
      stats: computeAnnualStats(records, rosterEmails.size, YEAR_REVIEW_YEAR),
      teamsGood,
      teamsNeedReview,
      leaderOpportunities,
      wishes: buildWishes(teamOpportunities),
    });
  });

  app.post('/api/feedback', async (req, res) => {
    try {
      const session = (req as any).session as SignedSession;
      const message = clean(req.body?.message, 2000);
      const view = clean(req.body?.view, 200);
      if (!message) return res.status(400).json({ error: 'Escribe un mensaje antes de enviar.' });
      const entries = await loadFeedback();
      entries.push({
        id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        message,
        authorName: session.name,
        authorEmail: session.email,
        view,
        createdAt: new Date().toISOString(),
        replies: [],
      });
      await saveFeedback(entries);

      // Avisa al buzón (Karla, Samantha, Angie) de que hay feedback nuevo — salvo a quien lo
      // mandó, si es parte del buzón.
      const preview = message.length > 140 ? `${message.slice(0, 140)}…` : message;
      pushNotifications(FEEDBACK_INBOX_EMAILS.filter(e => e !== session.email), {
        type: 'feedback_new',
        title: 'Nuevo feedback en Pulso',
        body: `${session.name} dejó este feedback: "${preview}"`,
        link: '#/feedback',
      }).catch(() => {});

      res.status(201).json({ ok: true });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible guardar el feedback.' });
    }
  });

  app.get('/api/feedback', async (req, res) => {
    const session = (req as any).session as SignedSession;
    if (!FEEDBACK_INBOX_EMAILS.includes(session.email)) {
      return res.status(403).json({ error: 'No tienes acceso al buzón de feedback.' });
    }
    try {
      const entries = await loadFeedback();
      res.json({ entries: entries.reverse() });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible cargar el feedback.' });
    }
  });

  // Feedback propio de quien lo escribió (no tiene que estar en el buzón para ver su propio hilo).
  app.get('/api/feedback/mine', async (req, res) => {
    const session = (req as any).session as SignedSession;
    try {
      const entries = await loadFeedback();
      const mine = entries.filter(e => e.authorEmail === session.email).reverse();
      res.json({ entries: mine });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible cargar tu feedback.' });
    }
  });

  // Respuesta en hilo: puede responder quien dejó el feedback o el buzón (Karla, Samantha, Angie).
  // Las dos partes ven el hilo completo (ver canAccessFeedbackThread).
  app.post('/api/feedback/:id/reply', async (req, res) => {
    const session = (req as any).session as SignedSession;
    try {
      const id = clean(req.params.id, 100);
      const message = clean(req.body?.message, 2000);
      if (!message) return res.status(400).json({ error: 'Escribe un mensaje antes de enviar.' });
      const entries = await loadFeedback();
      const entry = entries.find(e => e.id === id);
      if (!entry) return res.status(404).json({ error: 'Feedback no encontrado.' });
      if (!canAccessFeedbackThread(session.email, entry)) {
        return res.status(403).json({ error: 'No tienes acceso a este hilo de feedback.' });
      }
      const reply: FeedbackReply = {
        id: `fbr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        message,
        authorName: session.name,
        authorEmail: session.email,
        createdAt: new Date().toISOString(),
      };
      entry.replies.push(reply);
      await saveFeedback(entries);
      onFeedbackReplyCreated(entry, reply);
      res.status(201).json({ entry });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible enviar la respuesta.' });
    }
  });

  // Editar una respuesta: solo quien la escribió puede editarla (no el buzón ni el autor del
  // feedback original, salvo que sean la misma persona que respondió).
  app.patch('/api/feedback/:id/reply/:replyId', async (req, res) => {
    const session = (req as any).session as SignedSession;
    try {
      const id = clean(req.params.id, 100);
      const replyId = clean(req.params.replyId, 100);
      const message = clean(req.body?.message, 2000);
      if (!message) return res.status(400).json({ error: 'Escribe un mensaje antes de guardar.' });
      const entries = await loadFeedback();
      const entry = entries.find(e => e.id === id);
      if (!entry) return res.status(404).json({ error: 'Feedback no encontrado.' });
      const reply = entry.replies.find(r => r.id === replyId);
      if (!reply) return res.status(404).json({ error: 'Respuesta no encontrada.' });
      if (reply.authorEmail !== session.email) {
        return res.status(403).json({ error: 'Solo puedes editar tus propias respuestas.' });
      }
      reply.message = message;
      reply.editedAt = new Date().toISOString();
      await saveFeedback(entries);
      res.json({ entry });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible editar la respuesta.' });
    }
  });

  app.delete('/api/feedback/:id', async (req, res) => {
    const session = (req as any).session as SignedSession;
    if (session.email !== 'ti@toroto.mx') {
      return res.status(403).json({ error: 'Solo Angie puede eliminar feedback.' });
    }
    try {
      const id = clean(req.params.id, 100);
      const entries = await loadFeedback();
      const filtered = entries.filter(e => e.id !== id);
      if (filtered.length === entries.length) return res.status(404).json({ error: 'Feedback no encontrado.' });
      await saveFeedback(filtered);
      res.json({ ok: true });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible eliminar el feedback.' });
    }
  });

  app.get('/api/notifications', async (req, res) => {
    const session = (req as any).session as SignedSession;
    try {
      const entries = await loadNotifications();
      const mine = notificationsFor(entries, session.email);
      res.json({ notifications: mine, unreadCount: mine.filter(n => !n.readAt).length });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible cargar las notificaciones.' });
    }
  });

  app.post('/api/notifications/:id/read', async (req, res) => {
    const session = (req as any).session as SignedSession;
    try {
      const id = clean(req.params.id, 100);
      const entries = await loadNotifications();
      const entry = entries.find(n => n.id === id && n.email === session.email.toLowerCase());
      if (!entry) return res.status(404).json({ error: 'Notificación no encontrada.' });
      entry.readAt = entry.readAt || new Date().toISOString();
      await saveNotifications(entries);
      res.json({ ok: true });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible actualizar la notificación.' });
    }
  });

  app.post('/api/notifications/read-all', async (req, res) => {
    const session = (req as any).session as SignedSession;
    try {
      const entries = await loadNotifications();
      const now = new Date().toISOString();
      let changed = false;
      for (const n of entries) {
        if (n.email === session.email.toLowerCase() && !n.readAt) {
          n.readAt = now;
          changed = true;
        }
      }
      if (changed) await saveNotifications(entries);
      res.json({ ok: true });
    } catch (error: any) {
      res.status(502).json({ error: error.message || 'No fue posible actualizar las notificaciones.' });
    }
  });

  // Conector MCP remoto para Pulso: una cuenta externa (ej. el Claude de alguien, agregado como
  // "conector personalizado") se autentica con OAuth (cada líder hace "Connect" e inicia sesión
  // con su Google de Toroto) o, para compatibilidad con conectores ya configurados, con su propio
  // token de "Acceso API" (`pt_...`) — `mcpTokenVerifier` arriba acepta ambos — y jala su brief en
  // vivo — a diferencia de la skill basada en fetch directo, un conector MCP lo llama Claude desde
  // sus propios servidores, no desde el sandbox del chat, así que no choca con listas de sitios
  // permitidos del lado del cliente. Servidor MCP nuevo por request (modo stateless): encaja con
  // el runtime sin estado de las funciones de Netlify, ver `createPulsoMcpServer`.

  // El SDK de MCP exige que el POST a `/mcp` traiga el header `Content-Type: application/json`
  // exacto, y lo rechaza con 415 si no — incluido cuando un cliente (como la comprobación inicial
  // de conectividad de Claude.ai al agregar el conector) manda otro Content-Type, o ninguno, en una
  // petición de prueba. El transporte lee las cabeceras desde `req.rawHeaders` (vía
  // `@hono/node-server`), no desde el objeto `req.headers` ya parseado de Express/Node — así que
  // hay que corregir ahí. Como `/mcp` solo acepta JSON de todos modos, forzamos el header en ambos
  // lugares y, si el parser global de arriba no alcanzó a leer el cuerpo (porque vio un Content-Type
  // distinto), lo leemos aquí manualmente.
  app.use('/mcp', (req, res, next) => {
    req.headers['content-type'] = 'application/json';
    const rawHeaders = req.rawHeaders;
    for (let i = 0; i < rawHeaders.length; i += 2) {
      if (rawHeaders[i].toLowerCase() === 'content-type') rawHeaders[i + 1] = 'application/json';
    }
    if (!rawHeaders.some(h => h.toLowerCase() === 'content-type')) rawHeaders.push('Content-Type', 'application/json');
    if (req.method !== 'POST' || req.body !== undefined) return next();
    let rawBody = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      rawBody += chunk;
    });
    req.on('end', () => {
      if (rawBody) {
        try {
          req.body = JSON.parse(rawBody);
        } catch {
          // Deja el body vacío; el SDK de MCP reporta su propio error de parseo JSON-RPC.
        }
      }
      next();
    });
  });

  // El SDK de MCP exige que el POST a `/mcp` traiga el header `Content-Type: application/json`
  // exacto, y lo rechaza con 415 si no — incluido cuando un cliente (como la comprobación inicial
  // de conectividad de Claude.ai al agregar el conector) manda otro Content-Type, o ninguno, en una
  // petición de prueba. El transporte lee las cabeceras desde `req.rawHeaders` (vía
  // `@hono/node-server`), no desde el objeto `req.headers` ya parseado de Express/Node — así que
  // hay que corregir ahí. Como `/mcp` solo acepta JSON de todos modos, forzamos el header en ambos
  // lugares y, si el parser global de arriba no alcanzó a leer el cuerpo (porque vio un Content-Type
  // distinto), lo leemos aquí manualmente.
  app.use('/mcp', (req, res, next) => {
    req.headers['content-type'] = 'application/json';
    const rawHeaders = req.rawHeaders;
    for (let i = 0; i < rawHeaders.length; i += 2) {
      if (rawHeaders[i].toLowerCase() === 'content-type') rawHeaders[i + 1] = 'application/json';
    }
    if (!rawHeaders.some(h => h.toLowerCase() === 'content-type')) rawHeaders.push('Content-Type', 'application/json');
    if (req.method !== 'POST' || req.body !== undefined) return next();
    let rawBody = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      rawBody += chunk;
    });
    req.on('end', () => {
      if (rawBody) {
        try {
          req.body = JSON.parse(rawBody);
        } catch {
          // Deja el body vacío; el SDK de MCP reporta su propio error de parseo JSON-RPC.
        }
      }
      next();
    });
  });

  app.post(
    '/mcp',
    requireBearerAuth({ verifier: mcpTokenVerifier, resourceMetadataUrl: mcpResourceMetadataUrl }),
    async (req, res) => {
      const email = ((req.auth?.extra as { email?: string } | undefined)?.email as string | undefined) ?? null;
      try {
        const server = createPulsoMcpServer({ email, loadRecords: async () => (await loadPulseData()).responses });
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on('close', () => {
          transport.close();
          server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
      } catch (error: any) {
        if (!res.headersSent) {
          res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: error.message || 'Error interno del servidor MCP.' }, id: null });
        }
      }
    },
  );

  app.get('/mcp', (_req, res) => {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  });

  app.delete('/mcp', (_req, res) => {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  });

  // Antes de conectar, un cliente MCP (Claude.ai incluido) sondea las rutas de descubrimiento de
  // OAuth (RFC 9728 / RFC 8414), más registro dinámico de clientes (RFC 7591) y el flujo de
  // autorización en sí (OAuth 2.1 + PKCE) — `mcpAuthRouter` del SDK de MCP las monta todas
  // (metadata, /register, /authorize, /token, /revoke) usando nuestro `oauthProvider`. Debe
  // montarse en la raíz de la app (no bajo /mcp): así lo exige el SDK.
  app.use(
    mcpAuthRouter({
      provider: oauthProvider,
      issuerUrl: new URL(appOrigin),
      resourceServerUrl: mcpResourceServerUrl,
      scopesSupported: [MCP_OAUTH_SCOPE],
      resourceName: 'Pulso Toroto',
    }),
  );

  // Cualquier otra ruta de /.well-known/* que no haya servido mcpAuthRouter de arriba: sin esto,
  // caía en el catch-all de la SPA de abajo y devolvía 200 con el HTML del dashboard — un cliente
  // que la sondea intenta parsearla como JSON, falla, y se ve como "no se pudo conectar".
  app.get(
    ['/.well-known', '/.well-known/*splat'],
    (_req, res) => {
      res.status(404).json({ error: 'not_found' });
    },
  );

  if (!process.env.NETLIFY && process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const dist = path.join(process.cwd(), 'dist');
    app.use(express.static(dist));
    app.get(/.*/, (_q, resp) => resp.sendFile(path.join(dist, 'index.html')));
  }

  return app;
}

if (!process.env.NETLIFY) {
  createApp().then(app => {
    const PORT = Number(process.env.PORT || 3001);
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Pulso Toroto corriendo en http://0.0.0.0:${PORT}`);
    });
  });
}
