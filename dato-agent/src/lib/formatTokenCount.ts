/** Compact token count for labels: 1000000 → "1M", 128000 → "128K". */
export function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000 && tokens % 100_000 === 0)
    return `${tokens / 1_000_000}M`;
  if (tokens >= 1_000 && tokens % 1_000 === 0) return `${tokens / 1_000}K`;
  return tokens.toLocaleString('en');
}
