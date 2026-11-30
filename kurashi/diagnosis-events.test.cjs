'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeParams, createTracker, isComparison, EVENT_NAMES } = require('./diagnosis-events.js');

test('sanitizeParams keeps only whitelisted, well-formed parameters', () => {
  const clean = sanitizeParams({
    product: 'hb6049',
    placement: 'result_card',
    candidates: ['hb6049', 'ssrex'],
    candidate_count: 2,
    via_example: false,
    width: 40,
    depth: 31,
    email: 'a@example.com',
    candidates_extra: 'x'
  });
  assert.deepEqual(clean, {
    product: 'hb6049',
    placement: 'result_card',
    candidates: 'hb6049,ssrex',
    candidate_count: 2,
    via_example: false
  });
});

test('sanitizeParams drops malformed ids and non-object input', () => {
  assert.deepEqual(sanitizeParams(null), {});
  assert.deepEqual(sanitizeParams('x'), {});
  assert.deepEqual(sanitizeParams({ product: 'bad id!', candidates: ['ok_1', 'bad id', 42] }), { candidates: 'ok_1' });
});

test('tracker fires start and complete at most once, clicks every time', () => {
  const sent = [];
  const tracker = createTracker((name, params) => sent.push([name, params]), 'rack_fit');
  assert.equal(tracker.track('diagnosis_start', {}), true);
  assert.equal(tracker.track('diagnosis_start', {}), false);
  assert.equal(tracker.track('diagnosis_complete', { candidates: ['hb6049'], candidate_count: 1 }), true);
  assert.equal(tracker.track('diagnosis_complete', { candidates: ['hb6049'], candidate_count: 1 }), false);
  assert.equal(tracker.track('comparison_click', { product: 'hb6049', placement: 'result_card' }), true);
  assert.equal(tracker.track('comparison_click', { product: 'hb6049', placement: 'result_card' }), true);
  assert.equal(sent.length, 4);
  assert.equal(sent[0][1].diagnosis_page, 'rack_fit');
  assert.equal(sent[1][1].candidates, 'hb6049');
});

test('only the two comparison articles count, including their model anchors and campaign tags', () => {
  const blog = 'https://kurashi-sunpo.hatenablog.com';
  for (const path of ['/entry/2026/11/05/160657?utm_source=rack', '/entry/smartwagon-f2540-f2545#rakuten-f2540']) {
    assert.equal(isComparison(blog + path), true);
  }
  for (const url of [blog + '/entry/2026/11/30/013800', blog + '/about', 'https://example.org/?next=' + blog + '/entry/2026/11/05/160657']) {
    assert.equal(isComparison(url), false);
  }
});

test('example and autofill starts run before the calculation, and repeated setup adds no listeners', () => {
  const vm = require('node:vm');
  const script = require('node:fs').readFileSync(require.resolve('./diagnosis-events.js'), 'utf8');
  const listeners = [];
  const element = id => ({ addEventListener(type, fn, capture) { listeners.push({id, type, fn, capture}); } });
  const document = { ...element('document'), getElementById: element, createElement: () => ({}), head: { appendChild() {} } };
  const window = { location: new URL('https://yamamotatsu.github.io/free-web-tools/kurashi/rack-fit/') };
  const context = vm.createContext({window, document, URL, URLSearchParams});
  vm.runInContext(script, context);
  vm.runInContext(script, context);
  const example = listeners.filter(x => x.id === 'example' && x.type === 'click');
  assert.equal(example.length, 1);
  assert.equal(example[0].capture, true);
  assert.equal(listeners.find(x => x.type === 'submit').capture, true);
  example[0].fn();
  window.kurashiTrack('diagnosis_complete', {candidate_count: 1});
  assert.deepEqual(window.dataLayer.slice(-2).map(a => a[1]).join(','), 'diagnosis_start,diagnosis_complete');
  assert.equal(window.dataLayer.at(-1)[2].via_example, true);
});

test('local, internal preview and Do Not Track pages do not initialize the tag', () => {
  const vm = require('node:vm');
  const source = require('node:fs').readFileSync(require.resolve('./diagnosis-events.js'), 'utf8');
  for (const [url, dnt] of [['http://localhost/rack-fit/', '0'], ['https://yamamotatsu.github.io/?internal_preview', '0'], ['https://yamamotatsu.github.io/', '1']]) {
    const window = { location: new URL(url), navigator: {doNotTrack:dnt} };
    vm.runInNewContext(source, { window, document:{}, URLSearchParams });
    assert.equal(window.dataLayer, undefined);
  }
});

test('tracker rejects unknown events and never forwards measurement values', () => {
  const sent = [];
  const tracker = createTracker((name, params) => sent.push([name, params]), 'smartwagon_fit');
  assert.equal(tracker.track('page_view', {}), false);
  assert.equal(tracker.track('diagnosis_complete', { width: 40, height: 87, candidates: ['f2540'] }), true);
  assert.deepEqual(Object.keys(sent[0][1]).sort(), ['candidates', 'diagnosis_page', 'via_example']);
});

test('via_example is attached to completion after the example button is used', () => {
  const sent = [];
  const tracker = createTracker((name, params) => sent.push([name, params]), 'rack_fit');
  tracker.markExampleUsed();
  tracker.track('diagnosis_complete', { candidate_count: 1 });
  assert.equal(sent[0][1].via_example, true);
  assert.deepEqual(EVENT_NAMES, ['diagnosis_start', 'diagnosis_complete', 'comparison_click', 'affiliate_click']);
});
