import { tr } from '../../l10n';
const MiB = 1024 * 1024;
export const limits = {
    file: 100 * MiB, count: 4096, total: 256 * MiB, xml: 128 * MiB,
    image: 32 * MiB, pixels: 40_000_000, depth: 128, nodes: 250_000
};

export function safeName(path: string): string {
    if (!path || /[\\:\x00-\x1f]/.test(path) || path.split('/').some(p => !p || p === '.' || p === '..')) {
        throw new Error(tr('Invalid package part path.'));
    }
    return path;
}

export function readPng(uri: string) {
    const prefix = 'data:image/png;base64,';
    if (!uri.startsWith(prefix) || uri.length > prefix.length + 4 * Math.ceil(limits.image / 3)) return;
    const encoded = uri.slice(prefix.length);
    if (encoded.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded)) return;
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length < 45 || bytes.length > limits.image ||
        bytes.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
        bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1', 12, 16) !== 'IHDR' ||
        bytes.toString('latin1', bytes.length - 8, bytes.length - 4) !== 'IEND') return;
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    if (!width || !height || width * height > limits.pixels) return;
    return { width, height };
}
