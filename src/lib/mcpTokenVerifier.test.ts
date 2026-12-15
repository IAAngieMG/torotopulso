import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { createMcpTokenVerifier } from './mcpTokenVerifier.ts';
import { hashApiToken, type ApiTokenRecord } from './apiTokens.ts';

function makeApiTokenRecord(overrides: Partial<ApiTokenRecord> = {}): ApiTokenRecord {
  return {
    id: 'tok-1',
    email: 'karla@toroto.mx',
    label: 'Brief semanal',
    tokenHash: hashApiToken('pt_abc123'),
    createdAt: '2026-10-13T00:00:00.000Z',
    lastUsedAt: null,
    ...overrides,
  };
}

test('verifyAccessToken acepta un token pt_ válido con un expiresAt numérico y no vencido', async () => {
  // requireBearerAuth (del SDK de MCP) rechaza cualquier AuthInfo sin un expiresAt numérico y
  // futuro, sin importar que el token en sí sea válido — este test cubre exactamente esa regla,
  // para no volver a romper los tokens pt_ como pasó en producción.
  const record = makeApiTokenRecord();
  let saved: Record<string, ApiTokenRecord> | null = null;
  const verifier = createMcpTokenVerifier({
    loadApiTokens: async () => ({ [record.id]: record }),
    saveApiTokens: async tokens => {
      saved = tokens;
    },
    verifyOAuthAccessToken: async () => {
      throw new Error('no debería llamarse para un token pt_');
    },
    scope: 'pulso:brief',
  });

  const auth = await verifier.verifyAccessToken('pt_abc123');
  assert.equal(typeof auth.expiresAt, 'number');
  assert.equal(Number.isNaN(auth.expiresAt), false);
  assert.ok((auth.expiresAt as number) >= Date.now() / 1000);
  assert.deepEqual(auth.scopes, ['pulso:brief']);
  assert.equal(auth.extra?.email, 'karla@toroto.mx');

  assert.ok(saved);
  assert.equal((saved as Record<string, ApiTokenRecord>)[record.id].lastUsedAt !== null, true);
});

test('verifyAccessToken rechaza un token pt_ desconocido o revocado', async () => {
  const verifier = createMcpTokenVerifier({
    loadApiTokens: async () => ({}),
    saveApiTokens: async () => {},
    verifyOAuthAccessToken: async () => {
      throw new Error('no debería llamarse para un token pt_');
    },
    scope: 'pulso:brief',
  });
  await assert.rejects(verifier.verifyAccessToken('pt_no_existe'));
});

test('verifyAccessToken delega en verifyOAuthAccessToken para un token que no es pt_', async () => {
  const expected: AuthInfo = { token: 'poa_xyz', clientId: 'client-1', scopes: ['pulso:brief'], expiresAt: Date.now() / 1000 + 60 };
  let calledWith: string | null = null;
  const verifier = createMcpTokenVerifier({
    loadApiTokens: async () => {
      throw new Error('no debería llamarse para un token OAuth');
    },
    saveApiTokens: async () => {},
    verifyOAuthAccessToken: async token => {
      calledWith = token;
      return expected;
    },
    scope: 'pulso:brief',
  });

  const auth = await verifier.verifyAccessToken('poa_xyz');
  assert.equal(calledWith, 'poa_xyz');
  assert.deepEqual(auth, expected);
});

test('verifyAccessToken propaga el rechazo de verifyOAuthAccessToken para un token que no es pt_', async () => {
  const verifier = createMcpTokenVerifier({
    loadApiTokens: async () => {
      throw new Error('no debería llamarse para un token OAuth');
    },
    saveApiTokens: async () => {},
    verifyOAuthAccessToken: async () => {
      throw new Error('Access token inválido, revocado o expirado.');
    },
    scope: 'pulso:brief',
  });
  await assert.rejects(verifier.verifyAccessToken('poa_invalido'));
});
