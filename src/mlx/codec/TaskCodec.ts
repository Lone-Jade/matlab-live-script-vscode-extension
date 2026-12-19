import {identifier,taskSource,updateTask,type LiveTask,type TaskKind} from '../../../shared/model/LiveTask';
import type {Block} from '../../../shared/model/Document';
import {xml} from '../../../shared/model/Markdown';
import {ui} from '../../../shared/i18n';
import {MC,properties} from '../parser/Editable';
import {child,W,parseXml,type Element} from '../parser/Xml';
import {nativeRelease} from '../package/Blank';

const specs={
    SmoothData:['dataSmoother',6,'SmoothMethodDropDownValue'],
    NormalizeData:['NormalizeDataTask',4,'MethodDropDownValue'],
    RemoveTrends:['FindTrendsTask',6,'OutputWorkflowDropDownValue'],
    CleanMissingData:['missingDataCleaner',8,'CleanMethodDropDownValue']
} as const;

function nativeTask(el:Element) {
    const choice=child(el,'Choice',MC);
    const task=child(child(choice,'p',W),'customXml');
    if(el.ns!==MC||el.name!=='AlternateContent'||choice?.children.length!==1||
        task?.attrs.get('element')!=='LiveAppIntegratedInline')throw Error(ui.objectGuard);
    const attrs=properties(task);
    const fields=child(task,'customXmlPr')!.children;
    if(attrs.size!==fields.length||fields.some(f=>f.ns!==W||f.name!=='attr'))throw Error(ui.objectGuard);
    return {attrs,fields};
}

// Strict JSON cannot represent these unbounded values. Preserve the native
// tokens exactly, and refuse an ambiguous or already lossy state.
const sentinels = [',"numElements":Infinity,', ',"MaxGapSpinnerValue":Infinity,',
    ',"MinNumMissingSpinnerLimits":[1,Infinity],'];
function readState(raw:string){
    let normalized=raw;
    for(const token of sentinels) normalized=normalized.replace(token,token.replace('Infinity','null'));
    const state=JSON.parse(normalized);
    if(state.MinNumMissingSpinnerLimits?.[1]===null&&!raw.includes(sentinels[2]))throw Error(ui.objectGuard);
    return state;
}

function inspect(el:Element,code:Block,release:string):LiveTask|undefined {
    const {attrs}=nativeTask(el);
    const kind=attrs.get('taskID')?.slice(7) as TaskKind;
    if(!nativeRelease(release)||!Object.hasOwn(specs,kind)||attrs.get('taskID')!=='matlab/'+kind||
        attrs.get('appVariablesUserMap')!=='{}'||attrs.get('autorun')!=='0'||code.controls?.length||code.locked)return;
    const [name,version,key]=specs[kind];
    const raw=attrs.get('appState');
    if(!raw||raw.length>65536||attrs.get('appIdentifier')!=='matlab.internal.dataui.'+name)return;
    const s=readState(raw);
    if(s.VersionSavedFrom!==version||s.MinCompatibleVersion>version||
        Object.keys(s).some(k=>/^Plot.*CheckBoxValue$/.test(k)&&s[k])||
        s.SamplePointsDropDownVisible||s.SamplePointsDropDownValue!=='default value')return;
    const table=s.InputDataTableVarDropDownVisible;
    if(typeof table!=='boolean'||table&&(s.DataVarSelectionTypeDropDownValue!=='manual'||
        (s.OutputTypeValue!=='replace'&&!(kind==='CleanMissingData'&&s.CleanMethodDropDownValue==='none'&&s.OutputTypeValue==='vector'))||s.InputDataTableVarDropDownValues?.length!==1))return;
    const columns:string[]=table?s.SupportedTableVars.map((v:string)=>v.slice(1)):[];
    if(columns.length>256||!columns.every(identifier)||table&&!columns.length)return;
    const column=table?s.InputDataTableVarDropDownValues[0].slice(1):'';
    if(kind==='SmoothData'&&(s.WindowOrSmoothingFactorDropdownValue!=='window'||
        s.WindowTypeDropDownValue!=='full'||s.ReturnWindowCheckboxValue))return;
    if(kind==='NormalizeData'&&(s.OutputCheckBoxValue||s.ZscoreDropDownValue!=='std'||
        s.CenterDropDownValue!=='mean'||s.RangeSpinner1Value!==0||s.RangeSpinner2Value!==1))return;
    if(kind==='RemoveTrends'&&(s.SelectedTask!=='trendRemover'||s.BreakPointsDropDownValue!=='none'))return;
    if(kind==='CleanMissingData'&&(s.FillMethodDropDownValue!=='linear'||s.StandardizeDropDownValue!=='standard'))return;
    const method=s[key],outputs=attrs.get('appVariables')!.split(',');
    if(outputs.length!==(kind==='CleanMissingData'&&method==='remove'?2:1)||
        !outputs.every(identifier)||new Set(outputs).size!==outputs.length)return;
    const amount=kind==='SmoothData'?s.WindowSizeSpinner1Value:kind==='RemoveTrends'?s.DegreeDropDownValue:1;
    const task={kind,release,input:s.InputDataDropDownValue,columns,column,method,amount,outputs};
    const checked=updateTask(task,task);
    const lines=code.content.split('\n');
    if(attrs.get('numOfCodeLines')!==String(lines.length)||
        lines.filter(l=>!l.trimStart().startsWith('%')).join('\n')!==taskSource(checked))return;
    return checked;
}

