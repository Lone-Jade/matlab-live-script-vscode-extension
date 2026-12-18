import {it,expect} from 'vitest';
import {unzipSync,zipSync} from 'fflate';
import {join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {blankPackage} from '../../src/mlx/package/Blank';
import {Writer} from '../../src/mlx/codec/Writer';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {applyEdit} from '../../shared/model/Editing';
const reader=new TypeScriptMlxCodec();
const read=(bytes:Uint8Array)=>reader.readPackage(bytes);
export function sample(release:string,name:string,bytes:Uint8Array){
    const dir=process.env.MLX_GENERATE_ROUNDS;
    if(!dir)return;
    mkdirSync(join(dir,release),{recursive:true});
    writeFileSync(join(dir,release,'case'+name+'.mlx'),bytes,{flag:'wx'});
}
const releases=['R2024b','R2025a'] as const;
for(const release of releases)it(release+' saves clean verified layouts only',async()=>{
    const raw=blankPackage(release),d=await read(raw),w=await Writer.open(raw,d);
    expect(w.copyOnly).toBeUndefined();
    const code=applyEdit(d.blocks,{op:'change',id:0,text:'x = 2;\ndisp(x)'},1);
    const blocks=applyEdit(code,{op:'insert',kind:'text',id:-1},1);
    blocks[0].markdown='# 中文 Signal\n\n模型 $x^2$';
    const bytes=await w.encode(blocks);
    expect((await read(bytes)).blocks[1].markdown).toBe('模型 $x^2$');
    sample(release,'Clean',bytes);
    const parts=unzipSync(raw);
    delete parts['metadata/mwcorePropertiesReleaseInfo.xml'];
    const bad=zipSync(parts);
    expect((await Writer.open(bad,await read(bad))).copyOnly).toBeTruthy();
});
for(const release of releases)it(release+' remaps history and converts verified layouts',async()=>{
    const raw=blankPackage(release),d=await read(raw),w=await Writer.open(raw,d);
    let blocks=applyEdit(d.blocks,{op:'change',id:0,text:'x = 2;'},1);
    blocks=applyEdit(blocks,{op:'attach',id:0,name:'gain',control:{type:'slider',start:0,end:0,
        data:{value:2,minimum:0,maximum:5,step:1,text:'Gain'}}},1);
    for(const id of [1,2]){
        blocks=applyEdit(blocks,{op:'insert',kind:'code',id:id-1},id);
        blocks=applyEdit(blocks,{op:'change',id,text:'disp(x)'},id+1);
    }
    const uri='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const saved=await w.encodeWithResults(blocks,new Map([[1,[{text:'A\n'}]],[2,[{text:'B\n'},{uri,width:1,height:1}]]]));
    const original=await read(saved);
    const edit=await Writer.open(saved,original);
    const changed=applyEdit(original.blocks,{op:'insert',kind:'text',id:1},3);
    changed[2].markdown='# Signal\n\n$x=2$';
    const bytes=await edit.encode(changed);
    sample(release,'History',bytes);
    expect((await read(bytes)).blocks[4].outputIds).toEqual([1,2]);
    const target=releases.find(v=>v!==release)!;
    const converted=await edit.convert(changed,target);
    sample(target,'Converted',converted);
    expect((await read(converted)).images.get(2)).toBe(uri);
    expect((await read(converted)).release).toBe(target);
    const remove=applyEdit(changed,{op:'change',id:1,text:'disp(1)'},4);
    sample(release,'Pruned',await edit.encode(remove));
});
for(const release of releases)it(release+' embeds images and editable cells',async()=>{
    const raw=blankPackage(release),d=await read(raw),w=await Writer.open(raw,d);
    let b=applyEdit(d.blocks,{op:'change',id:0,text:'x = 2;'},1);
    b=applyEdit(b,{op:'insert',id:0,kind:'text'},1);
    b[1].markdown='模型 $x^2$';
    const uri='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const jpeg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==';
    for(const [i,u] of [uri,uri,jpeg].entries())
        b=applyEdit(b,{op:'media',id:i+1,picture:{uri:u,width:80,height:60}},i+2);
    const grid=[['中文','<B>'],['5','value']];
    b=applyEdit(b,{op:'media',id:4,grid},5);
    const bytes=await w.encodeWithResults(b,new Map([[0,[{text:'two\n'}]]]));
    const doc=await read(bytes);
    expect(doc.blocks[5].grid).toEqual(grid);
    expect(doc.entries.filter(p=>p.startsWith('media/'))).toHaveLength(2);
    expect(()=>applyEdit(b,{op:'media',id:4,picture:{uri:'file://x',width:5,height:2}},6)).toThrow();
    const resized=applyEdit(doc.blocks,{op:'media',update:true,id:2,picture:{uri,width:64,height:50}},6);
    const changed=applyEdit(resized,{op:'remove',id:3},6);
    const saved=await (await Writer.open(bytes,doc)).encode(changed);
    expect((await read(saved)).blocks[2].picture?.width).toBe(64);
    sample(release,'Media',saved);
});
