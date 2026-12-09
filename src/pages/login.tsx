import { Button, Divider, Input, Link } from '@heroui/react';
import { Icon } from '@iconify/react';
import { AxiosError } from 'axios';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSnapshot } from 'valtio';

import { Login, LoginWithAccessToken } from '@/apis/user';
import { LogoIcon, Name } from '@/components/logo';
import { toast } from '@/hooks/use-toast';
import { discardMemoryLoginRedirect, resolveLoginRedirect } from '@/lib/login-redirect';
import { useLoginRedirectReferrer } from '@/lib/referrer';
import { md5, processAvatarUrl } from '@/lib/utils';
import SignUp from '@/pages/signup';
import { buildTower } from '@/stores/socket';
import { setCurrentSelectedSpace, setUserSpaces } from '@/stores/space';
import userStore, { setHost, setUserAccessToken, setUserInfo, setUserLoginToken } from '@/stores/user';

export default function Component() {
    const [mode, setMode] = useState('login');
    const [searchParams] = useSearchParams();
    const hasRedirect = searchParams.has('redirect');

    useLoginRedirectReferrer(hasRedirect);

    const icpCode = import.meta.env.VITE_ICP_CODE;
    const icpLink = import.meta.env.VITE_ICP_LINK || '#';

    return (
        <div
            className="flex h-screen w-screen items-center justify-end overflow-hidden bg-content1 p-2 sm:p-4 lg:p-8"
            style={{
                backgroundImage: hasRedirect ? undefined : 'url(https://nextuipro.nyc3.cdn.digitaloceanspaces.com/components-images/black-background-texture.jpeg)',
                backgroundSize: 'cover',
                backgroundPosition: 'center'
            }}
        >
            {/* Brand Logo */}
            <div className="absolute left-10 top-10">
                <div className="flex items-center gap-2">
                    <LogoIcon className="text-white" size={34} />
                    <p className="font-medium text-white">{Name}</p>
                </div>
            </div>

            {/* Testimonial */}
            <div className="absolute bottom-4 left-10 hidden md:block flex flex-col">
                <div className="text-center text-tiny text-default-400 md:text-start">
                    &copy; 2025 {Name}. All rights reserved.{' '}
                    {icpCode && (
                        <a href={icpLink} target="_blank" rel="noreferrer">
                            {icpCode}
                        </a>
                    )}
                </div>
            </div>
            {mode === 'login' ? <LoginComponent changeMode={v => setMode(v)} /> : <SignUp changeMode={v => setMode(v)} />}
        </div>
    );
}

