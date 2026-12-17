import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureSession, getFreshIdToken, getIdToken } from '../src/js/auth.js';

const HOUR = 3_600_000;

function seed({ expiresIn, refreshToken = 'refresh-1' }) {
  localStorage.setItem('mp.id.token', 'old-id');
  localStorage.setItem('mp.expires.at', String(Date.now() + expiresIn));
  if (refreshToken) localStorage.setItem('mp.refresh.token', refreshToken);
}

function respond(status, body = {}) {
  const fetchMock = vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('ensureSession', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('uses a live token without calling Cognito', async () => {
    const fetchMock = respond(200);
    seed({ expiresIn: HOUR });
    expect(await ensureSession()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renews an expired session instead of requiring login', async () => {
    const fetchMock = respond(200, { id_token: 'new-id', expires_in: 3600 });
    seed({ expiresIn: -HOUR });
    expect(await ensureSession()).toBe(true);
    expect(getIdToken()).toBe('new-id');
    expect(localStorage.getItem('mp.refresh.token')).toBe('refresh-1');
    expect(fetchMock.mock.calls[0][1].body.get('grant_type')).toBe('refresh_token');
  });

  it('shares one refresh between concurrent callers', async () => {
    const fetchMock = respond(200, { id_token: 'new-id', expires_in: 3600 });
    seed({ expiresIn: -HOUR });
    expect(await Promise.all([ensureSession(), ensureSession()])).toEqual([true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('needs login when there is no refresh token', async () => {
    const fetchMock = respond(200);
    seed({ expiresIn: -HOUR, refreshToken: null });
    expect(await ensureSession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clears tokens when Cognito rejects the refresh token', async () => {
    respond(400);
    seed({ expiresIn: -HOUR });
    expect(await ensureSession()).toBe(false);
    expect(localStorage.getItem('mp.refresh.token')).toBeNull();
  });

  it('keeps the refresh token through a server error', async () => {
    respond(503);
    seed({ expiresIn: -HOUR });
    expect(await ensureSession()).toBe(false);
    expect(localStorage.getItem('mp.refresh.token')).toBe('refresh-1');
  });
});

describe('getFreshIdToken', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('returns the renewed token', async () => {
    respond(200, { id_token: 'new-id', expires_in: 3600 });
    seed({ expiresIn: -HOUR });
    expect(await getFreshIdToken()).toBe('new-id');
  });

  it('throws instead of returning an unusable token', async () => {
    respond(503);
    seed({ expiresIn: -HOUR });
    await expect(getFreshIdToken()).rejects.toThrow('could not be renewed');
  });
});
