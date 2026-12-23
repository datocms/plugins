import type { Site } from 'datocms-plugin-sdk';
import { useEffect } from 'react';
import { useWindowSize } from 'usehooks-ts';
import { saveSidebarWidth } from './persistedWidth';

/** Remembers the width of the sidebar frame, on every resize */
export function usePersistedSidebarWidth(site: Site) {
  const { width } = useWindowSize();

  useEffect(() => {
    saveSidebarWidth(site, width);
  }, [width, site]);
}
