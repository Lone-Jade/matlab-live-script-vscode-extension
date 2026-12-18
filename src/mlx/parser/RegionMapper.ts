import type { Block, Region } from '../../../shared/model/Document';

// R2025a stores zero-based document rows and one-based code-only rows.
export function nativeSpans(blocks:Block[]) {
    let row=0, lastCodeLine=0;
    const spans=[];
    for(const block of blocks) {
        const start=row++;
        if(block.kind!=='code') continue;
        const lines=block.content.split('\n').length;
        row+=lines-1;
        lastCodeLine+=lines;
        spans.push({block,start,end:row-1,lastCodeLine});
    }
    return spans;
}

// Regions use document line numbers. The output's lineNumbers may use a different origin.
// Unique source matches are anchors. Resolve repeats only when ordered anchors agree.
export function resolveRegions(blocks: Block[], regions: Region[], outputCount: number,release='') {
    const code = blocks.filter(b => b.kind === 'code');
    const owners = Array.from({ length: outputCount }, () => new Set<number>());
    const ordered = [...regions].sort((a,b) => a.start - b.start || a.number - b.number);
    const length = code.reduce((total, b) => total + b.content.length, 0);
    let budget = 64 * 1024 * 1024;
    const spans=nativeSpans(blocks);
    let index=0;
    const matches = ordered.map(r => {
        if((release==='R2025a'||release==='R2024b') && !r.source) {
            while(index<spans.length && spans[index].end<r.start) index++;
            const span=spans[index];
            return span && span.start<=r.start && r.start<=r.end && r.end<=span.end ? [span.block.id]:[];
        }
        if (!r.source.trim() || (budget -= length + code.length) < 0) return [];
        const ids: number[] = [];
        for (const block of code) {
            if (block.content.length >= r.source.length &&
                ('\n' + block.content + '\n').includes('\n' + r.source + '\n')) ids.push(block.id);
        }
        return ids;
    });
    const after = new Array<number>(matches.length);
    let next = Infinity;
    for (let i = matches.length - 1; i >= 0; i--) {
        after[i] = next;
        if (matches[i].length === 1) next = matches[i][0];
    }
    let prev = -1;
    let invalid = false;
    ordered.forEach((region, i) => {
        const ids = matches[i];
        const candidates = ids.length === 1 ? ids : ids.filter(id => id >= prev && id <= after[i]);
        if (ids.length === 1) prev = ids[0];
        for (const index of region.indexes) {
            if (!owners[index]) { invalid = true; continue; }
            owners[index].add(candidates.length === 1 ? candidates[0] : -1);
        }
    });
    const unassigned: number[] = [];
    owners.forEach((ids, index) => {
        const [id] = ids;
        if (ids.size === 1 && id >= 0) blocks[id].outputIds.push(index);
        else unassigned.push(index);
    });
    return { unassigned, invalid };
}
