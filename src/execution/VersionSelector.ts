import * as vscode from 'vscode';
import {messages} from '../../shared/i18n';
import {choose,discover,supported,type Installation,type Settings} from '../bridge/Catalog';
import {diagnose} from '../bridge/PythonBridge';
import {tr} from '../l10n';
import {resolve} from 'node:path';

const memoryKey='matlabLiveScript.preferredInstallation';
export class VersionSelector {
    private readonly t=messages(vscode.env.language);
    constructor(private context:vscode.ExtensionContext,private folder:string) {}

    settings():Settings {
        const config=vscode.workspace.getConfiguration('matlabLiveScript');
        return {pythonPath:config.get<string>('pythonPath')?.trim(),matlabRoot:config.get<string>('matlabRoot')?.trim(),
            interpreters:config.get<string[]>('interpreters',[]),roots:config.get<string[]>('roots',[]),
            defaultRelease:config.get<string>('defaultRelease')?.trim()};
    }

    async select(current?:Installation,manual=false,signal?:AbortSignal,diagnostic=false):Promise<Installation|undefined> {
        const trusted=()=>{if(!vscode.workspace.isTrusted)throw Error(tr('Use MATLAB in a trusted workspace.'));};
        trusted();
        const cfg=this.settings();
        const items=await discover(cfg);
        if(signal?.aborted)return;
        const remembered=this.context.globalState.get<string>(memoryKey);
        // Legacy machine settings stay authoritative until the user sets a default release.
        const explicit=cfg.pythonPath||cfg.matlabRoot;
        const normalize=(s:string)=>process.platform==='win32'?resolve(s).toLowerCase():resolve(s);
        const configured=explicit && items.find(i=>(!cfg.pythonPath||normalize(i.pythonPath)===normalize(cfg.pythonPath))&&
            (!cfg.matlabRoot||normalize(i.matlabRoot)===normalize(cfg.matlabRoot)));
        const preferred=current?.id||cfg.defaultRelease||(explicit?(configured?configured.id:'missing'):remembered);
        let target=manual?undefined:choose(items,preferred);
        let warning=(!manual && preferred&&!target)?this.t.missingVersion:'';
        let remember=!manual&&!current&&!preferred&&!diagnostic;
        for(;;){
            if(signal?.aborted)return;
            trusted();
            if(!target){
                const options=items.map(item=>({
                    label:item.release,
                    description:!item.pythonPath?this.t.noBinding:
                        (supported(item.release)?this.t.testedRuntime:this.t.untestedRuntime)+' · Engine '+item.engine,
                    detail:item.matlabRoot+'  ·  '+item.pythonPath,item
                }));
                const settings={label:'$(settings-gear) '+this.t.versionSettings,description:'',detail:'',item:undefined};
                const cancel=new vscode.CancellationTokenSource();
                const abort=()=>cancel.cancel();
                signal?.addEventListener('abort',abort,{once:true});
                let selected;
                try {
                    selected=await vscode.window.showQuickPick([...options,settings],{
                        title:warning||this.t.selectVersion,placeHolder:this.t.versionHint,ignoreFocusOut:true
                    },cancel.token);
                } finally {
                    signal?.removeEventListener('abort',abort);
                    cancel.dispose();
                }
                if(!selected||signal?.aborted)return;
                if(!selected.item?.pythonPath){
                    await vscode.commands.executeCommand('workbench.action.openSettings','@ext:xiwei.matlab-live-script');
                    return;
                }
                target=selected.item;
            }
            trusted();
            try {
                const info=await diagnose(this.folder,target);
                if(info.release!==target.release)throw Error(this.t.missingVersion);
            } catch(e) {
                if(signal?.aborted)return;
                warning=this.t.missingVersion+' · '+String((e as Error).message).slice(0,160);
                const index=items.indexOf(target);
                if(index>=0)items.splice(index,1);
                if(!items.some(i=>i.pythonPath))throw Error(warning);
                target=undefined;
                remember=false;
                continue;
            }
            if(signal?.aborted)return;
            if(remember)await this.context.globalState.update(memoryKey,target.id);
            return target;
        }
    }
}
