import type { ReaderView } from '../model/Document';

export type Request =
    | { type: 'ready' | 'refresh' }
    | { type: 'image' | 'copy'; id: number; revision: number };
export type Response =
    | { type: 'document'; view: ReaderView; revision: number }
    | { type: 'image'; id: number; uri: string; revision: number }
    | { type: 'copied'; id: number; revision: number }
    | { type: 'notice' | 'error'; text: string };

export function isRequest(value: unknown): value is Request {
    if (!value || typeof value !== 'object') return false;
    const { type, id, revision } = value as Record<string, unknown>;
    if (type === 'ready' || type === 'refresh') return true;
    return (type === 'copy' || type === 'image') && typeof id === 'number' &&
        Number.isSafeInteger(id) && id >= 0 && Number.isSafeInteger(revision);
}
