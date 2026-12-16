import eventStore, { setLoginRedirect } from '@/stores/event';

const REDIRECT_TYPE = 'redaction_reveal';
const REVEAL_PATH = /^\/r\/([0-9a-fA-F]{32,})$/;

// 新增回跳类型时，另加类型值与该类型自己的路径白名单。
// 不要放宽 redaction_reveal，也不要让未知类型退回内存 loginRedirect。

export function buildLoginURL(pathname: string): string {
    if (!pathname.startsWith('/r/')) {
        return '/login';
    }

    return `/login?redirect=${encodeURIComponent(pathname)}&redirect_type=${REDIRECT_TYPE}`;
}

function hasForbiddenCharacter(value: string): boolean {
    if (value.includes('\\')) {
        return true;
    }

    for (let index = 0; index < value.length; index += 1) {
        const code = value.charCodeAt(index);

        if (code <= 0x1f || code === 0x7f || /\s/.test(value.charAt(index))) {
            return true;
        }
    }

    return false;
}

export function resolveLoginRedirect(params: URLSearchParams, origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin): string | null {
    if (params.getAll('redirect').length !== 1 || params.getAll('redirect_type').length !== 1) {
        return null;
    }

    if (params.get('redirect_type') !== REDIRECT_TYPE) {
        return null;
    }

    const raw = params.get('redirect');

    if (!raw || !raw.startsWith('/') || raw.charAt(1) === '/' || raw.charAt(1) === '\\' || hasForbiddenCharacter(raw)) {
        return null;
    }

    let url: URL;

    try {
        url = new URL(raw, origin);
    } catch {
        return null;
    }

    if (url.origin !== origin || url.search !== '' || url.hash !== '') {
        return null;
    }

    const match = url.pathname.match(REVEAL_PATH);

    if (!match || match[1].length % 2 !== 0) {
        return null;
    }

    return url.pathname;
}

export function discardMemoryLoginRedirect() {
    if (eventStore.loginRedirect) {
        setLoginRedirect('');
    }
}
