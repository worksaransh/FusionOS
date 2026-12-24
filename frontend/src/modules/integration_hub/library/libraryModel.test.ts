import { describe, expect, it } from 'vitest';
import { settingsBody, runSummary } from './api';
import {
  capabilityTags, categoryCounts, connectionHealth, filterCatalogue, missingRequired, monogram, plannedAlternative, popular, relativeTime,
  type ConnectorManifest, type LibraryConnection,
} from './libraryModel';

const m = (code: string, name: string, category: string, maturity: ConnectorManifest['maturity'], wave: number, extra: Partial<ConnectorManifest> = {}): ConnectorManifest => ({
  code, name, category, vendor: name, description: `${name} connector`, auth: 'ApiKey', access: 'PublicApi',
  maturity, wave, capabilities: ['TestConnection', 'OrdersIn', 'StockOut'], config: [], streams: [], webhookTopics: [], requestsPerSecond: 2, docsUrl: null, ...extra,
});

const all = [
  m('flipkart', 'Flipkart', 'Marketplace', 'Planned', 1),
  m('shopify', 'Shopify', 'Ecommerce', 'Beta', 0),
  m('delhivery', 'Delhivery', 'Shipping', 'Planned', 1),
  m('amazon-sp-api', 'Amazon', 'Marketplace', 'Planned', 1),
];

const shopify = m('shopify', 'Shopify', 'Ecommerce', 'Beta', 1, {
  config: [
    { name: 'shop_domain', label: 'Shop domain', isSecret: false, required: true, help: null, placeholder: null },
    { name: 'access_token', label: 'Access token', isSecret: true, required: true, help: null, placeholder: null },
    { name: 'webhook_secret', label: 'Webhook secret', isSecret: true, required: false, help: null, placeholder: null },
  ],
});

const conn = (over: Partial<LibraryConnection> = {}): LibraryConnection => ({
  id: 'c1', label: 'Shopify', connectorCode: 'shopify', status: 'Connected', connectedAt: '2026-12-01T00:00:00Z',
  settings: [
    { name: 'shop_domain', isSet: true, isSecret: false, value: 'a.myshopify.com' },
    { name: 'access_token', isSet: true, isSecret: true, value: null },
    { name: 'webhook_secret', isSet: false, isSecret: true, value: null },
  ],
  streams: [{ stream: 'orders', enabled: true, intervalMinutes: 15, cursor: null, lastRunAt: '2026-12-22T06:00:00Z', nextRunAt: null, lastStatus: 'Succeeded', consecutiveFailures: 0, lastError: null, lastRecordCount: 4 }],
  itemCounts: { Succeeded: 4 }, webhookUrl: '/x', ...over,
});

describe('catalogue', () => {
  it('lists available connectors first, then by wave and name', () => {
    expect(filterCatalogue(all, 'All', '').map((c) => c.code)).toEqual(['shopify', 'amazon-sp-api', 'delhivery', 'flipkart']);
  });
  it('filters by category, search (incl. benefits) and availability', () => {
    expect(filterCatalogue(all, 'Marketplace', '').map((c) => c.code)).toEqual(['amazon-sp-api', 'flipkart']);
    expect(filterCatalogue(all, 'All', 'DELHI').map((c) => c.code)).toEqual(['delhivery']);
    expect(filterCatalogue(all, 'All', 'stock')).toHaveLength(4);
    expect(filterCatalogue(all, 'All', '', true).map((c) => c.code)).toEqual(['shopify']);
  });
  it('builds the popular shelf in curated order and counts categories', () => {
    expect(popular(all).map((c) => c.code)).toEqual(['shopify', 'amazon-sp-api', 'flipkart']);
    expect(categoryCounts(all)[0]).toEqual({ name: 'All', count: 4 });
    expect(categoryCounts(all).find((c) => c.name === 'Marketplace')?.count).toBe(2);
  });
  it('uses benefit words for capability tags and offers a workaround for planned apps', () => {
    expect(capabilityTags(all[0])).toEqual(['Orders', 'Stock']);
    expect(plannedAlternative(all[0])?.to).toBe('/sales/channel-orders');
    expect(plannedAlternative(all[2])).toBeNull();
    expect(monogram('Amazon Seller (SP-API)')).toBe('AS');
    expect(monogram('Shopify')).toBe('SH');
  });
});

describe('connection health', () => {
  it('ranks setup > credentials > failing sync > review > idle > healthy', () => {
    expect(connectionHealth(conn({ settings: [] }), shopify).label).toBe('Setup incomplete');
    expect(connectionHealth(conn({ status: 'Error' }), shopify).label).toBe('Reconnect needed');
    expect(connectionHealth(conn({ streams: [{ ...conn().streams[0], lastStatus: 'Failed', consecutiveFailures: 2, lastError: 'boom' }] }), shopify).detail).toBe('boom');
    expect(connectionHealth(conn({ itemCounts: { Succeeded: 4, DeadLetter: 2 } }), shopify).action?.label).toBe('Review 2');
    expect(connectionHealth(conn({ streams: [{ ...conn().streams[0], lastRunAt: null }] }), shopify).label).toBe('Ready');
    expect(connectionHealth(conn({ streams: [{ ...conn().streams[0], enabled: false }] }), shopify).label).toBe('Manual sync');
    expect(connectionHealth(conn(), shopify)).toMatchObject({ tone: 'success', label: 'Healthy' });
  });
  it('names exactly the missing required fields', () => {
    expect(connectionHealth(conn({ settings: conn().settings.slice(0, 1) }), shopify).detail).toBe('Add access token to start syncing.');
    expect(missingRequired(shopify.config, { shop_domain: 'x' }).map((f) => f.name)).toEqual(['access_token']);
    expect(missingRequired(shopify.config, { shop_domain: 'x' }, conn().settings)).toEqual([]);
  });
});

describe('wording helpers', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  it('formats relative time', () => {
    expect(relativeTime(null, now)).toBe('never');
    expect(relativeTime('2026-12-22T11:59:50Z', now)).toBe('just now');
    expect(relativeTime('2026-12-22T11:55:00Z', now)).toBe('5 min ago');
    expect(relativeTime('2026-12-22T15:00:00Z', now)).toBe('in 3 h');
    expect(relativeTime('2026-12-21T12:00:00Z', now)).toBe('1 day ago');
  });
  it('never sends blank secrets, clears blank plain values only if saved', () => {
    const fields = shopify.config;
    expect(settingsBody(fields, { shop_domain: ' a.myshopify.com ', access_token: '', webhook_secret: '' }, ['access_token'])).toEqual({ shop_domain: 'a.myshopify.com' });
    expect(settingsBody(fields, { shop_domain: '' }, ['shop_domain'])).toEqual({ shop_domain: '__clear__' });
  });
  it('summarises a sync run in plain words', () => {
    const base = { stream: 'orders', ok: true, read: 0, processed: 0, duplicates: 0, failed: 0, deadLettered: 0, retriedOk: 0, error: null };
    expect(runSummary(base)).toBe('Up to date — no new records since the last sync.');
    expect(runSummary({ ...base, read: 10, processed: 8, failed: 2 })).toBe('8 new records synced · 2 need review');
    expect(runSummary({ ...base, ok: false, error: 'Bad key' })).toBe('Sync stopped: Bad key');
  });
});
