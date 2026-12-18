import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { ui } from '../../../shared/i18n';
import type { Block, ParsedDocument, Region } from '../../../shared/model/Document';
import { xml } from '../../../shared/model/Markdown';
import type { ResultSnapshot, SavedItem } from '../../execution/ResultSnapshot';
import { child, parseXml } from '../parser/Xml';
import { nativeSpans } from '../parser/RegionMapper';
import { tr } from '../../l10n';

function array(name:string,items:(string|number)[]) {
    return '<'+name+' type="array"'+(items.length?
        '>'+items.map(v=>'<element>'+v+'</element>').join('')+'</'+name+'>':'/>');
}
function serialize(item:SavedItem, number:number, line:number) {
    const data='text' in item ?
        '<type>text</type><outputData><text>'+xml(item.text)+'</text><truncationInfo>'+
        '<wasTruncatedAtLineBreak>false</wasTruncatedAtLineBreak><wasTruncatedMidLine>false</wasTruncatedMidLine></truncationInfo>':
        '<type>figure</type><outputData><figureId>'+randomUUID()+'</figureId><figureUri>'+item.uri+'</figureUri>'+
        array('figureSize',[item.width,item.height])+'<theme>Light Theme</theme><themeMode>auto</themeMode>'+
        array('regionNumbers',[number])+'<originalRegionNumber>'+number+'</originalRegionNumber>';
    return data+'</outputData>'+array('lineNumbers',[line]);
}

// Only replace the two arrays and the status of known manual, code-visible layouts.
export function metadata(source:string) {
    const root=parseXml(source), meta=child(root,'metaData');
    if(root.name!=='embeddedOutputs'||!meta||root.ns||root.children.map(n=>n.name).join()!=='metaData,outputArray,regionArray' ||
        !root.children.slice(1).every(n=>n.attrs.get('type')==='array'&&n.children.every(c=>c.name==='element')))
        throw Error(ui.resultFormat);
    const raw=source.slice(meta.start,meta.end);
    if(!/^<metaData><evaluationState>manual<\/evaluationState><layoutState>code<\/layoutState><outputStatus>(ready|error)<\/outputStatus>(<splitterState><proportion>(?:0(?:\.\d+)?|1(?:\.0+)?)<\/proportion><\/splitterState>)?<\/metaData>$/.test(raw))
        throw Error(ui.resultFormat);
    return raw.replace('>error<','>ready<');
}

export function serializeResults(source:string, original:Block[], normalized:Block[], items:ResultSnapshot) {
    if(!items.size) throw Error(ui.noResults);
    const ids=original.filter(b=>b.kind==='code').map(b=>b.id);
    const outputs:string[]=[], regions:Region[]=[], expected:SavedItem[]=[];
    const owners=new Map<number,number[]>();
    const spans=nativeSpans(normalized);
    let used=0;
    for(const [i,{block,start,end,lastCodeLine}] of spans.entries()) {
        const group=items.get(ids[i]);
        if(!group?.length) continue;
        used++;
        const number=regions.length;
        const indexes=group.map(item=>{
            expected.push(item);
            return outputs.push(serialize(item,number,lastCodeLine))-1;
        });
        regions.push({number,source:'',start,end,indexes});
        owners.set(block.id,indexes);
    }
    if(used!==items.size || spans.length!==ids.length) throw Error(ui.resultFormat);
    const regionXml=regions.map(({number,start,end,indexes})=>
        '<code><sectionBreak>'+(number===0)+'</sectionBreak><endOfSection>'+(number===regions.length-1)+
        '</endOfSection><regionNumber>'+number+'</regionNumber></code><startLine>'+start+'</startLine><endLine>'+
        end+'</endLine>'+array('outputIndexes',indexes));
    return {
        xml:'<?xml version="1.0" encoding="UTF-8"?><embeddedOutputs>'+metadata(source)+
            array('outputArray',outputs)+array('regionArray',regionXml)+'</embeddedOutputs>',
        verify(doc:ParsedDocument) {
            if(doc.unassigned.length || !isDeepStrictEqual(regions,doc.regions) ||
                doc.blocks.some(b=>!isDeepStrictEqual(b.outputIds,owners.get(b.id)??[])) ||
                doc.outputs.length!==expected.length || expected.some((item,i)=>{
                    const out=doc.outputs[i];
                    return 'text' in item ? out.kind!=='text'||out.text!==item.text :
                        out.kind!=='figure'||doc.images.get(i)!==item.uri||out.width!==item.width||out.height!==item.height;
                })) throw Error(tr('Verification failed. No file was written.'));
        }
    };
}
