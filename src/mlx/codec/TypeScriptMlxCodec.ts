import type { ParsedDocument } from '../../../shared/model/Document';
import { OpcPackage } from '../package/OpcPackage';
import { safeName } from '../validation/PackageValidator';
import { parseXml, value } from '../parser/Xml';
import { parseDocument } from '../parser/DocumentParser';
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
            if (types.name !== 'Types') throw new Error('缺少 OPC 类型声明');
            const rels = parseXml(await zip.xml('_rels/.rels'));
            if (rels.name !== 'Relationships') throw new Error('无法识别 OPC 关系');
            const paths = new Map<string, string>();
            for (const el of rels.children) {
                if (el.name !== 'Relationship' || el.attrs.get('TargetMode') === 'External') continue;
                const type = el.attrs.get('Type') ?? '';
                if (!/^https?:\/\/schemas\.mathworks\.com\//.test(type)) continue;
                const key = type.split('/').pop()!;
                if (!['document','output','coreProperties','corePropertiesExtension'].includes(key)) continue;
                if (paths.has(key)) throw new Error('重复的文档部件关系');
                paths.set(key, safeName(decodeURIComponent(el.attrs.get('Target') ?? '').replace(/^\//, '')));
            }
            const source = paths.get('document');
            if (!source) throw new Error('找不到 MATLAB 正文关系');
            const body = parseDocument(await zip.xml(source));
            const doc: ParsedDocument = {
                ...body, entries, release: '', version: '', images: new Map(),
                outputs: [], regions: [], unassigned: []
            };
            const output = paths.get('output');
            if (output) {
                try {
                    Object.assign(doc, parseOutputs(await zip.xml(output)));
                    const mapping = resolveRegions(doc.blocks, doc.regions, doc.outputs.length);
                    doc.unassigned = mapping.unassigned;
                    if (mapping.invalid) doc.diagnostics.push('部分历史输出索引无效。');
                } catch {
                    doc.diagnostics.push('无法读取历史输出，仍可浏览正文。');
                }
            }
            for (const [key, field, tag] of [
                ['coreProperties','release','matlabRelease'],
                ['corePropertiesExtension','version','matlabVersion']
            ] as const) {
                const path = paths.get(key);
                if (path) {
                    try { doc[field] = value(parseXml(await zip.xml(path)), tag).trim(); }
                    catch { doc.diagnostics.push('无法读取部分版本信息。'); }
                }
            }
            return doc;
        } finally { zip.close(); }
    }
}
