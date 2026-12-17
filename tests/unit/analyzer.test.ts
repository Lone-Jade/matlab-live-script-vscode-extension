import '../environment.mjs';
import {it,expect} from 'vitest';
import {resolve} from 'node:path';
import {readdirSync} from 'node:fs';
import {detect} from '../../src/bridge/Environment';
import {PythonBridge} from '../../src/bridge/PythonBridge';

it.skipIf(!process.env.MLX_ENGINE_CHECK)('runs codeIssues on private snapshots without evaluating code or altering the session',async()=>{
    const env=detect({pythonPath:process.env.MLX_PYTHON,matlabRoot:process.env.MATLAB_ROOT});
    const bridge=new PythonBridge(resolve('python/bridge'),env,console.error);
    const dir=resolve('test-results');
    const analyze=(source:string)=>bridge.call<any[]>('analyzeCode',{source});
    try {
        await bridge.call('connect',{directory:dir,root:env.matlabRoot});
        const before=await bridge.call('getWorkspace');
        const bad=await analyze('disp("中😀"); x = ;\nif true\n');
        expect(bad[0].column).toBe('disp("中😀"); x = ;'.length);
        expect(bad.some(i=>i.severity==='error' && i.line===1)).toBe(true);
        await analyze("sideEffect=42; cd ..; figure; error('never');");
        expect(await bridge.call('getWorkspace')).toEqual(before);
        expect(await bridge.call('getCurrentDirectory')).toBe(dir);
        const result=await bridge.call<any>('execute',{executionId:'check',source:"assert(isempty(findall(groot,'Type','figure')));"});
        expect(result.status).toBe('success');
        expect(readdirSync(bridge['cache'])).toEqual([]);
    } finally {await bridge.shutdown();}
},240000);
