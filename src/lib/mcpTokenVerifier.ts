import type { OAuthTokenVerifier } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { API_TOKEN_PREFIX, findApiTokenByRaw, type ApiTokenRecord } from './apiTokens.ts';

export interface McpTokenVerifierDeps {
  loadApiTokens: () => Promise<Record<string, ApiTokenRecord>>;
  saveApiTokens: (tokens: Record<string, ApiTokenRecord>) => Promise<void>;
  verifyOAuthAccessToken: (token: string) => Promise<AuthInfo>;
  /** Scope a declarar para un token pt_ — el mismo que usa `PulsoOAuthProvider` para los de OAuth. */
  scope: string;
}

/**
 * Verificador combinado de `/mcp`: acepta tokens personales `pt_...` (conectores ya configurados,
 * ver apiTokens.ts) y tokens OAuth emitidos por `PulsoOAuthProvider` — así ningún conector
 * existente se rompe al agregar OAuth.
 *
 * `requireBearerAuth` del SDK exige que `AuthInfo.expiresAt` sea un número no vencido (si no, 401
 * "Token has no expiration time", sin importar que el token en sí sea válido) — los tokens pt_ no
 * expiran hasta que se revocan (mismo criterio que `auth()` en /api/*, que usa `expiresAt:
 * Infinity` en su `SignedSession`), así que `Infinity` es el valor correcto aquí, no una fecha
 * inventada.
 */
export function createMcpTokenVerifier(deps: McpTokenVerifierDeps): OAuthTokenVerifier {
  return {
    verifyAccessToken: async (token: string): Promise<AuthInfo> => {
      if (token.startsWith(API_TOKEN_PREFIX)) {
        const tokens = await deps.loadApiTokens();
        const record = findApiTokenByRaw(tokens, token);
        if (!record) throw new InvalidTokenError('Token de API inválido o revocado.');
        tokens[record.id] = { ...record, lastUsedAt: new Date().toISOString() };
        deps.saveApiTokens(tokens).catch(() => {});
        return { token, clientId: 'api-token', scopes: [deps.scope], expiresAt: Infinity, extra: { email: record.email } };
      }
      return deps.verifyOAuthAccessToken(token);
    },
  };
}
