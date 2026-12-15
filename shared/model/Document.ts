export interface Run {
    text: string;
    bold?: boolean;
    italic?: boolean;
    link?: boolean;
}
export interface Block {
    id: number;
    kind: 'title' | 'heading' | 'subheading' | 'text' | 'code' | 'break' | 'unknown';
    style: string;
    runs: Run[];
    content: string;
    outputIds: number[];
}
export interface Region {
    number: number;
    source: string;
    start: number;
    end: number;
    indexes: number[];
}
export type Output =
    | { kind: 'text'; text: string }
    | { kind: 'figure'; width: number; height: number }
    | { kind: 'unknown'; type: string };

export interface ReaderView {
    release: string;
    version: string;
    blocks: Block[];
    outputs: Output[];
    unassigned: number[];
    diagnostics: string[];
}

export interface ParsedDocument extends ReaderView {
    entries: string[];
    regions: Region[];
    sections: number[][];
    images: Map<number, string>;
}

// Keep package internals, image bytes and region source text out of the initial message.
export function toView({ release, version, blocks, outputs, unassigned, diagnostics }: ParsedDocument): ReaderView {
    return { release, version, blocks, outputs, unassigned, diagnostics };
}
