import Dexie, { type Table } from 'dexie';
import type {
  BmLinkItem,
  CloneAccountRow,
  ContentPostItem,
  GenericAssetRow,
  MediaAssetItem,
  RunnerProfileItem,
  RunLogEntry,
  SavedPipeline,
} from '../types';

export class KenziousV2Database extends Dexie {
  clones!: Table<CloneAccountRow, string>;
  ads!: Table<GenericAssetRow, string>;
  camps!: Table<GenericAssetRow, string>;
  pixels!: Table<GenericAssetRow, string>;
  bms!: Table<GenericAssetRow, string>;
  pages!: Table<GenericAssetRow, string>;
  groups!: Table<GenericAssetRow, string>;
  pipelines!: Table<SavedPipeline, string>;
  logs!: Table<RunLogEntry, number>;
  bmLinks!: Table<BmLinkItem, string>;
  posts!: Table<ContentPostItem, string>;
  media!: Table<MediaAssetItem, string>;
  runnerProfiles!: Table<RunnerProfileItem, string>;

  constructor() {
    super('kenzious_v2_db');
    this.version(1).stores({
      clones: 'id, uid, platform, folder, status, updatedAt',
      ads: 'id, name, status, bmId',
      camps: 'id, accountId, name, status',
      pixels: 'id, name, bmId, status',
      bms: 'id, name, status, verification',
      pages: 'id, name, status',
      groups: 'id, name, status, role',
      pipelines: 'id, module, name, updatedAt',
      logs: '++id, runId, module, utilityId, status, createdAt',
      bmLinks: 'id, bmId, status, createdAt',
      posts: 'id, targetType, status, createdAt',
      media: 'id, type, name, createdAt',
      runnerProfiles: 'id, uid, platform, status',
    });
  }
}

export const kzDb = new KenziousV2Database();

export function getModuleTable(
  module: 'clone' | 'ads' | 'camp' | 'pixel' | 'bm' | 'page' | 'group'
): Table<Record<string, unknown>, string> {
  switch (module) {
    case 'clone': return kzDb.clones as unknown as Table<Record<string, unknown>, string>;
    case 'ads': return kzDb.ads as unknown as Table<Record<string, unknown>, string>;
    case 'camp': return kzDb.camps as unknown as Table<Record<string, unknown>, string>;
    case 'pixel': return kzDb.pixels as unknown as Table<Record<string, unknown>, string>;
    case 'bm': return kzDb.bms as unknown as Table<Record<string, unknown>, string>;
    case 'page': return kzDb.pages as unknown as Table<Record<string, unknown>, string>;
    case 'group': return kzDb.groups as unknown as Table<Record<string, unknown>, string>;
  }
}

/**
 * Optional demo dataset loader so user can inspect all tables & pipelines immediately before live FB sync.
 */
