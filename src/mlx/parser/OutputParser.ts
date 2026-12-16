import { tr } from '../../l10n';
import type { Output, Region } from '../../../shared/model/Document';
import { child, parseXml, value, type Element } from './Xml';
import { readPng } from '../validation/PackageValidator';

function elements(el?: Element) {
    return el?.children.filter(item => item.name === 'element') ?? [];
}
function index(text: string) {
    return /^\d+$/.test(text.trim()) ? Number(text) : -1;
}
export function parseOutputs(xml: string) {
    const root = parseXml(xml);
    if (root.name !== 'embeddedOutputs') throw new Error(tr('Unknown saved output format.'));
    const images = new Map<number, string>();
    const outputs = elements(child(root, 'outputArray')).map((el, id): Output => {
        const type = value(el, 'type');
        const data = child(el, 'outputData');
        if (type === 'text' && child(data, 'text')) return { kind: 'text', text: value(data, 'text') };
        if (type === 'figure') {
            const uri = value(data, 'figureUri').trim();
            const dims = readPng(uri);
            if (dims) {
                images.set(id, uri);
                return { kind: 'figure', ...dims };
            }
            return { kind: 'unknown', type: tr('Unsupported image format or dimensions') };
        }
        return { kind: 'unknown', type: type || tr('Unknown type') };
    });
    const regions = elements(child(root, 'regionArray')).map((el): Region => {
        const code = child(el, 'code');
        return {
            number: index(value(code, 'regionNumber')), source: value(code, 'regionString'),
            start: index(value(el, 'startLine')), end: index(value(el, 'endLine')),
            indexes: elements(child(el, 'outputIndexes')).map(item => index(item.text))
        };
    });
    return { outputs, images, regions };
}
