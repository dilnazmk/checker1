import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../client/src/api.ts';

const fetchMock = vi.fn<typeof fetch>();

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('api client', () => {
  it('sends same-origin GET requests and returns parsed data', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ checks: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api('/checks')).resolves.toEqual({ checks: [] });
    expect(fetchMock).toHaveBeenCalledWith('/api/checks', {
      credentials: 'same-origin',
      method: 'GET',
    });
  });

  it('serializes JSON bodies for mutating requests', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 1 }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    await api('/groups', { name: 'Group A' });
    expect(fetchMock).toHaveBeenCalledWith('/api/groups', {
      credentials: 'same-origin',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Group A' }),
    });
  });

  it('returns an empty result for no-content responses', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api('/groups/1', undefined, 'DELETE')).resolves.toEqual({});
  });

  it('surfaces server errors and notifies the app about expired sessions', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'Session expired.' }), { status: 401 }));
    const dispatchEvent = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('window', { dispatchEvent });

    await expect(api('/checks')).rejects.toThrow('Session expired.');
    expect(dispatchEvent).toHaveBeenCalledOnce();
  });

  it('uses a clear fallback for malformed errors and network failures', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 42 }), { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api('/checks')).rejects.toThrow('The request could not be completed.');

    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(api('/checks')).rejects.toThrow('Cannot reach the server. Check your connection and try again.');
  });
});
