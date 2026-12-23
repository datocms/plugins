import type { ApiTypes } from '@datocms/cma-client-browser';
import { buildClient } from '@datocms/cma-client-browser';
import type {
  FileFieldValue,
  RenderFieldExtensionCtx,
} from 'datocms-plugin-sdk';
import Button from 'datocms-react-ui/Button';
import Callout from 'datocms-react-ui/Callout';
import { DisclosureChevron } from 'datocms-react-ui/Chevron';
import FeedbackDot from 'datocms-react-ui/FeedbackDot';
import Pill from 'datocms-react-ui/Pill';
import RawButton from 'datocms-react-ui/RawButton';
import Spinner from 'datocms-react-ui/Spinner';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { getMaybeLocalizedValue } from '../utils/getMaybeLocalizedValue.ts';
import { humanReadableLocale } from '../utils/humanReadableLocale.ts';
import { type LocaleCheck, summarize } from '../utils/summarize.ts';
import s from './AssetLocalizationChecker.module.css';

type AltTitleValidators = {
  required_alt_title?: {
    title: boolean;
    alt: boolean;
  };
};

/** One cell of the details: the value, or "Missing" */
function ValueCell({
  value,
  required,
}: {
  value: string | null;
  required: boolean;
}) {
  if (value) {
    return (
      <td className={s.valueCell}>
        <span className={s.value} title={value}>
          <FeedbackDot tone="success" />
          <span className={s.valueText}>{value}</span>
        </span>
      </td>
    );
  }

  return (
    <td className={s.valueCell}>
      <span className={s.value}>
        <FeedbackDot tone={required ? 'danger' : 'warning'} />
        <span className={s.missing}>Missing</span>
      </span>
    </td>
  );
}

/** Each locale's title and alt text, and the actions that fix them */
function Details({
  id,
  checks,
  currentLocale,
  required,
  overridden,
  onEditAsset,
  onEditFieldMetadata,
}: {
  id: string;
  checks: LocaleCheck[];
  currentLocale: string;
  required: { title: boolean; alt: boolean };
  overridden: string[];
  onEditAsset: () => Promise<void>;
  onEditFieldMetadata: () => Promise<void>;
}) {
  return (
    <div id={id} className={s.details}>
      <table className={s.table}>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Locale</span>
            </th>
            <th scope="col">Title{required.title && ' (required)'}</th>
            <th scope="col">Alt text{required.alt && ' (required)'}</th>
          </tr>
        </thead>
        <tbody>
          {checks.map((check) => (
            <tr key={check.code}>
              <th scope="row" className={s.locale}>
                <span className={s.localeName}>
                  {check.label}
                  {check.code === currentLocale && <Pill>Current</Pill>}
                </span>
              </th>
              <ValueCell value={check.title} required={required.title} />
              <ValueCell value={check.alt} required={required.alt} />
            </tr>
          ))}
        </tbody>
      </table>

      {overridden.length > 0 && (
        <p className={s.note}>
          This field sets its own {overridden.join(' and ')}, which replaces the
          asset’s in every locale.
        </p>
      )}

      <div className={s.actions}>
        <Button label="Edit asset" onClick={onEditAsset} />
        {overridden.length > 0 && (
          <Button
            tone="ghost"
            label="Edit field metadata"
            onClick={onEditFieldMetadata}
          />
        )}
      </div>
    </div>
  );
}

