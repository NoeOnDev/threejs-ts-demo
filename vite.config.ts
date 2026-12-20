import { defineConfig } from 'vite';
import wasm from 'vite-plugin-wasm';

export default defineConfig({
  // Rapier (sin -compat) importa su .wasm como módulo ESM: este plugin lo resuelve
  // y lo emite como archivo aparte en lugar de incrustarlo en base64 en el JS.
  plugins: [wasm()],
});
