import { SaxesParser } from 'saxes';
import { limits } from '../validation/PackageValidator';

export interface Element {
    start: number;
    end: number;
    name: string;
    ns: string;
    attrs: Map<string, string>;
    children: Element[];
    text: string;
}
export const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export function child(parent: Element | undefined, name: string, ns = parent?.ns) {
    return parent?.children.find(el => el.name === name && el.ns === ns);
}
export function value(parent: Element | undefined, name: string) {
    return child(parent, name)?.text ?? '';
}

export function parseXml(input: string): Element {
    const parser = new SaxesParser({ xmlns: true });
    const stack: Element[] = [];
    let root: Element | undefined;
    let count = 0;
    parser.on('doctype', () => { throw new Error('禁止 XML DTD 和外部实体'); });
    let start = 0;
    parser.on('opentagstart', () => { start = input.lastIndexOf('<', parser.position - 1); });
    parser.on('opentag', tag => {
        if (stack.length >= limits.depth || ++count > limits.nodes) throw new Error('XML 结构超过限制');
        const attrs = new Map<string, string>();
        for (const attr of Object.values(tag.attributes)) {
            if (attr.uri === W || !attr.uri) attrs.set(attr.local, attr.value);
        }
        const node: Element = { start, end: 0, name: tag.local, ns: tag.uri, attrs, children: [], text: '' };
        if (stack.length) stack[stack.length - 1].children.push(node);
        else root = node;
        stack.push(node);
    });
    const append = (text: string) => {
        const current = stack.at(-1);
        if (current) current.text += text;
    };
    parser.on('text', append);
    parser.on('cdata', append);
    parser.on('closetag', () => { stack.pop()!.end = parser.position; });
    parser.write(input).close();
    if (!root) throw new Error('空 XML 部件');
    return root;
}
