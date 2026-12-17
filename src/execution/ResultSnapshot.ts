import { ui } from '../../shared/i18n';
import type { Block, ParsedDocument } from '../../shared/model/Document';
import type { CellResult } from '../../shared/protocol/Runtime';
import { limits,readPng } from '../mlx/validation/PackageValidator';
import { xml } from '../../shared/model/Markdown';

export type SavedItem = {text:string} | {uri:string;width:number;height:number};
export type ResultSnapshot = Map<number,SavedItem[]>;

// Verify the chunks before embedding an Engine export. The preview reader
// separately limits the dimensions and the size of the decoded payload.
const crcTable=Uint32Array.from({length:256},(_,i)=>{
    for(let k=0;k<8;k++) i=(i>>>1)^((i&1)?0xedb88320:0);
    return i;
});
function validChunks(bytes:Buffer) {
    let data=false;
    for(let i=8;i+12<=bytes.length;) {
        const end=i+8+bytes.readUInt32BE(i);
        if(end+4>bytes.length) return false;
        let crc=0xffffffff;
        for(let j=i+4;j<end;j++) crc=(crc>>>8)^crcTable[(crc^bytes[j])&255];
        if((~crc>>>0)!==bytes.readUInt32BE(end)) return false;
        const tag=bytes.toString('ascii',i+4,i+8);
        if(tag==='IDAT' && end>i+8) data=true;
        if(tag==='IEND') return data && end===i+8 && end+4===bytes.length;
        i=end+4;
    }
    return false;
}

function outputText(r:CellResult, labels:Set<string>) {
    const out:string[]=[], warnings:string[]=[];
    for(const [index,stream] of [r.stdout,r.stderr].entries()) {
        if(!stream) continue;
        const lines=stream.replace(/\r\n?/g,'\n').split('\n');
        const plain=lines.filter(line=>{
            if(!/^\s*\[?(?:Warning|警告)\s*[:：]/i.test(line)) return true;
            labels.add(ui.warning);
            warnings.push('['+ui.warning+'] '+line);
            return false;
        }).join('\n');
        if(plain.trim() && !(index && r.status==='failed' && plain.trim()===r.error?.trim())) {
            labels.add(index?ui.diagnostic:ui.textOutput);
            out.push(index?'['+ui.diagnostic+'] '+plain:plain);
        }
    }
    out.push(...warnings);
    if(r.status==='failed' && r.error) {
        labels.add(ui.Error);
        out.push('['+ui.Error+'] '+r.error);
    }
    if(r.truncated && out.length) out.push('['+ui.textTruncated+']');
    return out.map((s,i)=>i && !out[i-1].endsWith('\n')?'\n'+s:s).join('').replace(/\r\n?/g,'\n');
}

export function prepareResults(doc:ParsedDocument, blocks:Block[], results:Record<number,CellResult>,
    image:(id:string)=>Buffer|undefined) {
    const items:ResultSnapshot=new Map();
    // Bound allocation before joining XML. Reserve space for array wrappers
    // and region metadata, then re-check exact package limits in the writer.
    let remaining=limits.xml-4096;
    const included:string[]=[], excluded:string[]=[], notes:string[]=[];
    if(doc.outputs.length) {
        excluded.push(ui.historyCount+' · '+doc.outputs.length);
        doc.blocks.filter(b=>b.kind==='code').forEach((b,i)=>{
            if(b.outputIds.length) excluded.push('  #'+(i+1)+' × '+b.outputIds.length);
        });
        if(doc.unassigned.length) excluded.push('  '+ui.extraOutputs+' × '+doc.unassigned.length);
    }
    blocks.filter(b=>b.kind==='code').forEach((b,i)=>{
        const r=results[b.id], prefix='#'+(i+1)+'  ';
        if(!r || r.stale || r.status==='cancelled' || r.status==='running') {
            excluded.push(prefix+(!r?ui.notRun:r.stale?ui.expired:ui.cancelled));
            return;
        }
        const list:SavedItem[]=[], labels=new Set<string>();
        const text=outputText(r,labels);
        if(text) {
            const cost=Buffer.byteLength(xml(text))+1024;
            if(cost>remaining || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.test(text)) {
                excluded.push(prefix+ui.badText); labels.clear();
            } else { list.push({text}); remaining-=cost; }
        }
        if(r.truncated) notes.push(prefix+ui.textTruncated);
        for(const issue of r.issues??[]) notes.push(prefix+ui[issue]);
        let count=0;
        for(const [j,f] of (r.figures??[]).entries()) {
            const bytes=image(f.id);
            const uri=bytes?'data:image/png;base64,'+bytes.toString('base64'):'';
            if(uri.length+1024>remaining) {
                excluded.push(prefix+ui.figure+' '+(j+1)+' · '+ui.limit);
                continue;
            }
            const dims=readPng(uri);
            if(!dims || !bytes || !validChunks(bytes)) {
                excluded.push(prefix+ui.figure+' '+(j+1)+' · '+ui.invalid);
                continue;
            }
            list.push({uri,...dims});
            remaining-=uri.length+1024;
            count++;
        }
        if(count) labels.add(ui.figure+' × '+count);
        if(!list.length) { excluded.push(prefix+ui.noOutput); return; }
        included.push(prefix+[...labels].join(' · '));
        items.set(b.id,list);
    });
    const summary=[ui.included,...included,...(excluded.length?[ui.excluded,...excluded]:[]),
        ...(notes.length?[ui.attention,...notes]:[]),ui.reviewResults].join('\n');
    return {items,summary};
}
