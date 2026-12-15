import { fromBuffer, type Entry, type ZipFile } from 'yauzl';
import { limits, safeName } from '../validation/PackageValidator';

export class OpcPackage {
    private total = 0;
    readonly entries = new Map<string, Entry>();
    private constructor(private zip: ZipFile) {}

    static async open(bytes: Uint8Array): Promise<OpcPackage> {
        if (bytes.byteLength > limits.file) throw new Error('文件超过 100 MB，无法预览');
        const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const zip = await new Promise<ZipFile>((resolve, reject) => {
            fromBuffer(data, { lazyEntries: true, strictFileNames: true, validateEntrySizes: true },
                (err, archive) => err ? reject(new Error('无法读取 ZIP，请检查文件是否完整')) : resolve(archive!));
        });
        const pkg = new OpcPackage(zip);
        try {
            if (zip.entryCount > limits.count) throw new Error('ZIP 部件过多');
            await new Promise<void>((resolve, reject) => {
                let size = 0;
                zip.on('error', reject);
                zip.on('end', resolve);
                zip.on('entry', (entry: Entry) => {
                    try {
                        const path = safeName(entry.fileName.replace(/\/$/, ''));
                        if (pkg.entries.has(path)) throw new Error('ZIP 部件名称重复');
                        if (entry.isEncrypted()) throw new Error('不支持加密的 ZIP 部件');
                        size += entry.uncompressedSize;
                        if (size > limits.total) throw new Error('解压后内容超过 256 MB');
                        if (/\.(xml|rels)$/i.test(path) && entry.uncompressedSize > limits.xml)
                            throw new Error('XML 部件超过 128 MB');
                        if (entry.uncompressedSize > Math.max(1, entry.compressedSize) * 1000)
                            throw new Error('ZIP 部件压缩比异常');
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
        if (!entry) throw new Error('缺少包内部件 ' + path);
        if (entry.uncompressedSize > limits.xml) throw new Error('XML 部件过大');
        const stream = await new Promise<import('node:stream').Readable>((resolve, reject) =>
            this.zip.openReadStream(entry, (error, reader) => error ? reject(error) : resolve(reader!)));
        let size = 0;
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
            this.total += chunk.length;
            size += chunk.length;
            if (size > limits.xml || this.total > limits.total) throw new Error('实际解压大小超过限制');
            chunks.push(chunk);
        }
        if (size !== entry.uncompressedSize) throw new Error('解压长度不符');
        return Buffer.concat(chunks, size);
    }

    close() { this.zip.close(); }
}
