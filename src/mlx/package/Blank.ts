import { randomUUID } from 'node:crypto';
import { zipSync, strToU8 } from 'fflate';
import template from './blank.json';

export const emptyOutput = template['matlab/output.xml'];

// Derived from a one-line script saved by R2025a. Never reuse a package UUID.
export function blankPackage() {
    const date = new Date().toISOString().slice(0, 19) + 'Z';
    const uuid = randomUUID();
    return zipSync(Object.fromEntries(Object.entries(template).map(([name, xml]) =>
        [name, strToU8(xml.replaceAll('{date}', date).replace('{uuid}', uuid))])));
}
