import { Button, Spinner } from '@heroui/react';
import axios from 'axios';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { getRedactionReveal } from '@/apis/redaction';
import { setLoginRedirect } from '@/stores/event';
import { logout } from '@/stores/user';

type RevealPhase = 'loading' | 'success' | 'cannot-open' | 'relogin' | 'unavailable';

function isAborted(error: unknown): boolean {
    return axios.isCancel(error) || (axios.isAxiosError(error) && error.code === 'ERR_CANCELED');
}

function phaseFromError(error: unknown): RevealPhase {
    if (!axios.isAxiosError(error)) {
        return 'unavailable';
    }

    const status = error.response?.status;

    if (status === 401) {
        return 'relogin';
    }

    if (status === 403 || status === 404) {
        return 'cannot-open';
    }

    if (status === undefined || status >= 500) {
        return 'unavailable';
    }

    return 'cannot-open';
}

function useNoReferrer() {
    useEffect(() => {
        const existing = document.head.querySelector('meta[name="referrer"]');

        if (existing instanceof HTMLMetaElement) {
            const previous = existing.getAttribute('content');

            existing.setAttribute('content', 'no-referrer');

            return () => {
                if (previous === null) {
                    existing.removeAttribute('content');
                } else {
                    existing.setAttribute('content', previous);
                }
            };
        }

        const meta = document.createElement('meta');

        meta.setAttribute('name', 'referrer');
        meta.setAttribute('content', 'no-referrer');
        document.head.appendChild(meta);

        return () => {
            meta.remove();
        };
    }, []);
}

export default function RedactionReveal() {
    const { t } = useTranslation('redaction');
    const { revealToken } = useParams();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const [phase, setPhase] = useState<RevealPhase>('loading');
    const [content, setContent] = useState('');
    const [attempt, setAttempt] = useState(0);

    useNoReferrer();

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        setPhase('loading');
        setContent('');

        if (!revealToken) {
            setPhase('cannot-open');

            return () => {
                active = false;
                controller.abort();
                setContent('');
            };
        }

        getRedactionReveal(revealToken, controller.signal)
            .then(value => {
                if (!active) {
                    return;
                }

                if (typeof value === 'string' && value.length > 0) {
                    setContent(value);
                    setPhase('success');

                    return;
                }

                setPhase('cannot-open');
            })
            .catch(error => {
                if (!active || isAborted(error)) {
                    return;
                }

                setPhase(phaseFromError(error));
            });

        return () => {
            active = false;
            controller.abort();
            setContent('');
        };
    }, [revealToken, attempt]);

    function onRelogin() {
        logout();
        setLoginRedirect(pathname);
        navigate('/login');
    }

    function onRetry() {
        setAttempt(value => value + 1);
    }

    return (
        <section className="flex min-h-screen w-full items-center justify-center bg-content2 p-4">
            <div className="w-full max-w-3xl rounded-large bg-content1 p-6 shadow-small">
                {phase === 'loading' ? (
                    <div className="flex items-center justify-center py-16">
                        <Spinner size="lg" />
                    </div>
                ) : null}
                {phase === 'success' ? (
                    <div className="flex flex-col gap-4">
                        <h1 className="text-xl font-medium text-foreground">{t('title')}</h1>
                        <p className="text-sm text-default-500">{t('notice')}</p>
                        <div className="whitespace-pre-wrap break-words text-sm text-foreground">{content}</div>
                    </div>
                ) : null}
                {phase === 'cannot-open' ? <p className="text-sm text-foreground">{t('cannotOpen')}</p> : null}
                {phase === 'relogin' ? (
                    <div className="flex flex-col items-start gap-4">
                        <p className="text-sm text-foreground">{t('sessionExpired')}</p>
                        <Button color="primary" variant="flat" onPress={onRelogin}>
                            {t('signInAgain')}
                        </Button>
                    </div>
                ) : null}
                {phase === 'unavailable' ? (
                    <div className="flex flex-col items-start gap-4">
                        <p className="text-sm text-foreground">{t('unavailable')}</p>
                        <Button color="primary" variant="flat" onPress={onRetry}>
                            {t('retry')}
                        </Button>
                    </div>
                ) : null}
            </div>
        </section>
    );
}
