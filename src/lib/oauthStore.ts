import crypto from 'node:crypto';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';

/**
 * Formas de dato puras del servidor de autorización OAuth de `/mcp` (ver `oauthProvider.ts` para
 * la lógica, y `server.ts` para quién carga/guarda este estado — mismo patrón que
 * `apiTokens.ts`/`loadApiTokens`/`saveApiTokens`: funciones puras aquí, I/O allá).
 *
 * Todo vive en un solo blob/archivo (`OAuthState`), igual que `apiTokens.ts`: a esta escala (un
 * puñado de líderes conectando un conector cada quien una vez) no hace falta partirlo en varios.
 */

export const OAUTH_ACCESS_TOKEN_PREFIX = 'poa_'; // "Pulso OAuth Access"
export const OAUTH_REFRESH_TOKEN_PREFIX = 'por_'; // "Pulso OAuth Refresh"

/** Vida del access token (1h, práctica recomendada de OAuth 2.1). */
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
/** Vida del refresh token: 30 días desde la última vez que se usó (se renueva en cada rotación). */
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** El código de autorización vive poco y se usa una sola vez — el tiempo típico de un ida y vuelta de Google Sign-In. */
export const AUTH_CODE_TTL_MS = 10 * 60 * 1000;

/**
 * Únicos redirect_uri que aceptamos en /register y /authorize: los callbacks documentados por
 * Anthropic para los apps alojados de Claude (web, Desktop, mobile, Cowork) — Claude Code usa su
 * propio Client ID Metadata Document con un redirect loopback, no DCR, así que no aplica aquí.
 * Verificado contra claude.com/docs/connectors/building/authentication (dic. 2026): no existe un
 * equivalente en claude.com. Si Anthropic migra o agrega otro, hay que actualizar esta lista.
 */
export const ALLOWED_REDIRECT_URIS: readonly string[] = ['https://claude.ai/api/mcp/auth_callback'];

export interface StoredAuthCode {
  clientId: string;
  codeChallenge: string;
  redirectUri: string;
  state?: string;
  resource?: string;
  scopes: string[];
  /** null hasta que la persona termina el inicio de sesión con Google en `/oauth/login`. */
  email: string | null;
  createdAt: number;
  expiresAt: number;
  consumed: boolean;
}

export interface StoredAccessToken {
  clientId: string;
  email: string;
  scopes: string[];
  expiresAt: number;
  revoked: boolean;
}

export interface StoredRefreshToken {
  clientId: string;
  email: string;
  scopes: string[];
  createdAt: number;
  expiresAt: number;
  revoked: boolean;
}

export interface OAuthState {
  /** Clientes registrados dinámicamente (RFC 7591) — Claude se registra solo al agregar el conector. */
  clients: Record<string, OAuthClientInformationFull>;
  /** Por código de autorización crudo (no se hashea: de un solo uso y vida corta, a diferencia de los tokens). */
  codes: Record<string, StoredAuthCode>;
  /** Por hash del access token. */
  accessTokens: Record<string, StoredAccessToken>;
  /** Por hash del refresh token. */
  refreshTokens: Record<string, StoredRefreshToken>;
}

export function emptyOAuthState(): OAuthState {
  return { clients: {}, codes: {}, accessTokens: {}, refreshTokens: {} };
}

export function hashOAuthToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function generateOpaqueToken(prefix: string): { raw: string; hash: string } {
  const raw = `${prefix}${crypto.randomBytes(32).toString('base64url')}`;
  return { raw, hash: hashOAuthToken(raw) };
}

export function generateAuthCode(): string {
  return crypto.randomBytes(32).toString('base64url');
}
