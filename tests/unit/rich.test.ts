import {expect,it} from 'vitest';
import {zipSync,unzipSync} from 'fflate';
import {blankPackage} from '../../src/mlx/package/Blank';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {Writer} from '../../src/mlx/codec/Writer';
import {applyEdit} from '../../shared/model/Editing';
import {richXml} from '../../shared/model/Markdown';

const read=(b:Uint8Array)=>new TypeScriptMlxCodec().readPackage(b);
it('binds protected styled runs to the original fragment across backup and edits',async()=>{
    const p=unzipSync(blankPackage()),key='matlab/document.xml';
    const raw='<w:r><w:rPr><w:color w:val="CC0000"/></w:rPr><w:t>Red</w:t></w:r>';
    p[key]=Buffer.from(Buffer.from(p[key]).toString().replace('<w:body>','<w:body>'+richXml('Hi').replace('</w:p>',raw+'</w:p>')));
    const bytes=zipSync(p),d=await read(bytes);
    const md=d.blocks[0].markdown!;
    expect(md).toBe('Hi[[mlx:0.2]]');
    const edit=(text:string)=>applyEdit(d.blocks,{op:'change',id:0,text},2);
    for(const bad of ['Hi',md+md,md.replace('0.2','0.3'),'\x60'+md+'\x60'])expect(()=>edit(bad)).toThrow();
    const writer=await Writer.open(bytes,d);
    const result=await writer.encode(JSON.parse(JSON.stringify(edit('**Bold** '+md))));
    expect(Buffer.from(unzipSync(result)[key]).toString()).toContain(raw);
    expect((await read(result)).blocks[0].markdown).toContain('**Bold** Hi');
    expect(await writer.encode(d.blocks)).toEqual(bytes);
});
it('projects headings, lists, links and both math modes into native paragraphs',async()=>{
    const bytes=blankPackage(),doc=await read(bytes),writer=await Writer.open(bytes,doc);
    const blocks=applyEdit(doc.blocks,{op:'insert',kind:'text',id:-1},1);
    blocks[0].markdown='# 标题\n\n- [site](https://example.org)\n- *value* $x$\n\n$$y$$';
    const result=await read(await writer.encode(blocks));
    expect(result.blocks.map(b=>b.markdown)).toEqual(['# 标题','- [site](<https://example.org>)','- *value* $x$','$$y$$',undefined]);
});
