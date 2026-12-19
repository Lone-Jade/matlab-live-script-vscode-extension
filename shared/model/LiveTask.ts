import {ui} from '../i18n';

export const methods = {
    SmoothData:['movmean','movmedian'],
    NormalizeData:['zscore','range','center'],
    RemoveTrends:['remove','find'],
    CleanMissingData:['none','fill','remove']
} as const;
export type TaskKind=keyof typeof methods;
export interface LiveTask {
    kind:TaskKind;
    release:'R2024b'|'R2025a';
    input:string;
    columns:string[];
    column:string;
    method:string;
    amount:number;
    outputs:string[];
}
export type TaskChange=Pick<LiveTask,'input'|'column'|'method'|'amount'>;

const reserved=new Set('break case catch classdef continue else elseif end for function global if otherwise parfor persistent return spmd switch try while'.split(' '));
export function identifier(s:unknown):s is string {
    return typeof s==='string' && /^[a-zA-Z][a-zA-Z0-9_]{0,62}$/.test(s) && !reserved.has(s);
}

export function updateTask(old:LiveTask,change:TaskChange):LiveTask {
    const {input,column,method,amount}=change;
    if(!identifier(input)||!(methods[old.kind] as readonly string[]).includes(method)||
        (old.columns.length?!old.columns.includes(column):column!=='')||
        !Number.isSafeInteger(amount)||amount<1||amount>(old.kind==='RemoveTrends'?2:10000))
        throw Error(ui.badEdit);
    let outputs=old.outputs;
    if(old.kind==='CleanMissingData' && method!==old.method) {
        const data=old.columns.length?'newTable':'cleanedData';
        outputs=method==='none'?['missingIndices']:method==='fill'?[data]:[data,'missingIndices'];
    }
    if(old.kind==='RemoveTrends' && method!==old.method)
        outputs=[method==='find'?'trends':old.columns.length?'newTable':'detrendedData'];
    if(outputs.includes(input))throw Error(ui.badEdit);
    return {...old,input,column,method,amount,outputs};
}

// Only typed values enter the generated statements. Never run the XML fallback.
export function taskSource(t:LiveTask) {
    const {method:m,amount:n,input:x,column:c,outputs:o}=t;
    const arg=c?(t.release==='R2024b'?',"DataVariables","'+c+'"':',DataVariables="'+c+'"'):'';
    const lhs=o.length===1?o[0]:'['+o.join(',')+']';
    let rhs:string;
    switch(t.kind) {
        case 'SmoothData': rhs='smoothdata('+x+',"'+m+'",'+n+arg+')';break;
        case 'NormalizeData':rhs='normalize('+x+(m==='zscore'?'':',"'+m+'"')+arg+')';break;
        case 'RemoveTrends': {
            const order=n===1?'':','+n;
            if(m==='find'){
                const data=c?x+'(:,"'+c+'")':x;
                rhs=data+' - detrend('+data+order+')';
            }else rhs='detrend('+x+order+arg+')';
            break;
        }
        case 'CleanMissingData':
            rhs=m==='remove'?'rmmissing('+x+arg+')':m==='fill'?'fillmissing('+x+',"linear"'+arg+')':
                'ismissing('+x+(c?'.'+c:'')+')';
    }
    return lhs+' = '+rhs+';';
}
