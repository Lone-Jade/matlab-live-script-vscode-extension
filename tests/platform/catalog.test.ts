import {expect,it} from 'vitest';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {choose,discover,environmentPython,standardLocations} from '../../src/bridge/Catalog';

it('supports absolute platform layouts including Conda and venv',()=>{
    expect(standardLocations('darwin')).toEqual(['/Applications']);
    expect(standardLocations('linux')).toContain('/usr/local/MATLAB');
    expect(standardLocations('win32','D:\\Software')).toEqual(['D:\\Software\\MATLAB']);
    expect(environmentPython('win32','D:\\env')).toContain('D:\\env\\Scripts\\python.exe');
    expect(environmentPython('darwin','/env')).toContain('/env/bin/python3');
});
it('matches two independent Engine bindings without launching Python, canonicalizes roots and never silently substitutes',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'mlx 版本 '));
    const make=async(path:string,data='')=>{await mkdir(dirname(path),{recursive:true});await writeFile(path,data);};
    try{
        const interpreters:string[]=[],roots:string[]=[];
        const win=process.platform==='win32';
        for(const [release,v] of [['R2024b','24.2'],['R2025a','25.1'],['R2023a','9.14']]){
            const root=join(dir,release),prefix=join(dir,'env '+release);
            roots.push(root,join(root,'bin','..'));
            await make(join(root,'bin',win?'matlab.exe':'matlab'));
            await make(join(root,'VersionInfo.xml'),'<release>'+release+'</release><version>'+v+'.1</version>');
            if(release==='R2023a')continue;
            const path=environmentPython(process.platform,prefix)[1];
            interpreters.push(path);
            await make(path);
            await make(join(prefix,win?'Lib':'lib/python3.11','site-packages/matlab/engine/_arch.txt'),
                'arch\r\n\r\n'+join(root,'bin','arch')+'\r\n');
        }
        const items=await discover({interpreters,roots},false);
        expect(items.map(i=>i.release)).toEqual(['R2025a','R2024b','R2023a']);
        expect(choose(items)).toBeUndefined();
        expect(choose(items,'R2024b')?.pythonPath).toBe(interpreters[0]);
        expect(choose(items,items[0].id)).toBe(items[0]);
        expect(choose(items.slice(1))).toBe(items[1]);
        expect(choose(items.slice(1),items[0].id)).toBeUndefined();
        expect(choose(items,'R2023a')).toBeUndefined();
    }finally{await rm(dir,{recursive:true,force:true});}
});
