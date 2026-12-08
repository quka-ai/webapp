import { Button, Chip, Textarea } from '@heroui/react';
import axios from 'axios';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { useSnapshot } from 'valtio';

import { appendUserMessage, applyPiPublication, createTranscript, markBlockStatus, type PiBlock, type PiTranscript } from './reduce';

import { abortPiSession, createPiSession, piSessionChannel, promptPiSession } from '@/apis/pi';
import Markdown from '@/components/markdown';
import socketStore, { CONNECTION_OK, watchChannel } from '@/stores/socket';
import spaceStore, { setCurrentSelectedSpace } from '@/stores/space';
import userStore from '@/stores/user';
import { ToolStatus } from '@/types/chat';

function acceptancePrompt(now = new Date()): string {
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const date = `${now.getFullYear()}${month}${day}`;
    return `在当前空间用 search_knowledge 或 get_knowledge 读一条已有记忆，确认空间后，再用 create_knowledge 写一条短记忆。标题以 pi-mvp-${date}- 开头，正文写明这是服务端 Pi 试验写入、不要写入宿主机文件。写完后用一句话回复标题和结果。`;
}

function readActionError(error: unknown): string {
    if (axios.isAxiosError(error)) {
        const data = error.response?.data as { message?: string; meta?: { message?: string } } | undefined;
        return data?.meta?.message || data?.message || error.message;
    }
    if (error instanceof Error) {
        return error.message;
    }
    return String(error);
}

function formatSubscribeError(error: unknown): string {
    if (error == null) {
        return 'subscribe failed';
    }
    if (typeof error === 'string') {
        return error;
    }
    const record = error as { code?: number; message?: string; error?: { code?: number; message?: string } };
    const inner = record.error ?? record;
    const code = inner.code ?? record.code;
    const message = inner.message ?? record.message;
    if (code || message) {
        return `${message || 'subscribe failed'}${code ? ` (${code})` : ''}`;
    }
    try {
        const text = JSON.stringify(error);
        if (text && text !== '{}') {
            return text;
        }
    } catch {
        // 循环结构时退回字符串。
    }
    return String(error);
}

