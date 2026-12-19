import { Runtime } from '../../src/execution/Runtime';
import { blankPackage } from '../../src/mlx/package/Blank';
import { beforeEach, expect, it, vi } from 'vitest';
import { strToU8, zipSync, unzipSync } from 'fflate';
import type * as vscode from 'vscode';
import { MlxEditorProvider } from '../../src/editor/MlxEditorProvider';
import { W } from '../../src/mlx/parser/Xml';
import type { Response } from '../../shared/protocol/EditorMessages';

beforeEach(()=>{ vi.clearAllMocks(); });
const mocks = vi.hoisted(() => ({
    confirm:vi.fn(),target:vi.fn(),open:vi.fn(),
    copy: vi.fn(), read: vi.fn(), stat: vi.fn(async () => ({ size: 1000 }))
}));
vi.mock('vscode', () => ({
    window:{showWarningMessage:mocks.confirm,showInformationMessage:mocks.confirm,showSaveDialog:mocks.target}, commands:{executeCommand:mocks.open},
    Uri:{parse:(s:string)=>s,joinPath:vi.fn()}, workspace: { isTrusted:true, fs: { writeFile:vi.fn(), stat: mocks.stat, readFile: mocks.read } },
    env: { clipboard: { writeText: mocks.copy } },
    EventEmitter: class {
        listeners = new Set<(message: Response) => void>();
        event = (listen: (message: Response) => void) => this.listeners.add(listen);
        fire(message: Response) { for (const listen of this.listeners) listen(message); }
        dispose() { this.listeners.clear(); }
    }
}));

it('requires confirmation and unchanged results before creating a copy',async()=>{
    const uri={scheme:'file',fsPath:'source.mlx'} as vscode.Uri;
    const bridge={call:async(method:string)=>method==='execute'?
        {status:'success',stdout:'first',stderr:''}:method==='connect'?{release:'R2025a'}:{},shutdown:async()=>{}};
    const r=new Runtime('',()=>({root:'',bridge:bridge as any}),()=>{});
    const provider=new MlxEditorProvider(uri,'',{open:()=>r,close:vi.fn()} as any);
    const doc=provider.openCustomDocument(uri);
    mocks.read.mockResolvedValue(blankPackage());
    const send=vi.fn();
    await doc.receive({type:'ready'},send);
    await doc.receive({type:'edit',revision:1,sequence:1,edit:{op:'change',id:0,text:'disp(1)'}},send);
    await doc.receive({type:'run',revision:2,id:0,scope:'cell'},send);
    await doc.saveResults();
    expect(mocks.target).not.toHaveBeenCalled();
    mocks.confirm.mockImplementation((_title,_options,yes)=>yes);
    mocks.target.mockResolvedValueOnce(uri);
    await expect(doc.saveResults()).rejects.toThrow(/exists/);
    mocks.target.mockImplementationOnce(async()=>{
        await doc.receive({type:'edit',revision:2,sequence:2,edit:{op:'change',id:0,text:'disp(2)'}},send);
        return uri;
    });
    await expect(doc.saveResults()).rejects.toThrow(/changed/);
    expect(mocks.open).not.toHaveBeenCalled();
    await r.close();
    doc.dispose();
    provider.dispose();
});

it('分屏共享快照、复制来自宿主的代码、拒绝过期或伪造的请求', async () => {
    const uri = {} as vscode.Uri;
    const doc = new MlxEditorProvider(uri).openCustomDocument(uri);
    const view = vi.fn();
    const other = vi.fn();
    doc.onChange(view);
    doc.onChange(other);
    const bytes = zipSync({
        '[Content_Types].xml': strToU8('<Types/>'),
        '_rels/.rels': strToU8('<Relationships><Relationship Target="a.xml" Type="http://schemas.mathworks.com/matlab/code/2013/relationships/document"/></Relationships>'),
        'a.xml': strToU8('<w:document xmlns:w="' + W + '"><w:body><w:p><w:pPr><w:pStyle w:val="code"/></w:pPr><w:r><w:t>a = 1;</w:t></w:r></w:p></w:body></w:document>')
    });
    mocks.read.mockResolvedValue(bytes);
    await Promise.all([doc.receive({type:'ready'}, view), doc.receive({type:'ready'}, other)]);
    expect(mocks.read).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledWith(expect.objectContaining({type:'document',revision:1}));
    await doc.receive({type:'copy', revision:1, id:0, text:'forged'}, view);
    expect(mocks.copy).toHaveBeenCalledWith('a = 1;');
    await doc.receive({type:'refresh'}, view);
    expect(other).toHaveBeenCalledWith(expect.objectContaining({type:'document',revision:2}));
    await doc.receive({type:'copy', revision:1, id:0}, view);
    await doc.receive({type:'copy', revision:2, id:1}, view);
    await doc.receive({type:'execute', text:'invalid'}, view);
    mocks.read.mockResolvedValueOnce(strToU8('corrupt'));
    await doc.receive({type:'refresh'}, view);
    expect(view).toHaveBeenCalledWith(expect.objectContaining({type:'error'}));
    doc.dispose();
    await doc.receive({type:'ready'}, view);
    expect(mocks.read).toHaveBeenCalledTimes(3);
    expect(mocks.copy).toHaveBeenCalledTimes(1);
});

