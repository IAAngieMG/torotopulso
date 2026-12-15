import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { PulsoOAuthProvider } from './oauthProvider.ts';
import { emptyOAuthState, hashOAuthToken, type OAuthState } from './oauthStore.ts';

function makeProvider() {
  let state = emptyOAuthState();
  const loadState = async () => state;
  const saveState = async (next: OAuthState) => {
    state = next;
  };
  const provider = new PulsoOAuthProvider({ loadState, saveState, scope: 'pulso:brief' });
  return { provider, getState: () => state, setState: (next: OAuthState) => (state = next) };
}

function makeClient(overrides: Partial<OAuthClientInformationFull> = {}): OAuthClientInformationFull {
  return {
    client_id: 'client-1',
    client_id_issued_at: Math.floor(Date.now() / 1000),
    redirect_uris: ['https://claude.ai/callback'],
    client_name: 'Claude',
    ...overrides,
  };
}

function fakeRedirectResponse() {
  let location: string | undefined;
  const res = { redirect: (url: string) => (location = url) } as any;
  return { res, getLocation: () => location };
}

test('clientsStore.registerClient asigna un client_id y lo persiste', async () => {
  const { provider, getState } = makeProvider();
  const full = await provider.clientsStore.registerClient!({
    redirect_uris: ['https://claude.ai/callback'],
    client_name: 'Claude',
  } as any);
  assert.ok(full.client_id);
  assert.equal(getState().clients[full.client_id].client_name, 'Claude');
  assert.deepEqual(await provider.clientsStore.getClient(full.client_id), full);
});

test('clientsStore.getClient regresa undefined para un client_id desconocido', async () => {
  const { provider } = makeProvider();
  assert.equal(await provider.clientsStore.getClient('nope'), undefined);
});

test('authorize rechaza un redirect_uri no registrado para el cliente', async () => {
  const { provider } = makeProvider();
  const client = makeClient();
  const { res } = fakeRedirectResponse();
  await assert.rejects(
    provider.authorize(client, { codeChallenge: 'c', redirectUri: 'https://evil.example/callback' } as any, res),
  );
});

test('authorize guarda una autorización pendiente (sin email) y redirige a /oauth/login con el código', async () => {
  const { provider, getState } = makeProvider();
  const client = makeClient();
  const { res, getLocation } = fakeRedirectResponse();
  await provider.authorize(
    client,
    { codeChallenge: 'challenge-1', redirectUri: 'https://claude.ai/callback', state: 'xyz' } as any,
    res,
  );
  const location = getLocation();
  assert.ok(location?.startsWith('/oauth/login?code='));
  const code = decodeURIComponent(location!.split('code=')[1]);
  const record = getState().codes[code];
  assert.equal(record.clientId, client.client_id);
  assert.equal(record.codeChallenge, 'challenge-1');
  assert.equal(record.email, null);
  assert.equal(record.consumed, false);
  assert.deepEqual(record.scopes, ['pulso:brief']);
});

test('challengeForAuthorizationCode regresa el code_challenge guardado', async () => {
  const { provider } = makeProvider();
  const client = makeClient();
  const { res, getLocation } = fakeRedirectResponse();
  await provider.authorize(client, { codeChallenge: 'challenge-2', redirectUri: client.redirect_uris[0] } as any, res);
  const code = decodeURIComponent(getLocation()!.split('code=')[1]);
  assert.equal(await provider.challengeForAuthorizationCode(client, code), 'challenge-2');
});

test('challengeForAuthorizationCode rechaza un código desconocido o de otro cliente', async () => {
  const { provider } = makeProvider();
  const client = makeClient();
  const otherClient = makeClient({ client_id: 'client-2' });
  const { res, getLocation } = fakeRedirectResponse();
  await provider.authorize(client, { codeChallenge: 'c', redirectUri: client.redirect_uris[0] } as any, res);
  const code = decodeURIComponent(getLocation()!.split('code=')[1]);
  await assert.rejects(provider.challengeForAuthorizationCode(client, 'codigo-inventado'));
  await assert.rejects(provider.challengeForAuthorizationCode(otherClient, code));
});

