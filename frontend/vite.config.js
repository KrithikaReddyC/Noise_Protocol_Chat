import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'offline-shell-manifest',
      enforce: 'post',
      generateBundle(_options, bundle) {
        this.emitFile({
          type: 'asset',
          fileName: 'offline-assets.json',
          source: JSON.stringify(
            [...new Set([...Object.keys(bundle), 'app.css'])]
              .filter((name) => /\.(js|css|woff2)$/.test(name))
              .map((name) => '/static/build/' + name),
          ),
        });
      },
    },
  ],
  base: '/static/build/',
  build: {
    outDir: '../web_ui/static/build',
    emptyOutDir: true,
    cssCodeSplit: false,
    rollupOptions: {
      input: 'src/main.jsx',
      output: {
        entryFileNames: 'app.js',
        chunkFileNames: '[name]-[hash].js',
        assetFileNames: (asset) =>
          asset.names?.some((name) => name.endsWith('.css')) ? 'app.css' : '[name]-[hash][extname]',
      },
    },
    target: 'es2022',
    sourcemap: false,
  },
  server: { proxy: { '/api': 'http://127.0.0.1:5001', '/files': 'http://127.0.0.1:5001' } },
});
