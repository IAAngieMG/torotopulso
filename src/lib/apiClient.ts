import type { RangeOption } from './scoring.ts';
import type { SeasonalThemeId } from './seasonalTheme.ts';

export const TOKEN_KEY = 'pulsoTorotoSession';

/** Correo que Angie (ti@toroto.mx) está simulando con "Ver como" — vacío si ve su propia vista. */
let viewAsEmail = '';
export function setViewAsEmail(email: string) {
  viewAsEmail = email;
}
export function getViewAsEmail() {
  return viewAsEmail;
}

/** Mes que Angie quiere previsualizar antes de que le toque (ver src/lib/seasonalTheme.ts) — vacío fuera de vista previa. */
const SEASON_PREVIEW_KEY = 'pulsoSeasonPreview';
export function setSeasonPreview(id: SeasonalThemeId | null) {
  if (id) localStorage.setItem(SEASON_PREVIEW_KEY, id);
  else localStorage.removeItem(SEASON_PREVIEW_KEY);
}
export function getSeasonPreview(): SeasonalThemeId | '' {
  return (localStorage.getItem(SEASON_PREVIEW_KEY) as SeasonalThemeId | null) || '';
}

const headers = () => ({
  Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY) || ''}`,
  'Content-Type': 'application/json',
  ...(viewAsEmail ? { 'X-View-As': viewAsEmail } : {}),
  ...(getSeasonPreview() ? { 'X-Preview-Season': getSeasonPreview() } : {}),
});

export async function api(url: string, options: RequestInit = {}) {
  const r = await fetch(url, { ...options, headers: { ...headers(), ...(options.headers || {}) } });
  if (r.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    location.reload();
    throw new Error('Sesión vencida o requerida');
  }
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || 'Error en la solicitud');
  return d;
}

export interface ViewAsOption {
  email: string;
  label: string;
}

export interface Me {
  email: string;
  name: string;
  visionGlobal: boolean;
  teams: string[];
  /** Equipo propio para la vista "Mi equipo" — null si la persona no aparece en el organigrama. */
  primaryTeam: string | null;
  /** Equipos adicionales a cargo (líderes con acceso ampliado). Vacío si no aplica. */
  secondaryTeams: string[];
  canSeeFeedback: boolean;
  /** Solo true para Angie — puede eliminar entradas del buzón de feedback ya solucionadas. */
  canDeleteFeedback: boolean;
  /** "Ver como": true mientras se está viendo el dashboard como otro perfil. */
  isViewingAs: boolean;
  /** True para las cuentas de Angie y Karla — controla si se muestra el selector "Ver como". */
  canUseViewAs: boolean;
  viewAsOptions: ViewAsOption[];
  /** True durante la semana de vacaciones de fin de año — la app muestra la pantalla de pausa en vez del dashboard. */
  pulsoPaused: boolean;
  /** null mientras el Resumen del año no esté disponible para esta sesión. */
  yearReview: { preview: boolean; canSeeLeader: boolean; canSeeRh: boolean; spotlight: boolean } | null;
  /** Vista estacional activa (ver src/lib/seasonalTheme.ts) — `current` es null fuera de diciembre-marzo. */
  seasonalTheme: { current: SeasonalThemeId | null; canPreview: boolean };
}

export type RedFlagType = 'silence' | 'late_morning' | 'missing_response' | 'low_score';
export type RedFlagSeverity = 'alta' | 'media';

export interface RedFlag {
  type: RedFlagType;
  severity: RedFlagSeverity;
  message: string;
}

export interface PersonRedFlags {
  email: string;
  fullName: string;
  team: string;
  flags: RedFlag[];
  recommendation: string;
}

/** Alguien de vacaciones (alcance "all") algún día hábil de la semana pasada — nunca es una red flag. */
export interface VacationStatus {
  email: string;
  fullName: string;
  team: string;
  message: string;
  isMaternity: boolean;
  isOff: boolean;
}

export interface Kpis {
  bdAverage: number | null;
  btAverage: number | null;
  moodAverage: number | null;
  overallAverage: number | null;
  participationPct: number | null;
  participationDetail: string;
  onTimePct: number | null;
  bdOnTimePct: number | null;
  bdOnTimeDetail: string | null;
}

export interface DailyPoint {
  day: string;
  bd: number | null;
  bt: number | null;
  bdOnTimePct: number | null;
}

export interface EnergyDistribution {
  altaEnergiaPct: number;
  enfoquePct: number;
  pausaPct: number;
}

export interface Questions {
  BD: string;
  AL: string;
  BT: string;
  VIERNES: string;
}

export interface AutoInsight {
  headline: string;
  bullets: string[];
  recommendation: string | null;
}

export interface Overview {
  teams: string[];
  availableTeams: string[];
  kpis: Kpis;
  weeklySeries: DailyPoint[];
  energyDistribution: EnergyDistribution | null;
  insight: AutoInsight;
  questions: Questions;
}

export interface TeamSummary {
  team: string;
  leader: string;
  kpis: Kpis;
  trend: 'up' | 'down' | 'flat';
}

export interface PersonSummary {
  fullName: string;
  email: string;
  team: string;
  isLeader: boolean;
  kpis: Kpis;
  /** Leyenda de vacaciones/ausencia activa (ej. "De vacaciones hasta el 5 de octubre"), o null. */
  vacationLabel: string | null;
}

export interface TeamMember {
  fullName: string;
  email: string;
  isLeader: boolean;
  kpis: Kpis;
  vacationLabel: string | null;
}

export interface AnniversaryDistributionEntry {
  choice: number;
  emoji: string;
  label: string;
  count: number;
  pct: number;
}

export interface AnniversaryRespondent {
  email: string;
  fullName: string;
  choiceLabel: string;
}

export interface AnniversaryTeamSummary {
  team: string;
  total: number;
  answered: number;
  distribution: AnniversaryDistributionEntry[];
  respondents: AnniversaryRespondent[];
}

export interface TeamDetail {
  team: string;
  leader: string;
  kpis: Kpis;
  weeklySeries: DailyPoint[];
  energyDistribution: EnergyDistribution | null;
  members: TeamMember[];
}

export interface PersonResponse {
  timestamp: string;
  qCode: string;
  question: string;
  rawScore: number | null;
  sentiment: string;
  choice: number | null;
}

export interface PollyHistoryEntry {
  fullName: string;
  inicio?: { average: number; totalResponses: number; from: string; to: string };
  cierreParticipacion?: { participationPct: number; totalResponses: number; from: string; to: string };
  /** true si estos números son un relleno simulado, no un cálculo real del archivo de Polly. */
  estimated?: boolean;
}

export interface PersonDetail {
  email: string;
  fullName: string;
  teams: string[];
  kpis: Kpis;
  responses: PersonResponse[];
  redFlags: RedFlag[];
  vacationLabel: string | null;
  /** Informe histórico de Polly (Análisis Polly 2026T 3.xlsx), o null si no tenía registros en ese archivo. */
  pollyHistory: PollyHistoryEntry | null;
  /** Análisis automático de la semana pasada para esta persona (fijo, no sigue el rango/señal de la UI). */
  lastWeekInsight: AutoInsight;
}

export interface FeedbackReply {
  id: string;
  message: string;
  authorName: string;
  authorEmail: string;
  createdAt: string;
  editedAt?: string;
}

export interface FeedbackEntry {
  id: string;
  message: string;
  authorName: string;
  authorEmail: string;
  view: string;
  createdAt: string;
  replies: FeedbackReply[];
}

export type { RangeOption } from './scoring.ts';
export type SignalOption = 'ALL' | 'BD' | 'AL' | 'BT' | 'VIERNES';

/**
 * Rango que se muestra al entrar por primera vez a cualquier vista. Temporalmente en
 * 'lastWeek' mientras la tropa acumula respuestas de la semana en curso — cámbialo de
 * vuelta a 'week' en cuanto quieras que el feed arranque mostrando la semana actual.
 */
export const DEFAULT_RANGE: RangeOption = 'lastWeek';

export function fetchOverview(range: RangeOption, signal: SignalOption, team?: string) {
  const params = new URLSearchParams({ range, signal });
  if (team) params.set('team', team);
  return api(`/api/pulse/overview?${params}`) as Promise<Overview>;
}

export function fetchRedFlags(team?: string) {
  const q = team ? `?team=${encodeURIComponent(team)}` : '';
  return api(`/api/pulse/red-flags${q}`) as Promise<{ people: PersonRedFlags[]; vacations: VacationStatus[] }>;
}

export function fetchAnniversary(team?: string) {
  const q = team ? `?team=${encodeURIComponent(team)}` : '';
  return api(`/api/pulse/anniversary${q}`) as Promise<{ visible: boolean; teams: AnniversaryTeamSummary[] }>;
}

export function fetchTeamsSummary(range: RangeOption, signal: SignalOption = 'ALL') {
  return api(`/api/pulse/teams-summary?range=${range}&signal=${signal}`) as Promise<{
    teams: TeamSummary[];
    primaryTeam: string | null;
    secondaryTeams: string[];
  }>;
}

export function fetchPeople(range: RangeOption, onlyLeaders = false, signal: SignalOption = 'ALL') {
  return api(`/api/pulse/people?range=${range}&leaders=${onlyLeaders}&signal=${signal}`) as Promise<{ people: PersonSummary[] }>;
}

export function fetchTeamDetail(team: string, range: RangeOption, signal: SignalOption = 'ALL') {
  return api(`/api/pulse/team/${encodeURIComponent(team)}?range=${range}&signal=${signal}`) as Promise<TeamDetail>;
}

export function fetchPersonDetail(email: string, range: RangeOption, signal: SignalOption = 'ALL') {
  return api(`/api/pulse/person/${encodeURIComponent(email)}?range=${range}&signal=${signal}`) as Promise<PersonDetail>;
}

export function sendFeedback(message: string, view: string) {
  return api('/api/feedback', { method: 'POST', body: JSON.stringify({ message, view }) });
}

export function fetchFeedbackInbox() {
  return api('/api/feedback') as Promise<{ entries: FeedbackEntry[] }>;
}

export function deleteFeedback(id: string) {
  return api(`/api/feedback/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchMyFeedback() {
  return api('/api/feedback/mine') as Promise<{ entries: FeedbackEntry[] }>;
}

