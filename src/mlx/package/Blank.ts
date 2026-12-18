import { randomUUID } from 'node:crypto';
import { zipSync, strToU8 } from 'fflate';
import template from './blank.json';

export const emptyOutput = template['matlab/output.xml'];

// Derived from a one-line script saved by R2025a. Never reuse a package UUID.
export type Release='R2024b'|'R2025a';
export const nativeRelease=(s:string):s is Release=>s==='R2024b'||s==='R2025a';

export function blankPackage(release:Release='R2025a') {
    const date = new Date().toISOString().slice(0, 19) + 'Z';
    const uuid = randomUUID();
    const parts={...template};
    if(release==='R2024b'){
        // VersionInfo and OPC fields checked against a native Update 1 save.
        parts['metadata/mwcoreProperties.xml']=parts['metadata/mwcoreProperties.xml'].replace('R2025a',release);
        parts['metadata/mwcorePropertiesReleaseInfo.xml']=parts['metadata/mwcorePropertiesReleaseInfo.xml']
            .replace('25.1.0.2943329','24.2.0.2740171').replace('R2025a',release)
            .replace('<description></description>','<description>Update 1</description>')
            .replace('Apr 16 2025','Sep 20 2024').replace('423651790','4024810896');
    }
    return zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) =>
        [name, strToU8(xml.replaceAll('{date}', date).replace('{uuid}', uuid))])));
}
