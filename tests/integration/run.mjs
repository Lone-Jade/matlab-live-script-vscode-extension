import '../environment.mjs';
import { runTests } from '@vscode/test-electron';
import { resolve } from 'node:path';
import { mkdirSync,mkdtempSync,writeFileSync,existsSync } from 'node:fs';

const vscodeExecutablePath = process.env.VSCODE_EXECUTABLE;
if (!vscodeExecutablePath || !existsSync(vscodeExecutablePath)) throw new Error('请设置 VSCODE_EXECUTABLE 指向 Microsoft VS Code');
import {zipSync} from 'fflate';
import template from '../../src/mlx/package/blank.json' with {type:'json'};
mkdirSync('.vscode-test',{recursive:true});
const profile=mkdtempSync(resolve('.vscode-test/integration-'));
if(!process.env.MATLAB_ROOT){
    process.env.MATLAB_ROOT=profile;
    mkdirSync(resolve(profile,'toolbox/matlab/demos'),{recursive:true});
    mkdirSync(resolve(profile,'toolbox/matlab/general'),{recursive:true});
    writeFileSync(resolve(profile,'toolbox/matlab/general/Contents.m'),'x=1;');
    writeFileSync(resolve(profile,'toolbox/matlab/demos/SolarPanelEstimator.mlx'),
        zipSync(Object.fromEntries(Object.entries(template).map(([k,v])=>[k,Buffer.from(v)]))));
}
delete process.env.ELECTRON_RUN_AS_NODE;
await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: process.cwd(),
    extensionTestsPath: resolve('tests/integration/suite.cjs'),
    launchArgs: ['--user-data-dir='+profile,'--extensions-dir='+resolve(profile,'extensions'),'--disable-extensions', '--disable-telemetry', '--new-window']
});
