import { describe, expect, it } from 'vitest';

import {
  addSpeedSample,
  addStreamedChars,
  EMPTY_SPEED_TOTALS,
  EMPTY_STREAM_CHAR_COUNTS,
  formatSpeed,
  MIN_STREAM_MS_FOR_TPS,
  speedTokensPerSecond,
  streamedTokenEstimate,
} from '#/utils/usage/speed';

describe('addSpeedSample', () => {
  it('accumulates output tokens and stream duration', () => {
    const first = addSpeedSample(EMPTY_SPEED_TOTALS, { outputTokens: 100, streamDurationMs: 2000 });
    const second = addSpeedSample(first, { outputTokens: 50, streamDurationMs: 1000 });
    expect(second).toEqual({ outputTokens: 150, streamDurationMs: 3000 });
  });

  it('ignores negative and non-finite samples', () => {
    const totals = addSpeedSample(EMPTY_SPEED_TOTALS, {
      outputTokens: -10,
      streamDurationMs: Number.NaN,
    });
    expect(totals).toEqual({ outputTokens: 0, streamDurationMs: 0 });
  });
});

describe('speedTokensPerSecond', () => {
  it('computes tokens per second from the accumulated values', () => {
    expect(speedTokensPerSecond({ outputTokens: 200, streamDurationMs: 5000 })).toBe(40);
  });

  it('normalizes multiple steps by total tokens over total stream time', () => {
    const totals = addSpeedSample(
      addSpeedSample(EMPTY_SPEED_TOTALS, { outputTokens: 300, streamDurationMs: 1000 }),
      { outputTokens: 100, streamDurationMs: 3000 },
    );
    expect(speedTokensPerSecond(totals)).toBe(100);
  });

  it('returns undefined without output tokens', () => {
    expect(speedTokensPerSecond({ outputTokens: 0, streamDurationMs: 5000 })).toBeUndefined();
  });

  it('returns undefined when the stream is too short to measure', () => {
    expect(
      speedTokensPerSecond({ outputTokens: 20, streamDurationMs: MIN_STREAM_MS_FOR_TPS - 1 }),
    ).toBeUndefined();
    expect(
      speedTokensPerSecond({ outputTokens: 20, streamDurationMs: MIN_STREAM_MS_FOR_TPS }),
    ).toBe(400);
  });
});

describe('streamed token estimate', () => {
  it('counts ASCII at four characters per token and non-ASCII at one', () => {
    const counts = addStreamedChars(addStreamedChars(EMPTY_STREAM_CHAR_COUNTS, 'abcd'), '你好');
    expect(counts).toEqual({ asciiChars: 4, nonAsciiChars: 2 });
    expect(streamedTokenEstimate(counts)).toBe(3);
  });

  it('rounds partial ASCII tokens up across accumulated deltas', () => {
    const counts = addStreamedChars(
      addStreamedChars(EMPTY_STREAM_CHAR_COUNTS, 'abc'),
      'defgh',
    );
    expect(streamedTokenEstimate(counts)).toBe(2);
  });
});

describe('formatSpeed', () => {
  it('formats tokens per second without the output token count', () => {
    expect(formatSpeed({ outputTokens: 200, streamDurationMs: 5000 })).toBe('40.0 tok/s');
  });

  it('uses the same format for larger token counts', () => {
    expect(formatSpeed({ outputTokens: 1229, streamDurationMs: 30000 })).toBe('41.0 tok/s');
  });

  it('returns undefined when the speed cannot be measured', () => {
    expect(formatSpeed({ outputTokens: 0, streamDurationMs: 5000 })).toBeUndefined();
    expect(formatSpeed({ outputTokens: 10, streamDurationMs: 10 })).toBeUndefined();
  });
});
