import { tr } from '../../l10n';
import type { ParsedDocument } from '../../../shared/model/Document';
import {bindTasks} from './TaskCodec';
import { OpcPackage } from '../package/OpcPackage';
import { safeName } from '../validation/PackageValidator';
import { parseXml, value } from '../parser/Xml';
import { parseDocument } from '../parser/DocumentParser';
import {loadPictures} from './Pictures';
import { parseOutputs } from '../parser/OutputParser';
import { resolveRegions } from '../parser/RegionMapper';

export interface IMlxCodec {
    readPackage(bytes: Uint8Array): Promise<ParsedDocument>;
}

export class TypeScriptMlxCodec implements IMlxCodec {
    async readPackage(bytes: Uint8Array): Promise<ParsedDocument> {
        const zip = await OpcPackage.open(bytes);
        try {
            const entries = Array.from(zip.entries.keys());
            const types = parseXml(await zip.xml('[Content_Types].xml'));
            if (types.name !== 'Types') throw new Error(tr('Missing OPC content types.'));
            const rels = parseXml(await zip.xml('_rels/.rels'));
            if (rels.name !== 'Relationships') throw new Error(tr('Unrecognized OPC relationships.'));
            const paths = new Map<string, string>();
            for (const el of rels.children) {
                if (el.name !== 'Relationship' || el.attrs.get('TargetMode') === 'External') continue;
                const type = el.attrs.get('Type') ?? '';
                if (!/^https?:\/\/schemas\.mathworks\.com\//.test(type)) continue;
                const key = type.split('/').pop()!;
                if (!['document','output','coreProperties','corePropertiesExtension'].includes(key)) continue;
                if (paths.has(key)) throw new Error(tr('Duplicate document relationship.'));
                paths.set(key, safeName(decodeURIComponent(el.attrs.get('Target') ?? '').replace(/^\//, '')));
            }
            const source = paths.get('document');
            if (!source) throw new Error(tr('Missing MATLAB document relationship.'));
            const xml=await zip.xml(source);
            const body = parseDocument(xml);
            if(source==='matlab/document.xml')await loadPictures(zip,body.blocks,xml);
            const doc: ParsedDocument = {
                ...body, entries, release: '', version: '', images: new Map(),
                outputs: [], regions: [], unassigned: []
            };
            const output = paths.get('output');
            if (output) {
                try {
                    Object.assign(doc, parseOutputs(await zip.xml(output)));
                } catch {
                    doc.diagnostics.push(tr('Could not read saved outputs. The document is still available.'));
                }
            }
            for (const [key, field, tag] of [
                ['coreProperties','release','matlabRelease'],
                ['corePropertiesExtension','version','matlabVersion']
            ] as const) {
                const path = paths.get(key);
                if (path) {
                    try { doc[field] = value(parseXml(await zip.xml(path)), tag).trim(); }
                    catch { doc.diagnostics.push(tr('Some version details could not be read.')); }
                }
            }
            bindTasks(xml,doc.blocks,doc.release);
            const mapping = resolveRegions(doc.blocks, doc.regions, doc.outputs.length,doc.release);
            doc.unassigned = mapping.unassigned;
            if (mapping.invalid) doc.diagnostics.push(tr('Some saved output indices are invalid.'));
            return doc;
        } finally { zip.close(); }
    }
}
