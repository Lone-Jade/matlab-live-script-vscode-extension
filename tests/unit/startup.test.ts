import {expect,it,vi} from 'vitest';
import {Runtime,type Launch} from '../../src/execution/Runtime';
import {StartupQueue} from '../../src/execution/StartupQueue';
import {writableResults} from '../../shared/protocol/Runtime';

function session(release='R2025a') {
    const shutdown=vi.fn(async()=>{});
    const call=vi.fn(async(method:string):Promise<any>=>{
        if(method==='connect')return {release,directory:'root'};
        if(method==='getWorkspace')return {variables:[],total:0};
        if(method==='execute')return {status:'success',stdout:'ok',stderr:''};
        return 'root';
    });
    const launch:Launch=()=>({root:'',bridge:{call,shutdown}});
    return {shutdown,call,launch};
}
const cell=[{id:0,ordinal:1,source:'x=42;'}];

it('serializes connect, releases before computation and coalesces duplicate starts',async()=>{
    const queue=new StartupQueue(),a=session(),b=session();
    let connect!:()=>void, finish!:()=>void;
    a.call.mockImplementationOnce(()=>new Promise(ok=>{connect=()=>ok({release:'R2025a'});}))
        .mockImplementationOnce(()=>new Promise(ok=>{finish=()=>ok({status:'success'});}));
    const first=new Runtime('',{queue,prepare:async()=>a.launch},()=>{});
    const next=new Runtime('',{queue,prepare:async()=>b.launch},()=>{});
    const p=first.start(cell),q=next.start();
    await vi.waitFor(()=>expect(a.call).toHaveBeenCalledTimes(1));
    expect(next.state.phase).toBe('Queued');
    await next.start();
    expect(b.call).not.toHaveBeenCalled();
    connect();await q;
    expect(first.state.phase).toBe('Running');
    expect(next.state.phase).toBe('Ready');
    finish();await p;
    await Promise.all([first.close(),next.close()]);
});
it.each(['stop','close','edit'])('never launches after %s during queue wait',async action=>{
    const queue=new StartupQueue(),prepare=vi.fn(async()=>session().launch);
    const release=await queue.acquire(new AbortController().signal);
    const r=new Runtime('',{queue,prepare},()=>{});
    const p=r.start(cell);
    if(action==='edit')r.edited(2);
    else if(action==='stop')await r.stop();
    else await r.close();
    await p;release!();
    expect(prepare).not.toHaveBeenCalled();
    expect(r.state.phase).not.toBe('Queued');
});
it('keeps current session on failed preflight or cancellation and invalidates output on switch',async()=>{
    const old=session(),target=session('R2024b');
    const r=new Runtime('',{queue:new StartupQueue(),prepare:async()=>old.launch},()=>{});
    await r.start(cell);
    r.setAutomatic(true);
    await r.start([],'manual',async()=>{throw Error('missing');});
    await r.start([],'manual',async()=>undefined);
    expect(old.shutdown).not.toHaveBeenCalled();
    expect(r.idle).toBe(true);
    expect(r.state.results[0]).toMatchObject({release:'R2025a',stale:false});
    await r.start([],'manual',async()=>target.launch);
    expect(old.shutdown).toHaveBeenCalledOnce();
    expect(r.state.results[0].stale).toBe(true);
    expect(r.state.autoRun).toBeFalsy();
    expect(r.state.release).toBe('R2024b');
    expect(writableResults('R2025a',r.state.release)).toBe(false);
    expect(writableResults('R2024b','R2025a')).toBe(false);
    expect(writableResults('R2025a','R2025a')).toBe(true);
    await r.close();
});
it('failed connection does not block the next document or retry automatically',async()=>{
    const queue=new StartupQueue(),a=session(),b=session();
    a.call.mockRejectedValueOnce(Error('Licensing shutdown'));
    const r=new Runtime('',{queue,prepare:async()=>a.launch},()=>{});
    const s=new Runtime('',{queue,prepare:async()=>b.launch},()=>{});
    await Promise.all([r.start(cell),s.start()]);
    expect(a.shutdown).toHaveBeenCalledOnce();
    expect(r.state.phase).toBe('Error');
    expect(s.state.phase).toBe('Ready');
    await s.close();
});