test('getPendingAuthorization expone el nombre del cliente para /oauth/login', async () => {
  const client = makeClient({ client_name: 'Mi Conector' });
  const state = emptyOAuthState();
  state.clients[client.client_id] = client;
  const provider = new PulsoOAuthProvider({
    loadState: async () => state,
    saveState: async next => {
      Object.assign(state, next);
    },
    scope: 'pulso:brief',
  });
  const { res, getLocation } = fakeRedirectResponse();
  await provider.authorize(client, { codeChallenge: 'c', redirectUri: client.redirect_uris[0] } as any, res);
  const code = decodeURIComponent(getLocation()!.split('code=')[1]);
  assert.deepEqual(await provider.getPendingAuthorization(code), { clientName: 'Mi Conector', scope: 'pulso:brief' });
});

test('getPendingAuthorization regresa null para un código vencido, consumido o inexistente', async () => {
  const { provider, getState, setState } = makeProvider();
  assert.equal(await provider.getPendingAuthorization('nada'), null);

  const state = getState();
  state.codes['vencido'] = {
    clientId: 'client-1',
    codeChallenge: 'c',
    redirectUri: 'https://claude.ai/callback',
    scopes: ['pulso:brief'],
    email: null,
    createdAt: Date.now() - 1000,
    expiresAt: Date.now() - 1,
    consumed: false,
  };
  state.codes['usado'] = {
    clientId: 'client-1',
    codeChallenge: 'c',
    redirectUri: 'https://claude.ai/callback',
    scopes: ['pulso:brief'],
    email: 'a@toroto.mx',
    createdAt: Date.now(),
    expiresAt: Date.now() + 60000,
    consumed: true,
  };
  setState(state);
  assert.equal(await provider.getPendingAuthorization('vencido'), null);
  assert.equal(await provider.getPendingAuthorization('usado'), null);
});

test('completeAuthorization guarda el email y regresa la URL de vuelta al cliente con el code y el state', async () => {
  const { provider, getState } = makeProvider();
  const client = makeClient();
  const { res, getLocation } = fakeRedirectResponse();
  await provider.authorize(
    client,
    { codeChallenge: 'c', redirectUri: 'https://claude.ai/callback', state: 'abc123' } as any,
    res,
  );
  const code = decodeURIComponent(getLocation()!.split('code=')[1]);
  const result = await provider.completeAuthorization(code, 'lider@toroto.mx');
  assert.ok(result);
  const url = new URL(result!.redirectTo);
  assert.equal(url.origin + url.pathname, 'https://claude.ai/callback');
  assert.equal(url.searchParams.get('code'), code);
  assert.equal(url.searchParams.get('state'), 'abc123');
  assert.equal(getState().codes[code].email, 'lider@toroto.mx');
});

test('completeAuthorization regresa null para un código vencido o ya usado', async () => {
  const { provider, setState, getState } = makeProvider();
  assert.equal(await provider.completeAuthorization('nada', 'a@toroto.mx'), null);
  const state = getState();
  state.codes['vencido'] = {
    clientId: 'client-1',
    codeChallenge: 'c',
    redirectUri: 'https://claude.ai/callback',
    scopes: ['pulso:brief'],
    email: null,
    createdAt: Date.now() - 1000,
    expiresAt: Date.now() - 1,
    consumed: false,
  };
  setState(state);
  assert.equal(await provider.completeAuthorization('vencido', 'a@toroto.mx'), null);
});

async function authorizeAndComplete(provider: PulsoOAuthProvider, client: OAuthClientInformationFull, email: string) {
  const { res, getLocation } = fakeRedirectResponse();
  await provider.authorize(client, { codeChallenge: 'c', redirectUri: client.redirect_uris[0] } as any, res);
  const code = decodeURIComponent(getLocation()!.split('code=')[1]);
  await provider.completeAuthorization(code, email);
  return code;
}

test('exchangeAuthorizationCode emite access y refresh token cuando el login con Google ya se completó', async () => {
  const { provider } = makeProvider();
  const client = makeClient();
  const code = await authorizeAndComplete(provider, client, 'lider@toroto.mx');
  const tokens = await provider.exchangeAuthorizationCode(client, code);
  assert.equal(tokens.token_type, 'bearer');
  assert.ok(tokens.access_token);
  assert.ok(tokens.refresh_token);
  assert.equal(tokens.scope, 'pulso:brief');

  const auth = await provider.verifyAccessToken(tokens.access_token);
  assert.equal(auth.extra?.email, 'lider@toroto.mx');
});

