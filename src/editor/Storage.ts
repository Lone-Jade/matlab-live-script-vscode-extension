import { createHash, randomUUID } from 'node:crypto';
import { readFile, open, lstat, copyFile, constants, rename, unlink, mkdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { limits } from '../mlx/validation/PackageValidator';

export const digest = (bytes:Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export async function writeLocal(path:string, bytes:Uint8Array,
    previous?:{ hash:string; backups:string }, cancelled=()=>false) {
    if (!/\.mlx$/i.test(path)) throw Error('文件名必须以 .mlx 结尾');
    const temp = join(dirname(path),'.'+randomUUID()+'.tmp');
    const file = await open(temp,'wx',0o600);
    try {
        try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
        if (digest(await readFile(temp)) !== digest(bytes)) throw Error('临时文件校验失败');
        if (cancelled()) throw Error('已取消保存');
        if (!previous) {
            // Exclusive creation. Do not replace a file that appeared while the dialog was open.
            try { await copyFile(temp,path,constants.COPYFILE_EXCL);
                if (digest(await readFile(path)) !== digest(bytes)) throw Error('新文件校验失败'); }
            catch (e) {
                if ((e as NodeJS.ErrnoException).code==='EEXIST') throw Error('文件已存在，请选择新文件名');
                throw e;
            }
            return;
        }
        const info = await lstat(path);
        if (!info.isFile() || info.nlink!==1 || info.size > limits.file) throw Error('不覆盖链接或异常文件');
        const before = await readFile(path);
        if (digest(before)!==previous.hash) throw Error('磁盘文件已改变，请另存副本');
        if (previous.hash===digest(bytes)) return;
        await mkdir(previous.backups,{recursive:true});
        const backup = join(previous.backups,Date.now()+'-'+randomUUID().slice(0,8)+'-'+basename(path));
        await writeLocal(backup,before);
        if (digest(await readFile(path))!==previous.hash) throw Error('保存过程中检测到磁盘冲突');
        if (cancelled()) throw Error('已取消保存');
        await rename(temp,path);
    } finally { await unlink(temp).catch(()=>{}); }
}
