/** Keep first-party media as-is, but never embed a third-party directory image
 * directly in the browser (public detail routes have a strict CSP). */
export function publicDirectoryImageSrc(id: number, imageUrl: string): string {
  const value = imageUrl.trim();
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) {
      if ((url.hostname === "psipedia.sk" || url.hostname === "www.psipedia.sk") &&
          !url.port && /^\/(?:media|images)\//.test(url.pathname)) {
        return url.pathname + url.search;
      }
      if (Number.isSafeInteger(id) && id > 0) return `/api/public/directory/image/${id}`;
    }
  } catch { /* Relative first-party media keeps its existing path. */ }
  return value;
}
