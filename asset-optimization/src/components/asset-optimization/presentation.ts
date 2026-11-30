export const ASSET_PAGE_SIZE = 100;

/** Only copy the visible page, regardless of the size of the result set. */
export function getAssetPage<T>(assets: readonly T[], requestedPage: number) {
  const totalPages = Math.max(1, Math.ceil(assets.length / ASSET_PAGE_SIZE));
  const page = Math.max(0, Math.min(requestedPage, totalPages - 1));
  const start = page * ASSET_PAGE_SIZE;
  const end = Math.min(start + ASSET_PAGE_SIZE, assets.length);

  return {
    assets: assets.slice(start, end),
    page,
    totalPages,
    start,
    end,
  };
}
