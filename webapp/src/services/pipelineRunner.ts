import { getUtilityById } from '../catalog/utilities';
import type { GridModuleKey, PipelineConfig, PipelineStep, RunLogEntry } from '../types';
import { bridgeExecUtility } from './bridge';

export interface PipelineRunnerCallbacks {
  onRowProgress?: (targetId: string, progressText: string, statusPatch?: string) => void;
  onLog?: (entry: RunLogEntry) => void;
  onStats?: (stats: PipelineRunStats) => void;
}

export interface PipelineRunStats {
  total: number;
  completed: number;
  success: number;
  failed: number;
  running: boolean;
  paused: boolean;
}

export interface PipelineController {
  pause: () => void;
  resume: () => void;
  abort: () => void;
  isPaused: () => boolean;
  isAborted: () => boolean;
}

export type StepExecutor = (
  utilityId: string,
  target: Record<string, unknown>,
  params: Record<string, unknown>,
  timeoutSec: number
) => Promise<{ status: string; message: string; [k: string]: unknown }>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createPipelineController(): PipelineController {
  let paused = false;
  let aborted = false;
  return {
    pause: () => { paused = true; },
    resume: () => { paused = false; },
    abort: () => { aborted = true; paused = false; },
    isPaused: () => paused,
    isAborted: () => aborted,
  };
}

/**
 * Default executor: calls Chrome Extension MV3 bridge in 'extension' mode,
 * or runs safe dry-run simulation in 'simulate' mode.
 */
async function defaultExecuteStep(
  mode: 'extension' | 'simulate',
  utilityId: string,
  target: Record<string, unknown>,
  params: Record<string, unknown>,
  timeoutSec: number
) {
  if (mode === 'simulate') {
    await sleep(160);
    const util = getUtilityById(utilityId);
    if (utilityId === 'clone_ig_infinite_ads') {
      const bm = String(params.bmId || 'BM_TEST');
      const user = String(params.selectedUserId || '');
      if (!user) {
        throw new Error('Thiếu selected_user_id (User cấp quyền tài khoản trong BM).');
      }
      if (/^1000\d{10,}$/.test(user)) {
        throw new Error('selected_user_id không được là UID cá nhân (1000...). Hãy nhập Business-scoped User ID.');
      }
      const maxCreate = Number(params.maxCreate || 2);
      return {
        status: 'success',
        message: `[Mô phỏng] Snapshot BM ${bm} → Tạo ${maxCreate} TKQC → Assign ${user} → Self-Revoke OK`,
      };
    }
    if (utilityId === 'clone_ig_process') {
      const subMode = String(params.mode || 'load_ads');
      return {
        status: 'success',
        message: `[Mô phỏng] ${subMode === 'load_ads' ? 'Load Ads → Live Ads' : subMode === 'check_ads' ? 'Check Ads → 2 Nút' : 'Convert New OK'}`,
        igAdsState: subMode === 'check_ads' ? 'Live Ads (2 Nút)' : 'Live Ads',
      };
    }
    return {
      status: 'success',
      message: `[Mô phỏng] ${util?.name || utilityId} hoàn tất cho ${String(target.id || target.uid || 'row')}`,
    };
  }

  return bridgeExecUtility(utilityId, target, params, timeoutSec);
}

/**
 * Runs ordered pipeline steps across selected rows with concurrency pool,
 * per-step delay, retries, timeout, stop-on-error, pause/resume, and abort.
 */
