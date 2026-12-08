import { describe, expect, it, vi } from 'vitest';

import { SessionEventHandler } from '#/tui/controllers/session-event-handler';
import { getBuiltInPalette } from '#/tui/theme';
import { TurnTimeline } from '#/tui/utils/turn-timeline';
import { formatSpeed, type SpeedTotals } from '#/utils/usage/speed';

function makeHost() {
  const host = {
    state: {
      appState: {
        sessionId: 's1',
        streamingPhase: 'waiting',
        isCompacting: false,
        model: 'kimi-model',
        permissionMode: 'auto',
        stepRetry: null,
      },
      queuedMessages: [],
      queuedMessageDispatchPending: false,
      theme: { palette: getBuiltInPalette('dark') },
      toolOutputExpanded: false,
      transcriptContainer: { addChild: vi.fn() },
      ui: { requestRender: vi.fn() },
      footer: { setStreamingSpeed: vi.fn(), setBackgroundCounts: vi.fn() },
    },
    session: { id: 's1' },
    aborted: false,
    sessionEventUnsubscribe: undefined,
    streamingUI: {
      timeline: new TurnTimeline(),
      setTurnId: vi.fn(),
      setStep: vi.fn(),
      flushNow: vi.fn(),
      resetToolUi: vi.fn(),
      clearNotifyPanel: vi.fn(),
      markNotifyPanelEnded: vi.fn(),
      finalizeTurn: vi.fn(),
      finalizeLiveTextBuffers: vi.fn(),
      completeToolResult: vi.fn(),
      hasThinkingDraft: vi.fn(() => false),
      appendAssistantDelta: vi.fn(),
      appendThinkingDelta: vi.fn(),
      scheduleFlush: vi.fn(),
      flushThinkingToTranscript: vi.fn(),
      discardStepOutput: vi.fn(),
    },
    requireSession: vi.fn(),
    setAppState: vi.fn((patch: Record<string, unknown>) =>
      Object.assign(host.state.appState, patch),
    ),
    patchLivePane: vi.fn(),
    resetLivePane: vi.fn(),
    showError: vi.fn(),
    showStatus: vi.fn(),
    showNotice: vi.fn(),
    track: vi.fn(),
    recordSessionActivity: vi.fn(),
    noteCompactionFinished: vi.fn(),
    updateActivityPane: vi.fn(),
    mountEditorReplacement: vi.fn(),
    restoreEditor: vi.fn(),
    restoreInputText: vi.fn(),
    appendTranscriptEntry: vi.fn(),
    sendNormalUserInput: vi.fn(),
    sendQueuedMessage: vi.fn(),
    shiftQueuedMessage: vi.fn(),
    btwPanelController: { routeEvent: vi.fn(() => false) },
    tasksBrowserController: {},
    surveyController: {
      notifyToolCallStarted: vi.fn(),
      notifyToolCallEnded: vi.fn(),
      notifySubagentSpawned: vi.fn(),
    },
  };
  return { host: host as any };
}

const turnStarted = {
  type: 'turn.started',
  sessionId: 's1',
  agentId: 'main',
  turnId: 1,
} as const;

function assistantDelta(delta: string) {
  return {
    type: 'assistant.delta',
    sessionId: 's1',
    agentId: 'main',
    turnId: 1,
    delta,
  } as const;
}

function stepCompleted(output: number, streamDurationMs: number, step = 1) {
  return {
    type: 'turn.step.completed',
    sessionId: 's1',
    agentId: 'main',
    turnId: 1,
    step,
    usage: { output, inputOther: 0, inputCacheRead: 0, inputCacheCreation: 0 },
    llmStreamDurationMs: streamDurationMs,
  } as const;
}

function turnEnded(reason: 'completed' | 'cancelled') {
  return { type: 'turn.ended', sessionId: 's1', agentId: 'main', turnId: 1, reason } as const;
}

