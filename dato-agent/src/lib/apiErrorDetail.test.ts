import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { apiErrorDetail } from './apiErrorDetail';

describe('apiErrorDetail', () => {
  it.each([
    [
      { type: 'error', error: { type: 'x', message: 'No credit.' } },
      'No credit.',
    ],
    [{ error: 'No credit.' }, 'No credit.'],
    [{ message: 'No credit.' }, 'No credit.'],
    [{ detail: 'No credit.' }, 'No credit.'],
    [{ code: 17 }, ''],
  ])('reads the message in %j', (body, detail) => {
    const error = Anthropic.APIError.generate(
      402,
      body,
      undefined,
      new Headers(),
    );
    expect(apiErrorDetail(error)).toBe(detail);
  });

  it.each([
    ['Plain text.', 'Plain text.'],
    ['<html><h1>Too large</h1></html>', ''],
    [undefined, ''],
  ])('reads a body that is not JSON: %s', (text, detail) => {
    const error = Anthropic.APIError.generate(
      413,
      undefined,
      text,
      new Headers(),
    );
    expect(apiErrorDetail(error)).toBe(detail);
  });
});
