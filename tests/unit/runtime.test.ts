import '../environment.mjs';
import {preflight} from '../../src/execution/ExecutionPlan';
import {planSelection} from '../../src/execution/Runtime';
import { it, expect, vi } from 'vitest';
import { resolve } from 'node:path';
import { Runtime,plan } from '../../src/execution/Runtime';
import { PythonBridge } from '../../src/bridge/PythonBridge';
import { detect } from '../../src/bridge/Environment';
import type { Block } from '../../shared/model/Document';

const blocks = ['a=10;','b=20;','','c=a+b'].map((content,id):Block=>({
    id,kind:content?'code':'break',content,runs:[],outputIds:[],style:''
}));
it('按块和原生分节选取快照，拒绝未知对象和不完整的函数定义',()=>{
    expect(plan(blocks,'section',1).map(c=>c.id)).toEqual([0,1]);
    expect(plan(blocks,'cell',3)).toHaveLength(1);
    expect(plan(blocks,'all',-1)).toHaveLength(3);
    expect(()=>plan([{...blocks[0],kind:'unknown'}],'all',-1)).toThrow();
    expect(()=>plan([{...blocks[0],content:'function x = f()'}],'cell',0)).toThrow();
});
it('单块、分节和全文引用相同的函数，保留输出序号并排除其它分节中的脚本',()=>{
    const defs={...blocks[0],id:4,content:`% local helpers
function y = helper(x)
if isempty(x), y=0; else, y=x(end); end
end
function result=twice(x)
result = 2*helper(x); % end
end`};
    const doc=[blocks[0],defs,blocks[1],blocks[2],blocks[3]];
    expect(plan(doc,'all',-1).map(c=>c.ordinal)).toEqual([1,3,4]);
    expect(plan(doc,'section',1).map(c=>c.id)).toEqual([0,1]);
    expect(plan(doc,'cell',3)).toEqual([{id:3,ordinal:4,source:'c=a+b',functions:defs.content,locations:expect.any(Array)}]);
    expect(()=>plan(doc,'cell',4)).toThrow(/calls these local functions/);
    const mixed={...defs,content:'marker=99;\n'+defs.content+'\nx=0;'};
    const single=plan([...blocks,mixed],'cell',1);
    expect(single[0].functions).not.toMatch(/marker|x=0;/);
    const script=plan([...blocks,mixed],'all',-1).at(-1)!;
    expect(script.source.trim().split(/\n+/)).toEqual(['marker=99;','% local helpers','x=0;']);
    expect(script.locations?.[0]).toEqual({id:4,line:3});
    expect(plan([{...blocks[0],content:"%{\nfunction f()\n%}\nx='function y';"}],'all',-1)[0].functions).toBeUndefined();
    expect(()=>plan([...blocks,{...defs,locked:'task'}],'all',-1)).toThrow(/task/);
    expect(plan([...blocks,{...defs,locked:'task'}],'cell',0)[0].functions).toBeUndefined();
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
        if(process.env.MLX_DISPATCH_CHECK){
            const values:number[]=[];
            for(let i=0;i<31;i++){
                const start=Date.now();
                await run(b,"fprintf('%.0f',1000*posixtime(datetime('now','TimeZone','UTC')));");
                const delta=Number(b.state.results[0].stdout.trim())-start;
                expect(delta).toBeGreaterThanOrEqual(0);
                if(i)values.push(delta);
            }
            values.sort((a,b)=>a-b);
            console.log('Dispatch ms',JSON.stringify(values));
        }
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
it('启动失败保留可重试状态且查询不会尝试建立连接',async()=>{
    const launch = vi.fn(()=>{throw Error('缺少 matlabengine');});
    const d = new Runtime('root',launch,()=>{});
    await d.start();
    expect(d.state.phase).toBe('Error');
    expect(d.state.message).toContain('matlabengine');
    await d.refresh();
    expect(launch).toHaveBeenCalledTimes(1);
    await d.start();
    expect(launch).toHaveBeenCalledTimes(2);
});
it('失败后停止队列，读取变量失败不会销毁会话',async()=>{
    const shutdown = vi.fn(async()=>{});
    const call = vi.fn(async(method:string)=>{
        if (method==='execute') return {status:'failed',error:'失败',stdout:'',stderr:''};
        if (method==='getWorkspace') throw Error('读取错误');
        return {};
    });
    const d = new Runtime('root',()=>({root:'',bridge:{call:call as any,shutdown}}),()=>{});
    await d.start(plan(blocks,'all',-1));
    expect(call.mock.calls.filter(([m])=>m==='execute')).toHaveLength(1);
    expect(d.state.results[0].status).toBe('failed');
    expect(d.state.phase).toBe('Ready');
    expect(d.state.message).toContain('Could not read variables');
    expect(shutdown).not.toHaveBeenCalled();
});
it('运行还未完成时终止会话，迟到的结果不覆盖关闭状态',async()=>{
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
    await vi.waitFor(()=>expect(d.state.phase).toBe('Running'));
    await d.close();
    finish();
    await work;
    expect(d.state.phase).toBe('Disconnected');
    expect(d.state.results[0]).toMatchObject({stale:true,status:'cancelled'});
});

it('preflights the selected range and never resumes after an unsupported task',()=>{
    const task:Block={...blocks[0],id:9,kind:'unknown',content:'Live Task · unknown'};
    const doc=[blocks[0],blocks[1],blocks[3],task,{...blocks[0],id:4},{...blocks[1],id:5}];
    const check=preflight(doc,'all',-1);
    expect(check.skipped).toEqual([9,4,5]);
    expect(planSelection(doc,check.selected).map(b=>b.id)).toEqual([0,1,3]);
    expect(()=>plan(doc,'all',-1)).toThrow();
    expect(preflight(doc,'cell',4).blocked).toBeUndefined();
    expect(preflight([task,...blocks],'section',1).selected).toHaveLength(0);
    expect(preflight([...blocks,task],'section',1).blocked).toBeUndefined();
});
