import {expect,it} from 'vitest';
import {mkdir,mkdtemp,readFile,writeFile,rm,chmod,realpath,symlink} from 'node:fs/promises';
import {join,sep} from 'node:path';
import {digest} from '../../src/editor/Storage';
import {definitions,references,type Source} from '../../src/language/References';
import {prepare} from '../../src/commands/Prepare';
import {reverse,transact,RecoveryError} from '../../src/commands/Transaction';
import {blankPackage} from '../../src/mlx/package/Blank';
import {Writer} from '../../src/mlx/codec/Writer';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {applyEdit} from '../../shared/model/Editing';

// A system temp path may contain a Windows short alias or macOS /private/var,
// which the MATLAB resolver treats as a private function directory.
async function fixture(prefix:string){
    await mkdir('test-results',{recursive:true});
    return mkdtemp(join(await realpath('test-results'),prefix));
}

async function setup(root:string){
    const docs:Source[]=[];
    const codec=new TypeScriptMlxCodec();
    for(const name of ['gain.m','caller.m','first.mlx','图表.mlx']){
        const path=join(root,name);
        const content=name==='gain.m'?'function y=gain(x)\r\ny=x;\r\nend':'x = 2;\r\ny=gain(x); % gain';
        let bytes:Uint8Array=Buffer.from('\ufeff'+content);
        let blocks:Source['blocks']=[{id:0,kind:'code',content,runs:[],style:'code',outputIds:[]}];
        if(name.endsWith('mlx')){
            const raw=blankPackage(),doc=await codec.readPackage(raw);
            const writer=await Writer.open(raw,doc);
            blocks=applyEdit(doc.blocks,{op:'change',id:0,text:content.replaceAll('\r','')},1);
            blocks=applyEdit(blocks,{op:'insert',id:0,kind:'text'},1);
            blocks[1].markdown='Gain $x$';
            bytes=await writer.encode(blocks);
            blocks=(await codec.readPackage(bytes)).blocks;
        }
        await writeFile(path,bytes);
        docs.push({path,blocks,hash:digest(bytes),dirty:false});
    }
    const p=references(docs,definitions(docs,'gain')[0],'boost');
    expect(p.issues).toEqual([]);
    const {files}=await prepare(p);
    return files;
}
it('renames a public file, a BOM/CRLF caller and two MLX, rolls back and undoes as a group',async()=>{
    const root=await fixture('mlx 事务 ');
    try{
        const files=await setup(root);
        const assertOriginal=async()=>{
            for(const f of files)expect(await readFile(f.path)).toEqual(f.before);
        };
        await expect(transact(files,root,i=>{if(i===2)throw Error('Busy');})).rejects.toThrow('Busy');
        await assertOriginal();
        await writeFile(files[0].target,'occupied');
        await expect(transact(files,root)).rejects.toThrow('Target exists');
        await assertOriginal();
        await rm(files[0].target);
        await chmod(files[1].path,0o444);
        try{await expect(transact(files,root)).rejects.toThrow('Read only');}
        finally{await chmod(files[1].path,0o600);}
        await assertOriginal();
        await transact(files,root);
        expect(await readFile(files[1].target,'utf8')).toBe('\ufeffx = 2;\r\ny=boost(x); % gain');
        for(const f of files.slice(2)){
            const d=await new TypeScriptMlxCodec().readPackage(await readFile(f.target));
            expect(d.blocks[0].content).toContain('boost(x)');
            expect(d.blocks[1].markdown).toBe('Gain $x$');
        }
        await writeFile(files[1].target,'external');
        await expect(transact(reverse(files),root)).rejects.toThrow('Changed');
        expect(await readFile(files[1].target,'utf8')).toBe('external');
        await writeFile(files[1].target,files[1].after);
        await transact(reverse(files),root);
        await assertOriginal();
    }finally{await rm(root,{recursive:true,force:true});}
});
it('retains recovery files without overwriting an intervening external edit',async()=>{
    const root=await fixture('mlx-recovery-');
    try{
        const files=await setup(root);
        const {writeFileSync}=await import('node:fs');
        await expect(transact(files,root,i=>{
            if(i===1){writeFileSync(files[0].target,'external');throw Error();}
        })).rejects.toBeInstanceOf(RecoveryError);
        expect(await readFile(files[0].target,'utf8')).toBe('external');
    }finally{await rm(root,{recursive:true,force:true});}
});

it('rejects an aliased workspace before changing a file',async()=>{
    const root=await fixture('mlx-link-');
    try{
        const folder=await mkdtemp(join(root,'source-'));
        const alias=join(root,'alias');
        let path=join(alias,'before.m');
        try{
            await symlink(folder,alias,process.platform==='win32'?'junction':'dir');
        }catch(error){
            // Restricted test hosts may forbid junctions. Keep the same
            // noncanonical-path assertion with a literal dot component.
            if((error as NodeJS.ErrnoException).code!=='EPERM')throw error;
            path=folder+sep+'.'+sep+'before.m';
        }
        const original=join(folder,'before.m');
        const before=Buffer.from('x = 1;');
        await writeFile(original,before);
        await expect(transact([{path,target:path,before,after:Buffer.from('x = 2;')}],root))
            .rejects.toThrow('Changed or linked file');
        expect(await readFile(original)).toEqual(before);
    }finally{await rm(root,{recursive:true,force:true});}
});
