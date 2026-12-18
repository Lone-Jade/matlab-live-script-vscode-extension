import type {Block} from './Document';
export type Hit={id:number;offset:number;length:number;excerpt:string;locked:boolean};
export type Change={id:number;before:string;text:string};
export interface Scan {hits:Hit[];changes:Change[];limited:boolean}
// Self-contained for the disposable search worker. No document text is code.
export function scan(blocks:Block[],query:string,regex:boolean,replacement:string):Scan{
    const hits:Hit[]=[],changes:Change[]=[];
    if(!query)return {hits,changes,limited:false};
    const rx=new RegExp(regex?query:query.replace(/[.*+?^$()|[\]\\]/g,'\\$&'),'gu');
    let total=0;
    for(const b of blocks){
        const before=b.grid?.flat().join('\n')??b.markdown??b.content;
        const locked=!!(b.locked||b.objects?.length||b.controls?.length||b.grid||b.picture||b.kind==='unknown');
        let text='',pos=0,found=false;
        for(const match of before.matchAll(rx)){
            const offset=match.index!,length=match[0].length;
            if(!length)continue;
            if(hits.length===5000)return {hits,changes:[],limited:true};
            hits.push({id:b.id,offset,length,excerpt:before.slice(Math.max(0,offset-18),offset+length+22).slice(0,140),locked});
            found=true;
            text+=before.slice(pos,offset)+replacement;
            pos=offset+length;
            if((total+=replacement.length)>8000000)return {hits,changes:[],limited:true};
        }
        if(found&&!locked){
            text+=before.slice(pos);
            if(text!==before)changes.push({id:b.id,before,text});
        }
    }
    return {hits,changes,limited:false};
}
export function indentCode(source:string){
    let depth=0,continued=false,comment=false;
    return source.split('\n').map(line=>{
        const s=line.trimStart();
        if(s==='%{')comment=true;
        if(comment){if(s==='%}')comment=false;return line;}
        if(!s||s.startsWith('%'))return line;
        const skip=continued;
        continued=/\.\.\./.test(s);
        if(skip||continued)return line;
        const out=/^(end|else|elseif|catch|otherwise|case)\b/.test(s);
        if(out)depth=Math.max(0,depth-1);
        const formatted='    '.repeat(Math.min(depth,64))+s;
        if(/^(if|else|elseif|catch|otherwise|case|for|while|switch|function|parfor|try|classdef|methods|properties|arguments)\b/.test(s)
            &&!/[;,]\s*end\b/.test(s))depth++;
        return formatted;
    }).join('\n');
}
