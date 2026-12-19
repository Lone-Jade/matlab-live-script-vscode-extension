import { tr } from '../../l10n';
import { zipSync,unzipSync } from 'fflate';
import {blankPackage,type Release} from '../package/Blank';
import { isDeepStrictEqual } from 'node:util';
import type { Block, Control, ParsedDocument } from '../../../shared/model/Document';
import { cdata, checkObjects, richXml, xml } from '../../../shared/model/Markdown';
import { literal } from '../../../shared/model/Editing';
import { child, parseXml, type Element } from '../parser/Xml';
import { MC, properties } from '../parser/Editable';
import { emptyOutput, nativeRelease } from '../package/Blank';
import { OpcPackage } from '../package/OpcPackage';
import { TypeScriptMlxCodec } from './TypeScriptMlxCodec';
import { parseDocument } from '../parser/DocumentParser';
import { serializeResults } from './OutputSerializer';
import type { ResultSnapshot } from '../../execution/ResultSnapshot';
import { ui } from '../../../shared/i18n';
import { limits } from '../validation/PackageValidator';

const documentPath = 'matlab/document.xml', outputPath = 'matlab/output.xml';
type Patch = { start:number; end:number; value:string };
function patch(source:string, edits:Patch[], base = 0) {
    for (const {start,end,value} of edits.sort((a,b)=>b.start-a.start))
        source = source.slice(0,start-base)+value+source.slice(end-base);
    return source;
}
function controlXml(c:Control, code:string, source:string, node?:Element) {
    const text = code.slice(c.start,c.end);
    if (c.invalid || text !== literal(c)) throw Error(tr('The control lost its position. Undo your edits or detach the control.'));
    const position = (offset:number) => {
        const lines = code.slice(0,offset).split('\n');
        return [lines.length-1,lines.at(-1)!.length];
    };
    const [startOffsetLine,startColumn] = position(c.start);
    const [endOffsetLine,endColumn] = position(c.end);
    const attrs:Record<string,string|number> = { text,startOffsetLine,startColumn,endOffsetLine,endColumn };
    if (node) {
        const custom = child(child(node,'Choice',MC),'customXml','http://schemas.openxmlformats.org/wordprocessingml/2006/main');
        const old = properties(custom);
        const context = JSON.parse(old.get('context')!);
        if (!isDeepStrictEqual(context.data,c.data)) attrs.context = JSON.stringify({...context,data:c.data});
        const edits:Patch[] = [];
        for (const el of child(custom,'customXmlPr')!.children) {
            const name = el.attrs.get('name')!;
            if (!Object.hasOwn(attrs,name) || String(attrs[name]) === old.get(name)) continue;
            const raw = source.slice(el.start,el.end);
            if (!/w:val="[^"]*"/.test(raw)) throw Error(tr('Could not update the control properties.'));
            edits.push({...el,value:raw.replace(/w:val="[^"]*"/,()=>'w:val="'+xml(String(attrs[name]))+'"')});
        }
        return patch(source.slice(node.start,node.end),edits,node.start);
    }
    const version = c.type === 'slider' || c.type === 'comboBox' ? 'R2018a' : 'R2019a';
    attrs.context = JSON.stringify({type:c.type,data:c.data});
    return '<mc:AlternateContent xmlns:mc="'+MC+'"><mc:Choice Requires="'+version+
        '"><w:customXml w:element="livecontrol"><w:customXmlPr>'+
        Object.entries(attrs).map(([k,v])=>'<w:attr w:name="'+k+'" w:val="'+xml(String(v))+'"/>').join('')+
        '</w:customXmlPr></w:customXml></mc:Choice><mc:Fallback/></mc:AlternateContent>';
}
function serializeBlock(b:Block, old:Block|undefined, source:string, el?:Element) {
    if (el && old && (old.locked || isDeepStrictEqual(old,b))) return source.slice(el.start,el.end);
    if (b.kind === 'break') return '<w:p><w:pPr><w:sectPr/></w:pPr></w:p>';
    if (b.markdown !== undefined) {
        checkObjects(b.markdown,old?.objects);
        const rich = richXml(b.markdown,token=>{
            const ref=old?.objects?.find(o=>o.token===token);
            const node=ref&&el?.children[ref.child];
            if(!node)throw Error(ui.objectGuard);
            return source.slice(node.start,node.end);
        });
        // Keep paragraph properties (e.g. alignment) for a single unchanged style.
        const props = el && child(el,'pPr');
        if (props && old?.style !== 'ListParagraph' && rich.indexOf('<w:p>',1) < 0 &&
            rich.startsWith('<w:p><w:pPr><w:pStyle w:val="'+old?.style+'"/>'))
            return rich.replace(/<w:pPr>.*?<\/w:pPr>/,()=>source.slice(props.start,props.end));
        return rich;
    }
    if (b.kind !== 'code') throw Error(tr('Cannot regenerate an unknown block.'));
    const controls = b.controls ?? [];
    if (!el) return '<w:p><w:pPr><w:pStyle w:val="code"/></w:pPr><w:r><w:t>'+cdata(b.content)+
        '</w:t></w:r>'+controls.map(c=>controlXml(c,b.content,source)).join('')+'</w:p>';
    const text = child(child(el,'r'),'t')!;
    const edits:Patch[] = [];
    if (old?.content !== b.content) edits.push({...text,value:'<w:t>'+cdata(b.content)+'</w:t>'});
    el.children.filter(n=>n.name==='AlternateContent').forEach((n,i)=>{
        const control = controls.find(c=>c.original===i);
        edits.push({...n,value:control ? controlXml(control,b.content,source,n) : ''});
    });
    const added = controls.filter(c=>c.original==null).map(c=>controlXml(c,b.content,source)).join('');
    if (added) edits.push({start:el.end-6,end:el.end-6,value:added});
    return patch(source.slice(el.start,el.end),edits,el.start);
}

import {patchTask} from './TaskCodec';
import {taskSource} from '../../../shared/model/LiveTask';
import {history} from './History';
import {pictureWriter} from './Pictures';
import {gridXml} from '../parser/Grid';
import {affected} from '../../language/Dependencies';

export class Writer {
    private prior?:ReturnType<typeof history>;
    private verified=false;
    assessSave(blocks:Block[]){
        const invalid=this.prior?affected(this.doc.blocks,blocks):new Set<number>();
        const drop=new Set(this.prior?.groups.filter(g=>invalid?.has(g.id)).map(g=>g.id));
        const unverified=blocks.some(b=>{
            const old=this.doc.blocks[b.id]?.task;
            const t=b.task;
            if(!t||isDeepStrictEqual(t,old))return false;
            return !old||t.input!==old.input||t.method==='find'||t.method==='none'||t.method==='center';
        });
        return {reason:this.copyOnly||(unverified?tr('Use a separate copy for this task configuration.'):
            !invalid?ui.unsafeHistory:undefined),drop};
    }
    private constructor(readonly original:Uint8Array, readonly doc:ParsedDocument, private source:string,
        private body:Element, readonly copyOnly?:string) {}

    static async open(bytes:Uint8Array, doc:ParsedDocument) {
        const pkg = await OpcPackage.open(bytes);
        try {
            const rels = parseXml(await pkg.xml('_rels/.rels'));
            for (const path of [documentPath,outputPath]) {
                if (!rels.children.some(n=>n.attrs.get('Target')===path &&
                    n.attrs.get('Type')?.endsWith('/'+path.slice(7,-4)) && !n.attrs.has('TargetMode')))
                    throw Error(tr('Nonstandard part path. This document is read-only.'));
            }
            const source = await pkg.xml(documentPath);
            const root = parseXml(source), body = child(root,'body')!;
            if (!source.includes('<w:body>') || !source.includes('</w:body>') ||
                body.children.length !== doc.blocks.length || body.children.some(n=>n.name==='sdt') ||
                /<!--|<\?(?!xml )/.test(source) || body.text.trim() || doc.entries.some(p=>/signature/i.test(p)))
                throw Error(tr('Unverified container or signature. This document is read-only.'));
            let copyOnly:string|undefined;
            const info='metadata/mwcorePropertiesReleaseInfo.xml';
            const meta=pkg.entries.has(info)?parseXml(await pkg.xml(info)):undefined;
            const consistent=nativeRelease(doc.release) && child(meta,'release')?.text.trim()===doc.release &&
                child(meta,'version')?.text.trim().startsWith(doc.release==='R2024b'?'24.2.':'25.1.');
            if (!consistent || doc.diagnostics.length || doc.blocks.some(b=>!b.taskHeader&&(b.locked||b.kind==='unknown')))
                copyOnly = tr('This version or structure has not been verified');
            const output = await pkg.xml(outputPath);
            const clean = /^<embeddedOutputs><metaData><evaluationState>manual<\/evaluationState><layoutState>code<\/layoutState><outputStatus>ready<\/outputStatus>(?:<splitterState><proportion>[\d.]+<\/proportion><\/splitterState>)?<\/metaData><outputArray type="array"\/><regionArray type="array"\/><\/embeddedOutputs>$/;
            if(!copyOnly && doc.outputs.length){
                try {
                    const writer=new Writer(bytes,doc,source,body);
                    writer.prior=history(output,doc);
                    writer.verified=true;
                    return writer;
                }catch{ /* unsupported layouts stay copy-only */ }
            }
            if (doc.outputs.length || doc.regions.length || !clean.test(output.replace(/^<\?xml[^>]+>\s*/, '').trim()))
                copyOnly = tr('The original contains saved results or other output settings');
            const writer=new Writer(bytes,doc,source,body,copyOnly);
            writer.verified=!!consistent;
            return writer;
        } finally { pkg.close(); }
    }

    async encode(blocks:Block[], cleanCopy=false) {
        if (!cleanCopy && isDeepStrictEqual(blocks,this.doc.blocks)) return this.original;
        const {reason}=this.assessSave(blocks);
        if (!cleanCopy && reason) throw Error(reason+tr('. Save a copy without results.'));
        return this.build(blocks,cleanCopy);
    }

    async encodeWithResults(blocks:Block[], items:ResultSnapshot) {
        if(!this.verified||this.doc.diagnostics.length||blocks.some(b=>b.locked||b.kind==='unknown'))
            throw Error(ui.resultFormat);
        return this.build(blocks,false,items);
    }

    async convert(blocks:Block[],target:Release){
        if(!nativeRelease(target)||target===this.doc.release||!this.verified||this.assessSave(blocks).reason)
            throw Error(ui.resultFormat);
        const parts=unzipSync(blankPackage(target));
        // Conversion starts from a fresh native container of the destination
        // version. Reject additional parts rather than dropping their relations.
        if(this.doc.entries.length!==Object.keys(parts).length||this.doc.entries.some(k=>!Object.hasOwn(parts,k)))
            throw Error(ui.resultFormat);
        const current=await this.encode(blocks);
        const input=unzipSync(current);
        const source=await new TypeScriptMlxCodec().readPackage(current);
        if(source.blocks.some(b=>b.locked||b.objects?.length||b.kind==='unknown'))throw Error(ui.resultFormat);
        const body=Buffer.from(input[documentPath]).toString().split('<w:body>')[1].split('</w:body>')[0];
        parts[documentPath]=Buffer.from(Buffer.from(parts[documentPath]).toString()
            .replace(/<w:body>[\s\S]*<\/w:body>/,()=>'<w:body>'+body+'</w:body>'));
        parts[outputPath]=input[outputPath];
        const bytes=zipSync(parts,{level:6});
        const copy=await new TypeScriptMlxCodec().readPackage(bytes);
        if(copy.release!==target||!sameContent(source,copy)||(await Writer.open(bytes,copy)).copyOnly)
            throw Error(ui.resultFormat);
        return bytes;
    }

    private async build(blocks:Block[], cleanCopy:boolean, items?:ResultSnapshot) {
        const {source,body} = this;
        const parts:Record<string,Uint8Array> = Object.create(null);
        const pkg = await OpcPackage.open(this.original);
        try {
            for (const [path,entry] of pkg.entries) {
                if (path.split('/').some(p=>['__proto__','constructor','prototype'].includes(p))) throw Error(tr('Unsupported part name.'));
                parts[entry.fileName] = await pkg.bytes(path);
            }
        } finally { pkg.close(); }
        const picture=pictureWriter(parts);
        const content=blocks.map((b,index)=>{
            if(b.taskHeader) {
                const next=blocks[index+1];
                const original=this.doc.blocks[b.id+1];
                if(!next?.task||next.id!==b.id+1||!original?.task||next.task.kind!==original.task.kind)
                    throw Error(ui.objectGuard);
                if(!isDeepStrictEqual(original.task,next.task)){
                    if(taskSource(next.task)!==next.content)throw Error(ui.objectGuard);
                    return patchTask(source,body.children[b.id],next.task,next.content);
                }
            }
            if(b.task&&!blocks[index-1]?.taskHeader)throw Error(ui.objectGuard);
            const old=this.doc.blocks[b.id],el=body.children[b.id];
            if(b.grid)return el&&isDeepStrictEqual(old?.grid,b.grid)?source.slice(el.start,el.end):gridXml(b.grid);
            if(b.picture&&!isDeepStrictEqual(old,b)){
                if(old?.picture?.uri===b.picture.uri&&el){
                    return source.slice(el.start,el.end).replace(/(w:name="(width|height)" w:val=")\d+"/g,
                        (_,start,k:'width'|'height')=>start+b.picture![k]+'"');
                }
                return picture(b.picture);
            }
            return serializeBlock(b,old,source,el);
        }).join('');
        const result=source.slice(0,body.start+8)+content+source.slice(body.end-9);
        parts[documentPath] = Buffer.from(result);
        const saved=items ? serializeResults(Buffer.from(parts[outputPath]).toString(),blocks,parseDocument(result).blocks,items)
            : cleanCopy ? undefined : this.prior?.render(blocks,parseDocument(result).blocks,this.assessSave(blocks).drop);
        if(saved) {
            if(Buffer.byteLength(saved.xml)>limits.xml) throw Error(tr('XML part too large.'));
            parts[outputPath]=Buffer.from(saved.xml);
        }
        if (cleanCopy) parts[outputPath] = Buffer.from(emptyOutput);
        const bytes = zipSync(parts,{level:6});
        const check = await new TypeScriptMlxCodec().readPackage(bytes);
        const codes = (bs:Block[]) => bs.filter(b=>b.kind==='code').map(b=>[b.content,
            b.controls?.map(c=>[c.type,c.start,c.end,c.data]) ?? []]);
        const tasks=(bs:Block[])=>bs.flatMap(b=>b.task?[b.task]:[]);
        if(!isDeepStrictEqual(tasks(check.blocks),tasks(blocks)))throw Error(ui.objectGuard);
        const media=(bs:Block[])=>bs.filter(b=>b.grid||b.picture).map(b=>b.grid??b.picture);
        if (!isDeepStrictEqual(media(check.blocks),media(blocks))||check.release!==this.doc.release || check.diagnostics.length ||
            !isDeepStrictEqual(codes(blocks),codes(check.blocks)) || (!saved && (check.outputs.length || check.regions.length)))
            throw Error(tr('Verification failed. No file was written.'));
        saved?.verify(check);
        const verify = await OpcPackage.open(bytes);
        try {
            if (verify.entries.size !== Object.keys(parts).length) throw Error(tr('The number of parts changed.'));
            for (const [path,entry] of verify.entries) {
                if (!(await verify.bytes(path)).equals(parts[entry.fileName])) throw Error(tr('Part verification failed.'));
            }
        } finally { verify.close(); }
        return bytes;
    }
}
function sameContent(a:ParsedDocument,b:ParsedDocument){
    return isDeepStrictEqual([a.blocks,a.images,a.outputs,a.regions],[b.blocks,b.images,b.outputs,b.regions]);
}
