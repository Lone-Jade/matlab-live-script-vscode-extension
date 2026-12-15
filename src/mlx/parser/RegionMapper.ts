import type { Block, Region } from '../../../shared/model/Document';

// Regions use document line numbers. The output's lineNumbers may use a different origin.
// Unique source matches are anchors. Resolve repeats only when ordered anchors agree.
export function resolveRegions(blocks: Block[], regions: Region[], outputCount: number) {
    const code = blocks.filter(b => b.kind === 'code');
    const owners = Array.from({ length: outputCount }, () => new Set<number>());
    const ordered = [...regions].sort((a,b) => a.start - b.start || a.number - b.number);
    const length = code.reduce((total, b) => total + b.content.length, 0);
    let budget = 64 * 1024 * 1024;
    const matches = ordered.map(r => {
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