export default function PiTrial() {
    const { t } = useTranslation('pi-trial');
    const { spaceID = '' } = useParams();
    const navigate = useNavigate();
    const { connectionStatus, subscribe } = useSnapshot(socketStore);
    const { spaces } = useSnapshot(spaceStore);
    const { host } = useSnapshot(userStore);
    const connected = connectionStatus === CONNECTION_OK;

    const [piSessionID, setPiSessionID] = useState('');
    const [subscribeState, setSubscribeState] = useState<'idle' | 'subscribing' | 'subscribed' | 'error'>('idle');
    const [subscribeError, setSubscribeError] = useState('');
    const [creating, setCreating] = useState(false);
    const [turnBusy, setTurnBusy] = useState(false);
    const [aborting, setAborting] = useState(false);
    const [actionError, setActionError] = useState('');
    const [draft, setDraft] = useState(acceptancePrompt);
    const [transcript, setTranscript] = useState<PiTranscript>(() => createTranscript());
    const transcriptRef = useRef(transcript);
    const scrollerRef = useRef<HTMLDivElement>(null);

    const spaceTitle = useMemo(() => spaces.find(space => space.space_id === spaceID)?.title || '', [spaces, spaceID]);
    const channel = spaceID && piSessionID ? piSessionChannel(spaceID, piSessionID) : '';
    const endpoint = host ? host.replace('http://', 'ws://').replace('https://', 'wss://') + '/connect' : '';
    const canSend = Boolean(spaceID) && connected && subscribeState === 'subscribed' && Boolean(piSessionID) && !turnBusy && draft.trim().length > 0;

    useEffect(() => {
        if (spaceID) {
            setCurrentSelectedSpace(spaceID);
        }
    }, [spaceID]);

    useEffect(() => {
        transcriptRef.current = transcript;
    }, [transcript]);

    useEffect(() => {
        scrollerRef.current?.scrollTo({ top: scrollerRef.current.scrollHeight });
    }, [transcript]);

    const replaceTranscript = useCallback((next: PiTranscript) => {
        transcriptRef.current = next;
        setTranscript(next);
    }, []);

    useEffect(() => {
        if (!connected || !subscribe || !spaceID || !piSessionID) {
            setSubscribeState('idle');
            return;
        }

        let channelName = '';
        try {
            channelName = piSessionChannel(spaceID, piSessionID);
        } catch (error) {
            setSubscribeState('error');
            setSubscribeError(readActionError(error));
            return;
        }

        setSubscribeState('subscribing');
        setSubscribeError('');
        let stopWatch = () => {};
        let unsubscribe = () => {};
        try {
            stopWatch = watchChannel(channelName, {
                onSubscribed: () => {
                    setSubscribeState('subscribed');
                    setSubscribeError('');
                },
                onError: error => {
                    setSubscribeState('error');
                    setSubscribeError(formatSubscribeError(error));
                }
            });
            unsubscribe = subscribe([channelName], msg => {
                const result = applyPiPublication(transcriptRef.current, {
                    subject: msg.data.subject,
                    type: msg.data.type,
                    data: msg.data.data
                });
                transcriptRef.current = result.transcript;
                setTranscript(result.transcript);
                if (result.assistantTerminal) {
                    setTurnBusy(false);
                }
            });
        } catch (error) {
            setSubscribeState('error');
            setSubscribeError(readActionError(error));
        }

        return () => {
            stopWatch();
            try {
                unsubscribe();
            } catch {
                // 连接已经断开时，取消订阅没有可操作的客户端。
            }
        };
    }, [connected, subscribe, spaceID, piSessionID]);

    const onCreate = useCallback(async () => {
        if (!spaceID || !connected || creating) {
            return;
        }
        setCreating(true);
        setActionError('');
        setSubscribeError('');
        try {
            const id = await createPiSession(spaceID);
            replaceTranscript(createTranscript());
            setTurnBusy(false);
            setPiSessionID(id);
        } catch (error) {
            setActionError(readActionError(error));
        } finally {
            setCreating(false);
        }
    }, [spaceID, connected, creating, replaceTranscript]);

    const onSend = useCallback(async () => {
        const text = draft.trim();
        if (!spaceID || !piSessionID || !canSend) {
            return;
        }
        const appended = appendUserMessage(transcriptRef.current, text);
        replaceTranscript(appended.transcript);
        setTurnBusy(true);
        setActionError('');
        try {
            await promptPiSession(spaceID, piSessionID, text);
        } catch (error) {
            replaceTranscript(markBlockStatus(transcriptRef.current, appended.key, 'failed'));
            setTurnBusy(false);
            setActionError(readActionError(error));
        }
    }, [canSend, draft, piSessionID, replaceTranscript, spaceID]);

    const onAbort = useCallback(async () => {
        if (!spaceID || !piSessionID || aborting) {
            return;
        }
        setAborting(true);
        setActionError('');
        try {
            await abortPiSession(spaceID, piSessionID);
            setTurnBusy(false);
        } catch (error) {
            setActionError(readActionError(error));
        } finally {
            setAborting(false);
        }
    }, [aborting, piSessionID, spaceID]);

    const blockReason = !connected ? t('needConnection') : !piSessionID ? t('needSession') : subscribeState !== 'subscribed' ? t('needSubscribe') : '';

    return (
        <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
                <header className="flex flex-col gap-2">
                    <h1 className="text-xl font-semibold text-default-foreground">{t('title')}</h1>
                    <p className="text-small text-default-500">{t('scope')}</p>
                </header>

                <section className="flex flex-col gap-2 rounded-large border border-default-200 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-small text-default-500">{t('space')}</span>
                        <Chip size="sm" variant="flat">
                            {spaceTitle || spaceID || '-'}
                        </Chip>
                        <span className="font-mono text-tiny text-default-400">{spaceID || '-'}</span>
                    </div>
                    <p className="text-tiny text-default-400">{t('spaceHint')}</p>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-small text-default-500">{t('connection')}</span>
                        <Chip color={connected ? 'success' : 'danger'} size="sm" variant="flat">
                            {connected ? t('connected') : t('disconnected')}
                        </Chip>
                        <span className="font-mono text-tiny text-default-400">{endpoint}</span>
                    </div>
                </section>

                <section className="flex flex-col gap-3 rounded-large border border-default-200 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <Button color="primary" isDisabled={!spaceID || !connected} isLoading={creating} onPress={onCreate}>
                            {t('create')}
                        </Button>
                        <Chip color={subscribeState === 'subscribed' ? 'success' : subscribeState === 'error' ? 'danger' : 'default'} size="sm" variant="flat">
                            {t(subscribeState === 'subscribed' ? 'subscribed' : subscribeState === 'subscribing' ? 'subscribing' : subscribeState === 'error' ? 'subscribeFailed' : 'subscribeIdle')}
                        </Chip>
                    </div>
                    <div className="flex flex-col gap-1 text-small">
                        <span className="text-default-500">{t('session')}</span>
                        <span className="break-all font-mono text-tiny">{piSessionID || '-'}</span>
                    </div>
                    <div className="flex flex-col gap-1 text-small">
                        <span className="text-default-500">{t('channel')}</span>
                        <span className="break-all font-mono text-tiny">{channel || '-'}</span>
                    </div>
                    {subscribeError ? <p className="text-small text-danger">{subscribeError}</p> : null}
                </section>

                <section ref={scrollerRef} className="flex min-h-48 flex-1 flex-col gap-3 overflow-y-auto rounded-large border border-default-200 p-3">
                    {transcript.blocks.length === 0 ? <p className="text-small text-default-400">{t('empty')}</p> : null}
                    {transcript.blocks.map(block => (
                        <PiBubble key={block.key} block={block} />
                    ))}
                </section>

                <section className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-large border border-default-200 p-3">
                    <span className="text-small text-default-500">{t('events')}</span>
                    {transcript.traces.length === 0 ? <p className="text-tiny text-default-400">-</p> : null}
                    {transcript.traces.map(trace => (
                        <p key={trace.seq} className="font-mono text-tiny text-default-600">
                            {`#${trace.seq} type ${trace.eventType}`}
                            {trace.detail ? ` · ${trace.detail}` : ''}
                            {trace.ignored ? ` · ${t('ignored')}` : ''}
                        </p>
                    ))}
                </section>

                <section className="flex flex-col gap-2">
                    <Textarea aria-label={t('promptLabel')} label={t('promptLabel')} minRows={4} value={draft} onValueChange={setDraft} />
                    <p className="text-tiny text-default-400">{t('toolNote')}</p>
                    <p className="text-tiny text-default-400">{t('noFileWrite')}</p>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button color="primary" isDisabled={!canSend} isLoading={turnBusy} onPress={onSend}>
                            {t('send')}
                        </Button>
                        <Button color="danger" isDisabled={!connected || !piSessionID || !turnBusy} isLoading={aborting} variant="flat" onPress={onAbort}>
                            {t('abort')}
                        </Button>
                        <Button variant="light" onPress={() => navigate(`/dashboard/${spaceID}/knowledge`)}>
                            {t('openKnowledge')}
                        </Button>
                    </div>
                    {blockReason ? <p className="text-tiny text-warning">{blockReason}</p> : null}
                    {actionError ? <p className="text-small text-danger">{actionError}</p> : null}
                </section>
            </div>
        </div>
    );
}

