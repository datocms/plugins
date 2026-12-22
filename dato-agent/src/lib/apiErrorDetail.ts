/**
 * The readable part of an SDK error, or `''`. The SDK puts the whole JSON or
 * HTML body in `message` when it doesn't find a message at the top level.
 */
export function apiErrorDetail(error: unknown): string {
  const { error: body, message } = (error ?? {}) as {
    error?: unknown;
    message?: unknown;
  };
  if (body && typeof body === 'object') {
    const { error: nested, ...outer } = body as Record<string, unknown>;
    const candidates = [
      (nested as { message?: unknown } | null | undefined)?.message,
      nested,
      outer.message,
      outer.detail,
    ];
    const found = candidates.find(
      (value): value is string => typeof value === 'string' && !!value.trim(),
    );
    return found?.trim() ?? '';
  }
  const text =
    typeof message === 'string' ? message.replace(/^\d{3}\s+/, '').trim() : '';
  return /^<|^status code \(no body\)$/.test(text) ? '' : text;
}