export function replyToFeedback(id: string, message: string) {
  return api(`/api/feedback/${encodeURIComponent(id)}/reply`, {
    method: 'POST',
    body: JSON.stringify({ message }),
  }) as Promise<{ entry: FeedbackEntry }>;
}

export function editFeedbackReply(id: string, replyId: string, message: string) {
  return api(`/api/feedback/${encodeURIComponent(id)}/reply/${encodeURIComponent(replyId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ message }),
  }) as Promise<{ entry: FeedbackEntry }>;
}

export interface ApiTokenInfo {
  id: string;
  email: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export function fetchApiTokens() {
  return api('/api/tokens') as Promise<{ tokens: ApiTokenInfo[] }>;
}

/** El `token` crudo solo viene en esta respuesta — después solo se guarda su hash en el servidor. */
export function createApiToken(label: string) {
  return api('/api/tokens', { method: 'POST', body: JSON.stringify({ label }) }) as Promise<{
    id: string;
    label: string;
    token: string;
    createdAt: string;
  }>;
}

export function revokeApiToken(id: string) {
  return api(`/api/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface YearMonthlyPoint {
  month: string;
  bd: number | null;
  bt: number | null;
}

export interface YearAnnualStats {
  avgScore: number | null;
  participationPct: number | null;
  bestMonth: string | null;
  bestMonthAvg: number | null;
  totalResponses: number;
  monthly: YearMonthlyPoint[];
}

export interface TeamOpportunity {
  team: string;
  leader: string;
  leaderEmail: string;
  avgScore: number | null;
  participationPct: number | null;
  status: 'good' | 'warn';
  note: string;
}

export interface PersonOpportunity {
  email: string;
  fullName: string;
  team: string;
  note: string;
}

export interface PersonHighlight {
  email: string;
  fullName: string;
  team: string;
}

export interface Wish {
  month: string;
  text: string;
}

export interface LeaderYearReview {
  preview: boolean;
  year: number;
  name: string;
  teams: string[];
  stats: YearAnnualStats;
  teamOpportunities: TeamOpportunity[];
  personOpportunities: PersonOpportunity[];
  personHighlights: PersonHighlight[];
  wishes: Wish[];
}

export interface RhYearReview {
  preview: boolean;
  year: number;
  stats: YearAnnualStats;
  teamsGood: TeamOpportunity[];
  teamsNeedReview: TeamOpportunity[];
  leaderOpportunities: { leader: string; leaderEmail: string; team: string; note: string }[];
  wishes: Wish[];
}

export function fetchLeaderYearReview() {
  return api('/api/pulse/year-review') as Promise<LeaderYearReview>;
}

export function fetchRhYearReview() {
  return api('/api/pulse/year-review-rh') as Promise<RhYearReview>;
}

export type NotificationType = 'feedback_new' | 'feedback_reply' | 'survey_pending';

export interface NotificationEntry {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  createdAt: string;
  readAt: string | null;
}

export function fetchNotifications() {
  return api('/api/notifications') as Promise<{ notifications: NotificationEntry[]; unreadCount: number }>;
}

export function markNotificationRead(id: string) {
  return api(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
}

export function markAllNotificationsRead() {
  return api('/api/notifications/read-all', { method: 'POST' });
}

/** Registra qué vista se acaba de abrir, para el monitoreo de accesos en Sheets — nunca debe romper la navegación. */
export function logAccessView(view: string) {
  api('/api/access-log', { method: 'POST', body: JSON.stringify({ view }) }).catch(() => {});
}
