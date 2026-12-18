import { context } from 'esbuild';
import { build } from 'vite';
import { resolve } from 'node:path';
import { writeNotices } from './notices.mjs';

const watch = process.argv.includes('--watch');
const host = await context({
    entryPoints: ['src/extension.ts'], bundle: true, external: ['vscode'],
    platform: 'node', target: 'node20', format: 'cjs', outfile: 'dist/extension.cjs',
    sourcemap: 'external', metafile: true, logLevel: 'info'
});
const packages = new Set();
if (watch) await host.watch();
else {
    const { metafile } = await host.rebuild();
    for (const path of Object.keys(metafile.inputs)) packages.add(resolve(path));
    await host.dispose();
}
await build({
    configFile: false,
    publicDir: false,
    esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
        target: 'es2022', outDir: 'dist/web', watch: watch ? {} : null,
        rollupOptions:{preserveEntrySignatures:false,output:{chunkFileNames:'[name].js'}},
        minify:'esbuild', lib: { entry: 'webview/src/main.tsx', formats: ['es'], name: 'MlxReader',
            fileName: () => 'reader.js', cssFileName: 'reader' }
    },
    plugins: [{
        name: 'bundled-licenses',
        generateBundle(_, chunks) {
            for (const chunk of Object.values(chunks)) {
                if (chunk.type === 'chunk') for (const path of Object.keys(chunk.modules)) packages.add(path);
            }
        }
    }]
});
if (!watch) await writeNotices(packages);