test('exchangeAuthorizationCode rechaza un código sin login de Google completado todavía', async () => {
  const { provider } = makeProvider();
  const client = makeClient();
  const { res, getLocation } = fakeRedirectResponse();
  await provider.authorize(client, { codeChallenge: 'c', redirectUri: client.redirect_uris[0] } as any, res);
  const code = decodeURIComponent(getLocation()!.split('code=')[1]);
  await assert.rejects(provider.exchangeAuthorizationCode(client, code));
});

test('exchangeAuthorizationCode rechaza un código ya usado, de otro cliente, o con redirect_uri distinto', async () => {
  const { provider } = makeProvider();
  const client = makeClient();
  const otherClient = makeClient({ client_id: 'client-2' });
  const code = await authorizeAndComplete(provider, client, 'lider@toroto.mx');

  await assert.rejects(provider.exchangeAuthorizationCode(client, code, undefined, 'https://otro.example/callback'));
  await assert.rejects(provider.exchangeAuthorizationCode(otherClient, code));

  await provider.exchangeAuthorizationCode(client, code);
  await assert.rejects(provider.exchangeAuthorizationCode(client, code));
});

test('exchangeAuthorizationCode rechaza un código vencido', async () => {
  const { provider, getState, setState } = makeProvider();
  const client = makeClient();
  const state = getState();
  state.codes['vencido'] = {
    clientId: client.client_id,
    codeChallenge: 'c',
    redirectUri: client.redirect_uris[0],
    scopes: ['pulso:brief'],
    email: 'lider@toroto.mx',
    createdAt: Date.now() - 1000,
    expiresAt: Date.now() - 1,
    consumed: false,
  };
  setState(state);
  await assert.rejects(provider.exchangeAuthorizationCode(client, 'vencido'));
});

test('exchangeRefreshToken emite un nuevo access token manteniendo el mismo refresh token', async () => {
  const { provider } = makeProvider();
  const client = makeClient();
  const code = await authorizeAndComplete(provider, client, 'lider@toroto.mx');
  const tokens = await provider.exchangeAuthorizationCode(client, code);

  const refreshed = await provider.exchangeRefreshToken(client, tokens.refresh_token!);
  assert.equal(refreshed.refresh_token, tokens.refresh_token);
  assert.notEqual(refreshed.access_token, tokens.access_token);
  const auth = await provider.verifyAccessToken(refreshed.access_token);
  assert.equal(auth.extra?.email, 'lider@toroto.mx');
});

test('exchangeRefreshToken rechaza un refresh token inválido, revocado o de otro cliente', async () => {
  const { provider } = makeProvider();
  const client = makeClient();
  const otherClient = makeClient({ client_id: 'client-2' });
  const code = await authorizeAndComplete(provider, client, 'lider@toroto.mx');
  const tokens = await provider.exchangeAuthorizationCode(client, code);

  await assert.rejects(provider.exchangeRefreshToken(client, 'por_invalido'));
  await assert.rejects(provider.exchangeRefreshToken(otherClient, tokens.refresh_token!));

  await provider.revokeToken(client, { token: tokens.refresh_token! } as any);
  await assert.rejects(provider.exchangeRefreshToken(client, tokens.refresh_token!));
});

test('verifyAccessToken rechaza un token desconocido, revocado o expirado', async () => {
  const { provider, getState, setState } = makeProvider();
  await assert.rejects(provider.verifyAccessToken('poa_invalido'));

  const client = makeClient();
  const code = await authorizeAndComplete(provider, client, 'lider@toroto.mx');
  const tokens = await provider.exchangeAuthorizationCode(client, code);

  await provider.revokeToken(client, { token: tokens.access_token } as any);
  await assert.rejects(provider.verifyAccessToken(tokens.access_token));

  const state = getState();
  const hash = hashOAuthToken(tokens.access_token);
  state.accessTokens[hash].revoked = false;
  state.accessTokens[hash].expiresAt = Date.now() - 1;
  setState(state);
  await assert.rejects(provider.verifyAccessToken(tokens.access_token));
});

test('revokeToken es un no-op silencioso para un token desconocido', async () => {
  const { provider } = makeProvider();
  const client = makeClient();
  await provider.revokeToken(client, { token: 'poa_no_existe' } as any);
});
