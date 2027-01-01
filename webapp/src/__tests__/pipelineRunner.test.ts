import { describe, expect, it } from 'vitest';
import { createPipelineController, executePipelineRun } from '../services/pipelineRunner';
import type { PipelineConfig, PipelineStep, RunLogEntry } from '../types';

const baseConfig: PipelineConfig = {
  concurrency: 2,
  delaySec: 0,
  retryCount: 1,
  timeoutSec: 15,
  stopOnError: false,
  executionMode: 'simulate',
};

describe('Pipeline Execution Engine', () => {
  it('validates selected_user_id for clone_ig_infinite_ads (rejects personal 1000... UID)', async () => {
    const logs: RunLogEntry[] = [];
    const steps: PipelineStep[] = [
      {
        instanceId: 's1',
        utilityId: 'clone_ig_infinite_ads',
        enabled: true,
        params: { bmId: '391029384756102', selectedUserId: '100089112233445', maxCreate: 2 },
      },
    ];
    const stats = await executePipelineRun({
      module: 'clone',
      targets: [{ id: 'ig_1', uid: '84920112' }],
      steps,
      config: { ...baseConfig, retryCount: 0 },
      controller: createPipelineController(),
      callbacks: { onLog: (e) => logs.push(e) },
    });

    expect(stats.failed).toBe(1);
    expect(logs[0].status).toBe('error');
    expect(logs[0].message).toContain('Business-scoped User ID');
  });

  it('runs ordered multi-step IG -> Infinite Ad Accounts pipeline with valid selected_user_id', async () => {
    const logs: RunLogEntry[] = [];
    const steps: PipelineStep[] = [
      { instanceId: 's1', utilityId: 'clone_ig_process', enabled: true, params: { mode: 'check_ads' } },
      {
        instanceId: 's2',
        utilityId: 'clone_ig_infinite_ads',
        enabled: true,
        params: { bmId: '391029384756102', selectedUserId: '61550911223344', maxCreate: 3 },
      },
    ];

    const stats = await executePipelineRun({
      module: 'clone',
      targets: [
        { id: 'ig_1', uid: '84920112' },
        { id: 'ig_2', uid: '84920119' },
      ],
      steps,
      config: baseConfig,
      controller: createPipelineController(),
      callbacks: { onLog: (e) => logs.push(e) },
    });

    expect(stats.total).toBe(2);
    expect(stats.success).toBe(2);
    expect(stats.failed).toBe(0);
    expect(logs).toHaveLength(4);
  });

  it('retries transient failure and stops early when stopOnError is enabled', async () => {
    let calls = 0;
    const stats = await executePipelineRun({
      module: 'bm',
      targets: [{ id: 'bm_1' }, { id: 'bm_2' }, { id: 'bm_3' }],
      steps: [{ instanceId: 's1', utilityId: 'bm_rename', enabled: true, params: { newName: 'New' } }],
      config: { ...baseConfig, concurrency: 1, retryCount: 1, stopOnError: true },
      controller: createPipelineController(),
      customExecutor: async () => {
        calls += 1;
        throw new Error('Simulated rate limit');
      },
    });

    expect(calls).toBe(2); // 1 initial + 1 retry on first item, then stopped
    expect(stats.failed).toBe(1);
    expect(stats.completed).toBe(1);
  });
});