function PiBubble({ block }: { block: PiBlock }) {
    const { t } = useTranslation('pi-trial');
    const failed = block.status === 'failed';
    const title = block.role === 'user' ? t('you') : block.role === 'tool' ? block.toolName || t('tool') : t('assistant');

    return (
        <article className={`flex flex-col gap-1 rounded-medium px-3 py-2 ${failed ? 'border border-danger-200 bg-danger-50' : 'bg-default-100'}`}>
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-tiny font-medium text-default-500">{title}</span>
                {block.role === 'tool' ? (
                    <Chip size="sm" variant="flat">
                        {toolStatusText(block.toolStatus, t)}
                    </Chip>
                ) : null}
                {block.role === 'assistant' ? <span className="text-tiny text-default-400">{t('deltas', { count: block.deltaCount ?? 0 })}</span> : null}
                {block.status === 'success' && block.role !== 'user' ? <span className="text-tiny text-success">{t('done')}</span> : null}
                {failed ? <span className="text-tiny text-danger">{t('failed')}</span> : null}
            </div>
            {block.role === 'assistant' && block.text ? (
                <Markdown className="text-small">{block.text}</Markdown>
            ) : (
                <p className="whitespace-pre-wrap break-words text-small text-default-700">{block.text || (block.status === 'continue' ? '…' : '')}</p>
            )}
        </article>
    );
}

function toolStatusText(status: ToolStatus | undefined, t: (key: string) => string): string {
    if (status === ToolStatus.TOOL_STATUS_SUCCESS) {
        return t('success');
    }
    if (status === ToolStatus.TOOL_STATUS_FAILED) {
        return t('failed');
    }
    return t('running');
}
