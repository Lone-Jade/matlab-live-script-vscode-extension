import {readFile} from 'node:fs/promises';
import {join,dirname,extname} from 'node:path';
import type {Replacement} from './Transaction';
import {type Preview,rewritten} from '../language/References';
import {digest} from '../editor/Storage';
import {Writer} from '../mlx/codec/Writer';
import {TypeScriptMlxCodec} from '../mlx/codec/TypeScriptMlxCodec';

export async function prepare(plan:Preview){
    if(plan.issues.length||plan.name===plan.target.name)throw Error('Preview only');
    const files:Replacement[]=[],drops:string[]=[];
    for(const file of new Set(plan.references.map(r=>r.file))){
        const {path}=file;
        const before=await readFile(path);
        if(file.dirty||digest(before)!==file.hash)throw Error('Changed · '+path);
        const blocks=rewritten(file,plan);
        let after:Buffer;
        if(/\.mlx$/i.test(path)){
            const doc=await new TypeScriptMlxCodec().readPackage(before);
            const writer=await Writer.open(before,doc);
            const {reason,drop}=writer.assessSave(blocks);
            if(reason)throw Error(reason+' · '+path);
            if(drop.size)drops.push(path+' · '+[...drop].map(id=>'#'+(id+1)).join(', '));
            after=Buffer.from(await writer.encode(blocks));
        }else{
            const prefix=before.subarray(0,3).equals(Buffer.from([239,187,191]))?before.subarray(0,3):Buffer.alloc(0);
            if(!Buffer.from(file.blocks[0].content).equals(before.subarray(prefix.length)))throw Error('Encoding mismatch · '+path);
            after=Buffer.concat([prefix,Buffer.from(blocks[0].content)]);
        }
        const target=path===plan.target.path&&plan.target.kind==='public'?join(dirname(path),plan.name+extname(path)):path;
        files.push({before,after,path,target});
    }
    return {files,drops};
}
