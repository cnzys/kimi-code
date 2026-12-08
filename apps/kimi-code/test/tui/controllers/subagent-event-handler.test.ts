import type { Event } from '@moonshot-ai/kimi-code-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgentSwarmProgressComponent } from '#/tui/components/messages/agent-swarm-progress';
import {
  SubAgentEventHandler,
  type SubagentLifecycleEvent,
} from '#/tui/controllers/subagent-event-handler';

function makeSwarmHandler() {
  const requestRender = vi.fn();
  const programStatus = {
    startSubagent: vi.fn(),
    touchSubagent: vi.fn(),
    completeSubagent: vi.fn(),
    failSubagent: vi.fn(),
    cancelSubagent: vi.fn(),
  };
  const transcriptContainer = { addChild: vi.fn() };
  const dockChild = { render: vi.fn(() => ['dock line']) };
  const host = {
    programStatus,
    state: {
      appState: { availableModels: {}, swarmMode: true },
      ui: {
        requestRender,
        terminal: { rows: 40, columns: 120 },
        children: [transcriptContainer, dockChild],
      },
      transcriptContainer,
      dockContainer: undefined,
    },
    streamingUI: {
      getToolComponent: vi.fn(() => undefined),
      getActiveToolCall: vi.fn(() => undefined),
      onToolCallStart: vi.fn(),
      getTurnContext: vi.fn(() => ({ turnId: 1, step: 0 })),
      removeToolComponentIfInactive: vi.fn(),
      finalizeLiveTextBuffers: vi.fn(),
    },
    appendTranscriptEntry: vi.fn(),
    btwPanelController: { routeEvent: vi.fn(() => false) },
    tasksBrowserController: { repaint: vi.fn() },
    updateActivityPane: vi.fn(),
  };
  const syncBackgroundAgentBadge = vi.fn();
  const handler = new SubAgentEventHandler(host as never, {
    backgroundTasks: new Map(),
    backgroundTaskTranscriptedTerminal: new Set(),
    backgroundTaskTerminalEntries: new Map(),
    syncBackgroundAgentBadge,
  });
  return {
    handler,
    host,
    programStatus,
    requestRender,
    transcriptContainer,
    dockChild,
    syncBackgroundAgentBadge,
  };
}

function swarmComponentOf(transcriptContainer: { addChild: ReturnType<typeof vi.fn> }) {
  return transcriptContainer.addChild.mock.calls[0]?.[0] as AgentSwarmProgressComponent;
}

function lifecycleEvent(
  type: 'subagent.spawned' | 'subagent.started' | 'subagent.completed' | 'subagent.cancelled',
  subagentId: string,
  parentToolCallId: string,
): SubagentLifecycleEvent {
  return {
    sessionId: 's1',
    agentId: 'main',
    type,
    subagentId,
    subagentName: 'explore',
    parentToolCallId,
    description: `task ${subagentId}`,
    runInBackground: false,
    resultSummary: type === 'subagent.completed' ? 'done' : undefined,
  } as unknown as SubagentLifecycleEvent;
}

function childEvent(type: 'assistant.delta' | 'tool.call.started', subagentId: string): Event {
  return {
    sessionId: 's1',
    agentId: subagentId,
    type,
    delta: type === 'assistant.delta' ? 'hello' : undefined,
    toolCallId: type === 'tool.call.started' ? 'tool-1' : undefined,
    name: type === 'tool.call.started' ? 'Read' : undefined,
    args: {},
  } as unknown as Event;
}