export async function seedDemoWorkspaceData(): Promise<void> {
  const now = new Date().toISOString();
  await kzDb.clones.bulkPut([
    {
      id: 'ig_84920112',
      platform: 'instagram',
      uid: '84920112',
      username: 'us_media_creator_01',
      password: '••••••••',
      twoFa: 'JBSWY3DPEHPK3PXP',
      email: 'creator01@example.com',
      emailPass: '••••••••',
      recovery: '',
      cookie: 'ds_user_id=84920112; sessionid=demo_session_01; csrftoken=demo_csrf',
      proxy: '192.0.2.10:8080:user:pass',
      folder: 'IG 15K Test US',
      folderColor: '#3b82f6',
      status: '2_NUT',
      igAdsState: 'Live Ads (2 Nút)',
      progress: 'Sẵn sàng tạo TKQC',
      updatedAt: now,
    },
    {
      id: 'ig_84920119',
      platform: 'instagram',
      uid: '84920119',
      username: 'us_studio_brand_02',
      password: '••••••••',
      twoFa: 'KRSXG5CTMVRXEZLU',
      email: 'creator02@example.com',
      emailPass: '••••••••',
      recovery: '',
      cookie: 'ds_user_id=84920119; sessionid=demo_session_02; csrftoken=demo_csrf',
      proxy: '192.0.2.11:8080:user:pass',
      folder: 'IG 15K Test US',
      folderColor: '#3b82f6',
      status: 'LIVE_ADS',
      igAdsState: 'Live Ads',
      progress: 'Chờ Check 2 Nút',
      updatedAt: now,
    },
    {
      id: 'fb_100089112233445',
      platform: 'facebook',
      uid: '100089112233445',
      username: 'Via Admin BM Test 01',
      password: '••••••••',
      twoFa: 'MZXW6YTBOI======',
      email: 'via01@example.com',
      emailPass: '••••••••',
      recovery: '',
      cookie: 'c_user=100089112233445; xs=demo_xs_token',
      proxy: '',
      folder: 'Via Cầm BM',
      folderColor: '#22c55e',
      status: 'LIVE',
      igAdsState: '—',
      progress: 'Online',
      updatedAt: now,
    },
  ]);

  await kzDb.bms.bulkPut([
    {
      id: '391029384756102',
      name: 'BM Test Phụ 01 (No Limit)',
      status: 'LIVE',
      verification: 'verified',
      roles: 'ADMIN',
      primaryPage: 'Kenzious Media US',
      adAccountCount: 12,
      igCount: 2,
      selectedUserId: '61550911223344',
      createdAt: '2025-08-14',
      progress: 'Sẵn sàng',
    },
    {
      id: '391029384756999',
      name: 'BM Dự Phòng Xoay IG 02',
      status: 'LIVE',
      verification: 'not_verified',
      roles: 'ADMIN',
      primaryPage: 'Kenzious Lab Page',
      adAccountCount: 5,
      igCount: 1,
      selectedUserId: '61550911223388',
      createdAt: '2026-01-20',
      progress: 'Sẵn sàng',
    },
  ]);

  await kzDb.ads.bulkPut([
    {
      id: '982341102938471',
      actId: 'act_982341102938471',
      name: 'KZ_IG_ACT_01',
      status: 'LIVE',
      currency: 'USD',
      balance: 0,
      spent: 1450.5,
      spendCap: 5000,
      limit: -1,
      bmId: '391029384756102',
      bmName: 'BM Test Phụ 01 (No Limit)',
      paymentMethod: 'Visa •••• 4242',
      holdStatus: 'Không Hold',
      adsCount: 14,
      timezone: 'America/Los_Angeles',
      progress: 'Ổn định',
    },
    {
      id: '982341102938472',
      actId: 'act_982341102938472',
      name: 'KZ_IG_ACT_02',
      status: 'LIVE',
      currency: 'USD',
      balance: 120,
      spent: 380,
      spendCap: 0,
      limit: 250,
      bmId: '391029384756102',
      bmName: 'BM Test Phụ 01 (No Limit)',
      paymentMethod: 'Mastercard •••• 8891',
      holdStatus: 'Không Hold',
      adsCount: 4,
      timezone: 'Asia/Ho_Chi_Minh',
      progress: 'Ổn định',
    },
  ]);

  await kzDb.camps.bulkPut([
    {
      id: '12021455889901',
      accountId: '982341102938471',
      name: 'US_Scale_Video_Q4',
      status: 'ACTIVE',
      objective: 'OUTCOME_SALES',
      budget: 250,
      spend: 182.4,
      impressions: 42180,
      clicks: 1120,
      ctr: 2.66,
      progress: 'Đang chạy',
    },
  ]);

  await kzDb.pixels.bulkPut([
    {
      id: '774819203847561',
      name: 'Kenzious Main Pixel US',
      assetId: '774819203847561',
      bmId: '391029384756102',
      bmName: 'BM Test Phụ 01 (No Limit)',
      ownerBmId: '391029384756102',
      ownerBmName: 'BM Test Phụ 01 (No Limit)',
      ownership: 'Sở hữu',
      status: 'ACTIVE',
      usersCount: 3,
      adAccountsCount: 8,
      partnersCount: 1,
      progress: 'Hoạt động',
    },
  ]);

  await kzDb.pages.bulkPut([
    {
      id: '104928374651920',
      name: 'Kenzious Media US',
      category: 'Media/News Company',
      fans: 12450,
      followers: 14120,
      status: 'LIVE',
      igConnected: '@us_media_creator_01',
      quality: 'Xanh (Không vi phạm)',
      progress: 'Ổn định',
    },
  ]);

  await kzDb.groups.bulkPut([
    {
      id: '558291039481726',
      name: 'Cộng Đồng Media Buyer Thực Chiến',
      privacy: 'CLOSED',
      members: 18400,
      role: 'ADMIN',
      status: 'JOINED',
      notifications: 'Nổi bật',
      progress: 'Ổn định',
    },
  ]);

  await kzDb.runnerProfiles.bulkPut([
    {
      id: 'prof_1',
      uid: '84920112',
      platform: 'instagram',
      label: 'IG US 15K #01',
      proxyUrl: 'http://user:pass@192.0.2.10:8080',
      execMode: 'request',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
      viewport: '1366x768',
      status: 'online',
      lastSeenAt: now,
    },
    {
      id: 'prof_2',
      uid: '100089112233445',
      platform: 'facebook',
      label: 'Via Admin BM Test 01',
      proxyUrl: '',
      execMode: 'browser',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
      viewport: '1440x900',
      status: 'idle',
      lastSeenAt: now,
    },
  ]);
}
