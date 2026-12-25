/**
 * Race multiple URLs and return the first successful JSON response.
 * Returns null if all URLs fail.
 */
export async function fetchFirstJson<T>(
  urls: string[],
  timeoutMs: number,
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await Promise.any(urls.map(async (url) => {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<T>;
    }));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
