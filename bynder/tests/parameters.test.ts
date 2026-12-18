import { describe, expect, it } from 'vitest';
import {
  fieldParameterErrors,
  normalizeFieldParameters,
  normalizePluginParameters,
  normalizePortalUrl,
  validateConnection,
  validatePortalUrl,
  validFieldParameters,
} from '../src/lib/parameters';

describe('the portal address', () => {
  it('becomes the origin of what was pasted', () => {
    expect(normalizePortalUrl('example.bynder.com')).toBe(
      'https://example.bynder.com',
    );
    expect(
      normalizePortalUrl(' https://example.bynder.com/account/dashboard/ '),
    ).toBe('https://example.bynder.com');
  });

  it('stays as typed when it is not an address', () => {
    expect(normalizePortalUrl('not an address')).toBe('not an address');
  });

  it('is refused with what to fix', () => {
    expect(validatePortalUrl('')).toMatch(/Enter the address/);
    expect(validatePortalUrl('bynder')).toMatch(/full address/);
    expect(validatePortalUrl('http://example.bynder.com')).toMatch(/https/);
    expect(validatePortalUrl('https://me:secret@example.bynder.com')).toMatch(
      /user name/,
    );
    expect(validatePortalUrl('https://example.bynder.com')).toBeNull();
  });
});

describe('the plugin settings', () => {
  it('start with no connection and a confirmation before publishing', () => {
    expect(normalizePluginParameters(undefined)).toEqual({
      paramsVersion: '1',
      portalUrl: '',
      token: '',
      publishCheck: 'confirm',
    });
  });

  it('keep what was saved', () => {
    expect(
      normalizePluginParameters({
        portalUrl: 'https://example.bynder.com/',
        token: ' abc ',
        publishCheck: 'block',
      }),
    ).toEqual({
      paramsVersion: '1',
      portalUrl: 'https://example.bynder.com',
      token: 'abc',
      publishCheck: 'block',
    });
  });

  it('need an address and a token', () => {
    expect(validateConnection({ portalUrl: '', token: '' }).errors).toEqual({
      portalUrl: 'Enter the address of your Bynder portal.',
      token: 'Enter the API token.',
    });
    expect(
      validateConnection({
        portalUrl: 'https://example.bynder.com',
        token: 'a',
      }).valid,
    ).toBe(true);
  });
});

describe('the field settings', () => {
  it('default to one asset of any type', () => {
    expect(normalizeFieldParameters({})).toEqual({
      paramsVersion: '1',
      cardinality: 'single',
      assetTypes: ['image', 'video', 'document', 'audio'],
    });
  });

  it('keep the chosen types in the order of the plugin, without unknown ones', () => {
    expect(
      normalizeFieldParameters({
        cardinality: 'multiple',
        assetTypes: ['video', '3d', 'image', 'video'],
      }),
    ).toEqual({
      paramsVersion: '1',
      cardinality: 'multiple',
      assetTypes: ['image', 'video'],
    });
  });

  it('are valid only as this version writes them', () => {
    const saved = {
      paramsVersion: '1',
      cardinality: 'single',
      assetTypes: ['image'],
    };
    expect(validFieldParameters(saved)).toBe(true);
    expect(fieldParameterErrors(saved)).toEqual({});
    expect(validFieldParameters({ ...saved, assetTypes: [] })).toBe(false);
    expect(fieldParameterErrors({})).toEqual({
      cardinality: 'Choose how many assets editors pick.',
      assetTypes: 'Choose at least one type of asset.',
    });
  });
});
