import { expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import type * as vscode from 'vscode';
import { MlxEditorProvider } from '../../src/editor/MlxEditorProvider';
import { W } from '../../src/mlx/parser/Xml';
import type { Response } from '../../shared/protocol/EditorMessages';

const mocks = vi.hoisted(() => ({
    copy: vi.fn(), read: vi.fn(), stat: vi.fn(async () => ({ size: 1000 }))
}));
vi.mock('vscode', () => ({
    workspace: { fs: { stat: mocks.stat, readFile: mocks.read } },
    env: { clipboard: { writeText: mocks.copy } },
    EventEmitter: class {
        listeners = new Set<(message: Response) => void>();
        event = (listen: (message: Response) => void) => this.listeners.add(listen);
        fire(message: Response) { for (const listen of this.listeners) listen(message); }
        dispose() { this.listeners.clear(); }
    }
}));

it('分屏共享快照、复制来自宿主的代码、拒绝过期或伪造的请求', async () => {
    const uri = {} as vscode.Uri;
    const doc = new MlxEditorProvider(uri).openCustomDocument(uri);
    const view = vi.fn();
    const other = vi.fn();
    doc.onChange(view);
    doc.onChange(other);
    const bytes = zipSync({
        '[Content_Types].xml': strToU8('<Types/>'),
        '_rels/.rels': strToU8('<Relationships><Relationship Target="a.xml" Type="http://schemas.mathworks.com/matlab/code/2013/relationships/document"/></Relationships>'),
        'a.xml': strToU8('<w:document xmlns:w="' + W + '"><w:body><w:p><w:pPr><w:pStyle w:val="code"/></w:pPr><w:r><w:t>a = 1;</w:t></w:r></w:p></w:body></w:document>')
    });
    mocks.read.mockResolvedValue(bytes);
    await Promise.all([doc.receive({type:'ready'}, view), doc.receive({type:'ready'}, other)]);
    expect(mocks.read).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledWith(expect.objectContaining({type:'document',revision:1}));
    await doc.receive({type:'copy', revision:1, id:0, text:'forged'}, view);
    expect(mocks.copy).toHaveBeenCalledWith('a = 1;');
    await doc.receive({type:'refresh'}, view);
    expect(other).toHaveBeenCalledWith(expect.objectContaining({type:'document',revision:2}));
    await doc.receive({type:'copy', revision:1, id:0}, view);
    await doc.receive({type:'copy', revision:2, id:1}, view);
    await doc.receive({type:'execute', text:'invalid'}, view);
    mocks.read.mockResolvedValueOnce(strToU8('corrupt'));
    await doc.receive({type:'refresh'}, view);
    expect(view).toHaveBeenCalledWith(expect.objectContaining({type:'error'}));
    doc.dispose();
    await doc.receive({type:'ready'}, view);
    expect(mocks.read).toHaveBeenCalledTimes(3);
    expect(mocks.copy).toHaveBeenCalledTimes(1);
});
