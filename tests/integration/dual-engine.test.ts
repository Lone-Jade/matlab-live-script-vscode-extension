import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {expect, it} from 'vitest';
import {detect, type Environment} from '../../src/bridge/Environment';
import {diagnose, PythonBridge} from '../../src/bridge/PythonBridge';
import {Runtime,type Launch} from '../../src/execution/Runtime';
import {StartupQueue} from '../../src/execution/StartupQueue';

// Explicit opt-in. Never fall back to the developer's default for either release.
const real = it.skipIf(process.env.MLX_DUAL_ENGINE !== '1');
const folder = resolve('python/bridge');
function environment(release:'R2024B'|'R2025A') {
    const pythonPath = process.env['MLX_PYTHON_'+release];
    const matlabRoot = process.env['MLX_ROOT_'+release];
    if (!pythonPath?.trim() || !matlabRoot?.trim()) throw Error('Missing MLX_PYTHON_ or MLX_ROOT_ for '+release);
    return detect({pythonPath, matlabRoot});
}

real('两个 Engine 分别匹配安装目录，交叉指定时拒绝连接',async()=>{
    const a = environment('R2024B'), b = environment('R2025A');
    for (const [env,other,release] of [[a,b,'R2024b'],[b,a,'R2025a']] as const) {
        expect((await diagnose(folder,env)).release).toBe(release);
        const mismatch = {...env,matlabRoot:other.matlabRoot};
        await expect(diagnose(folder,mismatch)).rejects.toThrow(/differs from the configured folder/);
        const bridge = new PythonBridge(folder,mismatch,()=>{});
        try {
            await expect(bridge.call('connect',{root:other.matlabRoot,directory:folder}))
                .rejects.toThrow(/differs from the configured folder/);
            expect(await bridge.call('getStatus')).toEqual({connected:false});
        } finally { await bridge.shutdown(); }
    }
},60000);

real('双版本同时运行，关闭并更换一份文档的运行环境时另一份保留状态',async()=>{
    const root = resolve('test-results','双版本 Engine');
    mkdirSync(root,{recursive:true});
    const older = environment('R2024B'), newer = environment('R2025A');
    const queue=new StartupQueue();
    const launch=(env:Environment):Launch=>exit=>({bridge:new PythonBridge(folder,env,exit),root:env.matlabRoot});
    const make=(env:Environment)=>new Runtime(root,{
        queue:process.env.MLX_PARALLEL_START==='1'?new StartupQueue():queue,
        prepare:async()=>launch(env)
    },()=>{});
    const a = make(older), b = make(newer);
    async function check(doc:Runtime,release:string,source:string) {
        await doc.start([{id:0,ordinal:1,source:source+"; fprintf('R%s',version('-release'));"}]);
        expect(doc.state.phase,release+' '+(doc.state.message??'')).toBe('Ready');
        expect(doc.state.release).toBe(release);
        expect(doc.state.results[0]).toMatchObject({status:'success',stdout:release,stale:false});
    }
    try {
        await Promise.all([check(a,'R2024b','x=24'),check(b,'R2025a','x=25')]);
        await Promise.all([check(a,'R2024b','assert(x==24); cd ..'),check(b,'R2025a','assert(x==25)')]);
        expect(b.state.directory).toBe(root);
        expect(a.state.directory).toBe(resolve('test-results'));
        await a.start([],'manual',async()=>launch(newer));
        expect(a.state.phase,a.state.message).toBe('Ready');
        expect(a.state.results[0].stale).toBe(true);
        await check(a,'R2025a',"assert(~exist('x','var')); x=42");
        expect(a.state.directory).toBe(root);
        await check(b,'R2025a','assert(x==25)');
        await a.start([],'manual',async()=>launch(older));
        expect(a.state.phase,a.state.message).toBe('Ready');
        await check(a,'R2024b',"assert(~exist('x','var'))");
        await check(b,'R2025a','assert(x==25)');
    } finally { await Promise.all([a.close(),b.close()]); }
},300000);
