import { afterEach, expect, it, vi } from 'vitest';
import { Runtime,plan } from '../../src/execution/Runtime';
import { runtimeRequest } from '../../shared/protocol/Runtime';
import { nativePolicy,validPolicy } from '../../shared/model/ControlPolicy';
import type { Block,Control } from '../../shared/model/Document';

const cells=(...sources:string[])=>sources.map((source,i)=>({source,id:i,ordinal:i+1}));
const settle=async()=>{for(let i=0;i<24;i++) await Promise.resolve();};
function setup() {
    const executed:string[]=[];
    let resume!:(status?:string)=>void;
    const call=vi.fn(async(method:string,params:any)=>{
        if (method==='connect') return {directory:'root',release:'test'};
        if (method==='getWorkspace') return {variables:[],total:0};
        if (method==='getCurrentDirectory') return 'root';
        if (method==='interrupt') {resume('cancelled');return {accepted:true};}
        if (method==='execute') {
            executed.push(params.source);
            if (params.source==='wait') return new Promise(resolve=>{
                resume=(status='success')=>resolve({status,stdout:'',stderr:''});
            });
            return {status:'success',stdout:'',stderr:''};
        }
        return {};
    });
    const launch=vi.fn(()=>({root:'root',bridge:{call:call as any,shutdown:async()=>{}}}));
    const runtime=new Runtime('root',launch,()=>{});
    const auto=(source:string,delay=false)=>runtime.schedule(()=>cells(source,'tail'),delay);
    return {r:runtime,launch,executed,auto,finish:(s?:string)=>resume(s)};
}
afterEach(()=>{vi.useRealTimers();});
it('never starts on enable, coalesces 50 rapid changes after 350 ms and isolates documents',async()=>{
    vi.useFakeTimers();
    const a=setup(),b=setup();
    a.auto('disabled');
    a.r.setAutomatic(true);
    expect(a.launch).not.toHaveBeenCalled();
    for(let i=0;i<50;i++){
        a.r.edited(i);
        a.auto(String(i),true);
        b.auto(String(i),true);
    }
    await vi.advanceTimersByTimeAsync(349);
    expect(a.launch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(a.executed).toEqual(['49','tail']);
    expect(b.launch).not.toHaveBeenCalled();
});
it('keeps just the latest change through startup and a running automatic block',async()=>{
    const {r,launch,executed,auto,finish}=setup();
    r.setAutomatic(true);
    auto('never');
    r.edited(1); auto('wait');
    await settle();
    expect(executed).toEqual(['wait']);
    r.edited(2); auto('skip');
    r.edited(3); auto('new');
    finish();
    await settle();
    expect(executed).toEqual(['wait','new','tail']);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(r.state.pendingControl).toBe(false);
});
it.each(['manual','button'] as const)('synchronizes edits without replay during %s execution',async origin=>{
    const {r,executed,auto,finish}=setup();
    r.setAutomatic(true);
    const run=r.start(cells('wait','old'),origin);
    await settle();
    r.edited(1); auto('never');
    finish(); await run;
    expect(executed).toEqual(['wait']);
    expect(r.state.results[0].stale).toBe(true);
});
it.each(['stop','off','edit','close','failure'])('clears delayed work on %s',async mode=>{
    vi.useFakeTimers();
    const {r,executed,auto,finish}=setup();
    r.setAutomatic(true);
    auto('wait');await settle();
    r.edited(1);auto('discard',true);
    if (mode==='stop') await r.stop();
    else {
        if (mode==='off') r.setAutomatic(false);
        if (mode==='close') await r.close();
        if (mode==='edit') r.edited(2);
        finish(mode==='failure'?'failed':'success');
    }
    await vi.advanceTimersByTimeAsync(700);
    expect(executed).toEqual(['wait']);
    expect(r.state.pendingControl).toBeFalsy();
});
it('stops the remaining automatic plan even when disabling causes no document change',async()=>{
    const {r,executed,auto,finish}=setup();
    r.setAutomatic(true);auto('wait');await settle();
    r.setAutomatic(false);finish();await settle();
    expect(executed).toEqual(['wait']);
});
it('does not execute unknown policies or invalid control anchors',()=>{
    const c:Control={type:'checkBox',start:0,end:4,data:{value:true,text:'label',executionModel:'future'}};
    expect(nativePolicy(c).scope).toBe('none');
    expect(validPolicy(c,{scope:'all',trigger:'click'})).toBe(false);
    expect(runtimeRequest({type:'autoRun',revision:1,enabled:'true'})).toBe(false);
    expect(runtimeRequest({type:'button',revision:1,id:0})).toBe(false);
    const blocks=['a','b','','c'].map((content,id):Block=>({kind:content?'code':'break',style:'',runs:[],outputIds:[],content,id}));
    expect(plan(blocks,'cell',1)).toHaveLength(1);
    expect(plan(blocks,'section',1)).toHaveLength(2);
    expect(plan(blocks,'all',1)).toHaveLength(3);
    blocks[1].controls=[{...c,invalid:true}];
    expect(()=>plan(blocks,'all',1)).toThrow();
});
it('allows interrupt after disabling auto run and drops overrides for undone controls',async()=>{
    const {r,auto}=setup();
    r.setAutomatic(true);auto('wait');await settle();
    r.setAutomatic(false);await r.stop();await settle();
    expect(r.state.results[0].status).toBe('cancelled');
    r.policies({'0:0':{scope:'all',trigger:'commit'}});
    r.edited(1,false,[]);
    expect(r.state.policies).toEqual({});
});
it('retains identical plots on a repeated button click only for the originating block',async()=>{
    const plot={key:'window',id:'image',label:'1'};
    let first=true;
    const call=vi.fn(async(method:string)=>{
        if (method!=='execute') return {};
        const figures=first?[plot]:[];
        first=false;
        return {status:'success',figures,unchangedFigures:figures.length?[]:[plot.id]};
    });
    const bridge={call:call as any,takeImage:async()=>Buffer.from('png'),shutdown:async()=>{}};
    const r=new Runtime('',()=>({bridge,root:''}),()=>{});
    for (let i=0;i<2;i++) await r.start(cells('plot','tail'),'button');
    expect(r.state.results[0].figures).toEqual([plot]);
    expect(r.state.results[1].figures).toEqual([]);
    expect(r.image(plot.id)?.toString()).toBe('png');
    r.edited(1);await r.start(cells('disp(1)'));
    expect(r.image(plot.id)).toBeUndefined();
});
