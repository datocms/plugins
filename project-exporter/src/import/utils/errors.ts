import { ApiError } from '@datocms/cma-client-browser';

/** A failed step, in words the user can act on. */
export class ImportError extends Error {
  constructor(what: string, cause: unknown) {
    super(`${what}: ${describeError(cause)}`);
    this.name = 'ImportError';
  }
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** The API's own error codes and details, or the error's message. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const reasons = error.errors.map(({ attributes }) => {
      const details = JSON.stringify(attributes.details ?? {});
      return details === '{}' ? attributes.code : `${attributes.code} ${details}`;
    });
    return reasons.join('; ') || `the API answered ${error.response.status}`;
  }
  return error instanceof Error ? error.message : String(error);
}
