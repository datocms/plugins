import { Dropdown } from 'datocms-react-ui/Dropdown';
import TextualTrigger from 'datocms-react-ui/Dropdown/triggers/TextualTrigger';
import type { Format, MediaLayoutItem } from '../../types';
import {
  describeItemSize,
  describeSize,
  matchFormat,
} from '../../utils/formats';
import s from './styles.module.css';

type Props = {
  item: MediaLayoutItem;
  /** The formats that editors can pick in the field */
  formats: Format[];
  disabled: boolean;
  onPick: (format: Format) => void;
};

/**
 * The format of an image, on the right of its caption: its name, which
 * opens the menu of the formats of the field, each with its crop and size.
 * An image that matches no format (from before 4.0, or whose format the
 * settings dropped) shows its crop and size instead of a name. A read-only
 * field, or one with no formats, shows the value as text.
 */
export default function FormatMenu({ item, formats, disabled, onPick }: Props) {
  const current = matchFormat(item, formats);
  const label = current?.name ?? describeItemSize(item);

  if (disabled || formats.length === 0) {
    return <span className={s.value}>{label}</span>;
  }

  return (
    <Dropdown triggerComponent={TextualTrigger} label={label}>
      <Dropdown.Menu placement="bottom-end">
        {formats.map((format) => (
          <Dropdown.Option
            key={format.name}
            active={format === current}
            onPick={() => onPick(format)}
          >
            <span className={s.option}>
              {format.name}
              <span className={s.size}>
                {describeSize(format.aspectRatio, format.width)}
              </span>
            </span>
          </Dropdown.Option>
        ))}
      </Dropdown.Menu>
    </Dropdown>
  );
}
