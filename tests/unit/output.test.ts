import { it,expect,vi } from 'vitest';
import en from '../../shared/i18n/en.json';
import zh from '../../shared/i18n/zh-cn.json';
import { messages } from '../../shared/i18n';
import { runtimeRequest } from '../../shared/protocol/Runtime';
import { tsv,type Page } from '../../shared/protocol/Data';
import { Runtime } from '../../src/execution/Runtime';

it('uses the VS Code language with an English fallback and complete translations',()=>{
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    expect(messages('zh-CN')).toEqual(zh);
    expect(messages('zh-Hans')).toEqual(zh);
    expect(messages('en-US')).toEqual(en);
    expect(messages('fr')).toEqual(en);
});
it('limits snapshot requests to IDs and explicit actions',()=>{
    const request = {type:'plot',id:'a'.repeat(32)+'-1.png',action:'load'};
    expect(runtimeRequest(request)).toBe(true);
    expect(runtimeRequest({...request,id:'../'+request.id})).toBe(false);
    expect(runtimeRequest({...request,action:'execute'})).toBe(false);
});
it('copies only valid rectangles and quotes embedded tabs, quotes and new lines',()=>{
    const page = {values:[['1','a\tb','3'],['"','a\nb','6']]} as Page;
    expect(tsv(page,[0,0,1,1])).toBe('1\t"a\tb"\r\n""""\t"a\nb"');
    expect(tsv(page,[0,2,1,2])).toBe('3\r\n6');
    for (const r of [[0,0,1,3],[0,0,2,2],[-1,0,1,2],[1,1,0,2],[0,0.5,1,2],null])
        expect(tsv(page,r)).toBeUndefined();
});
it('retains snapshots after figure closure, validates access and releases rerun images',async()=>{
    const id='a'.repeat(32)+'-1.png';
    let plots=true;
    const call=vi.fn(async(method:string)=>{
        if (method==='execute') return {status:'success',figures:plots?[{id,key:'key',label:'1'}]:[],openFigures:plots?['key']:[]};
        if (method==='getWorkspace') return {variables:[{name:'A'}],total:1};
        if (method==='showFigure') return true;
        return {};
    });
    const bridge={call:call as any,shutdown:async()=>{},takeImage:async()=>Buffer.from('png')};
    const launch=vi.fn(()=>({bridge,root:''}));
    const r=new Runtime('',launch,()=>{});
    await expect(r.page('A',1,1)).rejects.toThrow();
    expect(launch).not.toHaveBeenCalled();
    const run=(id:number)=>r.start([{id,ordinal:id,source:'a=1;'}]);
    await run(1);
    expect(r.image(id)?.toString()).toBe('png');
    expect(await r.show(id)).toBe(true);
    await expect(r.page('A;clear',1,1)).rejects.toThrow();
    await expect(r.page('A',1,-1)).rejects.toThrow();
    await r.page('A',1,1);
    plots=false;
    await run(2);
    expect(await r.show(id)).toBe(false);
    expect(r.image(id)).toBeDefined();
    await run(1);
    expect(r.image(id)).toBeUndefined();
    await r.close();
    await expect(r.page('A',1,1)).rejects.toThrow();
    expect(launch).toHaveBeenCalledTimes(1);
});
