import type { RenderPageCtx } from 'datocms-plugin-sdk';
import FieldWrapper from 'datocms-react-ui/FieldWrapper';
import { Page } from 'datocms-react-ui/Page';
import RadioGroupInput from 'datocms-react-ui/RadioGroupInput';
import SwitchInput from 'datocms-react-ui/SwitchInput';
import debounce from 'lodash.debounce';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { OptimizationSettings } from '../../utils/optimizationUtils';
import NumberSetting, { type NumberSettingKey } from './NumberSetting';

// The format of the new files: the original one, or one target format. The
// settings keep it as preserveOriginalFormat and targetFormat.
const ORIGINAL_FORMAT = 'original';

const OUTPUT_FORMATS = [
  { value: ORIGINAL_FORMAT, label: 'Original format' },
  { value: 'webp', label: 'WebP' },
  { value: 'avif', label: 'AVIF' },
];

type SwitchSettingKey = keyof Pick<
  OptimizationSettings,
  | 'resizeLargeImages'
  | 'useAutoCompress'
  | 'useDpr'
  | 'useLossless'
  | 'useChromaSubsampling'
  | 'preserveColorProfile'
>;

interface SettingsFormProps {
  settings: OptimizationSettings;
  onSettingsChange: (newSettings: OptimizationSettings) => void;
  ctx: RenderPageCtx;
  /** The field of the asset collection, first in the group of the images */
  collectionField: ReactNode;
}

type GroupProps = {
  settings: OptimizationSettings;
  onNumberChange: (name: NumberSettingKey, value: number) => void;
  onSwitchChange: (name: SwitchSettingKey) => (value: boolean | null) => void;
  onFormatChange: (value: string | null) => void;
};

/** Which images a run handles: where they are, and how large */
function ImagesGroup({
  settings,
  onNumberChange,
  collectionField,
}: GroupProps & { collectionField: ReactNode }) {
  return (
    <Page.Group title="Images">
      {collectionField}
      <div className="form__field form__row">
        <div className="form__row__cell">
          <NumberSetting
            name="largeAssetThreshold"
            label="Large image threshold"
            hint="Images of this size or larger are optimized."
            unit="MB"
            value={settings.largeAssetThreshold}
            onChange={onNumberChange}
          />
        </div>
        <div className="form__row__cell">
          <NumberSetting
            name="veryLargeAssetThreshold"
            label="Very large image threshold"
            hint="Images of this size or larger get the very large settings."
            unit="MB"
            value={settings.veryLargeAssetThreshold}
            onChange={onNumberChange}
          />
        </div>
      </div>
      <NumberSetting
        name="minimumReduction"
        label="Minimum size reduction"
        hint="An image is replaced only when its new file is at least this much smaller."
        unit="%"
        value={settings.minimumReduction}
        onChange={onNumberChange}
      />
    </Page.Group>
  );
}

/** The format of the new files and how much they are compressed */
function CompressionGroup({
  settings,
  onNumberChange,
  onSwitchChange,
  onFormatChange,
}: GroupProps) {
  return (
    <Page.Group title="Format and compression">
      <FieldWrapper
        label="Output format"
        hint="With the original format, JPEG, PNG, GIF, WebP and AVIF images keep theirs, and images in other formats are skipped."
      >
        <RadioGroupInput
          small
          value={
            settings.preserveOriginalFormat
              ? ORIGINAL_FORMAT
              : settings.targetFormat
          }
          options={OUTPUT_FORMATS}
          onChange={onFormatChange}
        />
      </FieldWrapper>
      <FieldWrapper hint="Lets Imgix pick the best compression for each image (auto=compress).">
        <SwitchInput
          label="Automatic compression"
          value={settings.useAutoCompress}
          onChange={onSwitchChange('useAutoCompress')}
        />
      </FieldWrapper>
      <FieldWrapper
        hint={
          settings.useLossless
            ? "The quality settings don't apply while this is on."
            : 'Keeps every detail when the output format allows it.'
        }
      >
        <SwitchInput
          label="Lossless compression"
          value={settings.useLossless}
          onChange={onSwitchChange('useLossless')}
        />
      </FieldWrapper>
      {!settings.useLossless && (
        <div className="form__field form__row">
          <div className="form__row__cell">
            <NumberSetting
              name="qualityLarge"
              label="Large image quality"
              hint="From 0 to 100 (q). Higher keeps more detail."
              value={settings.qualityLarge}
              onChange={onNumberChange}
            />
          </div>
          <div className="form__row__cell">
            <NumberSetting
              name="qualityVeryLarge"
              label="Very large image quality"
              hint="From 0 to 100 (q). Higher keeps more detail."
              value={settings.qualityVeryLarge}
              onChange={onNumberChange}
            />
          </div>
        </div>
      )}
    </Page.Group>
  );
}

