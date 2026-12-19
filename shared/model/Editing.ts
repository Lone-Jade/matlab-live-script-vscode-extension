import { type ControlScope, persistentScope } from './ControlPolicy';
import { ui } from '../i18n';
import {checkObjects} from './Markdown';
import type { Block, Control } from './Document';

import {validGrid,validPicture} from './Media';
import type {Picture} from './Document';
import {updateTask,taskSource,type TaskChange} from './LiveTask';
export type Edit =
    | {op:'task';id:number;change:TaskChange}
    | {op:'batch';id:number;changes:import('./Search').Change[]}
    | {op:'media';id:number;picture?:Picture;grid?:string[][];update?:boolean}
    | { op: 'change'; id: number; text: string }
    | { op: 'insert'; id: number; kind: 'code' | 'text' | 'break' }
    | { op: 'remove' | 'duplicate'; id: number }
    | { op: 'move'; id: number; to: number }
    | { op: 'control'; id: number; index: number; value: string; syncOnly?:boolean; gesture?:number }
    | { op: 'attach'; id: number; name: string; control: Control; scope?:ControlScope }
    | { op:'configure'; id:number; index:number; label:string; scope?:ControlScope }
    | { op: 'detach'; id: number; index: number };

export const literal = (control: Control) => String(control.data.value);
export function validateControl(c: Control, value: string) {
    const d = c.data;
    if (typeof d.text !== 'string' || typeof value !== 'string' || !value.trim() ||
        /[\r\n]/.test(value) || value.length > 8192) throw Error(ui.oneLine);
    switch (c.type) {
        case 'slider': {
            const { minimum: min, maximum: max, step } = d;
            const v = Number(value);
            if (min == null || max == null || step == null || ![min,max,step,v].every(Number.isFinite)
                || step <= 0 || min >= max || v < min || v > max) throw Error(ui.sliderRange);
            return v;
        }
        case 'comboBox':
            if (!Array.isArray(d.items) || !d.items.every(x => typeof x.value === 'string' && x.value.trim() && !/[\r\n]/.test(x.value))
                || !d.items.some(x => x.value === value)) throw Error(ui.dropdownValue);
            return value;
        case 'checkBox':
            if (!['true','false'].includes(value)) throw Error(ui.booleanValue);
            return value === 'true';
        case 'editField': return value;
        default: throw Error(ui.staticControl);
    }
}

// Offsets in Live Editor and CodeMirror are UTF-16 indices. Never guess an
// anchor by searching for a literal, which may occur multiple times.
function changeCode(b: Block, content: string, target?: number, replacement?: Control): Block {
    const old = b.content;
    let start = 0, end = old.length;
    const delta = content.length - old.length;
    if (target != null) {
        ({ start, end } = b.controls![target]);
    } else {
        while (start < Math.min(old.length,content.length) && old[start] === content[start]) start++;
        while (end > start && end + delta > start && old[end-1] === content[end+delta-1]) end--;
    }
    const controls = b.controls?.map((c,i) => {
        if (target === i) return replacement!;
        if (end <= c.start) return { ...c, start: c.start + delta, end: c.end + delta };
        if (start >= c.end) return c;
        if (c.type === 'button') throw Error(ui.keepButton);
        const left = Math.min(start,c.start), right = Math.max(left, Math.max(end,c.end) + delta);
        const next = { ...c, start: left, end: right, invalid: true };
        if (start >= c.start && end <= c.end) {
            try {
                const value = validateControl(c,content.slice(left,right));
                if (String(value) === content.slice(left,right))
                    return { ...next, data: { ...c.data, value }, invalid: false };
            } catch { /* Allow intermediate input. Save requires a resolved anchor. */ }
        }
        return next;
    });
    return { ...b, content, controls };
}

