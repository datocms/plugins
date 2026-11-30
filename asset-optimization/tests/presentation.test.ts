import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAssetPage } from '../src/components/asset-optimization/presentation.ts';

test('empty, small, and exactly one-page result sets retain their contents', () => {
  for (const length of [0, 1, 99, 100]) {
    const assets = Array.from({ length }, (_, id) => id);
    const result = getAssetPage(assets, 0);
    assert.deepEqual(result.assets, assets);
    assert.equal(result.totalPages, 1);
    assert.equal(result.end, length);
  }
});

test('partial last pages and shortened result sets never show an empty stale page', () => {
  const assets = Array.from({ length: 101 }, (_, id) => id);
  assert.deepEqual(getAssetPage(assets, 1).assets, [100]);
  assert.equal(getAssetPage(assets, -1).page, 0);
  assert.equal(getAssetPage(assets, 99).page, 1);
  assert.equal(getAssetPage(assets.slice(0, 50), 99).page, 0);
});