it('宿主处理撤销、重做、冲突、热退出恢复和还原',async()=>{
    const uri = {scheme:'file'} as vscode.Uri;
    const provider = new MlxEditorProvider(uri);
    const change = vi.fn();
    provider.onDidChangeCustomDocument(change);
    const doc = provider.openCustomDocument(uri);
    mocks.read.mockResolvedValue(blankPackage());
    const send = vi.fn();
    doc.onChange(send);
    await doc.receive({type:'ready'},send);
    const edit = {type:'edit',revision:1,sequence:1,edit:{op:'change',id:0,text:'x = 42;'}};
    await doc.receive(edit,send,'panel');
    expect(change).toHaveBeenCalledTimes(1);
    const content = ()=>send.mock.calls.filter(([m])=>m.type==='document').at(-1)![0].view.blocks[0].content;
    expect(content()).toBe('x = 42;');
    const wire=doc.wire(send.mock.calls.filter(([m])=>m.type==='document').at(-1)![0]);
    expect(wire).toEqual({type:'patch',base:1,revision:2,origin:'panel',ack:1,edit:edit.edit});
    await doc.receive(edit,send,'stale');
    await doc.receive({...edit,revision:2,parent:1,sequence:2},send,'stale');
    expect(change).toHaveBeenCalledTimes(1);
    const event = change.mock.calls[0][0];
    event.undo();
    expect(content()).toBe('');
    event.redo();
    expect(content()).toBe('x = 42;');
    const backup = await doc.backup(uri);
    const api = await import('vscode');
    mocks.read.mockResolvedValueOnce(vi.mocked(api.workspace.fs.writeFile).mock.calls[0][1]);
    const restored = provider.openCustomDocument(uri,{backupId:backup.id,untitledDocumentData:undefined});
    restored.onChange(send);
    await restored.receive({type:'ready'},send);
    expect(content()).toBe('x = 42;');
    mocks.read.mockResolvedValueOnce(strToU8('corrupt'));
    await expect(restored.revert()).rejects.toThrow();
    expect(content()).toBe('x = 42;');
    await restored.revert();
    expect(content()).toBe('');
    provider.dispose();
});

