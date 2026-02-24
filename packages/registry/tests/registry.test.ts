import { describe, it, expect, beforeEach } from 'vitest';
import { LocalRegistry } from '../src/local-registry.js';
import {
  ComponentLibraryManager,
  BUILT_IN_COMPONENTS,
} from '../src/component-library.js';
import {
  BUILT_IN_TEMPLATES,
  listTemplates,
  getTemplate,
  instantiateTemplate,
} from '../src/templates.js';
import {
  createPackage,
  validatePackage,
  serializePackage,
  parsePackage,
} from '../src/package-manager.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Create a minimal valid OSS document. */
function makeDoc(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    oss: '1.0.0',
    info: {
      name: 'test-strategy',
      version: '1.0.0',
      description: 'A test strategy',
      author: 'tester',
      tags: ['test', 'demo'],
    },
    assets: [{ symbol: 'BTC/USDT', type: 'crypto_pair' }],
    rules: [
      {
        name: 'buy',
        trigger: { type: 'schedule', cron: '0 * * * *' },
        actions: [{ type: 'market_buy', asset: 'BTC/USDT' }],
      },
    ],
    ...overrides,
  };
}

/** Create a second distinct document. */
function makeDoc2(): Record<string, unknown> {
  return makeDoc({
    info: {
      name: 'other-strategy',
      version: '1.0.0',
      description: 'Another strategy for forex',
      author: 'alice',
      tags: ['forex', 'scalping'],
    },
    assets: [{ symbol: 'EUR/USD', type: 'forex_pair' }],
  });
}

