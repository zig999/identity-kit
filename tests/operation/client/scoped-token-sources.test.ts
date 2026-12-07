import { afterEach, describe, expect, it } from 'vitest';

import { createCachingTokenSource } from '../../../src/client/caching-token-source.js';
import { createClientCredentialsTokenSource } from '../../../src/client/client-credentials-token-source.js';
import { createTokenEndpointStandIn, tokenAnswer } from '../../../src/testing/token-endpoint-stand-in.js';
import type { ITokenEndpointStandIn } from '../../../src/testing/token-endpoint-stand-in.js';
import { clockStartingAt } from '../../support/issuer-stand-in.js';

const START_MS = Date.UTC(2026, 0, 1, 12, 0, 0);
const LIFETIME_SECONDS = 300;
const SHORT_TIMEOUT_MS = 100;

const opened: ITokenEndpointStandIn[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((standIn) => standIn.close()));
});

const issuing = (accessToken: string) =>
  tokenAnswer({ access_token: accessToken, token_type: 'Bearer', expires_in: LIFETIME_SECONDS });

const scopesRequested = (standIn: ITokenEndpointStandIn): string[] =>
  standIn.requests.map((request) => new URLSearchParams(request.body).get('scope') ?? '');

const setup = async () => {
  const standIn = await createTokenEndpointStandIn();
  opened.push(standIn);
  const clock = clockStartingAt(START_MS);
  const sourceFor = (scope: string) =>
    createCachingTokenSource(
      createClientCredentialsTokenSource({
        tokenEndpointUrl: standIn.url,
        clientId: 'bff',
        clientSecret: 'secret',
        scope,
        timeoutMs: SHORT_TIMEOUT_MS,
      }),
      { now: clock.now },
    );
  const sources = { a: sourceFor('profile-a-module'), b: sourceFor('profile-b-module') };
  standIn.answerWith(issuing('token-a'));
  await sources.a.obtainAccessToken();
  standIn.answerWith(issuing('token-b'));
  await sources.b.obtainAccessToken();
  return { standIn, sources };
};

const tokenOf = async (source: { obtainAccessToken(): Promise<unknown> }): Promise<unknown> => {
  const result = await source.obtainAccessToken();
  return typeof result === 'object' && result !== null && 'accessToken' in result ? result.accessToken : undefined;
};

describe('two cached token sources with different scopes against the same endpoint', () => {
  it('each keep the token of their own scope, with one request per scope', async () => {
    const { standIn, sources } = await setup();

    const handed = [
      await tokenOf(sources.a),
      await tokenOf(sources.b),
      await tokenOf(sources.a),
      await tokenOf(sources.b),
    ];

    expect({ handed, scopes: scopesRequested(standIn) }).toEqual({
      handed: ['token-a', 'token-b', 'token-a', 'token-b'],
      scopes: ['profile-a-module', 'profile-b-module'],
    });
  });

  it('keep the token of one when the other is told its token was refused', async () => {
    const { standIn, sources } = await setup();

    sources.a.reportAccessTokenRefused('token-a');
    const handed = await tokenOf(sources.b);

    expect({ handed, requests: standIn.requests.length }).toEqual({ handed: 'token-b', requests: 2 });
  });

  it('keep handing the token of one when the endpoint stops answering the other', async () => {
    const { standIn, sources } = await setup();
    sources.a.reportAccessTokenRefused('token-a');
    standIn.neverAnswer();

    const outcomes = { a: await sources.a.obtainAccessToken(), b: await tokenOf(sources.b) };

    expect(outcomes).toEqual({ a: { obtained: false }, b: 'token-b' });
  });
});
