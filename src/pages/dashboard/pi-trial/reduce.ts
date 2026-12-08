import { EventType, ToolStatus } from '@/types/chat';

export type PiRole = 'user' | 'assistant' | 'tool';
export type PiStatus = 'continue' | 'success' | 'failed';

export interface PiBlock {
    key: string;
    role: PiRole;
    text: string;
    status: PiStatus;
    toolName?: string;
    toolStatus?: ToolStatus;
    deltaCount?: number;
}

export interface PiTrace {
    seq: number;
    eventType: number;
    detail: string;
    ignored: boolean;
}

export interface PiTranscript {
    blocks: PiBlock[];
    traces: PiTrace[];
    closed: string[];
    seq: number;
}

export interface PiFrame {
    subject?: string;
    type?: number | string;
    data?: unknown;
}

export interface PiApplyResult {
    transcript: PiTranscript;
    assistantTerminal: boolean;
}

const STREAM_SUBJECTS = new Set(['on_message', 'on_message_init']);
const TRACE_LIMIT = 200;

export function createTranscript(): PiTranscript {
    return { blocks: [], traces: [], closed: [], seq: 0 };
}

export function appendUserMessage(state: PiTranscript, text: string): { transcript: PiTranscript; key: string } {
    const key = `user:${state.seq + 1}`;
    return {
        key,
        transcript: {
            ...state,
            seq: state.seq + 1,
            blocks: [...state.blocks, { key, role: 'user', text, status: 'success' }]
        }
    };
}

export function markBlockStatus(state: PiTranscript, key: string, status: PiStatus): PiTranscript {
    return {
        ...state,
        blocks: state.blocks.map(block => (block.key === key ? { ...block, status } : block))
    };
}

export function parseEventType(type: number | string | undefined): number {
    if (typeof type === 'number' && Number.isFinite(type)) {
        return type;
    }
    if (typeof type === 'string' && type.trim() !== '') {
        const parsed = parseInt(type, 10);
        if (!Number.isNaN(parsed)) {
            return parsed;
        }
    }
    return EventType.EVENT_UNKNOWN;
}