const LoginComponent = memo(function LoginComponent({ changeMode }: { changeMode: (v: any) => void }) {
    const { t } = useTranslation();
    const [isVisible, setIsVisible] = useState(false);
    const [useTokenLogin, setUseTokenLogin] = useState(false);
    const [accessToken, setAccessToken] = useState('');
    const [accessTokenInvalid, setInvalidAccessToken] = useState<{ isInvalid: boolean; message: string }>({
        isInvalid: false,
        message: ''
    });

    const { host } = useSnapshot(userStore);

    const [hostURL, setHostURL] = useState(host);
    const [hostURLInvalid, setInvalidHostURL] = useState<{ isInvalid: boolean; message: string }>({
        isInvalid: false,
        message: ''
    });

    const [isLoading, setLoading] = useState(false);

    const toggleVisibility = () => setIsVisible(!isVisible);

    const setAccessTokenFunc = useCallback(
        (at: string) => {
            if (accessTokenInvalid.isInvalid) {
                setInvalidAccessToken({
                    isInvalid: false,
                    message: ''
                });
            }

            setAccessToken(at);
        },
        [accessTokenInvalid]
    );

    const setHostURLFunc = useCallback(
        (at: string) => {
            if (hostURLInvalid.isInvalid) {
                setInvalidHostURL({
                    isInvalid: false,
                    message: ''
                });
            }

            setHostURL(at);
        },
        [hostURLInvalid]
    );

    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    function finishLogin() {
        const target = resolveLoginRedirect(searchParams) ?? '/dashboard';

        discardMemoryLoginRedirect();
        navigate(target, { replace: true });
    }

    // Clear all form states when switching login mode
    const toggleLoginMode = useCallback(() => {
        setUseTokenLogin(prev => !prev);
        setAccessToken('');
        setHostURL(host);
        setEmail('');
        setPassword('');
        setUseSelfHost(false);
    }, [host]);

    async function accessTokenLogin() {
        if (!accessToken) {
            setInvalidAccessToken({
                isInvalid: true,
                message: 'access token is required'
            });

            return;
        }
        setLoading(true);
        if (hostURL) {
            setHost(hostURL);
        } else {
            setHost(import.meta.env.VITE_BASE_URL);
        }

        try {
            const resp = await LoginWithAccessToken(accessToken);

            setCurrentSelectedSpace('');
            setUserSpaces([]);
            setUserAccessToken(accessToken);
            setUserInfo({
                userID: resp.user_id,
                avatar: processAvatarUrl(resp.avatar, resp.user_id, false),
                userName: resp.user_name,
                email: resp.email,
                planID: resp.plan_id,
                serviceMode: resp.service_mode,
                appid: resp.appid,
                systemRole: resp.system_role
            });

            buildTower(resp.user_id, resp.appid, accessToken, '', () => {
                console.log('socket connected');
            });

            finishLogin();
        } catch (e: any) {
            console.error(e);
        }
        setLoading(false);
    }

    const [useSelfHost, setUseSelfHost] = useState(false);

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    async function login() {
        setLoading(true);
        try {
            const resp = await Login(email, md5(password));

            setCurrentSelectedSpace('');
            setUserSpaces([]);
            setUserLoginToken(resp.token);
            setUserInfo({
                userID: resp.meta.user_id,
                avatar: resp.meta.avatar || '/image/default_avatar.png',
                userName: resp.meta.user_name,
                email: resp.meta.email,
                planID: resp.meta.plan_id,
                serviceMode: resp.meta.service_mode,
                appid: resp.meta.appid,
                systemRole: resp.meta.system_role
            });

            buildTower(resp.meta.user_id, resp.meta.appid, resp.token, 'authorization', () => {
                console.log('socket connected');
            });

            finishLogin();
        } catch (e: any) {
            e = e as AxiosError;
            if (e.response?.status === 403) {
                toast({
                    title: t('Notify'),
                    description: e.response.data.meta.message
                });
            }
            console.error(e);
        }
        setLoading(false);
    }

    return (
        <div className="flex w-full max-w-sm flex-col gap-4 rounded-large bg-content1 p-6 shadow-small">
            <p className="pb-2 text-xl font-medium">{t('LogIn')}</p>
            {!useTokenLogin ? (
                <form
                    className="flex flex-col gap-3"
                    onSubmit={e => {
                        e.preventDefault();
                        login();
                    }}
                >
                    <Input label={t('Email Address')} name="email" placeholder="Enter your email" type="email" variant="bordered" value={email} onValueChange={setEmail} />
                    <Input
                        endContent={
                            <button type="button" onClick={toggleVisibility}>
                                {isVisible ? (
                                    <Icon className="pointer-events-none text-2xl text-default-400" icon="solar:eye-closed-linear" />
                                ) : (
                                    <Icon className="pointer-events-none text-2xl text-default-400" icon="solar:eye-bold" />
                                )}
                            </button>
                        }
                        label={t('Password')}
                        name="password"
                        placeholder="Enter your password"
                        type={isVisible ? 'text' : 'password'}
                        variant="bordered"
                        value={password}
                        onValueChange={setPassword}
                    />
                    <div className="flex items-center justify-end px-1 py-2">
                        {/* <Checkbox name="remember" size="sm">
                                Remember me
                            </Checkbox> */}
                        <Link className="text-default-500" href="/forgot/password" size="sm">
                            {t('Forgot Password')}?
                        </Link>
                    </div>
                    <Button color="primary" type="submit" isLoading={isLoading}>
                        {t('LogIn')}
                    </Button>
                </form>
            ) : (
                <form
                    className="flex flex-col gap-3"
                    onSubmit={e => {
                        e.preventDefault();
                        accessTokenLogin();
                    }}
                >
                    <Input
                        label="Access Token"
                        name="accessToken"
                        placeholder="Enter your access-token"
                        isInvalid={accessTokenInvalid.isInvalid}
                        errorMessage={accessTokenInvalid.message}
                        variant="bordered"
                        value={accessToken}
                        autoComplete="off"
                        onValueChange={setAccessTokenFunc}
                    />
                    {useSelfHost ? (
                        <Input
                            isClearable
                            label="Host"
                            name="host"
                            placeholder="Enter your service host"
                            isInvalid={hostURLInvalid.isInvalid}
                            errorMessage={hostURLInvalid.message}
                            variant="bordered"
                            value={hostURL}
                            autoComplete="off"
                            onValueChange={setHostURLFunc}
                        />
                    ) : (
                        <Button
                            variant="bordered"
                            size="lg"
                            onPress={() => {
                                setUseSelfHost(e => !e);
                            }}
                        >
                            Use Self-Host
                        </Button>
                    )}

                    <Button color="primary" isLoading={isLoading} type="submit">
                        {t('LogIn')}
                    </Button>
                </form>
            )}
            <div className="flex items-center gap-4 py-2">
                <Divider className="flex-1" />
                <p className="shrink-0 text-tiny text-default-500">OR</p>
                <Divider className="flex-1" />
            </div>
            <div className="flex flex-col gap-2">
                <Button startContent={<Icon icon="bitcoin-icons:relay-filled" width={24} />} variant="bordered" onPress={toggleLoginMode}>
                    Continue with {useTokenLogin ? 'Email' : 'Access Token'}
                </Button>
                {/* <Button startContent={<Icon icon="flat-color-icons:google" width={24} />} variant="bordered">
                        Continue with Google
                    </Button>
                    <Button startContent={<Icon className="text-default-500" icon="fe:github" width={24} />} variant="bordered">
                        Continue with Github
                    </Button> */}
            </div>
            <p className="text-center text-small">
                {t('Need to create an account')}&nbsp;
                <span className="text-blue-500 cursor-pointer" onClick={() => changeMode('signup')} onKeyDown={() => changeMode('signup')}>
                    {t('SignUp')}
                </span>
            </p>
        </div>
    );
});
