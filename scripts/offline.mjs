import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
const env={...process.env};
for(const key of Object.keys(env))if(/^MLX_|^MATLAB_ROOT$/i.test(key))delete env[key];
env.MLX_OFFLINE='1';
const result=spawnSync(process.execPath,['node_modules/vitest/vitest.mjs','run','tests/unit','--maxWorkers=2'],{env,stdio:'inherit'});
process.exitCode=result.status??1;
mkdirSync('test-results',{recursive:true});
writeFileSync('test-results/offline.json',JSON.stringify({suite:'offline',node:process.version,
    platform:process.platform,arch:process.arch,exitCode:process.exitCode},null,2));
