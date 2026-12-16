import { expect,it } from 'vitest';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest,writeLocal } from '../../src/editor/Storage';

it('新建排他、原子替换、备份、取消与磁盘冲突',async()=>{
    const dir = await mkdtemp(join(tmpdir(),'mlx-storage-'));
    try {
        const path = join(dir,'data.mlx'), backups = join(dir,'backups');
        const a = Buffer.from('original'), b = Buffer.from('edited');
        const previous = {hash:digest(a),backups};
        await writeLocal(path,a);
        await expect(writeLocal(path,b)).rejects.toThrow('already exists');
        await expect(writeLocal(path,b,previous,()=>true)).rejects.toThrow('cancelled');
        await writeLocal(path,b,previous);
        await expect(writeLocal(path,a,previous)).rejects.toThrow('changed');
        expect(await readFile(path)).toEqual(b);
        expect(await readFile(join(backups,(await readdir(backups))[0]))).toEqual(a);
    } finally { await rm(dir,{recursive:true,force:true}); }
});