export function applyPiPublication(state: PiTranscript, frame: PiFrame): PiApplyResult {
    if (frame.subject && !STREAM_SUBJECTS.has(frame.subject)) {
        return { transcript: state, assistantTerminal: false };
    }

    const eventType = parseEventType(frame.type);
    const data = asRecord(frame.data);
    const assistantTerminal = eventType === EventType.EVENT_ASSISTANT_DONE || eventType === EventType.EVENT_ASSISTANT_FAILED;

    if (!isStreamEvent(eventType)) {
        return {
            transcript: pushTrace(state, eventType, '', false),
            assistantTerminal: false
        };
    }

    const role: PiRole = eventType >= EventType.EVENT_TOOL_INIT ? 'tool' : 'assistant';
    const messageId = stringField(data, 'message_id', 'messageId');
    const key = resolveKey(state, role, messageId, eventType);
    const closed = state.closed.includes(key);
    const tool = readTool(data);
    const text = eventType >= EventType.EVENT_TOOL_INIT ? tool.content : readText(data);
    const detail = tool.name || text.slice(0, 80);
    const opensNextTurn =
        !messageId &&
        (eventType === EventType.EVENT_ASSISTANT_INIT ||
            eventType === EventType.EVENT_ASSISTANT_CONTINUE ||
            eventType === EventType.EVENT_ASSISTANT_DONE ||
            eventType === EventType.EVENT_ASSISTANT_FAILED ||
            eventType === EventType.EVENT_TOOL_INIT ||
            eventType === EventType.EVENT_TOOL_CONTINUE ||
            eventType === EventType.EVENT_TOOL_DONE ||
            eventType === EventType.EVENT_TOOL_FAILED);

    // 同一条 message id 在 DONE/FAILED 之后不再追加。没有 id 的下一轮则另开一块。
    if (closed && !opensNextTurn && eventType !== EventType.EVENT_ASSISTANT_INIT && eventType !== EventType.EVENT_TOOL_INIT) {
        return {
            transcript: pushTrace(state, eventType, detail, true),
            assistantTerminal
        };
    }

    const liveKey = closed ? `${role}:${messageId || 'turn'}#${state.seq + 1}` : key;
    let blocks = state.blocks;
    const existing = blocks.find(block => block.key === liveKey);

    if (!existing) {
        blocks = [
            ...blocks,
            {
                key: liveKey,
                role,
                text: eventType === EventType.EVENT_ASSISTANT_CONTINUE || eventType === EventType.EVENT_TOOL_CONTINUE ? '' : text,
                status: terminalStatus(eventType),
                toolName: tool.name || undefined,
                toolStatus: toolStatusFor(eventType, tool.status),
                deltaCount: eventType === EventType.EVENT_ASSISTANT_CONTINUE ? 1 : 0
            }
        ];
        if (eventType === EventType.EVENT_ASSISTANT_CONTINUE || eventType === EventType.EVENT_TOOL_CONTINUE) {
            blocks = blocks.map(block => (block.key === liveKey ? { ...block, text: mergeDelta('', text, readStartAt(data)) } : block));
        }
    } else {
        blocks = blocks.map(block => {
            if (block.key !== liveKey) {
                return block;
            }
            const next = { ...block };
            if (tool.name) {
                next.toolName = tool.name;
            }
            const nextToolStatus = toolStatusFor(eventType, tool.status);
            if (nextToolStatus !== undefined) {
                next.toolStatus = nextToolStatus;
            }
            if (eventType === EventType.EVENT_ASSISTANT_CONTINUE) {
                next.text = mergeDelta(block.text, text, readStartAt(data));
                next.deltaCount = (block.deltaCount ?? 0) + 1;
                next.status = 'continue';
            } else if (eventType === EventType.EVENT_TOOL_CONTINUE || eventType === EventType.EVENT_TOOL_INIT) {
                if (text) {
                    next.text = text;
                }
                if (eventType === EventType.EVENT_TOOL_CONTINUE) {
                    next.status = 'continue';
                }
            } else if (eventType === EventType.EVENT_ASSISTANT_DONE) {
                if (!block.text && text) {
                    next.text = text;
                }
                next.status = 'success';
            } else if (eventType === EventType.EVENT_ASSISTANT_FAILED) {
                if (text && !block.text.includes(text)) {
                    next.text = block.text ? `${block.text}\n${text}` : text;
                }
                next.status = 'failed';
            } else if (eventType === EventType.EVENT_TOOL_DONE || eventType === EventType.EVENT_TOOL_FAILED) {
                if (text) {
                    next.text = text;
                }
                next.status = eventType === EventType.EVENT_TOOL_DONE ? 'success' : 'failed';
            }
            return next;
        });
    }

    const shouldClose =
        eventType === EventType.EVENT_ASSISTANT_DONE || eventType === EventType.EVENT_ASSISTANT_FAILED || eventType === EventType.EVENT_TOOL_DONE || eventType === EventType.EVENT_TOOL_FAILED;

    const closedKeys = shouldClose && !state.closed.includes(liveKey) ? [...state.closed, liveKey] : state.closed;
    const traced = pushTrace({ ...state, blocks, closed: closedKeys }, eventType, detail, false);
    return { transcript: traced, assistantTerminal };
}

function isStreamEvent(eventType: number): boolean {
    return eventType >= EventType.EVENT_ASSISTANT_INIT && eventType <= EventType.EVENT_TOOL_FAILED;
}

function terminalStatus(eventType: number): PiStatus {
    if (eventType === EventType.EVENT_ASSISTANT_DONE || eventType === EventType.EVENT_TOOL_DONE) {
        return 'success';
    }
    if (eventType === EventType.EVENT_ASSISTANT_FAILED || eventType === EventType.EVENT_TOOL_FAILED) {
        return 'failed';
    }
    return 'continue';
}