function startSwarmWithChild(handler: SubAgentEventHandler): void {
  handler.handleAgentSwarmToolCallStarted('tc-1', {
    description: 'Review changed files',
    items: ['src/a.ts'],
  });
  handler.handleLifecycleEvent(lifecycleEvent('subagent.spawned', 'child-1', 'tc-1'));
  handler.handleLifecycleEvent(lifecycleEvent('subagent.started', 'child-1', 'tc-1'));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('SubAgentEventHandler — swarm render batching', () => {
  it('does not request a render for each child delta routed to a swarm', () => {
    vi.useFakeTimers();
    const { handler, requestRender } = makeSwarmHandler();
    startSwarmWithChild(handler);
    requestRender.mockClear();

    handler.routeChildAgentEvent(childEvent('assistant.delta', 'child-1'));
    handler.routeChildAgentEvent(childEvent('assistant.delta', 'child-1'));
    handler.routeChildAgentEvent(childEvent('tool.call.started', 'child-1'));

    expect(requestRender).not.toHaveBeenCalled();
  });

  it('still requests a render for swarm lifecycle transitions', () => {
    vi.useFakeTimers();
    const { handler, requestRender } = makeSwarmHandler();
    handler.handleAgentSwarmToolCallStarted('tc-1', {
      description: 'Review changed files',
      items: ['src/a.ts'],
    });
    handler.handleLifecycleEvent(lifecycleEvent('subagent.spawned', 'child-1', 'tc-1'));
    requestRender.mockClear();

    handler.handleLifecycleEvent(lifecycleEvent('subagent.started', 'child-1', 'tc-1'));
    handler.handleLifecycleEvent(lifecycleEvent('subagent.completed', 'child-1', 'tc-1'));

    expect(requestRender).toHaveBeenCalled();
  });

  it('drives swarm re-renders from the frame timer after deltas', () => {
    vi.useFakeTimers();
    const { handler, requestRender } = makeSwarmHandler();
    startSwarmWithChild(handler);
    requestRender.mockClear();

    handler.routeChildAgentEvent(childEvent('assistant.delta', 'child-1'));
    expect(requestRender).not.toHaveBeenCalled();

    vi.advanceTimersByTime(80);
    expect(requestRender).toHaveBeenCalledTimes(1);
  });
});

describe('SubAgentEventHandler — subagent.cancelled', () => {
  it('marks a running swarm member cancelled instead of leaving it running', () => {
    const { handler, transcriptContainer } = makeSwarmHandler();
    startSwarmWithChild(handler);
    const component = swarmComponentOf(transcriptContainer);

    handler.handleLifecycleEvent(lifecycleEvent('subagent.cancelled', 'child-1', 'tc-1'));

    const output = component.render(120).join('\n');
    expect(output).toContain('⊘');
  });

  it('keeps the batch-level cancelled label when a member cancel event follows', () => {
    const { handler, transcriptContainer } = makeSwarmHandler();
    startSwarmWithChild(handler);
    handler.routeChildAgentEvent(childEvent('assistant.delta', 'child-1'));

    handler.handleAgentSwarmToolResult(
      'tc-1',
      { output: 'The user manually interrupted this subagent batch.' } as never,
      true,
    );
    handler.handleLifecycleEvent(lifecycleEvent('subagent.cancelled', 'child-1', 'tc-1'));

    const component = swarmComponentOf(transcriptContainer);
    const output = component.render(120).join('\n');
    expect(output).toContain('⊘');
    expect(output).toContain('hello');
  });
});

describe('SubAgentEventHandler — program status', () => {
  it('reports foreground spawn and completion with the task description', () => {
    const { handler, programStatus } = makeSwarmHandler();

    handler.handleLifecycleEvent(lifecycleEvent('subagent.spawned', 'child-1', 'tc-1'));
    expect(programStatus.startSubagent).toHaveBeenCalledWith({
      agentId: 'child-1',
      title: 'task child-1',
      taskId: undefined,
    });

    handler.handleLifecycleEvent(lifecycleEvent('subagent.completed', 'child-1', 'tc-1'));
    expect(programStatus.completeSubagent).toHaveBeenCalledWith('child-1');
  });
});

function childStepCompletedEvent(subagentId: string): Event {
  return {
    sessionId: 's1',
    agentId: subagentId,
    type: 'turn.step.completed',
    turnId: 1,
    step: 1,
    usage: { output: 200, inputOther: 10, inputCacheRead: 0, inputCacheCreation: 0 },
    llmStreamDurationMs: 5000,
  } as unknown as Event;
}

describe('SubAgentEventHandler — decode speed', () => {
  it('pushes the store speed to the tool card when a child step completes', () => {
    const { handler, host, syncBackgroundAgentBadge } = makeSwarmHandler();
    const toolCall = {
      setSubagentMeta: vi.fn(),
      setSubagentSpeed: vi.fn(),
      onSubagentSpawned: vi.fn(),
    };
    vi.mocked(host.streamingUI.getToolComponent).mockReturnValue(toolCall as never);
    handler.handleLifecycleEvent(lifecycleEvent('subagent.spawned', 'child-1', 'tc-1'));
    toolCall.setSubagentSpeed.mockClear();

    handler.routeChildAgentEvent(childStepCompletedEvent('child-1'));

    expect(toolCall.setSubagentSpeed).toHaveBeenCalledWith({
      outputTokens: 200,
      streamDurationMs: 5000,
    });
    expect(handler.activityStore.get('child-1')?.speed).toEqual({
      outputTokens: 200,
      streamDurationMs: 5000,
    });
    expect(syncBackgroundAgentBadge).toHaveBeenCalledTimes(1);
    expect(host.tasksBrowserController.repaint).toHaveBeenCalledTimes(1);
  });

  it('syncs accumulated speed onto a tool card that appears after steps completed', () => {
    const { handler, host } = makeSwarmHandler();
    handler.handleLifecycleEvent(lifecycleEvent('subagent.spawned', 'child-1', 'tc-1'));
    handler.routeChildAgentEvent(childStepCompletedEvent('child-1'));

    const toolCall = {
      setSubagentMeta: vi.fn(),
      setSubagentSpeed: vi.fn(),
      appendSubagentText: vi.fn(),
    };
    vi.mocked(host.streamingUI.getToolComponent).mockReturnValue(toolCall as never);
    handler.routeChildAgentEvent(childEvent('assistant.delta', 'child-1'));

    expect(toolCall.setSubagentSpeed).toHaveBeenCalledWith({
      outputTokens: 200,
      streamDurationMs: 5000,
    });
  });

  it('pushes the store speed to the tool card when the agent spawns', () => {
    const { handler, host } = makeSwarmHandler();
    const toolCall = {
      setSubagentMeta: vi.fn(),
      setSubagentSpeed: vi.fn(),
      onSubagentSpawned: vi.fn(),
      updateSubagentMetrics: vi.fn(),
    };
    vi.mocked(host.streamingUI.getToolComponent).mockReturnValue(toolCall as never);
    vi.mocked(host.streamingUI.getActiveToolCall).mockReturnValue({
      id: 'tc-1',
      name: 'Agent',
      args: { description: 'task child-1' },
      step: 0,
      turnId: 1,
    } as never);

    handler.routeChildAgentEvent(childStepCompletedEvent('child-1'));
    handler.handleLifecycleEvent(lifecycleEvent('subagent.spawned', 'child-1', 'tc-1'));

    expect(toolCall.onSubagentSpawned).toHaveBeenCalledWith({
      agentId: 'child-1',
      agentName: 'explore',
      runInBackground: false,
    });
    expect(toolCall.setSubagentSpeed).toHaveBeenCalledWith({
      outputTokens: 200,
      streamDurationMs: 5000,
    });
  });
});

describe('SubAgentEventHandler — swarm grid height measurement', () => {
  it('measures the rows after the transcript once per render pass', async () => {
    const { handler, transcriptContainer, dockChild } = makeSwarmHandler();
    startSwarmWithChild(handler);
    const component = swarmComponentOf(transcriptContainer);

    component.render(120);
    component.render(120);
    expect(dockChild.render).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    component.render(120);
    expect(dockChild.render).toHaveBeenCalledTimes(2);

    handler.clearAgentSwarmProgress();
  });
});
