import { tr } from '../../l10n';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';
import { limits, safeName } from '../validation/PackageValidator';

export class OpcPackage {
    private total = 0;
    readonly entries = new Map<string, Entry>();
    private constructor(private zip: ZipFile) {}

    static async open(bytes: Uint8Array): Promise<OpcPackage> {
        if (bytes.byteLength > limits.file) throw new Error(tr('Cannot preview files over 100 MB.'));
        const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const zip = await new Promise<ZipFile>((resolve, reject) => {
            fromBuffer(data, { lazyEntries: true, strictFileNames: true, validateEntrySizes: true },
                (err, archive) => err ? reject(new Error(tr('Cannot read the ZIP archive. Check that the file is complete.'))) : resolve(archive!));
        });
        const pkg = new OpcPackage(zip);
        try {
            if (zip.entryCount > limits.count) throw new Error(tr('Too many ZIP entries.'));
            await new Promise<void>((resolve, reject) => {
                let size = 0;
                zip.on('error', reject);
                zip.on('end', resolve);
                zip.on('entry', (entry: Entry) => {
                    try {
                        const path = safeName(entry.fileName.replace(/\/$/, ''));
                        if (pkg.entries.has(path)) throw new Error(tr('Duplicate ZIP entry.'));
                        if (entry.isEncrypted()) throw new Error(tr('Encrypted ZIP entries are not supported.'));
                        size += entry.uncompressedSize;
                        if (size > limits.total) throw new Error(tr('Uncompressed content exceeds 256 MB.'));
                        if (/\.(xml|rels)$/i.test(path) && entry.uncompressedSize > limits.xml)
                            throw new Error(tr('An XML part exceeds 128 MB.'));
                        if (entry.uncompressedSize > Math.max(1, entry.compressedSize) * 1000)
                            throw new Error(tr('Abnormal ZIP compression ratio.'));
                        pkg.entries.set(path, entry);
                        zip.readEntry();
                    } catch (error) { reject(error); }
                });
                zip.readEntry();
            });
            return pkg;
        } catch (error) {
            zip.close();
            throw error;
        }
    }

    async xml(path: string): Promise<string> {
        return new TextDecoder('utf-8', { fatal: true }).decode(await this.bytes(path));
    }

    async bytes(path: string): Promise<Buffer> {
        const entry = this.entries.get(path);
        if (!entry) throw new Error(tr('Missing package part · {0}',path));
        if (entry.uncompressedSize > limits.xml) throw new Error(tr('XML part too large.'));
        const stream = await new Promise<import('node:stream').Readable>((resolve, reject) =>
            this.zip.openReadStream(entry, (error, reader) => error ? reject(error) : resolve(reader!)));
        let size = 0;
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
            this.total += chunk.length;
            size += chunk.length;
            if (size > limits.xml || this.total > limits.total) throw new Error(tr('Uncompressed data exceeds the limit.'));
            chunks.push(chunk);
        }
        if (size !== entry.uncompressedSize) throw new Error(tr('Uncompressed length mismatch.'));
        return Buffer.concat(chunks, size);
    }

    close() { this.zip.close(); }
}