export async function executePipelineRun(args: {
  module: GridModuleKey;
  targets: Record<string, unknown>[];
  steps: PipelineStep[];
  config: PipelineConfig;
  controller: PipelineController;
  callbacks?: PipelineRunnerCallbacks;
  customExecutor?: StepExecutor;
}): Promise<PipelineRunStats> {
  const { module, targets, steps, config, controller, callbacks, customExecutor } = args;
  const activeSteps = steps.filter((s) => s.enabled);
  const runId = `run_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const concurrency = Math.max(1, Math.min(20, Number(config.concurrency || 1)));
  const delayMs = Math.max(0, Number(config.delaySec || 0) * 1000);
  const maxRetries = Math.max(0, Math.min(5, Number(config.retryCount || 0)));
  const timeoutSec = Math.max(5, Number(config.timeoutSec || 60));

  const stats: PipelineRunStats = {
    total: targets.length,
    completed: 0,
    success: 0,
    failed: 0,
    running: true,
    paused: false,
  };
  callbacks?.onStats?.({ ...stats });

  if (targets.length === 0 || activeSteps.length === 0) {
    stats.running = false;
    callbacks?.onStats?.({ ...stats });
    return stats;
  }

  let cursor = 0;
  let globalStop = false;

  const waitWhilePaused = async () => {
    while (controller.isPaused() && !controller.isAborted() && !globalStop) {
      stats.paused = true;
      callbacks?.onStats?.({ ...stats });
      await sleep(200);
    }
    stats.paused = false;
  };

  const worker = async () => {
    while (true) {
      await waitWhilePaused();
      if (controller.isAborted() || globalStop) break;
      const idx = cursor++;
      if (idx >= targets.length) break;

      const target = targets[idx];
      const targetId = String(target.id || target.uid || `row_${idx}`);
      let rowFailed = false;

      for (const step of activeSteps) {
        await waitWhilePaused();
        if (controller.isAborted() || globalStop) break;

        const utilDef = getUtilityById(step.utilityId);
        const utilName = utilDef?.name || step.utilityId;
        callbacks?.onRowProgress?.(targetId, `Đang chạy: ${utilName}...`);

        let attempt = 0;
        let stepSucceeded = false;
        let lastErr = '';
        const startedAt = Date.now();

        while (attempt <= maxRetries && !controller.isAborted() && !globalStop) {
          try {
            const exec = customExecutor
              ? customExecutor(step.utilityId, target, step.params, timeoutSec)
              : defaultExecuteStep(config.executionMode, step.utilityId, target, step.params, timeoutSec);

            const res = await exec;
            const durationMs = Date.now() - startedAt;
            callbacks?.onRowProgress?.(targetId, res.message, res.status === 'success' ? undefined : 'WARNING');
            callbacks?.onLog?.({
              runId,
              module,
              utilityId: step.utilityId,
              utilityName: utilName,
              targetId,
              status: res.status === 'warning' ? 'warning' : 'success',
              message: res.message,
              durationMs,
              createdAt: new Date().toISOString(),
            });
            stepSucceeded = true;
            break;
          } catch (err) {
            lastErr = err instanceof Error ? err.message : String(err);
            attempt += 1;
            if (attempt <= maxRetries && !controller.isAborted()) {
              callbacks?.onRowProgress?.(targetId, `Retry ${attempt}/${maxRetries}: ${lastErr}`);
              await sleep(Math.min(2000, Math.max(100, delayMs)));
            }
          }
        }

        if (!stepSucceeded) {
          rowFailed = true;
          const durationMs = Date.now() - startedAt;
          callbacks?.onRowProgress?.(targetId, `Lỗi: ${lastErr}`);
          callbacks?.onLog?.({
            runId,
            module,
            utilityId: step.utilityId,
            utilityName: utilName,
            targetId,
            status: 'error',
            message: lastErr || 'Thất bại không xác định',
            durationMs,
            createdAt: new Date().toISOString(),
          });
          if (config.stopOnError) {
            globalStop = true;
          }
          break;
        }

        if (delayMs > 0 && !controller.isAborted() && !globalStop) {
          await sleep(delayMs);
        }
      }

      stats.completed += 1;
      if (rowFailed) stats.failed += 1;
      else stats.success += 1;
      callbacks?.onStats?.({ ...stats });
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
  stats.running = false;
  stats.paused = false;
  callbacks?.onStats?.({ ...stats });
  return stats;
}