function resolveKey(state: PiTranscript, role: PiRole, messageId: string, eventType: number): string {
    if (messageId) {
        const base = `${role}:${messageId}`;
        const existing = [...state.blocks].reverse().find(block => block.key === base || block.key.startsWith(`${base}#`));
        if (!existing) {
            return base;
        }
        if (existing.status === 'continue' && !state.closed.includes(existing.key)) {
            return existing.key;
        }
        if (eventType === EventType.EVENT_ASSISTANT_INIT || eventType === EventType.EVENT_TOOL_INIT) {
            return `${base}#${state.seq + 1}`;
        }
        return existing.key;
    }

    const open = [...state.blocks].reverse().find(block => block.role === role && block.status === 'continue' && !state.closed.includes(block.key));
    if (open) {
        return open.key;
    }
    return `${role}:pending`;
}

function mergeDelta(current: string, delta: string, startAt: number | undefined): string {
    if (!delta) {
        return current;
    }
    if (typeof startAt === 'number' && Number.isFinite(startAt) && startAt >= 0) {
        if (current.length === startAt) {
            return current + delta;
        }
        if (current.length > startAt && current.slice(startAt, startAt + delta.length) === delta) {
            return current;
        }
        if (current.length > startAt && delta.startsWith(current.slice(startAt))) {
            return current.slice(0, startAt) + delta;
        }
        if (delta.startsWith(current)) {
            return delta;
        }
        return current + delta;
    }
    if (current && (delta === current || delta.startsWith(current))) {
        return delta;
    }
    return current + delta;
}

function pushTrace(state: PiTranscript, eventType: number, detail: string, ignored: boolean): PiTranscript {
    const traces = [...state.traces, { seq: state.seq + 1, eventType, detail, ignored }];
    return {
        ...state,
        seq: state.seq + 1,
        traces: traces.length > TRACE_LIMIT ? traces.slice(traces.length - TRACE_LIMIT) : traces
    };
}

function readStartAt(data: Record<string, unknown>): number | undefined {
    const value = data.start_at ?? data.startAt;
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readText(data: Record<string, unknown>): string {
    if (typeof data.message === 'string') {
        return data.message;
    }
    if (isRecord(data.message) && typeof data.message.text === 'string') {
        return data.message.text;
    }
    const event = data.assistantMessageEvent;
    if (isRecord(event) && typeof event.delta === 'string') {
        return event.delta;
    }
    return stringField(data, 'text', 'delta', 'error', 'reason');
}

function readTool(data: Record<string, unknown>): { name: string; content: string; status?: number } {
    const tips = data.tool_tips ?? data.toolTips;
    const tip = Array.isArray(tips) ? tips[tips.length - 1] : tips;
    if (isRecord(tip)) {
        return {
            name: stringField(tip, 'tool_name', 'toolName', 'name'),
            content: stringField(tip, 'content'),
            status: typeof tip.status === 'number' ? tip.status : undefined
        };
    }
    const event = data.assistantMessageEvent;
    if (isRecord(event)) {
        const name = stringField(event, 'toolName', 'tool_name', 'name');
        if (name) {
            return { name, content: stringField(event, 'content', 'delta') };
        }
    }
    return {
        name: stringField(data, 'tool_name', 'toolName', 'name'),
        content: stringField(data, 'content')
    };
}

function toolStatusFor(eventType: number, status: number | undefined): ToolStatus | undefined {
    if (eventType === EventType.EVENT_TOOL_DONE) {
        return ToolStatus.TOOL_STATUS_SUCCESS;
    }
    if (eventType === EventType.EVENT_TOOL_FAILED) {
        return ToolStatus.TOOL_STATUS_FAILED;
    }
    if (eventType === EventType.EVENT_TOOL_INIT || eventType === EventType.EVENT_TOOL_CONTINUE) {
        return typeof status === 'number' ? (status as ToolStatus) : ToolStatus.TOOL_STATUS_RUNNING;
    }
    return undefined;
}

function stringField(data: Record<string, unknown>, ...keys: string[]): string {
    for (const key of keys) {
        const value = data[key];
        if (typeof value === 'string' && value.trim()) {
            return value;
        }
    }
    return '';
}

function asRecord(value: unknown): Record<string, unknown> {
    return isRecord(value) ? value : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
