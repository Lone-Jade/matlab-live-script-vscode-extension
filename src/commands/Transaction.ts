import {randomUUID} from 'node:crypto';
import {dirname,join} from 'node:path';
import {constants,copyFile,link,lstat,mkdir,mkdtemp,open,readFile,realpath,rename,unlink} from 'node:fs/promises';
import {digest} from '../editor/Storage';

export type Replacement={path:string;target:string;before:Buffer;after:Buffer};
export type Guard=(step:number)=>void;
const canonical=(s:string)=>process.platform==='win32'?s.toLowerCase():s;
async function exists(path:string){
    try{await lstat(path);return true;}catch(e){
        if((e as NodeJS.ErrnoException).code==='ENOENT')return false;
        throw e;
    }
}
async function claim(from:string,to:string){
    try{await link(from,to);}catch(error){
        if(!['EPERM','EACCES','ENOTSUP','EOPNOTSUPP','EXDEV'].includes((error as NodeJS.ErrnoException).code??''))throw error;
        // Sandboxed Windows and non-NTFS volumes may disallow hard links.
        await copyFile(from,to,constants.COPYFILE_EXCL);
    }
}
async function verify(path:string,bytes:Buffer){
    const stat=await lstat(path);
    if(!stat.isFile()||stat.nlink!==1||canonical(await realpath(path))!==canonical(path)||
        !(await readFile(path)).equals(bytes))throw Error('Changed or linked file · '+path);
    return stat.mode&0o777;
}
async function store(file:string,data:Buffer,mode=0o600){
    const fd=await open(file,'wx',mode);
    try{await fd.writeFile(data);await fd.sync();}finally{await fd.close();}
    await verify(file,data);
}
export function reverse(files:Replacement[]){
    return files.map(({target,path,before,after})=>({path:target,target:path,before:after,after:before}));
}

// Each destination is claimed exclusively. Keep a durable recovery copy even if
// another process modifies a destination during rollback.
export async function transact(files:Replacement[],root:string,guard:Guard=()=>{}){
    if(!files.length)throw Error('Empty change');
    const seen=new Set<string>();
    const steps=files.map((f,index)=>{
        if(dirname(f.path)!==dirname(f.target))throw Error('Invalid destination');
        for(const path of new Set([f.path,f.target])){
            if(seen.has(canonical(path)))throw Error('Duplicate path · '+path);
            seen.add(canonical(path));
        }
        const base=join(dirname(f.path),'.mlx-'+randomUUID());
        return {...f,index,stage:base+'.new',hold:base+'.previous',moved:false,installed:false};
    });
    for(const f of steps){
        await verify(f.path,f.before);
        if(f.target!==f.path&&await exists(f.target))throw Error('Target exists · '+f.target);
    }
    guard(-1);
    await mkdir(root,{recursive:true,mode:0o700});
    const folder=await mkdtemp(join(root,'rename-'));
    const manifest=steps.map(f=>({path:f.path,target:f.target,hold:f.hold,
        original:digest(f.before),result:digest(f.after),copy:f.index+'.bak'}));
    await store(join(folder,'manifest.json'),Buffer.from(JSON.stringify(manifest,null,2)));
    try{
        for(const f of steps){
            const mode=await verify(f.path,f.before);
            if(!(mode&0o222))throw Error('Read only · '+f.path);
            await store(join(folder,f.index+'.bak'),f.before);
            await store(f.stage,f.after,mode);
        }
        for(const f of steps){
            await verify(f.path,f.before);
            guard(f.index);
            await rename(f.path,f.hold);
            f.moved=true;
            await verify(f.hold,f.before);
            await claim(f.stage,f.target);
            f.installed=true;
            await unlink(f.stage);
        }
        for(const f of steps)await verify(f.target,f.after);
        guard(steps.length);
    }catch(e){
        const conflicts:string[]=[];
        for(const f of [...steps].reverse()){
            if(!f.moved)continue;
            try{
                if(f.installed){
                    await verify(f.target,f.after);
                    await rename(f.target,f.stage);
                    if(!(await readFile(f.stage)).equals(f.after)){
                        await claim(f.stage,f.target);
                        throw Error();
                    }
                }
                await claim(f.hold,f.path);
                await unlink(f.hold);
                await verify(f.path,f.before);
            }catch{conflicts.push(f.path);}
        }
        if(conflicts.length)throw new RecoveryError(folder,conflicts);
        throw e;
    }finally{
        for(const f of steps)try{
            // Never discard externally changed data.
            if((await readFile(f.stage)).equals(f.after))await unlink(f.stage);
        }catch{ /* stage already published or unavailable */ }
    }
    for(const f of steps){
        try{
            await verify(f.hold,f.before);
            await unlink(f.hold);
        }catch{ /* retain the original and manifest */ }
    }
    return folder;
}
export class RecoveryError extends Error{
    constructor(readonly folder:string,readonly conflicts:string[]){
        super('Recovery required · '+folder+'\n'+conflicts.join('\n'));
    }
}
