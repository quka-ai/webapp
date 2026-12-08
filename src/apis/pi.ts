import instance from './request';

// 服务端 Pi 会话的 HTTP 上行。下行不在这里，试验页订阅 Centrifuge `/pi_session/{spaceID}/{piSessionID}`。
// 契约对齐 quka-ai feat/server-pi-websocket 的先失败测试：创建返回 data.pi_session_id，prompt 正文只有 message。
// 不传 space_id、模型密钥、宿主机路径，也不走站内 chat message。

function assertSegment(value: string, name: string) {
    if (!value || value.includes('/') || /[\u0000-\u001f]/.test(value)) {
        throw new Error(`invalid ${name}`);
    }
}

export function piSessionChannel(spaceID: string, piSessionID: string): string {
    assertSegment(spaceID, 'spaceID');
    assertSegment(piSessionID, 'piSessionID');
    return `/pi_session/${spaceID}/${piSessionID}`;
}

function readPiSessionID(payload: unknown): string {
    const id = (payload as { data?: { pi_session_id?: unknown } } | undefined)?.data?.pi_session_id;
    if (typeof id !== 'string') {
        throw new Error('missing pi_session_id');
    }
    assertSegment(id, 'piSessionID');
    return id;
}

export async function createPiSession(spaceID: string): Promise<string> {
    assertSegment(spaceID, 'spaceID');
    const resp = await instance.post(`/${encodeURIComponent(spaceID)}/pi/sessions`, {});
    return readPiSessionID(resp.data);
}

export async function promptPiSession(spaceID: string, piSessionID: string, message: string): Promise<void> {
    assertSegment(spaceID, 'spaceID');
    assertSegment(piSessionID, 'piSessionID');
    const body: { message: string } = { message };
    await instance.post(`/${encodeURIComponent(spaceID)}/pi/sessions/${encodeURIComponent(piSessionID)}/prompt`, body);
}

export async function abortPiSession(spaceID: string, piSessionID: string): Promise<void> {
    assertSegment(spaceID, 'spaceID');
    assertSegment(piSessionID, 'piSessionID');
    await instance.post(`/${encodeURIComponent(spaceID)}/pi/sessions/${encodeURIComponent(piSessionID)}/abort`, {});
}
