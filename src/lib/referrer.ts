import { useEffect, useLayoutEffect, useRef } from 'react';

export function useLoginRedirectReferrer(enabled: boolean) {
    const owned = useRef(false);

    if (enabled && typeof document !== 'undefined') {
        let meta = document.head.querySelector('meta[name="referrer"]');

        if (!(meta instanceof HTMLMetaElement)) {
            meta = document.createElement('meta');
            meta.setAttribute('name', 'referrer');
            document.head.appendChild(meta);
            owned.current = true;
        }

        meta.setAttribute('content', 'no-referrer');
    }

    useLayoutEffect(() => {
        if (!enabled) {
            return;
        }

        return () => {
            const meta = document.head.querySelector('meta[name="referrer"]');

            if (owned.current && meta) {
                meta.remove();
                owned.current = false;
            }
        };
    }, [enabled]);
}

export function useNoReferrer(enabled = true) {
    useEffect(() => {
        if (!enabled) {
            return;
        }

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
    }, [enabled]);
}