// ===========================================================================
// LocalRegistry
// ===========================================================================
describe('LocalRegistry', () => {
  let registry: LocalRegistry;

  beforeEach(() => {
    registry = new LocalRegistry();
  });

  // --- publish ---
  describe('publish', () => {
    it('should publish a strategy and return an entry', () => {
      const entry = registry.publish(makeDoc());
      expect(entry.name).toBe('test-strategy');
      expect(entry.version).toBe('1.0.0');
      expect(entry.description).toBe('A test strategy');
      expect(entry.author).toBe('tester');
      expect(entry.tags).toEqual(['test', 'demo']);
      expect(entry.markets).toEqual(['crypto_pair']);
      expect(entry.downloads).toBe(0);
      expect(entry.hash).toMatch(/^[a-f0-9]{64}$/);
      expect(entry.document).toBeDefined();
    });

    it('should allow metadata overrides', () => {
      const entry = registry.publish(makeDoc(), {
        name: 'override-name',
        strategyType: 'dca',
        riskLevel: 'low',
        rating: 4.5,
      });
      expect(entry.name).toBe('override-name');
      expect(entry.strategyType).toBe('dca');
      expect(entry.riskLevel).toBe('low');
      expect(entry.rating).toBe(4.5);
    });

    it('should throw on duplicate name+version', () => {
      registry.publish(makeDoc());
      expect(() => registry.publish(makeDoc())).toThrow(
        'Version 1.0.0 of "test-strategy" already exists',
      );
    });

    it('should allow publishing multiple versions of the same strategy', () => {
      registry.publish(makeDoc());
      const v2Doc = makeDoc({
        info: {
          name: 'test-strategy',
          version: '2.0.0',
          description: 'v2',
          author: 'tester',
          tags: ['test'],
        },
      });
      const entry = registry.publish(v2Doc);
      expect(entry.version).toBe('2.0.0');
    });

    it('should extract markets from assets', () => {
      const doc = makeDoc({
        assets: [
          { symbol: 'BTC/USDT', type: 'crypto_pair' },
          { symbol: 'EUR/USD', type: 'forex_pair' },
        ],
      });
      const entry = registry.publish(doc);
      expect(entry.markets).toContain('crypto_pair');
      expect(entry.markets).toContain('forex_pair');
    });

    it('should generate ISO 8601 timestamps', () => {
      const entry = registry.publish(makeDoc());
      expect(entry.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(entry.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('should handle document with missing info gracefully', () => {
      const doc = { oss: '1.0.0', assets: [], rules: [] };
      const entry = registry.publish(doc);
      expect(entry.name).toBe('unnamed');
      expect(entry.author).toBe('unknown');
    });

    it('should default invalid info fields to safe values', () => {
      const doc = makeDoc({
        info: {
          name: { bad: true },
          version: 123,
          description: ['not', 'a', 'string'],
          author: null,
          tags: 'not-an-array',
        },
        assets: [{ symbol: 'BTC/USDT', type: 123 }],
      } as unknown as Record<string, unknown>);

      const entry = registry.publish(doc);
      expect(entry.name).toBe('unnamed');
      expect(entry.version).toBe('0.1.0');
      expect(entry.description).toBe('');
      expect(entry.author).toBe('unknown');
      expect(entry.tags).toEqual([]);
      expect(entry.markets).toEqual([]);
    });

    it('should compute the same hash regardless of key order', () => {
      const docA = makeDoc();

      const docB: Record<string, unknown> = {
        assets: [{ symbol: 'BTC/USDT', type: 'crypto_pair' }],
        rules: [
          {
            name: 'buy',
            trigger: { type: 'schedule', cron: '0 * * * *' },
            actions: [{ type: 'market_buy', asset: 'BTC/USDT' }],
          },
        ],
        info: {
          version: '1.0.0',
          name: 'test-strategy',
          author: 'tester',
          description: 'A test strategy',
          tags: ['test', 'demo'],
        },
        oss: '1.0.0',
      };

      const entryA = new LocalRegistry().publish(docA);
      const entryB = new LocalRegistry().publish(docB);

      expect(entryA.hash).toBe(entryB.hash);
    });
  });

  // --- fetch ---
  describe('fetch', () => {
    it('should fetch the latest version by default', () => {
      registry.publish(makeDoc());
      const v2Doc = makeDoc({
        info: { name: 'test-strategy', version: '2.0.0', description: 'v2', author: 'tester', tags: [] },
      });
      registry.publish(v2Doc);

      const result = registry.fetch('test-strategy');
      expect(result).not.toBeNull();
      expect(result!.version).toBe('2.0.0');
    });

    it('should fetch a specific version', () => {
      registry.publish(makeDoc());
      const v2Doc = makeDoc({
        info: { name: 'test-strategy', version: '2.0.0', description: 'v2', author: 'tester', tags: [] },
      });
      registry.publish(v2Doc);

      const result = registry.fetch('test-strategy', '1.0.0');
      expect(result).not.toBeNull();
      expect(result!.version).toBe('1.0.0');
    });

    it('should return null for unknown strategy', () => {
      expect(registry.fetch('nonexistent')).toBeNull();
    });

    it('should return null for unknown version', () => {
      registry.publish(makeDoc());
      expect(registry.fetch('test-strategy', '99.0.0')).toBeNull();
    });
  });

  // --- search ---
  describe('search', () => {
    beforeEach(() => {
      registry.publish(makeDoc());
      registry.publish(makeDoc2());
    });

    it('should return all entries with empty query', () => {
      const result = registry.search({});
      expect(result.total).toBe(2);
      expect(result.entries).toHaveLength(2);
    });

    it('should search by text in name', () => {
      const result = registry.search({ text: 'other' });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('other-strategy');
    });

    it('should search by text in description', () => {
      const result = registry.search({ text: 'forex' });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('other-strategy');
    });

    it('should search by text in tags', () => {
      const result = registry.search({ text: 'scalping' });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('other-strategy');
    });

    it('should filter by tags (AND logic)', () => {
      const result = registry.search({ tags: ['test', 'demo'] });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('test-strategy');
    });

    it('should return empty when AND tag does not match', () => {
      const result = registry.search({ tags: ['test', 'nonexistent'] });
      expect(result.total).toBe(0);
    });

    it('should filter by markets (OR logic)', () => {
      const result = registry.search({ markets: ['forex_pair'] });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('other-strategy');
    });

    it('should filter by author', () => {
      const result = registry.search({ author: 'alice' });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('other-strategy');
    });

    it('should filter by strategyType', () => {
      registry.publish(makeDoc({
        info: { name: 'grid-bot', version: '1.0.0', description: 'A grid bot', author: 'bob', tags: ['grid'] },
      }), { strategyType: 'grid' });

      const result = registry.search({ strategyType: 'grid' });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('grid-bot');
    });

    it('should filter by riskLevel', () => {
      registry.publish(makeDoc({
        info: { name: 'safe-strat', version: '1.0.0', description: 'Safe', author: 'bob', tags: [] },
      }), { riskLevel: 'low' });

      const result = registry.search({ riskLevel: 'low' });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('safe-strat');
    });

    it('should sort by downloads descending', () => {
      registry.recordDownload('test-strategy', '1.0.0');
      registry.recordDownload('test-strategy', '1.0.0');
      const result = registry.search({ sortBy: 'downloads' });
      expect(result.entries[0]!.name).toBe('test-strategy');
    });

    it('should sort by rating descending', () => {
      registry.publish(makeDoc({
        info: { name: 'highly-rated', version: '1.0.0', description: 'Great', author: 'carol', tags: [] },
      }), { rating: 5 });

      const result = registry.search({ sortBy: 'rating' });
      expect(result.entries[0]!.name).toBe('highly-rated');
    });

    it('should support pagination with limit', () => {
      const result = registry.search({ limit: 1 });
      expect(result.entries).toHaveLength(1);
      expect(result.total).toBe(2);
    });

    it('should support pagination with offset', () => {
      const result = registry.search({ sortBy: 'name', limit: 1, offset: 1 });
      expect(result.entries).toHaveLength(1);
      expect(result.entries[0]!.name).toBe('test-strategy');
    });

    it('should combine text and market filters', () => {
      const result = registry.search({ text: 'strategy', markets: ['crypto_pair'] });
      expect(result.total).toBe(1);
      expect(result.entries[0]!.name).toBe('test-strategy');
    });

    it('should be case-insensitive for text', () => {
      const result = registry.search({ text: 'TEST' });
      expect(result.total).toBe(1);
    });

    it('should be case-insensitive for author filter', () => {
      const result = registry.search({ author: 'ALICE' });
      expect(result.total).toBe(1);
    });

    it('should include the query in the result', () => {
      const query = { text: 'test', limit: 5 };
      const result = registry.search(query);
      expect(result.query).toEqual(query);
    });
  });

  // --- list ---
  describe('list', () => {
    it('should list all entries', () => {
      registry.publish(makeDoc());
      registry.publish(makeDoc2());
      const result = registry.list();
      expect(result.total).toBe(2);
    });

    it('should support limit and offset', () => {
      registry.publish(makeDoc());
      registry.publish(makeDoc2());
      const result = registry.list(1, 0);
      expect(result.entries).toHaveLength(1);
      expect(result.total).toBe(2);
    });

    it('should return empty for empty registry', () => {
      const result = registry.list();
      expect(result.total).toBe(0);
      expect(result.entries).toHaveLength(0);
    });
  });

  // --- versions ---
  describe('listVersions', () => {
    it('should list versions in ascending semver order', () => {
      registry.publish(makeDoc());
      const v2 = makeDoc({
        info: { name: 'test-strategy', version: '2.0.0', description: '', author: 'tester', tags: [] },
      });
      const v15 = makeDoc({
        info: { name: 'test-strategy', version: '1.5.0', description: '', author: 'tester', tags: [] },
      });
      registry.publish(v2);
      registry.publish(v15);

      const versions = registry.listVersions('test-strategy');
      expect(versions).toEqual(['1.0.0', '1.5.0', '2.0.0']);
    });

    it('should order pre-release versions before the release', () => {
      const beta = makeDoc({
        info: { name: 'test-strategy', version: '1.0.0-beta.1', description: '', author: 'tester', tags: [] },
      });
      registry.publish(beta);
      registry.publish(makeDoc());

      const versions = registry.listVersions('test-strategy');
      expect(versions).toEqual(['1.0.0-beta.1', '1.0.0']);
      expect(registry.fetch('test-strategy')!.version).toBe('1.0.0');
    });

    it('should return empty for unknown strategy', () => {
      expect(registry.listVersions('nonexistent')).toEqual([]);
    });
  });

  // --- unpublish ---
  describe('unpublish', () => {
    it('should remove a specific version', () => {
      registry.publish(makeDoc());
      const removed = registry.unpublish('test-strategy', '1.0.0');
      expect(removed).toBe(true);
      expect(registry.fetch('test-strategy')).toBeNull();
    });

    it('should return false for unknown strategy', () => {
      expect(registry.unpublish('nonexistent', '1.0.0')).toBe(false);
    });

    it('should return false for unknown version', () => {
      registry.publish(makeDoc());
      expect(registry.unpublish('test-strategy', '99.0.0')).toBe(false);
    });

    it('should not affect other versions when unpublishing one', () => {
      registry.publish(makeDoc());
      const v2 = makeDoc({
        info: { name: 'test-strategy', version: '2.0.0', description: '', author: 'tester', tags: [] },
      });
      registry.publish(v2);

      registry.unpublish('test-strategy', '1.0.0');
      const remaining = registry.listVersions('test-strategy');
      expect(remaining).toEqual(['2.0.0']);
    });

    it('should clean up the name key when last version is removed', () => {
      registry.publish(makeDoc());
      registry.unpublish('test-strategy', '1.0.0');
      // listing should be empty
      expect(registry.list().total).toBe(0);
    });
  });

  // --- stats ---
  describe('stats', () => {
    it('should return zeroes for empty registry', () => {
      const stats = registry.getStats();
      expect(stats.totalEntries).toBe(0);
      expect(stats.totalDownloads).toBe(0);
      expect(stats.uniqueAuthors).toBe(0);
    });

    it('should count entries, downloads, and unique authors', () => {
      registry.publish(makeDoc());
      registry.publish(makeDoc2());
      registry.recordDownload('test-strategy', '1.0.0');
      registry.recordDownload('test-strategy', '1.0.0');
      registry.recordDownload('other-strategy', '1.0.0');

      const stats = registry.getStats();
      expect(stats.totalEntries).toBe(2);
      expect(stats.totalDownloads).toBe(3);
      expect(stats.uniqueAuthors).toBe(2); // tester + alice
    });

    it('should count all versions as separate entries', () => {
      registry.publish(makeDoc());
      const v2 = makeDoc({
        info: { name: 'test-strategy', version: '2.0.0', description: '', author: 'tester', tags: [] },
      });
      registry.publish(v2);

      const stats = registry.getStats();
      expect(stats.totalEntries).toBe(2);
      expect(stats.uniqueAuthors).toBe(1);
    });
  });

  // --- recordDownload ---
  describe('recordDownload', () => {
    it('should increment download count', () => {
      registry.publish(makeDoc());
      registry.recordDownload('test-strategy', '1.0.0');
      registry.recordDownload('test-strategy', '1.0.0');
      const entry = registry.fetch('test-strategy', '1.0.0');
      expect(entry!.downloads).toBe(2);
    });

    it('should throw for unknown strategy', () => {
      expect(() => registry.recordDownload('nope', '1.0.0')).toThrow(
        'Strategy "nope" not found',
      );
    });

    it('should throw for unknown version', () => {
      registry.publish(makeDoc());
      expect(() => registry.recordDownload('test-strategy', '99.0.0')).toThrow(
        'Version 99.0.0 of "test-strategy" not found',
      );
    });
  });
});

// ===========================================================================
// ComponentLibraryManager
// ===========================================================================
describe('ComponentLibraryManager', () => {
  let lib: ComponentLibraryManager;

  beforeEach(() => {
    lib = new ComponentLibraryManager();
  });

  // --- built-ins ---
  describe('built-ins', () => {
    it('should load built-in components by default', () => {
      const all = lib.list();
      expect(all.length).toBe(BUILT_IN_COMPONENTS.length);
      expect(all.length).toBeGreaterThan(5);
    });

    it('should include risk-conservative in built-ins', () => {
      expect(lib.get('risk-conservative')).not.toBeNull();
    });

    it('should include trigger-candle-close-1h in built-ins', () => {
      expect(lib.get('trigger-candle-close-1h')).not.toBeNull();
    });

    it('should accept custom initial components', () => {
      const custom = new ComponentLibraryManager([
        {
          id: 'custom-1',
          name: 'Custom',
          type: 'trigger',
          description: 'A custom component',
          tags: ['custom'],
          schema: { trigger: { type: 'schedule', cron: '* * * * *' } },
        },
      ]);
      expect(custom.list()).toHaveLength(1);
      expect(custom.get('custom-1')).not.toBeNull();
    });
  });

  // --- get ---
  describe('get', () => {
    it('should return a component by id', () => {
      const comp = lib.get('risk-moderate');
      expect(comp).not.toBeNull();
      expect(comp!.name).toBe('Moderate Risk Profile');
    });

    it('should return null for unknown id', () => {
      expect(lib.get('nonexistent')).toBeNull();
    });
  });

  // --- search ---
  describe('search', () => {
    it('should filter by type', () => {
      const triggers = lib.search({ type: 'trigger' });
      expect(triggers.length).toBeGreaterThan(0);
      expect(triggers.every((c) => c.type === 'trigger')).toBe(true);
    });

    it('should filter by tags', () => {
      const risk = lib.search({ tags: ['risk'] });
      expect(risk.length).toBeGreaterThanOrEqual(3); // conservative, moderate, aggressive
    });

    it('should filter by text in name', () => {
      const results = lib.search({ text: 'Conservative' });
      expect(results.length).toBe(1);
      expect(results[0]!.id).toBe('risk-conservative');
    });

    it('should filter by text in description', () => {
      const results = lib.search({ text: 'candle' });
      expect(results.length).toBeGreaterThanOrEqual(1);
    });

    it('should combine type and text filters', () => {
      const results = lib.search({ type: 'risk_profile', text: 'aggressive' });
      expect(results.length).toBe(1);
      expect(results[0]!.id).toBe('risk-aggressive');
    });
  });

  // --- add ---
  describe('add', () => {
    it('should add a new component', () => {
      const comp = {
        id: 'new-comp',
        name: 'New Component',
        type: 'action' as const,
        description: 'test',
        tags: ['new'],
        schema: { action: { type: 'alert' } },
      };
      lib.add(comp);
      expect(lib.get('new-comp')).not.toBeNull();
    });

    it('should throw if component id already exists', () => {
      expect(() =>
        lib.add({
          id: 'risk-conservative',
          name: 'Duplicate',
          type: 'risk_profile',
          description: 'dup',
          tags: [],
          schema: {},
        }),
      ).toThrow('Component "risk-conservative" already exists');
    });
  });

  // --- remove ---
  describe('remove', () => {
    it('should remove a component', () => {
      expect(lib.remove('risk-aggressive')).toBe(true);
      expect(lib.get('risk-aggressive')).toBeNull();
    });

    it('should return false for unknown component', () => {
      expect(lib.remove('nonexistent')).toBe(false);
    });
  });

  // --- applyComponent ---
  describe('applyComponent', () => {
    it('should merge risk profile into document', () => {
      const doc = makeDoc();
      const result = lib.applyComponent(doc, 'risk-conservative');
      expect(result['risk']).toBeDefined();
      const risk = result['risk'] as Record<string, unknown>;
      expect(risk['max_leverage']).toBe(1);
    });

    it('should merge indicators into existing array', () => {
      const doc = makeDoc({
        indicators: [{ name: 'existing', type: 'sma', params: { period: 10 } }],
      });
      const result = lib.applyComponent(doc, 'indicator-trend-sma-cross');
      const indicators = result['indicators'] as unknown[];
      expect(indicators.length).toBe(3); // 1 existing + 2 from component
    });

    it('should apply parameter substitutions', () => {
      const doc = makeDoc();
      const result = lib.applyComponent(doc, 'action-close-all', {
        asset: 'ETH/USDT',
      });
      const action = result['action'] as Record<string, unknown>;
      expect(action['asset']).toBe('ETH/USDT');
    });

    it('should throw for unknown component id', () => {
      expect(() => lib.applyComponent(makeDoc(), 'nonexistent')).toThrow(
        'Component "nonexistent" not found',
      );
    });

    it('should not mutate the original document', () => {
      const doc = makeDoc();
      const originalRules = (doc['rules'] as unknown[]).length;
      lib.applyComponent(doc, 'risk-conservative');
      expect((doc['rules'] as unknown[]).length).toBe(originalRules);
      expect(doc['risk']).toBeUndefined(); // original unchanged
    });

    it('should store conditions in _applied_conditions', () => {
      const doc = makeDoc();
      const result = lib.applyComponent(doc, 'indicator-rsi-oversold');
      const conditions = result['_applied_conditions'] as string[];
      expect(conditions).toContain('rsi_14 < 30');
    });

    it('should not mutate prototypes when schema includes __proto__ keys', () => {
      const schema = JSON.parse(
        '{"__proto__":{"polluted":true},"action":{"__proto__":{"polluted":true},"type":"$action_type"}}',
      ) as Record<string, unknown>;

      const safeLib = new ComponentLibraryManager([
        {
          id: 'proto-test',
          name: 'Proto Test',
          type: 'action',
          description: 'Ensure __proto__ is treated as a data key',
          tags: ['security'],
          schema,
        },
      ]);

      const doc = makeDoc();
      const result = safeLib.applyComponent(doc, 'proto-test', {
        action_type: 'alert',
      });

      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
      expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(true);
      expect(({} as any).polluted).toBeUndefined();

      const action = result['action'] as Record<string, unknown>;
      expect(action['type']).toBe('alert');
      expect(Object.getPrototypeOf(action)).toBe(Object.prototype);
      expect(Object.prototype.hasOwnProperty.call(action, '__proto__')).toBe(true);
      expect((action as any).polluted).toBeUndefined();
    });
  });
});

// ===========================================================================
// Templates
// ===========================================================================
describe('Templates', () => {
  // --- listTemplates ---
  describe('listTemplates', () => {
    it('should return all 10 built-in templates', () => {
      const all = listTemplates();
      expect(all).toHaveLength(10);
    });

    it('should filter by category', () => {
      const dca = listTemplates('dca');
      expect(dca).toHaveLength(1);
      expect(dca[0]!.id).toBe('dca');
    });

    it('should be case-insensitive for category', () => {
      const trend = listTemplates('Trend');
      expect(trend.length).toBeGreaterThanOrEqual(1);
    });

    it('should return empty for unknown category', () => {
      expect(listTemplates('nonexistent')).toHaveLength(0);
    });
  });

  // --- getTemplate ---
  describe('getTemplate', () => {
    it('should return a template by id', () => {
      const t = getTemplate('ma-crossover');
      expect(t).not.toBeNull();
      expect(t!.name).toBe('Moving Average Crossover');
    });

    it('should return null for unknown id', () => {
      expect(getTemplate('nonexistent')).toBeNull();
    });

    it.each([
      'dca',
      'ma-crossover',
      'rsi-mean-reversion',
      'grid',
      'rebalance',
      'trend-following',
      'scalping',
      'swing-trading',
      'momentum',
      'pairs-trading',
    ])('should have template "%s"', (id) => {
      expect(getTemplate(id)).not.toBeNull();
    });
  });

  // --- instantiateTemplate ---
  describe('instantiateTemplate', () => {
    it('should produce a document with default params', () => {
      const doc = instantiateTemplate('dca', {});
      expect(doc['oss']).toBe('1.0.0');
      const info = doc['info'] as Record<string, unknown>;
      expect(info['name']).toBe('DCA Strategy');
    });

    it('should substitute custom params', () => {
      const doc = instantiateTemplate('dca', {
        asset_pair: 'ETH/USDT',
        amount: 500,
      });
      const assets = doc['assets'] as Array<Record<string, unknown>>;
      expect(assets[0]!['symbol']).toBe('ETH/USDT');
      const rules = doc['rules'] as Array<Record<string, unknown>>;
      const action = (rules[0]!['actions'] as Array<Record<string, unknown>>)[0]!;
      expect((action['amount'] as Record<string, unknown>)['value']).toBe(500);
    });

    it('should throw for unknown template id', () => {
      expect(() => instantiateTemplate('nonexistent', {})).toThrow(
        'Template "nonexistent" not found',
      );
    });

    it('should use default values when params are not provided', () => {
      const doc = instantiateTemplate('ma-crossover', {
        asset_pair: 'BTC/USDT',
        fast_period: 10,
        slow_period: 30,
      });
      const risk = doc['risk'] as Record<string, unknown>;
      // stop_loss default is 3
      expect((risk['stop_loss'] as Record<string, unknown>)['value']).toBe(3);
    });

    it('should substitute params in nested indicator configs', () => {
      const doc = instantiateTemplate('ma-crossover', {
        asset_pair: 'BTC/USDT',
        fast_period: 10,
        slow_period: 30,
      });
      const indicators = doc['indicators'] as Array<Record<string, unknown>>;
      expect((indicators[0]!['params'] as Record<string, unknown>)['period']).toBe(10);
      expect((indicators[1]!['params'] as Record<string, unknown>)['period']).toBe(30);
    });

    it('should produce a complete OSS document structure', () => {
      const doc = instantiateTemplate('grid', { asset_pair: 'BTC/USDT', grid_levels: 5, grid_spacing: 2 });
      expect(doc['oss']).toBe('1.0.0');
      expect(doc['info']).toBeDefined();
      expect(doc['assets']).toBeDefined();
      expect(doc['rules']).toBeDefined();
    });

    it('should handle string substitution in condition expressions', () => {
      const doc = instantiateTemplate('rsi-mean-reversion', {
        asset_pair: 'SOL/USDT',
        rsi_period: 7,
        oversold: 25,
        overbought: 75,
      });
      const rules = doc['rules'] as Array<Record<string, unknown>>;
      const buyTrigger = rules[0]!['trigger'] as Record<string, unknown>;
      expect(buyTrigger['condition']).toContain('25');
    });

    it('should produce distinct documents for different params', () => {
      const doc1 = instantiateTemplate('dca', { asset_pair: 'BTC/USDT', amount: 100 });
      const doc2 = instantiateTemplate('dca', { asset_pair: 'ETH/USDT', amount: 200 });
      expect(doc1).not.toEqual(doc2);
    });
  });

  // --- template parameters ---
  describe('template parameters', () => {
    it('each template should have at least one parameter', () => {
      for (const t of BUILT_IN_TEMPLATES) {
        expect(t.parameters.length).toBeGreaterThan(0);
      }
    });

    it('each template parameter should have a name, type, and description', () => {
      for (const t of BUILT_IN_TEMPLATES) {
        for (const p of t.parameters) {
          expect(typeof p.name).toBe('string');
          expect(p.name.length).toBeGreaterThan(0);
          expect(typeof p.type).toBe('string');
          expect(typeof p.description).toBe('string');
        }
      }
    });

    it('each template should have a non-empty document', () => {
      for (const t of BUILT_IN_TEMPLATES) {
        expect(Object.keys(t.document).length).toBeGreaterThan(0);
        expect(t.document['oss']).toBe('1.0.0');
      }
    });
  });
});

// ===========================================================================
// PackageManager
// ===========================================================================
describe('PackageManager', () => {
  // --- createPackage ---
  describe('createPackage', () => {
    it('should extract info from document', () => {
      const pkg = createPackage(makeDoc());
      expect(pkg.name).toBe('test-strategy');
      expect(pkg.version).toBe('1.0.0');
      expect(pkg.description).toBe('A test strategy');
      expect(pkg.author).toBe('tester');
    });

    it('should apply metadata overrides', () => {
      const pkg = createPackage(makeDoc(), {
        name: 'custom-name',
        license: 'MIT',
      });
      expect(pkg.name).toBe('custom-name');
      expect(pkg.license).toBe('MIT');
    });

    it('should use defaults for missing info fields', () => {
      const pkg = createPackage({ oss: '1.0.0', rules: [] });
      expect(pkg.name).toBe('unnamed-strategy');
      expect(pkg.version).toBe('0.1.0');
      expect(pkg.author).toBe('unknown');
    });

    it('should set default strategy path', () => {
      const pkg = createPackage(makeDoc());
      expect(pkg.strategy).toBe('strategy.oss.yaml');
    });

    it('should set default license to Apache-2.0', () => {
      const pkg = createPackage(makeDoc());
      expect(pkg.license).toBe('Apache-2.0');
    });

    it('should include optional fields when provided', () => {
      const pkg = createPackage(makeDoc(), {
        tests: 'tests/strategy.test.yaml',
        dependencies: { 'some-lib': '^1.0.0' },
        metadata: { category: 'dca' },
      });
      expect(pkg.tests).toBe('tests/strategy.test.yaml');
      expect(pkg.dependencies).toEqual({ 'some-lib': '^1.0.0' });
      expect(pkg.metadata).toEqual({ category: 'dca' });
    });
  });

  // --- validatePackage ---
  describe('validatePackage', () => {
    it('should validate a correct package', () => {
      const pkg = createPackage(makeDoc());
      const result = validatePackage(pkg);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject empty name', () => {
      const pkg = createPackage(makeDoc(), { name: '' });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('name'))).toBe(true);
    });

    it('should reject name with whitespace', () => {
      const pkg = createPackage(makeDoc(), { name: 'has space' });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('whitespace'))).toBe(true);
    });

    it('should reject invalid semver version', () => {
      const pkg = createPackage(makeDoc(), { version: 'not-semver' });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('semver'))).toBe(true);
    });

    it('should accept valid semver with pre-release', () => {
      const pkg = createPackage(makeDoc(), { version: '1.0.0-beta.1' });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(true);
    });

    it('should reject invalid strategy path extension', () => {
      const pkg = createPackage(makeDoc(), { strategy: 'strategy.txt' });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('.oss.yaml'))).toBe(true);
    });

    it('should accept .oss.json strategy path', () => {
      const pkg = createPackage(makeDoc(), { strategy: 'strategy.oss.json' });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(true);
    });

    it('should reject empty author', () => {
      const pkg = createPackage(makeDoc(), { author: '' });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('author'))).toBe(true);
    });

    it('should reject empty license', () => {
      const pkg = createPackage(makeDoc(), { license: '' });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('license'))).toBe(true);
    });

    it('should reject dependency with empty version range', () => {
      const pkg = createPackage(makeDoc(), {
        dependencies: { 'some-pkg': '' },
      });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('some-pkg'))).toBe(true);
    });

    it('should collect multiple errors at once', () => {
      const pkg = createPackage(makeDoc(), {
        name: '',
        version: 'bad',
        author: '',
      });
      const result = validatePackage(pkg);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThanOrEqual(3);
    });
  });

  // --- serializePackage ---
  describe('serializePackage', () => {
    it('should produce valid YAML', () => {
      const pkg = createPackage(makeDoc());
      const yaml = serializePackage(pkg);
      expect(typeof yaml).toBe('string');
      expect(yaml).toContain('name: test-strategy');
      expect(yaml).toContain('version: 1.0.0');
    });

    it('should omit undefined optional fields', () => {
      const pkg = createPackage(makeDoc());
      const yaml = serializePackage(pkg);
      expect(yaml).not.toContain('tests:');
      expect(yaml).not.toContain('dependencies:');
    });

    it('should include optional fields when present', () => {
      const pkg = createPackage(makeDoc(), {
        tests: 'test.yaml',
        dependencies: { lib: '^1.0.0' },
        metadata: { tag: 'v1' },
      });
      const yaml = serializePackage(pkg);
      expect(yaml).toContain('tests:');
      expect(yaml).toContain('dependencies:');
      expect(yaml).toContain('metadata:');
    });
  });

  // --- parsePackage ---
  describe('parsePackage', () => {
    it('should parse valid YAML into OssPackage', () => {
      const yaml = [
        'name: my-strategy',
        'version: "1.0.0"',
        'description: A good strategy',
        'author: dev',
        'license: MIT',
        'strategy: strategy.oss.yaml',
      ].join('\n');

      const pkg = parsePackage(yaml);
      expect(pkg.name).toBe('my-strategy');
      expect(pkg.version).toBe('1.0.0');
      expect(pkg.description).toBe('A good strategy');
      expect(pkg.author).toBe('dev');
      expect(pkg.license).toBe('MIT');
      expect(pkg.strategy).toBe('strategy.oss.yaml');
    });

    it('should parse optional fields', () => {
      const yaml = [
        'name: my-strategy',
        'version: "1.0.0"',
        'description: ""',
        'author: dev',
        'license: MIT',
        'strategy: strategy.oss.yaml',
        'tests: test.yaml',
        'dependencies:',
        '  lib-a: "^1.0.0"',
        'metadata:',
        '  custom: value',
      ].join('\n');

      const pkg = parsePackage(yaml);
      expect(pkg.tests).toBe('test.yaml');
      expect(pkg.dependencies).toEqual({ 'lib-a': '^1.0.0' });
      expect(pkg.metadata).toEqual({ custom: 'value' });
    });

    it('should throw on invalid YAML', () => {
      expect(() => parsePackage('{{{')).toThrow();
    });

    it('should throw on missing name', () => {
      const yaml = 'version: "1.0.0"\nauthor: x\nlicense: MIT\nstrategy: a.oss.yaml';
      expect(() => parsePackage(yaml)).toThrow('name');
    });

    it('should throw on missing version', () => {
      const yaml = 'name: x\nauthor: x\nlicense: MIT\nstrategy: a.oss.yaml';
      expect(() => parsePackage(yaml)).toThrow('version');
    });

    it('should throw on missing author', () => {
      const yaml = 'name: x\nversion: "1.0.0"\nlicense: MIT\nstrategy: a.oss.yaml';
      expect(() => parsePackage(yaml)).toThrow('author');
    });

    it('should throw on missing license', () => {
      const yaml = 'name: x\nversion: "1.0.0"\nauthor: y\nstrategy: a.oss.yaml';
      expect(() => parsePackage(yaml)).toThrow('license');
    });

    it('should throw on missing strategy', () => {
      const yaml = 'name: x\nversion: "1.0.0"\nauthor: y\nlicense: MIT';
      expect(() => parsePackage(yaml)).toThrow('strategy');
    });

    it('should default metadata to empty object', () => {
      const yaml = [
        'name: x',
        'version: "1.0.0"',
        'description: ""',
        'author: y',
        'license: MIT',
        'strategy: a.oss.yaml',
      ].join('\n');
      const pkg = parsePackage(yaml);
      expect(pkg.metadata).toEqual({});
    });
  });

  // --- round-trip ---
  describe('round-trip', () => {
    it('should serialize and parse back to equivalent package', () => {
      const original = createPackage(makeDoc(), {
        tests: 'my-tests.yaml',
        dependencies: { 'dep-a': '^2.0.0' },
        metadata: { env: 'production' },
      });

      const yaml = serializePackage(original);
      const parsed = parsePackage(yaml);

      expect(parsed.name).toBe(original.name);
      expect(parsed.version).toBe(original.version);
      expect(parsed.description).toBe(original.description);
      expect(parsed.author).toBe(original.author);
      expect(parsed.license).toBe(original.license);
      expect(parsed.strategy).toBe(original.strategy);
      expect(parsed.tests).toBe(original.tests);
      expect(parsed.dependencies).toEqual(original.dependencies);
      expect(parsed.metadata).toEqual(original.metadata);
    });

    it('should round-trip a minimal package', () => {
      const original = createPackage({ oss: '1.0.0', rules: [] });
      const yaml = serializePackage(original);
      const parsed = parsePackage(yaml);
      expect(parsed.name).toBe(original.name);
      expect(parsed.version).toBe(original.version);
    });

    it('should validate after round-trip', () => {
      const original = createPackage(makeDoc());
      const yaml = serializePackage(original);
      const parsed = parsePackage(yaml);
      const result = validatePackage(parsed);
      expect(result.valid).toBe(true);
    });
  });
});
