import {expect,it,vi} from 'vitest';
import {exportedFunction,WorkspaceIndex} from '../../src/language/WorkspaceIndex';

const state=vi.hoisted(()=>({changes:(_uri:any)=>{},scans:0,text:'function f(x)',dirty:()=>{},found:true,trusted:true}));
vi.mock('vscode',()=>{
    const event=()=>({dispose(){}});
    return {FileType:{SymbolicLink:64},workspace:{
        get isTrusted(){return state.trusted;},workspaceFolders:[{}],
        createFileSystemWatcher:()=>({onDidCreate:event,onDidDelete:event,onDidChange:(fn:any)=>{state.changes=fn;return event();},dispose(){}}),
        onDidCloseTextDocument:event,onDidChangeTextDocument:event,onDidChangeConfiguration:event,
        onDidChangeWorkspaceFolders:(cb:()=>void)=>{state.dirty=cb;return event();},
        getWorkspaceFolder:()=>({}),findFiles:async()=> (++state.scans && state.found)?[{scheme:'file',toString:()=>'f.m'}]:[],
        textDocuments:[{uri:'f.m',getText:()=>state.text}],asRelativePath:()=>'f.m',
        fs:{stat:async()=>({size:100,type:1})}
    }};
});
it('indexes public primary functions only, including packages and BOM comments',()=>{
    const s='\uFEFF% help\nfunction [a,b] = fun(x)\nfunction local';
    expect(exportedFunction('+pkg/+sub/fun.m',s)).toEqual({name:'pkg.sub.fun',line:1,column:17,length:3});
    for(const file of ['private/fun.m','@Class/fun.m','dist/fun.m','wrong.m','node_modules/fun.m'])
        expect(exportedFunction(file,s)).toBeUndefined();
    expect(exportedFunction('fun.m','x=2;\nfunction fun')).toBeUndefined();
});
it('refreshes on workspace changes, uses open buffers and respects trust',async()=>{
    const index=new WorkspaceIndex();
    expect(await index.entries()).toHaveLength(1);
    state.text='script=2;';
    state.changes({scheme:'file',toString:()=>'f.m'});
    expect(await index.entries()).toHaveLength(0);
    expect(state.scans).toBe(1);
    state.dirty();
    expect(await index.entries()).toHaveLength(0);
    state.text='function f';state.dirty();
    expect(await index.entries()).toHaveLength(1);
    state.trusted=false;
    expect(await index.entries()).toHaveLength(0);
    state.trusted=true;state.found=false;state.dirty();
    expect(await index.entries()).toHaveLength(0);
    index.dispose();
});
