import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Put the files PDF.js loads by name beside the built app. */
function pdfSupport(): Plugin {
  return {
    name: 'pdf-support',
    apply: 'build',
    generateBundle() {
      for (const folder of ['cmaps', 'standard_fonts', 'wasm']) {
        const from = path.join('node_modules/pdfjs-dist', folder);
        for (const name of fs.readdirSync(from))
          this.emitFile({
            type: 'asset',
            fileName: `pdf/${folder}/${name}`,
            source: fs.readFileSync(path.join(from, name)),
          });
      }
    },
  };
}

// https://vitejs.dev/config
export default defineConfig({ plugins: [pdfSupport()] });