// The task header and the following generated paragraph share one editing boundary.
// Unrecognized generators never turn their fallback code into a runnable cell.
export function bindTasks(source:string,blocks:Block[],release:string) {
    if(!blocks.some(b=>b.kind==='unknown'&&b.content.startsWith('Live Task')))return;
    const body=child(parseXml(source),'body')!;
    for(const [i,b] of blocks.entries()) {
        if(b.kind!=='unknown'||!b.content.startsWith('Live Task'))continue;
        const next=blocks[i+1],el=body.children[i];
        if(next?.kind!=='code')continue;
        try {
            if(body.children.length!==blocks.length)throw Error();
            if(nativeTask(el).attrs.get('numOfCodeLines')==='0')continue;
            const task=inspect(el,next,release);
            if(task) {
                next.task=task;
                b.taskHeader=true;
                continue;
            }
        } catch { /* preserve the original XML */ }
        next.locked=ui.objectGuard;
    }
}

export function patchTask(source:string,el:Element,task:LiveTask,code:string) {
    const {attrs,fields}=nativeTask(el);
    const raw=attrs.get('appState')!;
    const state=readState(raw);
    state.InputDataDropDownValue=task.input;
    if(task.column){
        state.InputDataTableVarDropDownValues=['.'+task.column];
        state.InputDataTableVarDropDownValue='.'+task.column;
    }
    state[specs[task.kind][2]]=task.method;
    if(task.kind==='SmoothData')state.WindowSizeSpinner1Value=task.amount;
    if(task.kind==='RemoveTrends')state.DegreeDropDownValue=task.amount;
    if(task.kind==='CleanMissingData'&&task.column){
        state.OutputTypeDropDownValue=task.method==='none'?'vector':'table';
        state.OutputTypeValue=task.method==='none'?'vector':'replace';
    }
    let updated=JSON.stringify(state);
    for(const token of sentinels)if(raw.includes(token))updated=updated.replace(token.replace('Infinity','null'),token);
    const values=new Map([['appVariables',task.outputs.join(',')],['appState',updated],
        ['numOfCodeLines',String(code.split('\n').length)]]);
    let result=source.slice(el.start,el.end);
    for(const f of fields.slice().reverse()){
        const key=f.attrs.get('name')!,value=values.get(key);
        if(value===undefined)continue;
        result=result.slice(0,f.start-el.start)+'<w:attr w:name="'+key+'" w:val="'+xml(value)+'"/>'+result.slice(f.end-el.start);
    }
    return result;
}