describe('SessionEventHandler model speed summary', () => {
  it('appends the weighted average decode speed when the turn completes', () => {
    const { host } = makeHost();
    const handler = new SessionEventHandler(host);
    handler.handleEvent(turnStarted as any, vi.fn());
    handler.handleEvent(stepCompleted(200, 5000, 1) as any, vi.fn());
    handler.handleEvent(stepCompleted(100, 1000, 2) as any, vi.fn());
    handler.handleEvent(turnEnded('completed') as any, vi.fn());

    expect(host.appendTranscriptEntry).toHaveBeenCalledTimes(1);
    expect(host.appendTranscriptEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'status',
        turnId: '1',
        content: 'Model speed · 50.0 tok/s',
      }),
    );
  });

  it('does not append a speed summary when the turn is cancelled', () => {
    const { host } = makeHost();
    const handler = new SessionEventHandler(host);
    handler.handleEvent(turnStarted as any, vi.fn());
    handler.handleEvent(stepCompleted(200, 5000) as any, vi.fn());
    handler.handleEvent(turnEnded('cancelled') as any, vi.fn());

    expect(host.appendTranscriptEntry).not.toHaveBeenCalled();
  });

  it('skips the summary when no streamed output is measurable', () => {
    const { host } = makeHost();
    const handler = new SessionEventHandler(host);
    handler.handleEvent(turnStarted as any, vi.fn());
    handler.handleEvent(stepCompleted(0, 5000) as any, vi.fn());
    handler.handleEvent(turnEnded('completed') as any, vi.fn());

    expect(host.appendTranscriptEntry).not.toHaveBeenCalled();
  });

  it('keeps the exact turn speed on the footer after the turn completes, matching the summary', () => {
    const { host } = makeHost();
    const handler = new SessionEventHandler(host);
    handler.handleEvent(turnStarted as any, vi.fn());
    handler.handleEvent(stepCompleted(200, 5000, 1) as any, vi.fn());

    expect(host.state.footer.setStreamingSpeed).toHaveBeenLastCalledWith({
      outputTokens: 200,
      streamDurationMs: 5000,
    });
    expect(host.state.ui.requestRender).toHaveBeenCalled();

    handler.handleEvent(turnEnded('completed') as any, vi.fn());

    const lastSpeedCall = vi
      .mocked(host.state.footer.setStreamingSpeed)
      .mock.calls.at(-1) as [SpeedTotals | undefined];
    const footerSpeed = formatSpeed(lastSpeedCall[0]!);
    expect(footerSpeed).toBe('40.0 tok/s');
    expect(host.appendTranscriptEntry).toHaveBeenCalledWith(
      expect.objectContaining({ content: `Model speed · ${footerSpeed}` }),
    );
  });

  it('updates the footer with a live estimate while tokens stream, then snaps to exact totals', () => {
    const { host } = makeHost();
    const handler = new SessionEventHandler(host);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      handler.handleEvent(turnStarted as any, vi.fn());
      handler.handleEvent(assistantDelta('abcd') as any, vi.fn());
      expect(host.state.footer.setStreamingSpeed).toHaveBeenLastCalledWith({
        outputTokens: 1,
        streamDurationMs: 0,
      });

      now.mockReturnValue(1_001_000);
      handler.handleEvent(assistantDelta('efgh') as any, vi.fn());
      const liveTotals = vi
        .mocked(host.state.footer.setStreamingSpeed)
        .mock.calls.at(-1)?.[0] as SpeedTotals | undefined;
      expect(formatSpeed(liveTotals!)).toBe('2.0 tok/s');

      handler.handleEvent(stepCompleted(10, 500) as any, vi.fn());
      expect(host.state.footer.setStreamingSpeed).toHaveBeenLastCalledWith({
        outputTokens: 10,
        streamDurationMs: 500,
      });

      handler.handleEvent(turnEnded('completed') as any, vi.fn());
      const retainedSpeed = vi
        .mocked(host.state.footer.setStreamingSpeed)
        .mock.calls.at(-1)?.[0] as SpeedTotals | undefined;
      expect(formatSpeed(retainedSpeed!)).toBe('20.0 tok/s');
      expect(host.appendTranscriptEntry).toHaveBeenCalledWith(
        expect.objectContaining({ content: 'Model speed · 20.0 tok/s' }),
      );
    } finally {
      now.mockRestore();
    }
  });

  it('drops the live estimate and keeps the completed-step average when a turn is cancelled', () => {
    const { host } = makeHost();
    const handler = new SessionEventHandler(host);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      handler.handleEvent(turnStarted as any, vi.fn());
      handler.handleEvent(stepCompleted(200, 5000) as any, vi.fn());
      now.mockReturnValue(1_001_000);
      handler.handleEvent(assistantDelta('abcdefgh') as any, vi.fn());
      handler.handleEvent(turnEnded('cancelled') as any, vi.fn());
    } finally {
      now.mockRestore();
    }

    expect(host.state.footer.setStreamingSpeed).toHaveBeenLastCalledWith({
      outputTokens: 200,
      streamDurationMs: 5000,
    });
    expect(host.appendTranscriptEntry).not.toHaveBeenCalled();
  });

  it('clears the footer speed when runtime state resets', () => {
    const { host } = makeHost();
    const handler = new SessionEventHandler(host);
    handler.handleEvent(turnStarted as any, vi.fn());
    handler.handleEvent(stepCompleted(200, 5000) as any, vi.fn());
    handler.resetRuntimeState();

    expect(host.state.footer.setStreamingSpeed).toHaveBeenLastCalledWith(undefined);
  });

  it('clears the footer speed at the start of the next turn', () => {
    const { host } = makeHost();
    const handler = new SessionEventHandler(host);
    handler.handleEvent(turnStarted as any, vi.fn());
    handler.handleEvent(stepCompleted(200, 5000) as any, vi.fn());

    vi.mocked(host.state.footer.setStreamingSpeed).mockClear();
    handler.handleEvent(turnStarted as any, vi.fn());

    expect(host.state.footer.setStreamingSpeed).toHaveBeenCalledWith(undefined);
  });

  it('resets accumulated speed at the start of the next turn', () => {
    const { host } = makeHost();
    const handler = new SessionEventHandler(host);
    handler.handleEvent(turnStarted as any, vi.fn());
    handler.handleEvent(stepCompleted(200, 5000) as any, vi.fn());
    handler.handleEvent(turnEnded('completed') as any, vi.fn());

    vi.mocked(host.appendTranscriptEntry).mockClear();
    handler.handleEvent(turnStarted as any, vi.fn());
    handler.handleEvent(turnEnded('completed') as any, vi.fn());

    expect(host.appendTranscriptEntry).not.toHaveBeenCalled();
  });
});