export function applyEdit(blocks: Block[], edit: Edit, nextId: number): Block[] {
    if(edit.op==='batch'){
        if(!Array.isArray(edit.changes)||!edit.changes.length||edit.changes.length>20000)throw Error(ui.badEdit);
        const changes=new Map(edit.changes.map(c=>[c.id,c]));
        if(changes.size!==edit.changes.length)throw Error(ui.badEdit);
        const result=blocks.map(b=>{
            const c=changes.get(b.id);
            if(!c)return b;
            if(c.before!==(b.markdown??b.content)||b.objects?.length||b.controls?.length)throw Error(ui.badEdit);
            changes.delete(b.id);
            return applyEdit([b],{op:'change',id:b.id,text:c.text},nextId)[0];
        });
        if(changes.size)throw Error(ui.badEdit);
        return result;
    }
    const list = blocks.slice();
    const index = list.findIndex(b => b.id === edit.id);
    const b = list[index];
    if (!b && !((edit.op==='insert'||edit.op==='media'&&!edit.update)&&edit.id===-1))throw Error(ui.missingBlock);
    if(edit.op==='task'){
        if(!b?.task||!list[index-1]?.taskHeader||b.locked)throw Error(ui.objectGuard);
        const task=updateTask(b.task,edit.change);
        list[index]={...b,task,content:taskSource(task)};
        return list;
    }
    if(b?.taskHeader || (b?.task && edit.op!=='insert') ||
        (edit.op==='move' && (list[edit.to]?.taskHeader||list[edit.to]?.task)))throw Error(ui.objectGuard);
    if (edit.op !== 'insert' && b.locked) throw Error(b.locked);
    if(b?.objects?.length && (edit.op==='remove'||edit.op==='duplicate'))throw Error(ui.objectGuard);
    const requireCode = () => { if (b.kind !== 'code') throw Error(ui.needCode); };
    function model(scope:ControlScope) {
        if (!persistentScope(scope)) throw Error(ui.controlLocked);
        return scope==='section'?'Section':'Nothing';
    }
    function label(text:string) {
        if (typeof text!=='string'||!text.trim()||/[\r\n]/.test(text)||text.length>256) throw Error(ui.oneLine);
        return text;
    }
    switch (edit.op) {
        case 'media': {
            const {grid,picture}=edit;
            if(picture?!validPicture(picture)||!!grid:!grid||!validGrid(grid))throw Error(picture?ui.badPicture:ui.badGrid);
            if(edit.update){
                if(!b||!(b.picture&&picture&&b.picture.uri===picture.uri||b.grid&&grid))throw Error(ui.badEdit);
                list[index]={...b,picture,grid};
            }else list.splice(index+1,0,{id:nextId,kind:'text',style:'text',content:'',runs:[],outputIds:[],picture,grid});
            break;
        }
        case 'insert': {
            const kind = edit.kind;
            if (!['text','code','break'].includes(kind)) throw Error(ui.badBlock);
            list.splice(index+1,0,{ id:nextId, kind, style:kind, content:'', runs:[], outputIds:[],
                markdown: kind === 'text' ? '' : undefined });
            break;
        }
        case 'remove':
            if (list.length === 1) throw Error(ui.lastBlock);
            list.splice(index,1);
            break;
        case 'duplicate':
            list.splice(index+1,0,{ ...b,id:nextId,outputIds:[],controls:b.controls?.map(c=>({...c, original:undefined})) });
            break;
        case 'move':
            if (!Number.isInteger(edit.to) || !list[edit.to]) throw Error(ui.outside);
            list.splice(index,1);
            list.splice(edit.to,0,b);
            break;
        case 'change':
            if (typeof edit.text !== 'string' || edit.text.length > 8_000_000 || /\r/.test(edit.text))
                throw Error(ui.badText);
            if (b.kind === 'code') list[index] = changeCode(b,edit.text);
            else if (b.markdown !== undefined) {
                checkObjects(edit.text,b.objects);
                list[index] = { ...b, markdown:edit.text };
            }
            else throw Error(ui.readOnlyParagraph);
            break;
        case 'configure': {
            requireCode();
            const c=b.controls?.[edit.index];
            if (!Number.isInteger(edit.index)||!c||c.invalid) throw Error(ui.invalidControl);
            const data={...c.data,text:label(edit.label)};
            if (edit.scope!==undefined) data.executionModel=model(edit.scope);
            list[index]={...b,controls:b.controls!.map(item=>item===c?{...c,data}:item)};
            break;
        }
        case 'attach': {
            requireCode();
            const executionModel=model(edit.scope??'section');
            if (edit.control.type==='button') {
                const prefix=b.content+(b.content && !b.content.endsWith('\n')?'\n':'');
                const button:Control={type:'button',start:prefix.length,end:prefix.length+1,
                    data:{text:label(edit.control.data.text),value:' ',executionModel}};
                list[index]={...b,content:prefix+' ',controls:[...b.controls??[],button]};
                break;
            }
            if (typeof edit.name !== 'string' || !/^[a-zA-Z]\w{0,62}$/.test(edit.name)) throw Error(ui.badName);
            const c = edit.control;
            const value = validateControl(c,literal(c));
            const prefix = b.content + (b.content && !b.content.endsWith('\n') ? '\n' : '') + edit.name + ' = ';
            const control = { type:c.type, start:prefix.length, end:prefix.length+String(value).length,
                data:{ ...c.data, value, executionModel } };
            list[index] = { ...b, content:prefix + value + ';', controls:[...(b.controls ?? []),control] };
            break;
        }
        case 'detach':
        case 'control': {
            requireCode();
            const c = b.controls?.[edit.index];
            if (!Number.isInteger(edit.index) || !c) throw Error(ui.controlLocked);
            if (c.type==='button') {
                if (edit.op!=='detach'||b.content.slice(c.start,c.end)!==' ') throw Error(ui.keepButton);
                const rest={...b,controls:b.controls!.filter(x=>x!==c)};
                list[index]={...rest,content:b.content.slice(0,c.start)+b.content.slice(c.end),
                    controls:rest.controls.map(x=>x.start>=c.end?{...x,start:x.start-1,end:x.end-1}:x)};
                break;
            }
            if (edit.op === 'detach') {
                list[index] = { ...b, controls:b.controls!.filter(x => x !== c) };
                break;
            }
            if (c.invalid) throw Error(ui.invalidControl);
            const value = validateControl(c,edit.value);
            list[index] = changeCode(b,b.content.slice(0,c.start)+value+b.content.slice(c.end),edit.index,
                { ...c,end:c.start+String(value).length,data:{...c.data,value} });
            break;
        }
        default: throw Error(ui.badEdit);
    }
    if(list.length>blocks.length&&list.reduce((n,b)=>n+(b.picture?.uri.length??0),0)>34*1024*1024)throw Error(ui.badPicture);
    if (list.length > 20000) throw Error(ui.blockLimit);
    return list;
}
