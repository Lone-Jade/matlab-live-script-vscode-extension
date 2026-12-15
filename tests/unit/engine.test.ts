import '../environment.mjs';
import { join, resolve } from 'node:path';
import { it,expect } from 'vitest';
import { detect } from '../../src/bridge/Environment';
import { diagnose,PythonBridge } from '../../src/bridge/PythonBridge';

it.skipIf(!process.env.MLX_ENGINE_CHECK)('real MATLAB · bridge and cancellation',async()=>{
    const folder = resolve('python/bridge');
    const env = detect({pythonPath:process.env.MLX_PYTHON,matlabRoot:process.env.MATLAB_ROOT});
    const info = await diagnose(folder,env);
    console.log(info.version,info.engine,info.release);
    const bridge = new PythonBridge(folder,env,e=>console.error(e.message));
    const run = (source:string)=>bridge.call<any>('execute',{executionId:'demo',source});
    try {
        expect(await bridge.call('getStatus')).toEqual({connected:false});
        const start = await bridge.call<any>('connect',{directory:resolve('test-results'),root:env.matlabRoot});
        expect(start.release).toBe(info.release);
        expect((await bridge.call<any>('getWorkspace')).total).toBe(0);
        expect((await run("a=10; b=20; disp('中文');")).stdout).toContain('中文');
        expect((await run('c=a+b')).stdout).toContain('30');
        const ws = await bridge.call<any>('getWorkspace');
        expect(ws.variables).toContainEqual(expect.objectContaining({name:'c',value:'30.0',size:'1×1'}));
        const target = join(process.cwd(),'tests');
        expect(await bridge.call('setCurrentDirectory',{directory:target})).toBe(target);
        expect(await bridge.call('getCurrentDirectory')).toBe(target);
        expect((await run("error('test failure')")).status).toBe('failed');
        const slow = run('pause(20);');
        await new Promise(resolve=>setTimeout(resolve,800));
        const stop = await bridge.call('interrupt',{executionId:'demo'});
        const result = await slow;
        console.log('stop',stop,result);
        expect(result.status).toBe('cancelled');
        expect((await run('disp(c)')).stdout).toContain('30');
        await bridge.call('disconnect');
    } finally { await bridge.shutdown(); }
},180000);
