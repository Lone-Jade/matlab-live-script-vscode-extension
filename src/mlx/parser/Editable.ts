import { tr } from '../../l10n';
import type { Block, Control } from '../../../shared/model/Document';
import { validateControl } from '../../../shared/model/Editing';
import { child, W, type Element } from './Xml';

export const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
export function properties(el?: Element) {
    return new Map(child(el,'customXmlPr')?.children.map(a => [a.attrs.get('name'), a.attrs.get('val')]));
}

function parseControl(el: Element, original: number, code: string): Control {
    const choice = child(el,'Choice',MC);
    const custom = child(choice,'customXml',W);
    if (custom?.attrs.get('element') !== 'livecontrol' || choice?.children.length !== 1)
        throw Error(tr('Embedded content'));
    const attrs = properties(custom);
    const {type,data} = JSON.parse(attrs.get('context')!);
    const lines = code.split('\n');
    function offset(key:string) {
        const row = Number(attrs.get(key+'OffsetLine')), col = Number(attrs.get(key+'Column'));
        if (!Number.isInteger(row) || !Number.isInteger(col) || col < 0 || col > lines[row].length) throw Error();
        return lines.slice(0,row).reduce((n,line)=>n+line.length+1,0)+col;
    }
    const start = offset('start'), end = offset('end');
    const control: Control = { type,data,start,end,original };
    const text = code.slice(start,end);
    if (text !== attrs.get('text') || end <= start || typeof data.text !== 'string'
        || (type !== 'button' && String(validateControl(control,text)) !== String(data.value))) throw Error();
    return control;
}
const escape = (text:string) => text.replace(/([\\!$*_[\]~#<>|\x60])/g,'\\$1');
function inline(el:Element): string {
    if (el.ns !== W) throw Error();
    if (el.name === 'hyperlink') {
        const url = el.attrs.get('docLocation');
        if (!url || !/^https?:\/\/[^\s<>]+$/i.test(url)) throw Error();
        return '[' + el.children.map(inline).join('') + '](<' + url + '>)';
    }
    if (el.name === 'customXml' && el.attrs.get('element') === 'equation') {
        const sep = properties(el).get('displayStyle') === 'true' ? '$$' : '$';
        const math = child(child(el,'r'),'t')?.text;
        if (!math) throw Error();
        return sep + math + sep;
    }
    if (el.name !== 'r' || el.children.some(n => !['rPr','t'].includes(n.name))) throw Error();
    const props = child(el,'rPr');
    if (props?.children.some(n=>!['b','i','rFonts'].includes(n.name) || n.attrs.has('val'))) throw Error();
    const raw = el.children.filter(n=>n.name==='t').map(n=>n.text).join('');
    let text = escape(raw);
    if (child(props,'rFonts')) {
        if (child(props,'rFonts')?.attrs.get('cs') !== 'monospace' || raw.includes('\x60')) throw Error();
        text = '\x60'+raw+'\x60';
    }
    if (child(props,'i')) text = '*'+text+'*';
    if (child(props,'b')) text = '**'+text+'**';
    return text;
}

export function describeBlock(b: Block, el: Element, xml:string) {
    try {
        if (el.name !== 'p' || b.kind === 'unknown') {
            const task = child(child(child(el,'Choice',MC),'p',W),'customXml');
            const name = properties(task).get('taskID');
            if (name) b.content = 'Live Task · '+name;
            throw Error();
        }
        const props = child(el,'pPr');
        if (b.kind === 'code') {
            const r = child(el,'r');
            if (b.style !== 'code' || r?.children.length !== 1 || !child(r,'t') ||
                el.children.filter(n=>n.name==='r').length !== 1 ||
                el.children.some(n=>!['pPr','r','AlternateContent'].includes(n.name))) throw Error();
            const controls = el.children.filter(n=>n.name==='AlternateContent').map((n,i)=>parseControl(n,i,b.content));
            if (controls.length) b.controls = controls;
            return;
        }
        if (props?.children.some(n=>!['pStyle','jc','numPr'].includes(n.name)) ||
            /<!--|<\?|w:(?:bookmark|drawing|object)/.test(xml.slice(el.start,el.end))) throw Error();
        const prefix = b.style === 'heading3' ? '#### ' : b.style === 'ListParagraph' ?
            (child(child(props,'numPr'),'numId')?.attrs.get('val') === '2' ? '1. ' : '- ') :
            ({title:'# ',heading:'## ',subheading:'### ',text:'',break:''})[b.kind];
        const text = el.children.map((n,index)=>{
            if(n.name==='pPr')return '';
            try{return inline(n);}catch{
                // Preserve unsupported run formatting, including color and underline.
                if(n.ns!==W||n.name!=='r'||!child(n,'t')||n.children.some(x=>!['t','rPr'].includes(x.name)))throw Error();
                const token='[[mlx:'+b.id+'.'+index+']]';
                (b.objects??=[]).push({token,child:index});
                return token;
            }
        }).join('');
        b.markdown = prefix + text.replace(/^(\d+)([.)]) /,'$1\\$2 ').replace(/^- /,'\\- ');
    } catch {
        b.locked = tr('Protected native content is preserved.');
    }
}
