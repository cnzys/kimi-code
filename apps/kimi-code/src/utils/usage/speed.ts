export const MIN_STREAM_MS_FOR_TPS = 50;

export interface SpeedSample {
  readonly outputTokens: number;
  readonly streamDurationMs: number;
}

export interface SpeedTotals {
  readonly outputTokens: number;
  readonly streamDurationMs: number;
}

export const EMPTY_SPEED_TOTALS: SpeedTotals = { outputTokens: 0, streamDurationMs: 0 };

function nonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function addSpeedSample(totals: SpeedTotals, sample: SpeedSample): SpeedTotals {
  return {
    outputTokens: totals.outputTokens + nonNegative(sample.outputTokens),
    streamDurationMs: totals.streamDurationMs + nonNegative(sample.streamDurationMs),
  };
}

export function speedTokensPerSecond(totals: SpeedTotals): number | undefined {
  if (totals.outputTokens <= 0) return undefined;
  if (totals.streamDurationMs < MIN_STREAM_MS_FOR_TPS) return undefined;
  return totals.outputTokens / (totals.streamDurationMs / 1000);
}

export function formatTokensPerSecond(tokensPerSecond: number): string {
  return `${tokensPerSecond.toFixed(1)} tok/s`;
}

export function formatSpeed(totals: SpeedTotals): string | undefined {
  const tps = speedTokensPerSecond(totals);
  if (tps === undefined) return undefined;
  return formatTokensPerSecond(tps);
}

export interface StreamCharCounts {
  readonly asciiChars: number;
  readonly nonAsciiChars: number;
}

export const EMPTY_STREAM_CHAR_COUNTS: StreamCharCounts = { asciiChars: 0, nonAsciiChars: 0 };

export function addStreamedChars(counts: StreamCharCounts, delta: string): StreamCharCounts {
  let asciiChars = counts.asciiChars;
  let nonAsciiChars = counts.nonAsciiChars;
  for (const char of delta) {
    if (char.codePointAt(0)! <= 0x7f) asciiChars += 1;
    else nonAsciiChars += 1;
  }
  return { asciiChars, nonAsciiChars };
}

export function streamedTokenEstimate(counts: StreamCharCounts): number {
  return Math.ceil(counts.asciiChars / 4) + counts.nonAsciiChars;
}
