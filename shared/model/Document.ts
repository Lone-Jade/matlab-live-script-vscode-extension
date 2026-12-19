export interface Control {
    type: 'slider' | 'comboBox' | 'checkBox' | 'editField' | 'button';
    start: number;
    end: number;
    data: {
        text: string;
        value: number | string | boolean;
        executionModel?: string;
        executionOn?: string;
        minimum?: number;
        maximum?: number;
        step?: number;
        items?: { label: string; value: string }[];
        itemLabels?: string[];
    };
    original?: number;
    invalid?: boolean;
}
export interface Run {
    text: string;
    bold?: boolean;
    italic?: boolean;
    link?: boolean;
}
export interface Picture {uri:string;width:number;height:number}
export interface Block {
    picture?:Picture;
    grid?:string[][];
    id: number;
    kind: 'title' | 'heading' | 'subheading' | 'text' | 'code' | 'break' | 'unknown';
    style: string;
    runs: Run[];
    content: string;
    markdown?: string;
    // Native fragments stay in the original package, never in client-supplied XML.
    objects?: {token:string; child:number}[];
    task?: import('./LiveTask').LiveTask;
    taskHeader?: boolean;
    locked?: string;
    controls?: Control[];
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
    byteLength?: number;
    readOnly?: string;
    copyOnly?: string;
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
