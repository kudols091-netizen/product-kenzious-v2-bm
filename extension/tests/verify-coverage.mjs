/**
 * Automated parity test: verifies 100% of WebApp's 95 utilities & 23 standalone apps
 * have real dedicated handlers exported in extension/background/action-registry.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STANDALONE_APP_HANDLER_MAP, UTILITY_HANDLER_MAP } from '../background/action-registry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');

const utilitiesSrc = fs.readFileSync(path.join(root, 'webapp', 'src', 'catalog', 'utilities.ts'), 'utf8');
const appsSrc = fs.readFileSync(path.join(root, 'webapp', 'src', 'catalog', 'apps.ts'), 'utf8');

const utilityIds = Array.from(utilitiesSrc.matchAll(/id:\s*'([a-z0-9_]+)'/g), (m) => m[1]);
const appSlugs = Array.from(appsSrc.matchAll(/slug:\s*'([a-z0-9-]+)'/g), (m) => m[1]);

const missingUtils = utilityIds.filter((id) => typeof UTILITY_HANDLER_MAP[id] !== 'function');
const missingApps = appSlugs.filter((slug) => typeof STANDALONE_APP_HANDLER_MAP[slug] !== 'function');

if (utilityIds.length !== 95) {
  throw new Error(`Expected 95 utility IDs in catalog, found ${utilityIds.length}`);
}
if (appSlugs.length !== 23) {
  throw new Error(`Expected 23 standalone app slugs in catalog, found ${appSlugs.length}`);
}
if (missingUtils.length > 0) {
  throw new Error(`Missing utility handlers (${missingUtils.length}): ${missingUtils.join(', ')}`);
}
if (missingApps.length > 0) {
  throw new Error(`Missing standalone app handlers (${missingApps.length}): ${missingApps.join(', ')}`);
}

console.log(`COVERAGE_100_PERCENT_OK: ${utilityIds.length}/95 utilities + ${appSlugs.length}/23 standalone apps all have dedicated handlers.`);
