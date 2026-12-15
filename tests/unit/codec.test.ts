import '../environment.mjs';
import { it, expect, describe } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { TypeScriptMlxCodec } from '../../src/mlx/codec/TypeScriptMlxCodec';
import { W, parseXml } from '../../src/mlx/parser/Xml';
import { isRequest } from '../../shared/protocol/EditorMessages';
import { toView } from '../../shared/model/Document';
import { readPng } from '../../src/mlx/validation/PackageValidator';

const codec = new TypeScriptMlxCodec();
const run = (b: Uint8Array) => codec.readPackage(b);
const code = (s: string) => '<x:p><x:pPr><x:pStyle x:val="code"/></x:pPr><x:r><x:t><![CDATA[' + s + ']]></x:t></x:r></x:p>';
function fixture(body: string, outputs = '', entries: Record<string,string> = {}) {
    const rel = (type: string, path: string) => '<Relationship Type="http://schemas.mathworks.com/matlab/code/2013/relationships/' + type + '" Target="' + path + '"/>';
    const files = {
        '[Content_Types].xml': '<Types/>',
        '_rels/.rels': '<Relationships>' + rel('document', '/custom/main.xml') + (outputs ? rel('output','saved.xml') : '') + '</Relationships>',
        'custom/main.xml': '<x:document xmlns:x="' + W + '"><x:body>' + body + '</x:body></x:document>',
        'saved.xml': outputs, ...entries
    };
    return zipSync(Object.fromEntries(Object.entries(files).map(([key,text]) => [key,strToU8(text)])));
}
const outputs = (source: string) => '<embeddedOutputs><outputArray><element><type>text</type><outputData><text>1</text></outputData></element></outputArray>' +
    '<regionArray><element><code><regionString>' + source + '</regionString></code><outputIndexes><element>0</element></outputIndexes></element></regionArray></embeddedOutputs>';

describe('MLX 结构', () => {
    it('命名空间、分节、Unicode、CDATA 及富文本', async () => {
        const xml = '<x:p><x:r><x:rPr><x:b/><x:i/></x:rPr><x:t>标题 &amp; 文本</x:t><x:tab/><x:br/></x:r></x:p>';
        const doc = await run(fixture(xml + '<x:p><x:pPr><x:sectPr/></x:pPr></x:p>' + code('a=1;\r\n% 🙂\n'), '', {'future/data.bin': 'raw'}));
        expect(doc.entries).toContain('future/data.bin');
        expect(doc.blocks[0].runs[0]).toMatchObject({bold: true, italic: true});
        expect(doc.blocks.map(b => b.content)).toEqual(['标题 & 文本\t\n','','a=1;\n% 🙂\n']);
        expect(doc.sections).toEqual([[0],[2]]);
        expect(doc.outputs).toEqual([]);
    });
    it('允许空文档', async () => expect((await run(fixture(''))).blocks).toHaveLength(0));
    it('未知类型和损坏输出不吞掉代码', async () => {
        const d = await run(fixture('<x:unknown/>' + code('ok'), '<oops>'));
        expect(d.blocks.map(b => b.kind)).toEqual(['unknown','code']);
        expect(d.diagnostics).toHaveLength(1);
    });
    it.each(['no-match','same'])('无法唯一定位时保留历史输出 %s', async source => {
        const d = await run(fixture(code('same') + code('same'), outputs(source)));
        expect(d.unassigned).toEqual([0]);
        expect(d.blocks.flatMap(b => b.outputIds)).toEqual([]);
    });
    it('拒绝损坏包、XML、路径越界', async () => {
        await expect(run(strToU8('broken'))).rejects.toThrow();
        await expect(run(fixture('<x:p>'))).rejects.toThrow();
        await expect(run(fixture('', '', { '../evil': 'a' }))).rejects.toThrow();
    });
    it('拒绝 DTD、超深嵌套及伪造图片', () => {
        expect(() => parseXml('<!DOCTYPE r [<!ENTITY x "a">]><r>&x;</r>')).toThrow();
        expect(() => parseXml('<r>'.repeat(129) + '</r>'.repeat(129))).toThrow();
        expect(readPng('data:image/svg+xml;base64,AAAA')).toBeUndefined();
        expect(readPng('data:image/png;base64,AAAA')).toBeUndefined();
    });
    it('只允许已知视图消息和有效 ID', () => {
        expect(isRequest({ type: 'copy', revision: 1, id: 0 })).toBe(true);
        for (const value of [null, 'refresh', {type:'run'}, {type:'image',id:-1,revision:1}, {type:'copy',id:'1'}])
            expect(isRequest(value)).toBe(false);
    });
});

const root = process.env.MATLAB_ROOT;
const samples = [
    ['demos/SolarPanelEstimator',7,3,36,2],
    ['demos/RealTimeDashboard',7,2,21,0],
    ['external/interfaces/cpp/internal/publishInterfaceWorkflowTemplate',8,10,3,-1],
    ['testframework/measurement/ext/+matlab/+unittest/+measurement/+internal/+calibration/LiveScriptBasedTest',7,1,0,-1]
] as const;
for (const [path, count, codes, regions, owner] of samples) {
    const file = root ? join(root, 'toolbox/matlab', path + '.mlx') : '';
    it.skipIf(!file || !existsSync(file))(path, async () => {
        const hash = () => createHash('sha256').update(readFileSync(file)).digest('hex');
        const before = hash();
        const doc = await run(readFileSync(file));
        expect(hash()).toBe(before);
        expect(doc.entries).toHaveLength(count);
        const cells = doc.blocks.filter(b => b.kind === 'code');
        expect(cells).toHaveLength(codes);
        expect(doc.regions).toHaveLength(regions);
        if (owner >= 0) {
            expect(doc.outputs.map(o => o.kind)).toEqual(['text','figure']);
            expect(cells.at(owner)?.outputIds).toEqual([0,1]);
            expect(cells.flatMap(c => c.outputIds)).toEqual([0,1]);
            expect(doc.unassigned).toEqual([]);
            expect(doc.images.size).toBe(1);
            expect(JSON.stringify(toView(doc))).not.toContain('base64');
        }
        console.log(path, doc.release, doc.blocks.length, 'SHA-256', before);
    });
}
