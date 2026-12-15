import type { Block, Run } from '../../../shared/model/Document';
import { W, child, parseXml, type Element } from './Xml';

const styles = new Map<string, Block['kind']>([
    ['title','title'], ['heading','heading'], ['TOCHeading','heading'],
    ['heading2','subheading'], ['heading3','subheading'],
    ['code','code'], ['CodeExampleLine','code'], ['text','text'], ['','text']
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
    if (root.name !== 'document' || root.ns !== W || !body) throw new Error('无法识别 Live Script 正文结构');
    const blocks: Block[] = [];
    const sections: number[][] = [[]];
    const diagnostics = new Set<string>();
    function append(kind: Block['kind'], style = '', runs: Run[] = []) {
        const id = blocks.length;
        if (id >= 20_000) throw new Error('文档块数量超过预览限制');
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
            }
            if (section) append('break');
            if (node.children.some(el => el.name === 'AlternateContent' ||
                (el.name === 'r' && el.children.some(n => !['rPr','t','br','tab','cr'].includes(n.name))))) {
                diagnostics.add('控件及嵌入对象仅显示可读取的文本或代码。');
            }
        } else if (node.ns === W && ['sdt', 'sdtContent'].includes(node.name)) {
            for (const sub of node.children) if (sub.name !== 'sdtPr') visit(sub);
        } else if (node.ns !== W || node.name !== 'sectPr') {
            append('unknown', node.name);
        }
    }
    for (const el of body.children) visit(el);
    return { blocks, sections, diagnostics: Array.from(diagnostics) };
}
