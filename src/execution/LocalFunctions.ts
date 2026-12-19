import {lex} from '../language/VirtualDocument';
import {tr} from '../l10n';
import type {Block} from '../../shared/model/Document';

const opens=/^(function|if|switch|for|parfor|while|try|spmd)\b/;
export type FunctionLine={id:number;line:number};

// Split only complete top-level functions. Nested bodies stay attached to their
// parent. Keep line numbers stable when removing definitions from script text.
export function localFunctions(blocks:Block[]) {
    const scripts=new Map<number,string>(), ids=new Set<number>(), names=new Set<string>();
    const functions:string[]=[],locations:FunctionLine[]=[];
    for(const b of blocks){
        if(b.kind!=='code'||b.locked||b.task||!/\bfunction\b/.test(b.content))continue;
        const fail=()=>{throw Error(tr('Cannot determine local function boundaries in block {0}.',String(b.id+1)));};
        const lines=b.content.split(/\r\n?|\n/),script=lines.slice(),ranges:[number,number][]=[];
        const stack:string[]=[],parens:string[]=[];
        let comment=false,continued=false,first=-1,statement='',hasScript=false;
        for(let row=0;row<lines.length;row++){
            const token=lex(lines[row],comment);
            comment=token.comment;
            const text=token.text;
            const statementEnd=(end:number)=>{
                const s=statement.trim();
                statement='';
                if(!s)return;
                const open=opens.exec(s)?.[1]??(/^arguments\s*(?:\([^)]*\))?$/.test(s)?'arguments':undefined);
                if(open==='function'&&!stack.length){
                    if(text.slice(0,end).trim()!==s||continued)fail();
                    first=row;
                }
                if(open==='function'){
                    const name=/^function\s+(?:(?:\[[^\]]*\]|\w+)\s*=\s*)?([a-zA-Z]\w*)\s*(?:\(|$)/.exec(s)?.[1];
                    if(!name)fail();
                    if(!stack.length&&name){
                        if(names.has(name))fail();
                        names.add(name);
                    }
                }
                if(first<0)hasScript=true;
                if(open)stack.push(open);
                if(s==='end'){
                    if(!stack.pop())fail();
                    if(!stack.length&&first>=0){
                        if(text.slice(end+1).trim()||token.continued)fail();
                        ranges.push([first,row]);
                        first=-1;
                    }
                }
            };
            for(let i=0;i<text.length;i++){
                const ch=text[i];
                if('([{'.includes(ch))parens.push(ch);
                const close=')]}'.indexOf(ch);
                if(close>=0&&parens.pop()!=='([{'[close])fail();
                if(!parens.length&&(ch===';'||ch===','))statementEnd(i);
                else statement+=ch;
            }
            if(!parens.length&&!token.continued)statementEnd(text.length);
            else statement+=' ';
            continued=token.continued;
        }
        if(first>=0||stack.length||parens.length||comment||continued)fail();
        if(!ranges.length)continue;
        if(b.controls?.length)throw Error(tr('Controls inside local functions are not supported.'));
        if(!hasScript) {
            ids.add(b.id);
            ranges.splice(0,ranges.length,[0,lines.length-1]);
        }
        for(const [from,to] of ranges)for(let i=from;i<=to;i++){
            functions.push(lines[i]);
            locations.push({id:b.id,line:i+1});
            script[i]='';
        }
        scripts.set(b.id,script.join('\n'));
    }
    return {ids,scripts,locations,source:functions.join('\n')};
}
