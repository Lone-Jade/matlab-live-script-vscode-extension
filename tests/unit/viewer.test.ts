import { it, expect, vi } from 'vitest';
import * as vscode from 'vscode';
import { DataViewer } from '../../src/execution/DataViewer';
import { MlxEditorProvider } from '../../src/editor/MlxEditorProvider';

const mock = vi.hoisted(()=>({
    web:{onDidReceiveMessage:vi.fn(),postMessage:vi.fn(),asWebviewUri:vi.fn()},
    save:vi.fn(),write:vi.fn(),copy:vi.fn()
}));
vi.mock('vscode',()=>({
    Uri:{joinPath:vi.fn()},ViewColumn:{Beside:2,Active:1},
    EventEmitter:class { dispose(){} },
    env:{language:'zh-cn',clipboard:{writeText:mock.copy}},
    workspace:{isTrusted:true,fs:{writeFile:mock.write}},
    window:{showSaveDialog:mock.save,createWebviewPanel:()=>({
        webview:mock.web,onDidDispose:vi.fn(),onDidChangeViewState:vi.fn()
    })}
}));

it('copies only selected values, drops late responses and remains read only after disconnect',async()=>{
    const page = {kind:'double',values:[['1','2','3'],['4','5','6']]};
    const runtime = {state:{phase:'Ready'},page:vi.fn().mockResolvedValue(page)};
    const viewer = new DataViewer({} as vscode.Uri,runtime as any,'A','A.mlx',vi.fn(),vi.fn(),true);
    const message = mock.web.onDidReceiveMessage.mock.calls[0][0];
    await message({action:'ready'});
    await message({action:'copy',selection:[0,1,1,2]});
    expect(mock.copy).toHaveBeenCalledWith('2\t3\r\n5\t6');
    let finish!:(data:object)=>void;
    runtime.page.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const pending=message({action:'page',row:101,col:1});
    runtime.state.phase='Running';
    viewer.update();
    finish({values:[['new']]});
    await pending;
    runtime.state.phase='Disconnected';
    viewer.update();
    await message({action:'refresh'});
    await message({action:'copy',selection:[0,0,0,0]});
    expect(mock.copy).toHaveBeenLastCalledWith('1');
    expect(runtime.page).toHaveBeenCalledTimes(2);
    expect(viewer.live).toBe(false);
    expect(viewer.runtime).toBeUndefined();
});

it('uses only a PNG destination chosen in VS Code and never overwrites MLX',async()=>{
    const png=Buffer.from('snapshot'), id='b'.repeat(32)+'-1.png';
    const runtime={image:(key:string)=>key===id?png:undefined};
    const editor=new MlxEditorProvider({} as vscode.Uri,'',{open:()=>runtime,close:vi.fn()} as any);
    const doc=editor.openCustomDocument({} as vscode.Uri);
    const send=vi.fn();
    const save=()=>doc.receive({type:'plot',id,action:'save'},send);
    mock.save.mockResolvedValueOnce(undefined).mockResolvedValueOnce({scheme:'file',fsPath:'source.mlx'});
    await save();
    await save();
    expect(mock.write).not.toHaveBeenCalled();
    const target={scheme:'file',fsPath:'plot.png'};
    mock.save.mockResolvedValueOnce(target);
    await save();
    expect(mock.write).toHaveBeenCalledWith(target,png);
    expect(mock.write).toHaveBeenCalledTimes(1);
    doc.dispose();
    editor.dispose();
});
