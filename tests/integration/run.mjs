import '../environment.mjs';
import { runTests } from '@vscode/test-electron';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

const vscodeExecutablePath = process.env.VSCODE_EXECUTABLE;
if (!vscodeExecutablePath || !existsSync(vscodeExecutablePath)) throw new Error('请设置 VSCODE_EXECUTABLE 指向 Microsoft VS Code');
if (!process.env.MATLAB_ROOT) throw new Error('集成测试需要设置 MATLAB_ROOT');
delete process.env.ELECTRON_RUN_AS_NODE;
await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: process.cwd(),
    extensionTestsPath: resolve('tests/integration/suite.cjs'),
    launchArgs: ['--disable-extensions', '--disable-telemetry', '--new-window']
});
