import axios from 'axios';

import i18n from '@/lib/i18n';
import userStore from '@/stores/user';

const ACCESS_TOKEN_KEY = 'X-Access-Token';
const AUTH_TOKEN_KEY = 'X-Authorization';
const ACCEPT_LANGUAGE_KEY = 'Accept-Language';

// 独立实例，请求头与 baseURL 与 request.ts 一致，但不挂全局响应拦截器。
// 还原页收到 401 时不能 logout()，也不能弹出带服务端 message 的全局 toast。
const instance = axios.create({
    baseURL: userStore.host
});

instance.interceptors.request.use(
    function (config) {
        config.baseURL = userStore.host;
        config.headers.setContentType('application/json');
        if (!config.headers.get(ACCESS_TOKEN_KEY) && userStore.accessToken) {
            config.headers.set(ACCESS_TOKEN_KEY, userStore.accessToken);
        }
        if (!config.headers.get(AUTH_TOKEN_KEY) && userStore.loginToken) {
            config.headers.set(AUTH_TOKEN_KEY, userStore.loginToken);
        }
        config.headers.set(ACCEPT_LANGUAGE_KEY, i18n.language);

        return config;
    },
    function (error) {
        return Promise.reject(error);
    }
);

export async function getRedactionReveal(token: string, signal?: AbortSignal): Promise<unknown> {
    const resp = await instance.get(`/redaction/reveal/${encodeURIComponent(token)}`, {
        signal
    });

    return resp.data?.data?.content;
}
