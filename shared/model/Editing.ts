import type { Block, Control } from './Document';

export type Edit =
    | { op: 'change'; id: number; text: string }
    | { op: 'insert'; id: number; kind: 'code' | 'text' | 'break' }
    | { op: 'remove' | 'duplicate'; id: number }
    | { op: 'move'; id: number; to: number }
    | { op: 'control'; id: number; index: number; value: string }
    | { op: 'attach'; id: number; name: string; control: Control }
    | { op: 'detach'; id: number; index: number };

export const literal = (control: Control) => String(control.data.value);
export function validateControl(c: Control, value: string) {
    const d = c.data;
    if (typeof d.text !== 'string' || typeof value !== 'string' || !value.trim() ||
        /[\r\n]/.test(value) || value.length > 8192) throw Error('控件需要单行非空值');
    switch (c.type) {
        case 'slider': {
            const { minimum: min, maximum: max, step } = d;
            const v = Number(value);
            if (min == null || max == null || step == null || ![min,max,step,v].every(Number.isFinite)
                || step <= 0 || min >= max || v < min || v > max) throw Error('请检查滑块范围、步长和值');
            return v;
        }
        case 'comboBox':
            if (!Array.isArray(d.items) || !d.items.every(x => typeof x.value === 'string' && x.value.trim() && !/[\r\n]/.test(x.value))
                || !d.items.some(x => x.value === value)) throw Error('初始值必须是下拉选项之一');
            return value;
        case 'checkBox':
            if (!['true','false'].includes(value)) throw Error('复选框仅接受 true 或 false');
            return value === 'true';
        case 'editField': return value;
        default: throw Error('此控件仅供展示');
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
        if (c.type === 'button') throw Error('请保留运行按钮所在的占位字符');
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
    const list = blocks.slice();
    const index = list.findIndex(b => b.id === edit.id);
    const b = list[index];
    if (!b && !(edit.op === 'insert' && edit.id === -1)) throw Error('找不到目标块');
    if (edit.op !== 'insert' && b.locked) throw Error(b.locked);
    const requireCode = () => { if (b.kind !== 'code') throw Error('需要代码块'); };
    switch (edit.op) {
        case 'insert': {
            const kind = edit.kind;
            if (!['text','code','break'].includes(kind)) throw Error('无效块类型');
            list.splice(index+1,0,{ id:nextId, kind, style:kind, content:'', runs:[], outputIds:[],
                markdown: kind === 'text' ? '' : undefined });
            break;
        }
        case 'remove':
            if (list.length === 1) throw Error('请至少保留一个块');
            list.splice(index,1);
            break;
        case 'duplicate':
            list.splice(index+1,0,{ ...b,id:nextId,outputIds:[],controls:b.controls?.map(c=>({...c, original:undefined})) });
            break;
        case 'move':
            if (!Number.isInteger(edit.to) || !list[edit.to]) throw Error('超出文档范围');
            list.splice(index,1);
            list.splice(edit.to,0,b);
            break;
        case 'change':
            if (typeof edit.text !== 'string' || edit.text.length > 8_000_000 || /\r/.test(edit.text))
                throw Error('文本长度或换行不支持');
            if (b.kind === 'code') list[index] = changeCode(b,edit.text);
            else if (b.markdown !== undefined) list[index] = { ...b, markdown:edit.text };
            else throw Error('只读段落');
            break;
        case 'attach': {
            requireCode();
            if (typeof edit.name !== 'string' || !/^[a-zA-Z]\w{0,62}$/.test(edit.name)) throw Error('请输入有效的 MATLAB 变量名');
            const c = edit.control;
            const value = validateControl(c,literal(c));
            const prefix = b.content + (b.content && !b.content.endsWith('\n') ? '\n' : '') + edit.name + ' = ';
            const control = { type:c.type, start:prefix.length, end:prefix.length+String(value).length,
                data:{ ...c.data, value, executionModel:'Nothing' } };
            list[index] = { ...b, content:prefix + value + ';', controls:[...(b.controls ?? []),control] };
            break;
        }
        case 'detach':
        case 'control': {
            requireCode();
            const c = b.controls?.[edit.index];
            if (!Number.isInteger(edit.index) || !c || c.type === 'button') throw Error('不可修改该控件');
            if (edit.op === 'detach') {
                list[index] = { ...b, controls:b.controls!.filter(x => x !== c) };
                break;
            }
            if (c.invalid) throw Error('控件已失去定位，请撤销或解除绑定');
            const value = validateControl(c,edit.value);
            list[index] = changeCode(b,b.content.slice(0,c.start)+value+b.content.slice(c.end),edit.index,
                { ...c,end:c.start+String(value).length,data:{...c.data,value} });
            break;
        }
        default: throw Error('未知编辑操作');
    }
    if (list.length > 20000) throw Error('块数量超限');
    return list;
}
