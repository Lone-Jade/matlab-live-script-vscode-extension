import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { TypeScriptMlxCodec } from '../mlx/codec/TypeScriptMlxCodec';
import { limits } from '../mlx/validation/PackageValidator';
import { toView, type ParsedDocument } from '../../shared/model/Document';
import { isRequest, type Response } from '../../shared/protocol/EditorMessages';

class MlxReadonlyDocument implements vscode.CustomDocument {
    private readonly updates = new vscode.EventEmitter<Response>();
    readonly onChange = this.updates.event;
    private active?: Promise<void>;
    private snapshot?: ParsedDocument;
    private revision = 0;
    private closed = false;
    private message?: Response;

    constructor(readonly uri: vscode.Uri) {}

    private async load() {
        try {
            const stat = await vscode.workspace.fs.stat(this.uri);
            if (stat.size > limits.file) throw new Error('文件超过 100 MB，请在 MATLAB 中打开。');
            const bytes = await vscode.workspace.fs.readFile(this.uri);
            const doc = await new TypeScriptMlxCodec().readPackage(bytes);
            if (this.closed) return;
            this.snapshot = doc;
            this.message = { type: 'document', view: toView(doc), revision: ++this.revision };
        } catch (error) {
            if (this.closed) return;
            this.snapshot = undefined;
            this.message = { type: 'error', text: error instanceof Error ?
                error.message.slice(0, 240) : '文件读取失败' };
        }
        this.updates.fire(this.message);
    }

    private refresh() {
        this.active ??= this.load().finally(() => { this.active = undefined; });
        return this.active;
    }

    async receive(input: unknown, send: (message: Response) => void) {
        if (this.closed || !isRequest(input)) return;
        if (input.type === 'ready') {
            if (this.message) send(this.message);
            else await this.refresh();
        } else if (input.type === 'refresh') {
            await this.refresh();
        } else if ('revision' in input && input.revision === this.revision && this.snapshot) {
            const { id, revision } = input;
            if (input.type === 'image') {
                const uri = this.snapshot.images.get(id);
                if (uri) send({ type: 'image', id, uri, revision });
            } else {
                const block = this.snapshot.blocks[id];
                if (block?.kind !== 'code') return;
                try {
                    await vscode.env.clipboard.writeText(block.content);
                    send({ type: 'copied', id, revision });
                } catch { send({ type: 'notice', text: '剪贴板不可用，请选中代码手动复制。' }); }
            }
        }
    }

    dispose() {
        this.closed = true;
        this.updates.dispose();
        this.snapshot = undefined;
        this.message = undefined;
    }
}

export class MlxEditorProvider implements vscode.CustomReadonlyEditorProvider<MlxReadonlyDocument> {
    constructor(private readonly extensionUri: vscode.Uri) {}

    openCustomDocument(uri: vscode.Uri) { return new MlxReadonlyDocument(uri); }

    resolveCustomEditor(doc: MlxReadonlyDocument, panel: vscode.WebviewPanel) {
        const web = panel.webview;
        const root = vscode.Uri.joinPath(this.extensionUri, 'dist', 'web');
        web.options = { enableScripts: true, localResourceRoots: [root] };
        const asset = (name: string) => web.asWebviewUri(vscode.Uri.joinPath(root, name));
        const nonce = randomBytes(24).toString('base64');
        const send = (message: Response) => { void web.postMessage(message); };
        const changes = doc.onChange(send);
        const messages = web.onDidReceiveMessage(input => doc.receive(input, send));
        panel.onDidDispose(() => { changes.dispose(); messages.dispose(); });
        web.html = `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${web.cspSource} 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('reader.css')}">
<title>MATLAB Live Script Reader</title></head>
<body><div id="root" data-nonce="${nonce}">正在读取 Live Script…</div>
<script nonce="${nonce}" src="${asset('reader.js')}"></script></body></html>`;
    }
}
