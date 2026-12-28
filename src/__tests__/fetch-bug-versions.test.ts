import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchFirstJson } from '../utils/fetch.js';
import { findBugInfo } from '../utils/bug-versions.js';

describe('utils/fetch', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // Safe default: reject all real network calls to prevent accidental
    // HTTP requests during tests (per CLAUDE.md Testing Safety rules).
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network calls not allowed in tests'));
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    vi.useRealTimers();
  });

  it('ignores HTTP errors even when their bodies are valid JSON', async () => {
    fetchSpy.mockResolvedValue(new Response('{"error":true}', { status: 500 }));
    expect(await fetchFirstJson(['https://x'], 1000)).toBeNull();
  });

  it('times out while waiting for a stalled JSON body after headers arrive', async () => {
    vi.useFakeTimers();
    fetchSpy.mockImplementation(async (_url, { signal }) => new Response(new ReadableStream({
      start(controller) {
        signal.addEventListener('abort', () => controller.error(signal.reason));
      },
    })));
    const pending = fetchFirstJson(['https://x'], 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchSpy.mock.calls[0][1].signal.aborted).toBe(true);
    await expect(pending).resolves.toBeNull();
  });

  it('cancels slower mirrors after the first successful JSON response', async () => {
    vi.useFakeTimers();
    fetchSpy
      .mockResolvedValueOnce(new Response('{"v":"1"}', { status: 200 }))
      .mockImplementationOnce((_url, { signal }) => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      }));
    const result = await fetchFirstJson<{ v: string }>(['https://a', 'https://b'], 1000);
    expect(result?.v).toBe('1');
    expect(fetchSpy.mock.calls[1][1].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fetchFirstJson returns null when all fail', async () => {
    fetchSpy.mockRejectedValue(new Error('network'));
    const result = await fetchFirstJson(['https://a', 'https://b'], 1000);
    expect(result).toBeNull();
  });
});

describe('utils/bug-versions', () => {
  it('findBugInfo matches a version against a range', () => {
    const map = { '>=5.0.0 <5.10.0': ['https://example/issue'] };
    const result = findBugInfo('5.5.0', map);
    expect(result?.range).toBe('>=5.0.0 <5.10.0');
    expect(result?.urls).toContain('https://example/issue');
  });

  it('findBugInfo returns null when no range matches', () => {
    const map = { '>=4.0.0 <5.0.0': ['x'] };
    expect(findBugInfo('5.5.0', map)).toBeNull();
  });
});
