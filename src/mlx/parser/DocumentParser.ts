import { tr } from '../../l10n';
import { describeBlock } from './Editable';
import {readGrid} from './Grid';
import type { Block, Run } from '../../../shared/model/Document';
import { W, child, parseXml, type Element } from './Xml';

const styles = new Map<string, Block['kind']>([
    ['title','title'], ['heading','heading'], ['TOCHeading','heading'],
    ['heading2','subheading'], ['heading3','subheading'],
    ['code','code'], ['CodeExampleLine','code'], ['ListParagraph','text'], ['text','text'], ['','text']
]);

function richText(p: Element): Run[] {
    const runs: Run[] = [];
    function visit(el: Element, format: Omit<Run, 'text'>) {
        if (el.ns !== W || ['pPr', 'rPr', 'customXml', 'del'].includes(el.name)) return;
        if (el.name === 'hyperlink') format = { ...format, link: true };
        if (el.name === 'r') {
            const props = child(el, 'rPr');
            const on = (key: string) => {
                const flag = child(props, key);
                return !!flag && !['0', 'off', 'false'].includes(flag.attrs.get('val') ?? '');
            };
            format = { ...format, bold: on('b'), italic: on('i') };
        }
        if (el.name === 't') runs.push({ text: el.text, ...format });
        else if (el.name === 'br' || el.name === 'cr') runs.push({ text: '\n' });
        else if (el.name === 'tab') runs.push({ text: '\t' });
        else for (const node of el.children) visit(node, format);
    }
    visit(p, {});
    return runs;
}

export function parseDocument(xml: string) {
    const root = parseXml(xml);
    const body = child(root, 'body', W);
    if (root.name !== 'document' || root.ns !== W || !body) throw new Error(tr('Unrecognized Live Script document structure.'));
    const blocks: Block[] = [];
    const sections: number[][] = [[]];
    const diagnostics = new Set<string>();
    function append(kind: Block['kind'], style = '', runs: Run[] = []) {
        const id = blocks.length;
        if (id >= 20_000) throw new Error(tr('Too many blocks to preview.'));
        const content = runs.map(run => run.text).join('');
        blocks.push({ id, kind, style, content, runs: kind === 'code' ? [] : runs, outputIds: [] });
        if (kind === 'break') sections.push([]);
        else sections[sections.length - 1].push(id);
    }
    function visit(node: Element) {
        if (node.ns === W && node.name === 'p') {
            const props = child(node, 'pPr');
            const style = child(props, 'pStyle')?.attrs.get('val') ?? '';
            const runs = richText(node);
            const section = child(props, 'sectPr');
            if (!section || runs.some(run => run.text.trim())) {
                const kind = styles.get(style) ?? 'unknown';
                append(kind, style, runs);
                describeBlock(blocks.at(-1)!, node, xml);
            }
            if (section) append('break');

        } else if (node.ns === W && ['sdt', 'sdtContent'].includes(node.name)) {
            for (const sub of node.children) if (sub.name !== 'sdtPr') visit(sub);
        } else if (node.ns !== W || node.name !== 'sectPr') {
            const grid=readGrid(node,xml);
            if(grid){append('text','text');blocks.at(-1)!.grid=grid;return;}
            append('unknown', node.name);
            describeBlock(blocks.at(-1)!, node, xml);
        }
    }
    for (const el of body.children) visit(el);
    return { blocks, sections, diagnostics: Array.from(diagnostics) };
}
