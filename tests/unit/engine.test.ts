import { PersonalDictionary, TamilEngine } from '@senkanthal/engine';
import { describe, expect, test } from 'bun:test';

const engine = new TamilEngine();

describe('independent engine', () => {
  test('chooses authored overrides and keeps mixed text', () => {
    expect(engine.transliterate('vanakkam, தமிழ்! 12')[0]?.text).toBe(
      'வணக்கம், தமிழ்! 12'
    );
  });
  test('supports deterministic ITRANS case and pulli', () => {
    expect(
      engine.transliterate('kA L U H', { strategy: 'itrans' })[0]?.text
    ).toBe('கா ள் ஊ ஃ');
  });
  test('explores segmentations, deduplicates, and accounts for score', () => {
    const ranked = engine.transliterate('kal', { limit: 10, explain: true });
    expect(ranked.length).toBeGreaterThan(3);
    expect(ranked.some(({ text }) => text === 'கள்')).toBe(true);
    expect(new Set(ranked.map(({ text }) => text)).size).toBe(ranked.length);
    for (const candidate of ranked) {
      expect(
        candidate.segments?.reduce((score, segment) => score + segment.score, 0)
      ).toBeCloseTo(candidate.score);
    }
    expect(engine.transliterate('kal', { limit: 10, explain: true })).toEqual(
      ranked
    );
  });
  test('loads a weighted mapping and rejects invalid probabilities', () => {
    const custom = new TamilEngine({
      mappings: [{ source: 'ko', target: 'கோ', probability: 1 }],
    });
    expect(
      custom.transliterate('ko', { explain: true })[0]?.segments?.[0]?.kind
    ).toBe('model');
    expect(
      () =>
        new TamilEngine({
          mappings: [{ source: 'ko', target: 'கோ', probability: NaN }],
        })
    ).toThrow();
  });
  test('uses personal ranking only when enabled and supports reset', () => {
    const personal = new PersonalDictionary();
    const custom = new TamilEngine({ personal });
    personal.record('kal', 'கள்');
    expect(custom.transliterate('kal')[0]?.text).toBe('கள்');
    expect(custom.transliterate('kal', { reproducible: true })[0]?.text).toBe(
      'கல்'
    );
    expect(personal.export()).toEqual([
      { source: 'kal', target: 'கள்', count: 1 },
    ]);
    personal.reset();
    expect(personal.export()).toEqual([]);
  });
  test('bounds input size and honors cancellation', () => {
    const controller = new AbortController();
    controller.abort();
    expect(engine.transliterate('')).toEqual([]);
    expect(() => engine.transliterate('a'.repeat(513))).toThrow();
    expect(() =>
      engine.transliterate('a', { signal: controller.signal })
    ).toThrow();
    expect(() => engine.transliterate('a', { limit: 0 })).toThrow();
  });
});
