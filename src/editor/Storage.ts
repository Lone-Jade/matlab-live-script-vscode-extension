import { tr } from '../l10n';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, open, lstat, copyFile, constants, rename, unlink, mkdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { limits } from '../mlx/validation/PackageValidator';

export const digest = (bytes:Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export async function writeLocal(path:string, bytes:Uint8Array,
    previous?:{ hash:string; backups:string }, cancelled=()=>false) {
    if (!/\.mlx$/i.test(path)) throw Error(tr('The file name must end in .mlx.'));
    const temp = join(dirname(path),'.'+randomUUID()+'.tmp');
    const file = await open(temp,'wx',0o600);
    try {
        try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
        if (digest(await readFile(temp)) !== digest(bytes)) throw Error(tr('Temporary file verification failed.'));
        if (cancelled()) throw Error(tr('Save cancelled.'));
        if (!previous) {
            // Exclusive creation. Do not replace a file that appeared while the dialog was open.
            try { await copyFile(temp,path,constants.COPYFILE_EXCL);
                if (digest(await readFile(path)) !== digest(bytes)) throw Error(tr('New file verification failed.')); }
            catch (e) {
                if ((e as NodeJS.ErrnoException).code==='EEXIST') throw Error(tr('The file already exists. Choose another name.'));
                throw e;
            }
            return;
        }
        const info = await lstat(path);
        if (!info.isFile() || info.nlink!==1 || info.size > limits.file) throw Error(tr('Cannot overwrite a link or an invalid file.'));
        const before = await readFile(path);
        if (digest(before)!==previous.hash) throw Error(tr('The file changed on disk. Save a copy.'));
        if (previous.hash===digest(bytes)) return;
        await mkdir(previous.backups,{recursive:true});
        const backup = join(previous.backups,Date.now()+'-'+randomUUID().slice(0,8)+'-'+basename(path));
        await writeLocal(backup,before);
        if (digest(await readFile(path))!==previous.hash) throw Error(tr('The file changed on disk during the save.'));
        if (cancelled()) throw Error(tr('Save cancelled.'));
        await rename(temp,path);
    } finally { await unlink(temp).catch(()=>{}); }
}
