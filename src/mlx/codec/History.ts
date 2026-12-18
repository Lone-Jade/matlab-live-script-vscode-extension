import {isDeepStrictEqual as same} from 'node:util';
import type {Block,ParsedDocument} from '../../../shared/model/Document';
import {nativeSpans} from '../parser/RegionMapper';
import {parseXml,child,type Element} from '../parser/Xml';
import {ui} from '../../../shared/i18n';
import {metadata} from './OutputSerializer';

const raw=(s:string,n:Element)=>s.slice(n.start,n.end);
function check(ok:unknown):asserts ok {if(!ok)throw Error(ui.resultFormat);}
function replace(s:string,key:string,from:number,to:number){
    const old='<'+key+'>'+from+'</'+key+'>';
    check(s.indexOf(old)>=0 && s.indexOf(old)===s.lastIndexOf(old));
    return s.replace(old,'<'+key+'>'+to+'</'+key+'>');
}
// Accept only one full span per result-bearing block with consecutive,
// uniquely owned outputs. Keep original text, figure bytes and identifiers.
export function history(source:string,doc:ParsedDocument){
    const meta=metadata(source);
    check(source.includes(meta)&&!doc.unassigned.length&&doc.outputs.length&&
        doc.outputs.every(o=>o.kind!=='unknown'));
    const root=parseXml(source);
    const outputs=child(root,'outputArray')!.children,regions=child(root,'regionArray')!.children;
    const spans=new Map(nativeSpans(doc.blocks).map(s=>[s.start,s]));
    let cursor=0,last=-1;
    const groups=doc.regions.map((r,i)=>{
        const span=spans.get(r.start);
        check(span&&span.end===r.end&&r.number===i&&!r.source&&r.indexes.length&&r.start>last);
        last=r.end;
        const region=raw(source,regions[i]);
        check(/^<element><code><sectionBreak>(true|false)<\/sectionBreak><endOfSection>(true|false)<\/endOfSection><regionNumber>\d+<\/regionNumber><\/code><startLine>\d+<\/startLine><endLine>\d+<\/endLine><outputIndexes type="array">(<element>\d+<\/element>)+<\/outputIndexes><\/element>$/.test(region));
        const list=r.indexes.map(id=>{
            check(id===cursor++);
            const node=outputs[id];
            const line=child(node,'lineNumbers');
            check(line&&raw(source,line)==='<lineNumbers type="array"><element>'+span.lastCodeLine+'</element></lineNumbers>');
            if(doc.outputs[id].kind==='figure'){
                const data=child(node,'outputData');
                const ids=child(data,'regionNumbers');
                check(ids&&raw(source,ids)==='<regionNumbers type="array"><element>'+i+'</element></regionNumbers>'&&
                    child(data,'originalRegionNumber')?.text===String(i));
            }
            return raw(source,node);
        });
        return {id:span.block.id,r,region,list};
    });
    check(cursor===outputs.length);
    return {groups,render(blocks:Block[],normalized:Block[],drop:Set<number>){
        const ids=blocks.filter(b=>b.kind==='code').map(b=>b.id);
        const dest=new Map(nativeSpans(normalized).map((s,i)=>[ids[i],s]));
        const kept=groups.filter(g=>!drop.has(g.id));
        const out:string[]=[],expected:number[]=[],owners=new Map<number,number[]>();
        const rows=kept.map(({id,r,region,list},i)=>{
            const span=dest.get(id);
            check(span);
            let row=replace(region,'startLine',r.start,span.start);
            row=replace(row,'endLine',r.end,span.end);
            if(drop.size){
                row=replace(row,'regionNumber',r.number,i)
                    .replace(/<sectionBreak>\w+</,'<sectionBreak>'+String(i===0)+'<')
                    .replace(/<endOfSection>\w+</,'<endOfSection>'+String(i===kept.length-1)+'<');
            }
            const indexes=list.map((item,j)=>{
                expected.push(r.indexes[j]);
                return out.push(item.replace(/<originalRegionNumber>\d+</,'<originalRegionNumber>'+i+'<')
                    .replace(/(<regionNumbers type="array"><element>)\d+</,(_,p)=>p+i+'<')
                    .replace(/(<lineNumbers type="array"><element>)\d+</,(_,p)=>p+span.lastCodeLine+'<'))-1;
            });
            owners.set(span.block.id,indexes);
            return row.replace(/<outputIndexes .*<\/outputIndexes>/,()=>'<outputIndexes type="array">'+indexes.map(n=>'<element>'+n+'</element>').join('')+'</outputIndexes>');
        });
        const array=(key:string,items:string[])=>'<'+key+' type="array"'+(items.length?'>'+items.join('')+'</'+key+'>':'/>');
        return {xml:'<?xml version="1.0" encoding="UTF-8"?><embeddedOutputs>'+meta+array('outputArray',out)+array('regionArray',rows)+'</embeddedOutputs>',
            verify(d:ParsedDocument){
                check(!d.unassigned.length&&d.outputs.length===expected.length&&
                    expected.every((k,i)=>same(d.outputs[i],doc.outputs[k])&&d.images.get(i)===doc.images.get(k))&&
                    d.blocks.every(b=>same(b.outputIds,owners.get(b.id)??[])));
            }};
    }};
}
