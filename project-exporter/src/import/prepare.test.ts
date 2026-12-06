import { defaultMetadata, metadataPayload } from './prepare';

describe('defaultMetadata', () => {
  it('keeps the shape the API takes', () => {
    const value = {
      alt: { en: 'Alt' },
      title: { en: null },
      custom_data: { en: {} },
      focal_point: { x: 0.2, y: 0.8 },
      poster_time: null,
    };
    expect(defaultMetadata(value)).toBe(value);
  });

  it('turns metadata by locale into values by locale, one focal point and one poster time', () => {
    expect(
      defaultMetadata({
        en: { alt: 'Alt', title: null, custom_data: { a: '1' }, focal_point: null },
        it: { alt: 'Testo', title: 'Titolo', custom_data: {}, focal_point: { x: 0.2, y: 0.8 } },
      }),
    ).toEqual({
      alt: { en: 'Alt', it: 'Testo' },
      title: { it: 'Titolo' },
      custom_data: { en: { a: '1' }, it: {} },
      focal_point: { x: 0.2, y: 0.8 },
      poster_time: null,
    });
    expect(
      defaultMetadata({
        en: { alt: null, title: null, custom_data: {}, focal_point: null, poster_time: 1.5 },
        it: { alt: null, title: null, custom_data: {}, focal_point: null, poster_time: 1.5 },
      }).poster_time,
    ).toBe(1.5);
    expect(defaultMetadata(undefined)).toEqual({});
  });
});

describe('metadataPayload', () => {
  const metadata = {
    alt: { en: 'Alt' },
    title: { it: 'Titolo' },
    custom_data: { en: { a: '1' } },
    focal_point: { x: 0.2, y: 0.8 },
    poster_time: null,
  };

  it('sends metadata by field to a project that hands it out by field', () => {
    expect(metadataPayload(metadata, true, ['en', 'it'])).toBe(metadata);
  });

  it('sends it by locale, complete, to a project that hands it out by locale', () => {
    expect(metadataPayload(metadata, false, ['en', 'it'])).toEqual({
      en: {
        alt: 'Alt',
        title: null,
        custom_data: { a: '1' },
        focal_point: { x: 0.2, y: 0.8 },
        poster_time: null,
      },
      it: {
        alt: null,
        title: 'Titolo',
        custom_data: {},
        focal_point: { x: 0.2, y: 0.8 },
        poster_time: null,
      },
    });
    expect(metadataPayload({}, false, ['en'])).toEqual({
      en: { alt: null, title: null, custom_data: {}, focal_point: null, poster_time: null },
    });
  });
});