it('shares the control switch, groups a drag and rejects stale or untrusted control actions',async()=>{
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
    const uri={scheme:'file'} as vscode.Uri;
    const calls:string[]=[];
    const bridge={call:vi.fn(async(method:string,params:any)=>{
        if (method==='execute') {
            calls.push(params.source);
            return {status:'success',stdout:'',stderr:''};
        }
        if (method==='getWorkspace') return {variables:[],total:0};
        return {};
    }),shutdown:vi.fn(async()=>{})};
    const launch=vi.fn(()=>({bridge:bridge as any,root:''}));
    const manager={open:(_:unknown,notify:any)=>new Runtime('',launch,notify),close:vi.fn()};
    const provider=new MlxEditorProvider(uri,'',manager as any);
    const change=vi.fn();
    provider.onDidChangeCustomDocument(change);
    const doc=provider.openCustomDocument(uri);
    mocks.read.mockResolvedValue(blankPackage());
    const panel=vi.fn(),other=vi.fn();
    doc.onChange(panel);doc.onChange(other);
    const api=await import('vscode');
    const workspace=api.workspace as {isTrusted:boolean};
    try {
        await doc.receive({type:'ready'},panel);
        const message=()=>panel.mock.calls.filter(([m])=>m.type==='document').at(-1)![0];
        const send=(payload:object)=>doc.receive({...payload,revision:message().revision},panel,'left');
        let sequence=0;
        const edit=(edit:object)=>send({type:'edit',sequence:++sequence,edit});
        await edit({op:'attach',id:0,name:'A',control:{type:'slider',data:{text:'A',minimum:0,maximum:100,step:1,value:1}}});
        await edit({op:'attach',id:0,name:'',control:{type:'button',data:{text:'Plot'}}});
        await send({type:'autoRun',enabled:true});
        expect(other).toHaveBeenCalledWith(expect.objectContaining({type:'runtime',state:expect.objectContaining({autoRun:true})}));
        await send({type:'policy',id:0,index:0,policy:{scope:'section',trigger:'debounced'}});
        expect(launch).not.toHaveBeenCalled();
        for(let i=2;i<=51;i++) await edit({op:'control',id:0,index:0,value:String(i),gesture:7});
        expect(change).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(351);
        expect(calls).toEqual(['A = 51;\n ']);
        const drag=change.mock.calls[2][0];
        drag.undo();
        expect(message().view.blocks[0].content).toBe('A = 1;\n ');
        drag.redo();
        expect(message().view.blocks[0].content).toBe('A = 51;\n ');
        await edit({op:'control',id:0,index:0,value:'51'});
        await vi.advanceTimersByTimeAsync(500);
        await send({type:'autoRun',enabled:false});
        await doc.receive({type:'button',id:0,index:1,revision:1},other,'right');
        workspace.isTrusted=false;
        await send({type:'button',id:0,index:1});
        workspace.isTrusted=true;
        expect(calls).toHaveLength(1);
        await send({type:'button',id:0,index:1,source:'forged()'});
        expect(calls).toEqual(['A = 51;\n ','A = 51;\n ']);
    } finally { workspace.isTrusted=true;doc.dispose();provider.dispose();vi.useRealTimers(); }
});

it('only executes a confirmed prefix for the current revision', async()=>{
    const uri={scheme:'file',fsPath:'example.mlx'} as vscode.Uri;
    const bridge={call:vi.fn(async(method:string)=>method==='execute'?
        {status:'success',stdout:'ok',stderr:''}:method==='connect'?{release:'R2025a'}:{}),shutdown:async()=>{}};
    const runtime=new Runtime('',()=>({root:'',bridge:bridge as any}),()=>{});
    const provider=new MlxEditorProvider(uri,'',{open:()=>runtime,close:vi.fn()} as any);
    const doc=provider.openCustomDocument(uri);
    const parts=unzipSync(blankPackage());
    const key='matlab/document.xml';
    const paragraph=(x:string)=>'<w:p><w:pPr><w:pStyle w:val="code"/></w:pPr><w:r><w:t>'+x+'</w:t></w:r></w:p>';
    const task='<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'+
        '<mc:Choice Requires="R2019b"><w:p><w:customXml w:element="LiveAppIntegratedInline"><w:customXmlPr>'+
        '<w:attr w:name="taskID" w:val="example"/><w:attr w:name="numOfCodeLines" w:val="0"/>'+
        '</w:customXmlPr></w:customXml></w:p></mc:Choice></mc:AlternateContent>';
    parts[key]=strToU8(Buffer.from(parts[key]).toString().replace(/<w:body>.*<\/w:body>/,
        '<w:body>'+paragraph('x=1;')+task+paragraph('x=2;')+'</w:body>'));
    mocks.read.mockResolvedValue(zipSync(parts));
    const send=vi.fn();
    const request={type:'run',scope:'all',id:-1,revision:1};
    try{
        await doc.receive({type:'ready'},send);
        mocks.confirm.mockResolvedValueOnce(undefined);
        await doc.receive(request,send);
        expect(mocks.confirm).toHaveBeenCalledOnce();
        expect(bridge.call).not.toHaveBeenCalled();
        mocks.confirm.mockImplementationOnce(async(_msg,_options,yes)=>{
            await doc.receive({type:'edit',revision:1,sequence:1,edit:{op:'change',id:0,text:'x=3;'}},send);
            return yes;
        });
        await doc.receive(request,send);
        expect(bridge.call).not.toHaveBeenCalled();
        mocks.confirm.mockImplementationOnce((_msg,_options,yes)=>yes);
        await doc.receive({...request,revision:2},send);
        expect(bridge.call.mock.calls.filter(c=>c[0]==='execute')).toEqual([['execute',expect.objectContaining({source:'x=3;'})]]);
        expect(send).toHaveBeenCalledWith(expect.objectContaining({type:'jump',target:{id:1,offset:0,length:0}}));
    }finally{await runtime.close();doc.dispose();provider.dispose();}
});