function ResizeGroup({ settings, onNumberChange, onSwitchChange }: GroupProps) {
  return (
    <Page.Group title="Resize">
      <FieldWrapper hint="Scales an image down when its longer side is over the max size.">
        <SwitchInput
          label="Resize large images"
          value={settings.resizeLargeImages}
          onChange={onSwitchChange('resizeLargeImages')}
        />
      </FieldWrapper>
      {settings.resizeLargeImages && (
        <div className="form__field form__row">
          <div className="form__row__cell">
            <NumberSetting
              name="resizeDimensionLarge"
              label="Max size of large images"
              hint="The longer side, in pixels."
              unit="px"
              value={settings.resizeDimensionLarge}
              onChange={onNumberChange}
            />
          </div>
          <div className="form__row__cell">
            <NumberSetting
              name="resizeDimensionVeryLarge"
              label="Max size of very large images"
              hint="The longer side, in pixels."
              unit="px"
              value={settings.resizeDimensionVeryLarge}
              onChange={onNumberChange}
            />
          </div>
        </div>
      )}
    </Page.Group>
  );
}

/** The fine-tuning of the Imgix output, closed until the user opens it */
function AdvancedGroup({ settings, onSwitchChange }: GroupProps) {
  const [open, setOpen] = useState(false);

  return (
    <Page.Group
      title="Advanced"
      collapse={{ open, onToggle: () => setOpen((value) => !value) }}
    >
      <FieldWrapper hint="Adds dpr=2 to the images over the very large threshold.">
        <SwitchInput
          label="Double pixel density for very large images"
          value={settings.useDpr}
          onChange={onSwitchChange('useDpr')}
        />
      </FieldWrapper>
      <FieldWrapper hint="Uses 4:4:4 chroma subsampling (chromasub=444) for JPEG images.">
        <SwitchInput
          label="Higher-quality chroma subsampling"
          value={settings.useChromaSubsampling}
          onChange={onSwitchChange('useChromaSubsampling')}
        />
      </FieldWrapper>
      <FieldWrapper hint="Keeps the color profile of the original (cs=origin), so colors stay accurate.">
        <SwitchInput
          label="Keep color profiles"
          value={settings.preserveColorProfile}
          onChange={onSwitchChange('preserveColorProfile')}
        />
      </FieldWrapper>
    </Page.Group>
  );
}

/**
 * The optimization settings, one group per topic. Every change saves itself
 * in the plugin parameters, 500 ms after the last one.
 */
const SettingsForm = ({
  settings,
  onSettingsChange,
  ctx,
  collectionField,
}: SettingsFormProps) => {
  // Create debounced function for saving settings to plugin parameters
  const debouncedSaveSettings = useRef<
    ((settings: OptimizationSettings) => void) | null
  >(null);

  // Update the plugin parameters when settings change
  useEffect(() => {
    debouncedSaveSettings.current = debounce(
      async (newSettings: OptimizationSettings) => {
        try {
          // Save settings to the plugin parameters
          await ctx.updatePluginParameters({
            optimization_settings: JSON.stringify(newSettings),
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          await ctx.alert(`Couldn't save the settings: ${message}`);
        }
      },
      500,
    ); // 500ms debounce

    return () => {
      // Cancel any pending debounced calls when component unmounts
      if (debouncedSaveSettings.current) {
        // @ts-expect-error - debounce cancel method is not in types
        debouncedSaveSettings.current.cancel();
      }
    };
  }, [ctx]);

  // Call the debounced function whenever settings change
  useEffect(() => {
    if (debouncedSaveSettings.current) {
      debouncedSaveSettings.current(settings);
    }
  }, [settings]);

  const groupProps: GroupProps = {
    settings,
    onNumberChange: (name, value) =>
      onSettingsChange({ ...settings, [name]: value }),
    onSwitchChange: (name) => (value) =>
      onSettingsChange({ ...settings, [name]: value === true }),
    onFormatChange: (value) => {
      if (!value) return;
      onSettingsChange(
        value === ORIGINAL_FORMAT
          ? { ...settings, preserveOriginalFormat: true }
          : { ...settings, preserveOriginalFormat: false, targetFormat: value },
      );
    },
  };

  return (
    <>
      <ImagesGroup {...groupProps} collectionField={collectionField} />
      <CompressionGroup {...groupProps} />
      <ResizeGroup {...groupProps} />
      <AdvancedGroup {...groupProps} />
    </>
  );
};

export default SettingsForm;
