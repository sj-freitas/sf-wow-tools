import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { AuthService } from '../auth/auth.service';
import { CacheService } from '../cache/cache.service';
import { MemoryCacheStore } from '../cache/cache-store';
import { McpOAuthProvider } from './mcp-oauth.provider';
import { Sealer } from './sealed';

const DAY_S = 24 * 60 * 60;

function setup() {
  const config = {
    get: (key: string) => (key === 'SITE_URL' ? 'https://guild.test' : undefined),
    getOrThrow: () => 'secret',
  } as unknown as ConfigService;
  // The session: extended by a month on each renewal while it is alive; what was logged out.
  const state = { alive: true, extended: [] as string[], loggedOut: [] as string[] };
  const auth = {
    createLinkedSession: async () => ({
      token: 'mcp-session',
      expiresAt: new Date(Date.now() + 3600_000),
    }),
    extendLinkedSession: async (token: string) => {
      if (!state.alive) throw new UnauthorizedException('Not logged in');
      state.extended.push(token);
      return new Date(Date.now() + 30 * DAY_S * 1000);
    },
    logout: async (token: string) => void state.loggedOut.push(token),
  } as unknown as AuthService;
  const provider = new McpOAuthProvider(config, auth, new CacheService(new MemoryCacheStore()));
  const client = provider.clientsStore.registerClient!({
    client_id: 'random',
    redirect_uris: ['https://app.test/callback'],
    client_name: 'Test app',
  } as OAuthClientInformationFull) as OAuthClientInformationFull;
  return { provider, client, state };
}

const request = (clientId: string) => ({
  clientId,
  clientName: 'Test app',
  redirectUri: 'https://app.test/callback',
  codeChallenge: 'challenge',
  state: 'xyz',
});

describe('McpOAuthProvider', () => {
  it('serves the MCP endpoint on the site', () => {
    assert.equal(setup().provider.resourceUrl.href, 'https://guild.test/api/mcp');
  });

  it('keeps a registered client in its id', async () => {
    const { provider, client } = setup();
    assert.notEqual(client.client_id, 'random');
    const found = await provider.clientsStore.getClient(client.client_id);
    assert.deepEqual(found?.redirect_uris, ['https://app.test/callback']);
    assert.equal(await provider.clientsStore.getClient('made-up'), undefined);
  });

  it('swaps a code for the session token, once', async () => {
    const { provider, client } = setup();
    const code = await provider.issueCode(request(client.client_id), 'browser-session');
    assert.equal(await provider.challengeForAuthorizationCode(client, code), 'challenge');
    const tokens = await provider.exchangeAuthorizationCode(client, code, undefined, undefined);
    assert.equal(tokens.access_token, 'mcp-session');
    assert.ok(tokens.expires_in! > 3500 && tokens.expires_in! <= 3600);
    assert.ok(tokens.refresh_token);
    await assert.rejects(provider.exchangeAuthorizationCode(client, code), /already used/);
  });

  it('renews with the refresh token: the same token, its session another month, used daily', async () => {
    const { provider, client, state } = setup();
    const code = await provider.issueCode(request(client.client_id), 'browser-session');
    const first = await provider.exchangeAuthorizationCode(client, code);
    const renewed = await provider.exchangeRefreshToken(client, first.refresh_token!);
    assert.deepEqual(state.extended, ['mcp-session']);
    assert.equal(renewed.access_token, 'mcp-session');
    assert.equal(renewed.expires_in, DAY_S);
    // And again later, with the refresh token it got.
    await provider.exchangeRefreshToken(client, renewed.refresh_token!);
    assert.equal(state.extended.length, 2);
  });

  it("refuses another client's refresh token, and asks to connect again once the session ended", async () => {
    const { provider, client, state } = setup();
    const code = await provider.issueCode(request(client.client_id), 'browser-session');
    const { refresh_token } = await provider.exchangeAuthorizationCode(client, code);
    const other = { ...client, client_id: 'someone-else' };
    await assert.rejects(provider.exchangeRefreshToken(other, refresh_token!), /Invalid refresh/);
    await assert.rejects(provider.exchangeRefreshToken(client, 'made-up'), /Invalid refresh/);
    state.alive = false;
    await assert.rejects(provider.exchangeRefreshToken(client, refresh_token!), /connect again/);
  });

  it('ends the session when either token is revoked', async () => {
    const { provider, client, state } = setup();
    const code = await provider.issueCode(request(client.client_id), 'browser-session');
    const { access_token, refresh_token } = await provider.exchangeAuthorizationCode(client, code);
    await provider.revokeToken(client, { token: refresh_token! });
    await provider.revokeToken(client, { token: access_token });
    assert.deepEqual(state.loggedOut, ['mcp-session', 'mcp-session']);
  });

  it("rejects another client's code and a different redirect", async () => {
    const { provider, client } = setup();
    const other = { ...client, client_id: 'someone-else' };
    const code = await provider.issueCode(request(client.client_id), 'browser-session');
    await assert.rejects(provider.exchangeAuthorizationCode(other, code), /Invalid or expired/);
    await assert.rejects(
      provider.exchangeAuthorizationCode(client, code, undefined, 'https://evil.test/cb'),
      /redirect_uri/,
    );
  });
});

describe('Sealer', () => {
  it('opens only its own, unexpired values', () => {
    const codes = new Sealer('secret', 'code');
    const sealed = codes.seal({ a: 1 }, 1000);
    assert.deepEqual(codes.open(sealed), { a: 1 });
    assert.equal(new Sealer('secret', 'client').open(sealed), undefined);
    assert.equal(codes.open(sealed.slice(0, -2) + 'AA'), undefined);
    assert.equal(codes.open(codes.seal({ a: 1 }, -1)), undefined);
  });
});
