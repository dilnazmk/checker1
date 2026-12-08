function errorMessage(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !('error' in value)) return undefined;
  return typeof value.error === 'string' ? value.error : undefined;
}

export async function api(path: string, body?: unknown, method?: string): Promise<unknown> {
  const requestMethod = method ?? (body !== undefined ? 'POST' : 'GET');
  const options: RequestInit = { credentials: 'same-origin', method: requestMethod };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  let response: Response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch { throw new Error('Cannot reach the server. Check your connection and try again.'); }
  if (response.status === 204) return {};
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    result = { error: 'The server returned an invalid response.' };
  }
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('session-expired'));
    throw new Error(errorMessage(result) ?? 'The request could not be completed.');
  }
  return result;
}
