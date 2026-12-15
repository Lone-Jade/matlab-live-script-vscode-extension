import '../environment.mjs';
import { it, expect, vi } from 'vitest';
import { resolve } from 'node:path';
import { Runtime,plan } from '../../src/execution/Runtime';
import { PythonBridge } from '../../src/bridge/PythonBridge';
import { detect } from '../../src/bridge/Environment';
import type { Block } from '../../shared/model/Document';

const blocks = ['a=10;','b=20;','','c=a+b'].map((content,id):Block=>({
    id,kind:content?'code':'break',content,runs:[],outputIds:[],style:''
}));
it('按块和原生分节选取快照，遇到任务或局部函数时拒绝执行',()=>{
    expect(plan(blocks,'section',1).map(c=>c.id)).toEqual([0,1]);
    expect(plan(blocks,'cell',3)).toHaveLength(1);
    expect(plan(blocks,'all',-1)).toHaveLength(3);
    expect(()=>plan([{...blocks[0],kind:'unknown'}],'all',-1)).toThrow();
    expect(()=>plan([{...blocks[0],content:'function x = f()'}],'cell',0)).toThrow();
});
it('打开十份文档、切换及查询均不启动进程，重复运行复用会话',async()=>{
    const call = vi.fn(async(method:string)=>method==='getCurrentDirectory'?'dir':
        method==='getWorkspace'?{variables:[],total:0}:{});
    const shutdown = vi.fn(async()=>{});
    const launch = vi.fn(()=>({root:'',bridge:{call:call as any,shutdown}}));
    const docs = Array.from({length:10},()=>new Runtime('root',launch,()=>{}));
    for (const d of docs) { d.edited(1); await d.refresh(); }
    expect(launch).not.toHaveBeenCalled();
    await docs[0].start();
    await docs[0].start();
    expect(launch).toHaveBeenCalledTimes(1);
    await Promise.all(docs.map(d=>d.close()));
    expect(shutdown).toHaveBeenCalledTimes(1);
});
it('运行时编辑使正在计算的结果过期且取消剩余块，重复点击无效',async()=>{
    let finish!:()=>void;
    const call = vi.fn(async(method:string)=>{
        if (method==='execute') {
            await new Promise<void>(resolve=>{finish=resolve;});
            return {status:'success'};
        }
        return {};
    });
    const d = new Runtime('root',()=>({root:'',bridge:{call:call as any,shutdown:async()=>{}}}),()=>{});
    const work = d.start(plan(blocks,'all',-1));
    await Promise.resolve();
    await d.start(plan(blocks,'all',-1));
    d.edited(2);
    finish();
    await work;
    expect(d.state.results[0].stale).toBe(true);
    expect(call.mock.calls.filter(([m])=>m==='execute')).toHaveLength(1);
    expect(d.state.phase).toBe('Ready');
});
it.skipIf(!process.env.MLX_ENGINE_CHECK)('双文档进程隔离、目录保持、停止、重连',async()=>{
    const folder = resolve('python/bridge'), root = resolve('test-results');
    const env = detect({pythonPath:process.env.MLX_PYTHON,matlabRoot:process.env.MATLAB_ROOT});
    const make = ()=>new Runtime(root,exit=>({bridge:new PythonBridge(folder,env,exit),root:env.matlabRoot}),()=>{});
    const a = make(), b = make();
    const run = (d:Runtime,source:string)=>d.start([{id:0,source,ordinal:1}]);
    try {
        await Promise.all([a.start(plan(blocks,'all',-1)),run(b,'c=99;')]);
        expect(a.state.phase,a.state.message).toBe('Ready');
        expect(b.state.phase,b.state.message).toBe('Ready');
        expect(a.state.results[3].stdout).toContain('30');
        expect(b.state.variables.find(x=>x.name==='c')?.value).toBe('99.0');
        await run(b,'cd ..');
        await run(b,'disp(c)');
        expect(b.state.directory).toBe(resolve('.'));
        expect(a.state.directory).toBe(root);
        await b.refresh(root);
        expect(b.state.directory).toBe(root);
        expect(b.state.total).toBe(1);
        await a.close();
        await a.start();
        expect(a.state.total).toBe(0);
        await run(b,'disp(c)');
        expect(b.state.results[0].stdout).toContain('99');
        const waiting = run(b,'pause(30)');
        await new Promise(resolve=>setTimeout(resolve,900));
        await b.stop();
        await waiting;
        expect(b.state.results[0].status).toBe('cancelled');
        await run(b,'disp(c)');
        expect(b.state.results[0].stdout).toContain('99');
    } finally { await Promise.all([a.close(),b.close()]); }
},240000);
