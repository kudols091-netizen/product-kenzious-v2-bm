import { describe, expect, it } from 'vitest';
import { STANDALONE_APPS } from '../catalog/apps';
import { ALL_UTILITIES, getUtilitiesByModule } from '../catalog/utilities';
import { buildCsvContent } from '../services/exporters';
import { expandSpintax, generateTotpCode, parseBulkCloneLines } from '../services/parsers';

describe('Kenzious V2 Catalog Completeness (1:1 EZTOOL v1.3.7)', () => {
  it('contains exactly 95 sidebar utilities with exact per-module counts and unique IDs', () => {
    expect(ALL_UTILITIES).toHaveLength(95);
    expect(getUtilitiesByModule('clone')).toHaveLength(10);
    expect(getUtilitiesByModule('ads')).toHaveLength(23);
    expect(getUtilitiesByModule('pixel')).toHaveLength(7);
    expect(getUtilitiesByModule('bm')).toHaveLength(31);
    expect(getUtilitiesByModule('page')).toHaveLength(21);
    expect(getUtilitiesByModule('group')).toHaveLength(3);

    const uniqueIds = new Set(ALL_UTILITIES.map((u) => u.id));
    expect(uniqueIds.size).toBe(95);
  });

  it('contains all 23 standalone & content/utility apps with unique slugs', () => {
    expect(STANDALONE_APPS).toHaveLength(23);
    const uniqueSlugs = new Set(STANDALONE_APPS.map((a) => a.slug));
    expect(uniqueSlugs.size).toBe(23);
  });
});

describe('Clone/IG Parser, TOTP 2FA, Spintax & CSV Exporter', () => {
  it('auto-detects Instagram vs Facebook accounts from both 7-col and compact 4-col shop formats', () => {
    const raw = [
      'us_ig_01|pass1|JBSWY3DPEHPK3PXP|a@us.com|mp1||ds_user_id=881122; sessionid=xyz|1.2.3.4:8080:u:p',
      '100089112233445|pass2|MZXW6YTBOI||||c_user=100089112233445; xs=abc',
      'compact_ig_us|pass3|NGZFTNEUJXQ6BOJF|csrftoken=tok1;mid=m1;ds_user_id=65786287322;sessionid=sess1;Authorization=Bearer IGT 2:abc;',
    ].join('\n');

    const rows = parseBulkCloneLines(raw, { folder: 'Test Batch', folderColor: '#3b82f6' });
    expect(rows).toHaveLength(3);
    expect(rows[0].platform).toBe('instagram');
    expect(rows[0].uid).toBe('881122');
    expect(rows[0].proxy).toBe('1.2.3.4:8080:u:p');
    expect(rows[1].platform).toBe('facebook');
    expect(rows[1].uid).toBe('100089112233445');
    expect(rows[2].platform).toBe('instagram');
    expect(rows[2].uid).toBe('65786287322');
    expect(rows[2].username).toBe('compact_ig_us');
    expect(rows[2].email).toBe('');
    expect(rows[2].cookie).toContain('ds_user_id=65786287322');
  });

  it('generates a valid 6-digit TOTP 2FA code', async () => {
    const res = await generateTotpCode('JBSWY3DPEHPK3PXP', 1700000000000);
    expect(res.code).toMatch(/^\d{6}$/);
    expect(res.remainingSec).toBeGreaterThan(0);
    expect(res.remainingSec).toBeLessThanOrEqual(30);
  });

  it('expands spintax templates cleanly', () => {
    const out = expandSpintax('{Xin chào|Chào bạn} Kenzious {V2|Pro}');
    expect(['Xin chào Kenzious V2', 'Xin chào Kenzious Pro', 'Chào bạn Kenzious V2', 'Chào bạn Kenzious Pro']).toContain(out);
  });

  it('builds UTF-8 BOM CSV with proper quoting', () => {
    const csv = buildCsvContent([{ id: '1', name: 'BM "VIP", US' }]);
    expect(csv.startsWith('\uFEFFid,name\r\n')).toBe(true);
    expect(csv).toContain('"BM ""VIP"", US"');
  });
});
