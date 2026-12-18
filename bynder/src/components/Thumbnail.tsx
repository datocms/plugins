import { useState } from 'react';
import { TYPE_ICONS } from '../icons';
import type { BynderAssetType } from '../types';
import styles from './Thumbnail.module.css';

type Props = {
  /** A small picture of the asset, or null when Bynder has none */
  url: string | null;
  type: BynderAssetType;
};

/**
 * The picture of an asset, in the image slot of an EntityRow. It is
 * decorative (the row names the asset next to it), loads lazily and shows
 * whole. Without a picture, or when it fails to load, the glyph of the
 * asset's type stands in its place.
 */
export default function Thumbnail({ url, type }: Props) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = url !== null && url !== failedUrl;
  const Icon = TYPE_ICONS[type];

  return (
    <span className={styles.frame}>
      {showImage ? (
        <img
          key={url}
          className={styles.image}
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <span className={styles.fallback}>
          <Icon />
        </span>
      )}
    </span>
  );
}
