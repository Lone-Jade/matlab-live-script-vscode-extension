import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function writeNotices(paths) {
    const directories = new Set();
    for (const file of paths) {
        const parts = file.replaceAll('\\', '/').replace(/^\0/, '').split('/node_modules/');
        if (parts.length < 2) continue;
        const tail = parts.pop().split('/');
        directories.add(parts.join('/node_modules/') + '/node_modules/' + tail.slice(0, tail[0].startsWith('@') ? 2 : 1).join('/'));
    }
    const lines = ['# 第三方组件声明', '', '本文件由构建脚本根据扩展和 Webview 实际包含的模块生成。', ''];
    for (const directory of [...directories].sort()) {
        const meta = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
        const files = (await readdir(directory)).filter(file => /^(licen[sc]e|notice|copying)([.-].*)?$/i.test(file));
        // The npm tarball omits LICENSE. Preserve the upstream v6.0.0 text locally.
        if (meta.name === 'saxes' && meta.version === '6.0.0' && !files.length)
            files.push('../../resources/licenses/saxes-6.0.0.txt');
        if (!files.length) throw new Error('Missing license for ' + meta.name);
        const repo = meta.repository?.url ?? meta.repository ?? 'https://www.npmjs.com/package/' + meta.name;
        lines.push('## ' + meta.name + ' ' + meta.version, '', meta.license + ' · ' + repo, '');
        for (const name of files) lines.push('~~~text', (await readFile(join(directory, name), 'utf8')).trim().replace(/[ \t]+$/gm,''), '~~~', '');
    }
    await writeFile('THIRD_PARTY_NOTICES.md', lines.join('\n'));
}
