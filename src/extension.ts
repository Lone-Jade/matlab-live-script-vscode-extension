import * as vscode from 'vscode';
import { MlxEditorProvider } from './editor/MlxEditorProvider';

export function activate(context: vscode.ExtensionContext) {
    context.subscriptions.push(vscode.window.registerCustomEditorProvider(
        'matlabLiveScript.reader', new MlxEditorProvider(context.extensionUri),
        { supportsMultipleEditorsPerDocument: true }
    ));
}
