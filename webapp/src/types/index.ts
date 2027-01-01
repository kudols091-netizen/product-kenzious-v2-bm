export type GridModuleKey = 'clone' | 'ads' | 'camp' | 'pixel' | 'bm' | 'page' | 'group';

export type RouteKey =
  | 'home'
  | GridModuleKey
  | 'content'
  | 'runner-hub'
  | `app:${string}`;

export type ThemeMode = 'dark' | 'light';
export type LangCode = 'vi' | 'en';

export interface UtilityFieldSchema {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'textarea' | 'checkbox';
  placeholder?: string;
  defaultValue?: string | number | boolean;
  options?: { value: string; label: string }[];
  help?: string;
}

export interface UtilityDefinition {
  id: string;
  module: GridModuleKey;
  category: string;
  name: string;
  icon: string;
  description: string;
  badge?: string;
  fields: UtilityFieldSchema[];
}

export interface StandaloneAppDefinition {
  slug: string;
  name: string;
  category: 'clone' | 'bm' | 'page' | 'group' | 'content' | 'utility';
  categoryLabel: string;
  icon: string;
  description: string;
  route: RouteKey;
}

export interface PipelineStep {
  instanceId: string;
  utilityId: string;
  enabled: boolean;
  params: Record<string, string | number | boolean>;
}

export interface PipelineConfig {
  concurrency: number;
  delaySec: number;
  retryCount: number;
  timeoutSec: number;
  stopOnError: boolean;
  executionMode: 'extension' | 'simulate';
}

export interface SavedPipeline {
  id: string;
  module: GridModuleKey;
  name: string;
  config: PipelineConfig;
  steps: PipelineStep[];
  updatedAt: string;
}

export interface RunLogEntry {
  id?: number;
  runId: string;
  module: GridModuleKey;
  utilityId: string;
  utilityName: string;
  targetId: string;
  status: 'running' | 'success' | 'warning' | 'error' | 'skipped';
  message: string;
  durationMs: number;
  createdAt: string;
}

export interface CloneAccountRow {
  id: string;
  platform: 'facebook' | 'instagram';
  uid: string;
  username: string;
  password: string;
  twoFa: string;
  email: string;
  emailPass: string;
  recovery: string;
  cookie: string;
  proxy: string;
  folder: string;
  folderColor: string;
  status: 'LIVE' | 'DIE' | 'CHECKPOINT' | 'LIVE_ADS' | '2_NUT' | '1_NUT' | 'NEED_BM_APPROVE' | 'UNKNOWN';
  igAdsState: string;
  progress: string;
  updatedAt: string;
}

export interface GenericAssetRow {
  id: string;
  name: string;
  status: string;
  progress: string;
  [key: string]: unknown;
}

export interface ContentPostItem {
  id: string;
  targetType: 'profile' | 'group' | 'page';
  targetId: string;
  title: string;
  body: string;
  mediaIds: string[];
  status: 'draft' | 'scheduled' | 'published';
  scheduledAt: string;
  createdAt: string;
}

export interface MediaAssetItem {
  id: string;
  name: string;
  type: 'image' | 'video';
  url: string;
  tags: string;
  createdAt: string;
}

export interface RunnerProfileItem {
  id: string;
  uid: string;
  platform: 'facebook' | 'instagram';
  label: string;
  proxyUrl: string;
  execMode: 'request' | 'browser';
  userAgent: string;
  viewport: string;
  status: 'idle' | 'running' | 'online' | 'error';
  lastSeenAt: string;
}

export interface BmLinkItem {
  id: string;
  bmId: string;
  bmName: string;
  inviteUrl: string;
  roleType: 'ADMIN' | 'EMPLOYEE';
  status: 'live' | 'used' | 'expired' | 'error';
  note: string;
  createdAt: string;
}

export interface ExtensionSessionState {
  extensionInstalled: boolean;
  extensionVersion: string;
  fbConnected: boolean;
  fbUid: string;
  fbName: string;
  fbHasToken: boolean;
  igConnected: boolean;
  igUid: string;
}
