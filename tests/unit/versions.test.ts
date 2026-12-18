import {beforeEach,expect,it,vi} from 'vitest';
import type * as vscode from 'vscode';
import {VersionSelector} from '../../src/execution/VersionSelector';
import type {Installation} from '../../src/bridge/Catalog';

const host=vi.hoisted(()=>({
    config:new Map<string,unknown>(),trusted:true,pick:vi.fn(),inspect:vi.fn(),scan:vi.fn(),settings:vi.fn()
}));
vi.mock('vscode',()=>({
    env:{language:'en'}, workspace:{get isTrusted(){return host.trusted;},
        getConfiguration:()=>({get:(key:string,def:unknown)=>host.config.get(key)??def})},
    window:{showQuickPick:host.pick},commands:{executeCommand:host.settings},
    CancellationTokenSource:class {token={};cancel(){} dispose(){}}
}));
vi.mock('../../src/bridge/Catalog',async load=>({
    ...await load<typeof import('../../src/bridge/Catalog')>(),discover:host.scan
}));
vi.mock('../../src/bridge/PythonBridge',()=>({diagnose:host.inspect}));

const env=(release:string):Installation=>({id:release+'|root',release,engine:'test',
    pythonPath:'/test/'+release+'/python',matlabRoot:'/test/'+release});
const a=env('R2024b'),b=env('R2025a');
let saved:string|undefined;
const setup=()=>new VersionSelector({globalState:{
    get:()=>saved,update:async(_:string,value:string)=>{saved=value;}
}} as unknown as vscode.ExtensionContext,'bridge');
beforeEach(()=>{
    saved=undefined;
    vi.resetAllMocks();
    host.config.clear();
    host.trusted=true;
    host.scan.mockImplementation(async()=>[b,a]);
    host.inspect.mockImplementation(async(_,i)=>i);
});
it('remembers the sole installation after a second is added, without prompting',async()=>{
    host.scan.mockResolvedValueOnce([a]);
    expect(await setup().select()).toBe(a);
    expect(await setup().select()).toBe(a);
    expect(host.pick).not.toHaveBeenCalled();
});
it('asks once, honors settings for new sessions and never changes the default during a manual switch',async()=>{
    host.pick.mockResolvedValueOnce({item:a}).mockResolvedValueOnce({item:b});
    const v=setup();
    expect(await v.select()).toBe(a);
    expect(await v.select()).toBe(a);
    expect(await v.select(a,true)).toBe(b);
    expect(saved).toBe(a.id);
    host.config.set('defaultRelease','R2025a');
    expect(await v.select()).toBe(b);
    expect(await v.select(a)).toBe(a);
    expect(host.pick).toHaveBeenCalledTimes(2);
});
it('asks before falling back even with one alternative, cancellation does not execute',async()=>{
    saved=b.id;
    host.scan.mockResolvedValue([a]);
    host.pick.mockResolvedValueOnce(undefined).mockResolvedValueOnce({item:a});
    expect(await setup().select()).toBeUndefined();
    expect(host.inspect).not.toHaveBeenCalled();
    expect(await setup().select()).toBe(a);
    expect(saved).toBe(b.id);
});
it('offers another environment on preflight failure, retains the original preference',async()=>{
    saved=b.id;
    host.inspect.mockRejectedValueOnce(Error('missing Engine'));
    host.pick.mockImplementation(async(options)=>options[0]);
    expect(await setup().select()).toBe(a);
    expect(saved).toBe(b.id);
    expect(host.pick).toHaveBeenCalledOnce();
});
it('restricted mode prevents discovery and diagnostics',async()=>{
    host.trusted=false;
    await expect(setup().select()).rejects.toThrow(/trusted/);
    expect(host.scan).not.toHaveBeenCalled();
    expect(host.inspect).not.toHaveBeenCalled();
});
