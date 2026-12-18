// Test-only Extension Host driver. No arbitrary commands or paths from the signal file.
const vscode=require('vscode'),fs=require('node:fs'),path=require('node:path');
exports.activate=async context=>{
    const root=context.extensionPath, signal=path.join(root,'next');
    const emit=data=>fs.writeFileSync(path.join(root,'event'),JSON.stringify(data));
    const ext=vscode.extensions.getExtension('xiwei.matlab-live-script');
    const start=performance.now();
    await ext.activate();
    emit({activation:performance.now()-start});
    const timer=setInterval(async()=>{
        if(!fs.existsSync(signal))return;
        const name=fs.readFileSync(signal,'utf8');
        fs.unlinkSync(signal);
        if(!/^(small|medium|large|stress|many|close|collect)$/.test(name)) return;
        try {
            if(name==='collect'){
                // Test host only. Never attach to another process or export a heap snapshot.
                const {Session}=require('node:inspector/promises');
                const local=new Session();
                local.connect();
                try{await local.post('HeapProfiler.collectGarbage');}finally{local.disconnect();}
            }else if(name==='close') await vscode.commands.executeCommand('workbench.action.closeAllEditors');
            else await vscode.commands.executeCommand('vscode.openWith',vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri,name+'.mlx'),'matlabLiveScript.reader',{preview:false});
            emit({name,heap:process.memoryUsage().heapUsed});
        }catch(e){emit({error:e.message});}
    },15);
    context.subscriptions.push({dispose:()=>clearInterval(timer)});
};
