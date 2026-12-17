import { existsSync, readFileSync } from 'node:fs';

// Local developer paths are optional. Explicit environment settings take priority.
const file = new URL('../.local/test-paths.json', import.meta.url);
if (!process.env.MLX_OFFLINE && existsSync(file)) {
    const local = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    for (const key of ['MATLAB_ROOT', 'VSCODE_EXECUTABLE']) {
        if (typeof local[key] === 'string') process.env[key] ??= local[key];
    }
}