export const AssetLocalizationChecker = ({
  ctx,
}: {
  ctx: RenderFieldExtensionCtx;
}) => {
  const {
    formValues,
    fieldPath,
    currentUserAccessToken,
    field: {
      attributes: { validators },
    },
    environment,
    locale: currentLocale,
  } = ctx;

  const detailsId = useId();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [fetchedImageData, setFetchedImageData] = useState<ApiTypes.Upload>();
  const [loadError, setLoadError] = useState<string>();

  const client = useMemo(() => {
    if (!currentUserAccessToken) {
      return null;
    }
    return buildClient({
      apiToken: currentUserAccessToken,
      ...(environment ? { environment } : {}),
      baseUrl: ctx.cmaBaseUrl,
    });
  }, [currentUserAccessToken, environment, ctx.cmaBaseUrl]);

  const imageField = getMaybeLocalizedValue(
    formValues,
    fieldPath,
  ) as FileFieldValue | null;
  const upload_id = imageField?.upload_id;
  const fieldLevelAlt = imageField?.alt || null;
  const fieldLevelTitle = imageField?.title || null;
  const typedValidators = validators as AltTitleValidators;
  const isTitleRequired = !!typedValidators?.required_alt_title?.title;
  const isAltRequired = !!typedValidators?.required_alt_title?.alt;

  // The locales of this record, or of the project for a record that has none
  const recordLocales = formValues?.internalLocales as string[] | undefined;
  const locales = recordLocales?.length
    ? recordLocales
    : ctx.site.attributes.locales;

  // The metadata shown belongs to the asset in the field: a newly picked
  // asset shows the loading line until its own metadata arrives
  const metadata =
    fetchedImageData?.id === upload_id
      ? fetchedImageData?.default_field_metadata
      : undefined;

  // What each locale ends up with: the field's own value first, then the
  // asset's default for that locale
  const checks = useMemo<LocaleCheck[] | null>(() => {
    if (!metadata) {
      return null;
    }
    return locales.map((code) => ({
      code,
      label: humanReadableLocale(code),
      title: fieldLevelTitle ?? (metadata.title[code] || null),
      alt: fieldLevelAlt ?? (metadata.alt[code] || null),
    }));
  }, [metadata, locales, fieldLevelTitle, fieldLevelAlt]);

  const fetchAsset = useCallback(async () => {
    if (!client || !upload_id) {
      return;
    }
    try {
      setLoadError(undefined);
      setFetchedImageData(await client.uploads.find(upload_id));
    } catch (error) {
      console.error(error);
      setLoadError(String(error));
    }
  }, [client, upload_id]);

  useEffect(() => {
    fetchAsset();
  }, [fetchAsset]);

  /** The field has no asset: nothing to check */
  if (!imageField) {
    return null;
  }

  const editImage = async () => {
    if (await ctx.editUpload(imageField.upload_id)) {
      await fetchAsset();
    }
  };

  const editFieldMetadata = async () => {
    if (await ctx.editUploadMetadata(imageField)) {
      await fetchAsset();
    }
  };

  if (!currentUserAccessToken) {
    return (
      <Callout tone="warning" title="API access needed">
        To read the asset's title and alt text, this plugin needs to make API
        calls on behalf of the current user. Ask a project admin to allow it in
        the plugin settings.
      </Callout>
    );
  }

  if (loadError && !checks) {
    return (
      <div className={s.line}>
        <FeedbackDot tone="danger" />
        <span>Couldn’t check the title and alt text</span>
        <Button tone="ghost" label="Try again" onClick={fetchAsset} />
      </div>
    );
  }

  if (!checks) {
    return (
      <div className={s.line}>
        <Spinner inline label={false} />
        <span>Checking the title and alt text</span>
      </div>
    );
  }

  const summary = summarize(checks, {
    title: isTitleRequired,
    alt: isAltRequired,
  });
  const overridden: string[] = [];
  if (fieldLevelTitle) {
    overridden.push('title');
  }
  if (fieldLevelAlt) {
    overridden.push('alt text');
  }

  return (
    <div>
      <RawButton
        className={s.summary}
        expandable={{ open: detailsOpen, controls: detailsId }}
        onClick={() => setDetailsOpen((open) => !open)}
      >
        <DisclosureChevron open={detailsOpen} />
        <FeedbackDot tone={summary.tone} />
        <span>{summary.text}</span>
      </RawButton>

      {detailsOpen && (
        <Details
          id={detailsId}
          checks={checks}
          currentLocale={currentLocale}
          required={{ title: isTitleRequired, alt: isAltRequired }}
          overridden={overridden}
          onEditAsset={editImage}
          onEditFieldMetadata={editFieldMetadata}
        />
      )}
    </div>
  );
};
