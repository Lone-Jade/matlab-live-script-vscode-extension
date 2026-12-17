import {it,expect,vi,afterEach} from 'vitest';
import {LanguageSession} from '../../src/language/LanguageSession';
import type {Block} from '../../shared/model/Document';
import {ui} from '../../shared/i18n';

vi.mock('vscode',()=>({
    workspace:{isTrusted:true}, DiagnosticSeverity:{Error:0,Warning:1,Information:2},
    Range:class{constructor(public line:number){}}, Diagnostic:class{constructor(public range:any,public message:string){}}
}));
function setup(){
    vi.useFakeTimers();
    const rpc={state:{phase:'Ready'},canAnalyze:true,analyze:vi.fn(async(_s:string):Promise<any[]>=>[])};
    const diagnostics={delete:vi.fn(),set:vi.fn()};
    const send=vi.fn();
    const session=new LanguageSession({diagnostics,workspace:{entries:async()=>[]}} as any,{} as any,rpc as any,send);
    const edit=(s:string,n:number,writable=true)=>session.edited([{
        id:2,kind:'code',content:s,style:'',runs:[],outputIds:[]
    } as Block],n,writable);
    const latest=()=>send.mock.calls.at(-1)![0];
    return {session,edit,rpc,latest,diagnostics};
}
afterEach(()=>vi.useRealTimers());
it('publishes native issues at 300 ms and runs the last revision at idle after 1 s',async()=>{
    const {session,edit,rpc,latest,diagnostics}=setup();
    edit('b = ;',1);
    await vi.advanceTimersByTimeAsync(300);
    expect(latest().items[0]).toMatchObject({id:2,line:0,offset:2});
    expect(diagnostics.set.mock.calls[0][1][0].message).toContain('MATLAB 1 · L1');
    edit('b = 2;',2);
    await vi.advanceTimersByTimeAsync(999);
    expect(rpc.analyze).not.toHaveBeenCalled();
    rpc.canAnalyze=false;
    await vi.advanceTimersByTimeAsync(400);
    expect(latest().status).toBe(ui.waiting);
    rpc.canAnalyze=true;
    await vi.advanceTimersByTimeAsync(200);
    expect(rpc.analyze.mock.calls).toEqual([['b = 2;']]);
    expect(latest().status).toBe(ui.analyzed);
    session.dispose();
    expect(vi.getTimerCount()).toBe(0);
});
it('discards late results, falls back on error and never launches a runtime',async()=>{
    const {session,edit,rpc,latest}=setup();
    let finish!:(a:any[])=>void;
    rpc.analyze.mockImplementationOnce(()=>new Promise(r=>finish=r));
    edit('x=1;',1);
    await vi.advanceTimersByTimeAsync(1001);
    edit('x=2;',2);finish([]);
    await vi.advanceTimersByTimeAsync(300);
    expect(latest()).toMatchObject({revision:2,status:ui.basic});
    rpc.analyze.mockRejectedValueOnce(Error('unavailable'));
    await session.receive({type:'check',revision:2},vi.fn());
    expect(latest().status).toContain(ui.fallback);
    expect(latest().status).toContain('unavailable');
    edit('y=2;',3,false);
    await vi.advanceTimersByTimeAsync(1200);
    rpc.state.phase='Not Started';
    edit('z=3;',4);
    await vi.advanceTimersByTimeAsync(1200);
    expect(rpc.analyze).toHaveBeenCalledTimes(2);
    session.dispose();
});
it('reports bad bindings and avoids partial deep checks when a protected object is present',async()=>{
    const {session,rpc,latest}=setup();
    session.edited([{kind:'code',content:'a=;',id:0,controls:[{start:2,end:2,invalid:true}]},
        {kind:'unknown',content:'',id:1}] as Block[],1,true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(latest().items.some((i:any)=>i.code==='control')).toBe(true);
    expect(latest().status).toBe(ui.partialCheck);
    expect(rpc.analyze).not.toHaveBeenCalled();
    session.dispose();
});
