import {basename,extname} from 'node:path';
import type {Block} from '../../shared/model/Document';
import {VirtualDocument} from './VirtualDocument';
import {SymbolIndex} from './SymbolIndex';

export type Source={path:string;blocks:Block[];hash:string;dirty:boolean};
export type Definition={path:string;name:string;scope:number;kind:'public'|'local'|'variable';prefix:string};
export type Reference={file:Source;id:number;offset:number;line:number;column:number;before:string;after:string};
export type Preview={target:Definition;name:string;references:Reference[];issues:string[]};

export function identifier(s:string){
    return /^[a-zA-Z]\w{0,62}$/.test(s)&&!('break case catch classdef continue else elseif end for function global if otherwise parfor persistent return spmd switch try while').split(' ').includes(s);
}
export function definitions(files:Source[],name:string){
    const defs=new Map<string,Definition>();
    for(const file of files){
        const doc=new VirtualDocument(file.blocks),index=new SymbolIndex(doc);
        const first=index.lines.findIndex(l=>l.text.trim());
        const prefix=file.path.split(/[\\/]/).slice(0,-1).filter(n=>n.startsWith('+')).map(n=>n.slice(1)+'.').join('');
        for(const s of index.symbols){
            if(s.name!==name)continue;
            const main=first===s.row&&basename(file.path,extname(file.path))===name;
            const kind=s.fn?main?'public':'local':'variable';
            defs.set(JSON.stringify([file.path,s.scope,kind]),{path:file.path,name,kind,prefix,scope:s.scope});
        }
    }
    return [...defs.values()];
}
export function references(files:Source[],target:Definition,name:string,omitted:string[]=[]):Preview{
    const issues=new Set(omitted);
    const result:Reference[]=[];
    const pub=target.kind==='public';
    if(!identifier(name)||!identifier(target.name))throw Error('Invalid MATLAB identifier');
    if(pub&&definitions(files,target.name).filter(d=>d.kind==='public'&&d.prefix===target.prefix).length!==1)
        issues.add('Ambiguous primary function');
    for(const file of files){
        const own=file.path===target.path;
        if(!pub&&!own)continue;
        const doc=new VirtualDocument(file.blocks),idx=new SymbolIndex(doc);
        const flag=(label:string)=>issues.add(label+' · '+file.path);
        if(doc.incomplete)flag('Protected code');
        if(/[\\/](@[^\\/]+|private)[\\/]/.test(file.path))flag('Special path');
        const local=idx.symbols.filter(s=>s.fn&&s.name===target.name);
        if(local.length>1)flag('Duplicate definitions');
        if(!own&&local.length&& !target.prefix)flag('Shadowed function');
        const variables=idx.symbols.filter(s=>!s.fn&&s.name===target.name);
        if(target.kind==='variable'&&!variables.some(s=>s.scope===target.scope))flag('Variable scope changed');
        if(target.kind==='local'&&local.length!==1)flag('Function scope changed');
        if(idx.lines.some(l=>/\bfunction\b/.test(l.text)&&l.continued))flag('Continued declaration');
        if(target.prefix&&idx.symbols.some(s=>s.name===target.prefix.split('.')[0]))flag('Package shadowing');
        const offsets=new Map<number,number[]>();
        for(const b of file.blocks)if(b.kind==='code'){
            const starts=[0];
            for(const m of b.content.matchAll(/\r\n?|\n/g))starts.push(m.index+m[0].length);
            offsets.set(b.id,starts);
        }
        for(const [row,l] of idx.lines.entries()){
            const scope=idx.scopes[row];
            if(target.kind==='variable'&&target.scope!==scope)continue;
            if(/\b(eval|evalin|assignin|feval|str2func|run|load|save|global|persistent|import|classdef)\b/.test(l.text))flag('Dynamic or shared binding');
            if(name!==target.name&&new RegExp('\\b'+name+'\\b').test(l.text))flag('Name conflict');
            for(const m of l.text.matchAll(/\b[a-zA-Z]\w*\b/g)){
                if(m[0]!==target.name)continue;
                const col=m.index,head=l.text.slice(0,col),tail=l.text.slice(col+m[0].length);
                const qualified=head.match(/(?:\w+\.)+$/)?.[0]??'';
                const declaration=local.some(s=>s.row===row&&s.column===col);
                if(pub&&target.prefix&&qualified!==target.prefix&&!declaration){
                    if(!qualified)flag('Unqualified package reference');
                    continue;
                }
                if((!pub||!target.prefix)&&/\.\s*$/.test(head))continue;
                if(target.kind!=='variable'){
                    if(!declaration&&(!/^\s*\(/.test(tail)&&!/@(?:\w+\.)*$/.test(head)))flag('Unresolved usage');
                    if(variables.some(s=>s.scope===scope))flag('Shadowed variable');
                }else if(declaration||/@$/.test(head))flag('Ambiguous variable');
                const p=doc.point(row,col);
                if(!p)continue;
                const b=file.blocks.find(b=>b.id===p.id)!;
                if(b.locked||b.controls?.length)flag('Control or protected range');
                if(idx.marks.length)flag('Incomplete syntax');
                const before=doc.rows[row].text;
                const offset=offsets.get(p.id)![p.line]+col;
                result.push({file,id:p.id,offset,line:p.line,column:col,before,after:before.slice(0,col)+name+before.slice(col+target.name.length)});
            }
        }
    }
    if(!result.length)issues.add('No resolved references');
    return {target,name,references:result,issues:[...issues]};
}

export function rewritten(file:Source,preview:Preview){
    if(preview.issues.length)throw Error('Unsafe rename');
    return file.blocks.map(b=>{
        let content=b.content;
        for(const ref of preview.references.filter(r=>r.file===file&&r.id===b.id).sort((a,b)=>b.offset-a.offset)){
            if(!content.startsWith(preview.target.name,ref.offset))throw Error('Source changed');
            content=content.slice(0,ref.offset)+preview.name+content.slice(ref.offset+preview.target.name.length);
        }
        return content===b.content?b:{...b,content};
    });
}
