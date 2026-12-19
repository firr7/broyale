/**
 * Read a file as bytes. Files embedded in the page (data: URLs, as in the standalone version) are decoded directly,
 * without any network request — some embedded previews block those. Otherwise fetch, then XMLHttpRequest.
 */
export function loadBinary(url) {
  if (url.startsWith('data:')) {
    return new Promise((resolve, reject) => {
      try {
        const comma = url.indexOf(',');
        const meta = url.slice(5, comma), body = url.slice(comma + 1);
        if (!meta.includes(';base64')) { resolve(new TextEncoder().encode(decodeURIComponent(body)).buffer); return; }
        const text = atob(body);
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
        resolve(bytes.buffer);
      } catch (error) { reject(error); }
    });
  }
  const viaXhr = () => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () => (xhr.status === 200 || (xhr.status === 0 && xhr.response) ? resolve(xhr.response) : reject(new Error(`HTTP ${xhr.status}`)));
    xhr.onerror = () => reject(new Error('network error'));
    xhr.send();
  });
  if (typeof fetch !== 'function') return viaXhr();
  return fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`)))).catch(viaXhr);
}
