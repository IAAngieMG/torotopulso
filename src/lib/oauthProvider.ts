import crypto from 'node:crypto';
import type { Response } from 'express';
import type { AuthorizationParams, OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { InvalidClientMetadataError, InvalidGrantError, InvalidRequestError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  ALLOWED_REDIRECT_URIS,
  AUTH_CODE_TTL_MS,
  OAUTH_ACCESS_TOKEN_PREFIX,
  OAUTH_REFRESH_TOKEN_PREFIX,
  REFRESH_TOKEN_TTL_MS,
  generateAuthCode,
  generateOpaqueToken,
  hashOAuthToken,
  type OAuthState,
  type StoredAuthCode,
} from './oauthStore.ts';
import { resolveOrgAccess } from './orgPermissions.ts';

/**
 * Servidor de autorización OAuth de `/mcp` — implementa `OAuthServerProvider` del SDK de MCP, que
 * se encarga de todo el protocolo (metadatos RFC 8414/9728, registro dinámico de clientes RFC
 * 7591, validación de PKCE); aquí solo vive la lógica propia: cómo se identifica a la persona
 * (Google Sign-In + `resolveOrgAccess`, igual que `/api/auth/google`) y cómo se guardan/validan
 * los tokens que emitimos.
 *
 * `authorize()` no termina el intercambio en una sola llamada: guarda la autorización pendiente
 * (con `email: null`) y redirige a `/oauth/login?code=...`, una página propia (no la de Claude)
 * donde la persona inicia sesión con su Google @toroto.mx. Solo cuando esa página llama a
 * `completeAuthorization` (ver `server.ts`, `/api/oauth/complete`) el código queda listo para
 * canjearse por un access token — `exchangeAuthorizationCode` rechaza cualquier código cuyo
 * `email` siga en null.
 */
export interface PulsoOAuthProviderOptions {
  /** Lectura fresca por llamada — mismo patrón que `loadApiTokens`/`saveApiTokens` en server.ts. */
  loadState: () => Promise<OAuthState>;
  saveState: (state: OAuthState) => Promise<void>;
  /** Único scope de este servidor: "lee tu propio brief de Pulso, con tu mismo alcance del dashboard". */
  scope: string;
}

/** Lo que `/oauth/login` necesita mostrar de una autorización pendiente, antes de iniciar sesión. */
export interface PendingAuthorization {
  clientName: string;
  scope: string;
}

export class PulsoOAuthProvider implements OAuthServerProvider {
  private readonly loadState: () => Promise<OAuthState>;
  private readonly saveState: (state: OAuthState) => Promise<void>;
  private readonly scope: string;

  constructor(options: PulsoOAuthProviderOptions) {
    this.loadState = options.loadState;
    this.saveState = options.saveState;
    this.scope = options.scope;
  }

  readonly clientsStore: OAuthRegisteredClientsStore = {
    getClient: async (clientId: string) => {
      const state = await this.loadState();
      return state.clients[clientId];
    },
    registerClient: async client => {
      const rejected = client.redirect_uris.find(uri => !ALLOWED_REDIRECT_URIS.includes(uri));
      if (rejected) {
        throw new InvalidClientMetadataError(`redirect_uri no permitido: ${rejected}. Solo se aceptan los callbacks de Claude.`);
      }
      const state = await this.loadState();
      const full: OAuthClientInformationFull = {
        ...client,
        client_id: crypto.randomUUID(),
        client_id_issued_at: Math.floor(Date.now() / 1000),
      };
      state.clients[full.client_id] = full;
      await this.saveState(state);
      return full;
    },
  };

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    if (!client.redirect_uris.includes(params.redirectUri)) {
      throw new InvalidRequestError('redirect_uri no está registrado para este cliente.');
    }
    if (!ALLOWED_REDIRECT_URIS.includes(params.redirectUri)) {
      throw new InvalidRequestError('redirect_uri no está en la lista de callbacks permitidos de Claude.');
    }
    const state = await this.loadState();
    const code = generateAuthCode();
    const now = Date.now();
    const record: StoredAuthCode = {
      clientId: client.client_id,
      codeChallenge: params.codeChallenge,
      redirectUri: params.redirectUri,
      state: params.state,
      resource: params.resource?.toString(),
      scopes: params.scopes && params.scopes.length > 0 ? params.scopes : [this.scope],
      email: null,
      createdAt: now,
      expiresAt: now + AUTH_CODE_TTL_MS,
      consumed: false,
    };
    state.codes[code] = record;
    await this.saveState(state);
    res.redirect(`/oauth/login?code=${encodeURIComponent(code)}`);
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, authorizationCode: string): Promise<string> {
    const state = await this.loadState();
    const record = state.codes[authorizationCode];
    if (!record || record.clientId !== client.client_id) {
      throw new InvalidGrantError('Código de autorización inválido.');
    }
    return record.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    redirectUri?: string,
  ): Promise<OAuthTokens> {
    const state = await this.loadState();
    const record = state.codes[authorizationCode];
    const now = Date.now();
    if (!record || record.clientId !== client.client_id || record.consumed || record.expiresAt < now) {
      throw new InvalidGrantError('Código de autorización inválido, expirado o ya usado.');
    }
    if (redirectUri && redirectUri !== record.redirectUri) {
      throw new InvalidGrantError('redirect_uri no coincide con el de la autorización original.');
    }
    if (!record.email) {
      throw new InvalidGrantError('El inicio de sesión con Google todavía no se completó para este código.');
    }
    record.consumed = true;
    state.codes[authorizationCode] = record;

    const access = generateOpaqueToken(OAUTH_ACCESS_TOKEN_PREFIX);
    const refresh = generateOpaqueToken(OAUTH_REFRESH_TOKEN_PREFIX);
    state.accessTokens[access.hash] = {
      clientId: client.client_id,
      email: record.email,
      scopes: record.scopes,
      expiresAt: now + ACCESS_TOKEN_TTL_SECONDS * 1000,
      revoked: false,
    };
    state.refreshTokens[refresh.hash] = {
      clientId: client.client_id,
      email: record.email,
      scopes: record.scopes,
      createdAt: now,
      expiresAt: now + REFRESH_TOKEN_TTL_MS,
      revoked: false,
    };
    await this.saveState(state);

    return {
      access_token: access.raw,
      token_type: 'bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: refresh.raw,
      scope: record.scopes.join(' '),
    };
  }

  /**
   * Rota el refresh token en cada uso (el usado queda invalidado y se emite uno nuevo con 30 días
   * de vida desde ahora) y revalida con `resolveOrgAccess` que la persona siga teniendo acceso
   * otorgado — si ya no (bajó del organigrama, perdió el rol), revoca el refresh token y rechaza
   * en vez de seguir emitiendo access tokens para una cuenta que ya no debería tener acceso.
   */
  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string, scopes?: string[]): Promise<OAuthTokens> {
    const state = await this.loadState();
    const hash = hashOAuthToken(refreshToken);
    const record = state.refreshTokens[hash];
    const now = Date.now();
    if (!record || record.revoked || record.clientId !== client.client_id || record.expiresAt < now) {
      throw new InvalidGrantError('Refresh token inválido, revocado, expirado o emitido a otro cliente.');
    }

    const access = resolveOrgAccess(record.email);
    if (!access.granted) {
      record.revoked = true;
      state.refreshTokens[hash] = record;
      await this.saveState(state);
      throw new InvalidGrantError('El acceso de esta cuenta a Pulso Toroto ya no está vigente.');
    }

    record.revoked = true;
    state.refreshTokens[hash] = record;

    const grantedScopes = scopes && scopes.length > 0 ? scopes : record.scopes;
    const newAccess = generateOpaqueToken(OAUTH_ACCESS_TOKEN_PREFIX);
    const newRefresh = generateOpaqueToken(OAUTH_REFRESH_TOKEN_PREFIX);
    state.accessTokens[newAccess.hash] = {
      clientId: client.client_id,
      email: record.email,
      scopes: grantedScopes,
      expiresAt: now + ACCESS_TOKEN_TTL_SECONDS * 1000,
      revoked: false,
    };
    state.refreshTokens[newRefresh.hash] = {
      clientId: client.client_id,
      email: record.email,
      scopes: grantedScopes,
      createdAt: now,
      expiresAt: now + REFRESH_TOKEN_TTL_MS,
      revoked: false,
    };
    await this.saveState(state);
    return {
      access_token: newAccess.raw,
      token_type: 'bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: newRefresh.raw,
      scope: grantedScopes.join(' '),
    };
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const state = await this.loadState();
    const record = state.accessTokens[hashOAuthToken(token)];
    if (!record || record.revoked || record.expiresAt < Date.now()) {
      throw new InvalidTokenError('Access token inválido, revocado o expirado.');
    }
    return {
      token,
      clientId: record.clientId,
      scopes: record.scopes,
      expiresAt: Math.floor(record.expiresAt / 1000),
      extra: { email: record.email },
    };
  }

  async revokeToken(_client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest): Promise<void> {
    const state = await this.loadState();
    const hash = hashOAuthToken(request.token);
    let changed = false;
    if (state.accessTokens[hash]) {
      state.accessTokens[hash].revoked = true;
      changed = true;
    }
    if (state.refreshTokens[hash]) {
      state.refreshTokens[hash].revoked = true;
      changed = true;
    }
    if (changed) await this.saveState(state);
  }

  // --- Lo que usa `/oauth/login` (no es parte de la interfaz `OAuthServerProvider`) ---------

  /** Qué mostrar en `/oauth/login` antes de iniciar sesión — null si el código no existe o ya expiró/se usó. */
  async getPendingAuthorization(code: string): Promise<PendingAuthorization | null> {
    const state = await this.loadState();
    const record = state.codes[code];
    if (!record || record.consumed || record.expiresAt < Date.now()) return null;
    const client = state.clients[record.clientId];
    return { clientName: client?.client_name || 'Claude', scope: record.scopes.join(' ') };
  }

  /** Completa el login de Google para un código pendiente — regresa a dónde redirigir de vuelta a Claude, o null si el código ya no es válido. */
  async completeAuthorization(code: string, email: string): Promise<{ redirectTo: string } | null> {
    const state = await this.loadState();
    const record = state.codes[code];
    if (!record || record.consumed || record.expiresAt < Date.now()) return null;
    record.email = email;
    state.codes[code] = record;
    await this.saveState(state);
    const target = new URL(record.redirectUri);
    target.searchParams.set('code', code);
    if (record.state) target.searchParams.set('state', record.state);
    return { redirectTo: target.toString() };
  }
}
