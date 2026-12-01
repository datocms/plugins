/**
 * The name of an asset: its filename, or 'Asset 123' when it has none. A
 * stored value that is no asset (left over from another mode of the field)
 * has no upload id either: it is an 'Unknown asset'.
 */
export function assetTitle({
  filename,
  uploadId,
}: {
  filename?: string | null;
  uploadId?: string | null;
}): string {
  const name = typeof filename === 'string' ? filename.trim() : '';
  if (name) return name;
  return uploadId ? `Asset ${uploadId}` : 'Unknown asset';
}
