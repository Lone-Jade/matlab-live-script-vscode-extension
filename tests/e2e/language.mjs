import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Only load the installed language pack into this temporary test profile.
// Keep the user's settings, installed extensions and display language untouched.
export async function language(profile) {
    const locale = process.argv.includes('--zh-cn') ? 'zh-cn' : 'en';
    if (locale==='zh-cn') {
        const path = process.env.MLX_LANGUAGE_PACKS || join(process.env.APPDATA,'Code','languagepacks.json');
        const pack = JSON.parse(await readFile(path,'utf8'))[locale];
        if (!pack?.translations?.vscode) throw Error('VS Code Simplified Chinese language pack required');
        await writeFile(join(profile,'languagepacks.json'),JSON.stringify({[locale]:pack}));
    }
    const t = JSON.parse(await readFile(new URL('../../shared/i18n/'+locale+'.json',import.meta.url),'utf8'));
    return {locale,t};
}
