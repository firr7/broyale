import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/*
 * The whole game in one HTML file that opens with a double click: code, styles, fonts, the character and the sounds are
 * written inside it. It adds the graphics test panel (panel.js) and leaves out the service worker.
 * Usage: npm run build:standalone → dist-standalone/index.html
 */
const root = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { glb: 'model/gltf-binary', mp3: 'audio/mpeg' };
const embed = {
  name: 'embed-files',
  enforce: 'pre',
  transform(code, id) {
    if (!id.startsWith(`${root}src/`)) return null;
    return code
      .replace(/'\.\/((?:models|sounds)\/[\w-]+\.(glb|mp3))'/g, (_, path, ext) => `'data:${TYPES[ext]};base64,${readFileSync(`${root}public/${path}`).toString('base64')}'`)
      .replace("'serviceWorker' in navigator", 'false');
  },
  transformIndexHtml: { order: 'pre', handler: (html) => html.replace(/\s*<link rel="(?:manifest|icon)"[^>]*>/g, '').replace('</body>', '<script type="module" src="/tools/standalone/panel.js"></script></body>') },
};
const oneFile = {
  name: 'one-file',
  enforce: 'post',
  generateBundle(_, bundle) {
    const page = Object.values(bundle).find((f) => f.fileName.endsWith('.html'));
    let html = String(page.source);
    for (const [name, file] of Object.entries(bundle)) {
      if (file === page) continue;
      if (file.type === 'chunk') {
        html = html.replace(new RegExp(`\\s*<script[^>]*src="[^"]*${file.fileName}"[^>]*></script>`), '');
        // (vite fills in the list of files to fetch ahead later on; here everything is already in the page)
        const code = file.code.replace(/\b__VITE_PRELOAD__\b/g, 'void 0').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
        html = html.replace('</body>', () => `<script type="module">${code}</script>\n</body>`);
      } else if (name.endsWith('.css')) html = html.replace(new RegExp(`<link[^>]*href="[^"]*${file.fileName}"[^>]*>`), () => `<style>${file.source}</style>`);
      else this.warn(`left out: ${name}`);
      delete bundle[name];
    }
    page.source = html;
  },
};
export default defineConfig({
  root,
  base: './',
  publicDir: false,
  plugins: [embed, oneFile],
  build: { outDir: 'dist-standalone', emptyOutDir: true, assetsInlineLimit: 1e9, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 1e5, rollupOptions: { output: { inlineDynamicImports: true } } },
});
