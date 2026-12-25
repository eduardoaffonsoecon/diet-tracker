import {
  Check,
  CircleAlert,
  Eye,
  EyeOff,
  Info,
  LockKeyhole,
  Mail,
  MailCheck,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { PASSWORD_MIN_LENGTH } from '../lib/auth.js';
import { APP_NAME } from '../lib/brand.js';
import { cx } from '../lib/cx.js';
import AppMark from './AppMark.jsx';
import { BUTTON } from './theme.js';
import { Card, Spinner } from './ui.jsx';

// Cada modo da tela: entrar, criar conta e pedir o e-mail de nova senha.
const MODES = {
  signin: {
    title: 'Entrar',
    lead: 'Use o e-mail e a senha da sua conta.',
    submit: 'Entrar',
    busy: 'Entrando…',
  },
  signup: {
    title: 'Criar conta',
    lead: 'A mesma conta vale no celular e no site.',
    submit: 'Criar conta',
    busy: 'Criando conta…',
  },
  reset: {
    title: 'Nova senha',
    lead: 'Digite o seu e-mail: enviamos um link para você criar outra senha.',
    submit: 'Enviar link',
    busy: 'Enviando…',
  },
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Primeiro problema do formulário: { field, message }, ou null se está tudo certo.
function validate(mode, { email, password, confirm }) {
  if (!email.trim()) return { field: 'email', message: 'Digite o seu e-mail.' };
  if (!EMAIL_PATTERN.test(email.trim())) {
    return { field: 'email', message: 'Este e-mail não parece válido. Confira e tente de novo.' };
  }
  if (mode === 'reset') return null;
  if (!password) return { field: 'password', message: 'Digite a sua senha.' };
  if (mode === 'signin') return null;
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { field: 'password', message: `A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.` };
  }
  if (!confirm) return { field: 'confirm', message: 'Digite a senha de novo para confirmar.' };
  if (confirm !== password) return { field: 'confirm', message: 'As duas senhas não são iguais.' };
  return null;
}

const subscribeOnline = (notify) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};
// O navegador diz que está sem rede? (não garante internet, mas basta para avisar)
const useOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine !== false);

const fieldClass = (invalid) =>
  cx(
    'h-13 w-full rounded-2xl border bg-white/5 pl-11 text-base text-zinc-50 transition-colors selection:bg-gold-400/35 focus:bg-white/7 motion-reduce:transition-none',
    // Preenchimento automático do navegador: mantém o campo escuro, com o texto claro.
    'autofill:shadow-[inset_0_0_0_1000px_var(--color-surface-raised)] autofill:[-webkit-text-fill-color:var(--color-zinc-50)]',
    invalid ? 'border-rose-400/70' : 'border-white/10 hover:border-white/20 focus:border-gold-400/60',
  );

// Campo com rótulo visível e ícone. `trailing` é o botão dentro do campo (mostrar a senha).
function Field({ id, label, Icon, invalid, describedBy, trailing, hint, inputRef, className, ...input }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block px-0.5 text-sm font-semibold text-zinc-200">
        {label}
      </label>
      <div className="relative">
        <Icon
          size={18}
          strokeWidth={2.2}
          aria-hidden
          className={cx(
            'pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2',
            invalid ? 'text-rose-300' : 'text-zinc-400',
          )}
        />
        <input
          id={id}
          ref={inputRef}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          className={cx(fieldClass(invalid), trailing ? 'pr-12' : 'pr-4', className)}
          {...input}
        />
        {trailing}
      </div>
      {hint}
    </div>
  );
}

// Tela de login, no lugar do app enquanto o login está ligado e ninguém entrou.
// `auth` é o login de src/cloud.js; `notice` explica por que a sessão anterior acabou, se foi o caso.
export default function LoginScreen({ auth, notice = null }) {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null); // { id, field, message }
  const [sentTo, setSentTo] = useState(null); // e-mail para onde o link de nova senha foi pedido
  const online = useOnline();
  const id = useId();
  const titleRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const confirmRef = useRef(null);
  const errorSeq = useRef(0);
  const focusTitle = useRef(false);

  const copy = MODES[mode];
  const titleId = `${id}-title`;
  const alertId = `${id}-alert`;
  const hintId = `${id}-password-hint`;
  const longEnough = password.length >= PASSWORD_MIN_LENGTH;

  // Título da aba do navegador; o brilho do fundo volta ao padrão (App.jsx o muda por aba).
  useEffect(() => {
    document.title = `${sentTo ? 'Confira o seu e-mail' : copy.title} · ${APP_NAME}`;
    delete document.documentElement.dataset.tab;
  }, [copy.title, sentTo]);

  // Ao trocar de modo, o foco vai para o título do cartão (o leitor de tela anuncia a mudança).
  useEffect(() => {
    if (!focusTitle.current) return;
    focusTitle.current = false;
    titleRef.current?.focus({ preventScroll: true });
  }, [mode, sentTo]);

  // Erro num campo: o foco vai para ele (a senha fica selecionada, pronta para ser redigitada).
  useEffect(() => {
    const input = { email: emailRef, password: passwordRef, confirm: confirmRef }[error?.field]?.current;
    if (!input) return;
    input.focus();
    if (error.field !== 'email') input.select?.();
  }, [error]);

  const fail = ({ field = null, message }) => setError({ id: ++errorSeq.current, field, message });

  const change = (setter) => (event) => {
    setter(event.target.value);
    if (error) setError(null);
  };

  const switchMode = (next) => {
    if (busy) return;
    setMode(next);
    setPassword('');
    setConfirm('');
    setShowPassword(false);
    setError(null);
    setSentTo(null);
    if (notice) auth.clearNotice();
    focusTitle.current = true;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const problem = validate(mode, { email, password, confirm });
    if (problem) return fail(problem);
    setError(null);
    setBusy(true);
    try {
      if (mode === 'signin') await auth.signIn(email, password);
      else if (mode === 'signup') await auth.signUp(email, password);
      else {
        await auth.sendPasswordReset(email);
        focusTitle.current = true;
        setSentTo(email.trim());
      }
    } catch (problem) {
      // AuthError já vem com a mensagem em português e o campo; qualquer outro erro é inesperado.
      const known = problem?.name === 'AuthError';
      fail({
        // No pedido de nova senha só existe o campo de e-mail.
        field: known && (mode !== 'reset' || problem.field === 'email') ? problem.field : null,
        message: known ? problem.message : 'Não foi possível concluir. Tente de novo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const invalid = (field) => error?.field === field;
  const describedBy = (field, extra) => [invalid(field) && alertId, extra].filter(Boolean).join(' ') || undefined;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] text-zinc-100">
      <header className="flex flex-col items-center text-center motion-safe:animate-fade-up">
        <AppMark className="h-18 w-18" />
        <h1 className="mt-4 text-[1.75rem] font-extrabold leading-tight tracking-tight text-zinc-50">{APP_NAME}</h1>
        <p className="mt-1 text-sm text-zinc-400">Seus hábitos, dia a dia</p>
      </header>

      <Card highlight className="mt-6 p-5! motion-safe:animate-fade-up motion-safe:[animation-delay:60ms]">
        {sentTo ? (
          <div role="status" className="flex flex-col items-center text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-gold-400/12 text-gold-300 ring-1 ring-inset ring-gold-400/25">
              <MailCheck size={26} strokeWidth={2} aria-hidden />
            </span>
            <h2
              id={titleId}
              ref={titleRef}
              tabIndex={-1}
              className="mt-4 text-xl font-extrabold tracking-tight text-zinc-50 outline-hidden"
            >
              Confira o seu e-mail
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-300">
              Se existir uma conta com <strong className="wrap-anywhere font-semibold text-zinc-50">{sentTo}</strong>,
              enviamos um link para criar uma nova senha.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              Pode levar alguns minutos. Olhe também a caixa de spam.
            </p>
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={cx(
                BUTTON.primary,
                'mt-5 flex h-13 w-full items-center justify-center rounded-2xl text-base font-bold transition active:scale-[0.98] motion-reduce:transition-none',
              )}
            >
              Voltar para entrar
            </button>
          </div>
        ) : (
          <form noValidate onSubmit={submit} aria-labelledby={titleId} aria-busy={busy || undefined}>
            <h2
              id={titleId}
              ref={titleRef}
              tabIndex={-1}
              className="text-xl font-extrabold tracking-tight text-zinc-50 outline-hidden"
            >
              {copy.title}
            </h2>
            <p className="mt-1 text-sm leading-snug text-zinc-400">{copy.lead}</p>

            {notice && mode === 'signin' && (
              <p
                role="alert"
                data-session-notice
                className="mt-4 flex items-start gap-2 rounded-2xl border border-gold-400/25 bg-gold-400/8 px-3.5 py-3 text-sm leading-snug text-gold-100"
              >
                <Info size={17} className="mt-0.5 shrink-0 text-gold-300" aria-hidden />
                <span>
                  <strong className="font-semibold">{notice.message}</strong> Seus dados continuam guardados neste
                  aparelho.
                </span>
              </p>
            )}

            {!online && (
              <p
                role="status"
                data-offline-note
                className="mt-4 flex items-start gap-2 rounded-2xl border border-orange-400/25 bg-orange-400/8 px-3.5 py-3 text-sm leading-snug text-orange-100"
              >
                <WifiOff size={17} className="mt-0.5 shrink-0 text-orange-400" aria-hidden />
                <span>
                  <strong className="font-semibold">Você está sem conexão.</strong> Para{' '}
                  {mode === 'signin' ? 'entrar' : mode === 'signup' ? 'criar a conta' : 'receber o link'}, o aparelho
                  precisa de internet.
                </span>
              </p>
            )}

            <div className="mt-5 space-y-4">
              <Field
                id={`${id}-email`}
                inputRef={emailRef}
                label="E-mail"
                Icon={Mail}
                name="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint={mode === 'reset' ? 'send' : 'next'}
                required
                value={email}
                onChange={change(setEmail)}
                readOnly={busy}
                invalid={invalid('email')}
                describedBy={describedBy('email')}
              />

              {mode !== 'reset' && (
                <Field
                  id={`${id}-password`}
                  inputRef={passwordRef}
                  label="Senha"
                  Icon={LockKeyhole}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint={mode === 'signup' ? 'next' : 'go'}
                  required
                  minLength={mode === 'signup' ? PASSWORD_MIN_LENGTH : undefined}
                  value={password}
                  onChange={change(setPassword)}
                  readOnly={busy}
                  invalid={invalid('password')}
                  describedBy={describedBy('password', mode === 'signup' && hintId)}
                  trailing={
                    <button
                      type="button"
                      onClick={() => setShowPassword((shown) => !shown)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      aria-pressed={showPassword}
                      className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl text-zinc-400 transition-colors motion-reduce:transition-none hover:bg-white/6 hover:text-zinc-100"
                    >
                      {showPassword ? (
                        <EyeOff size={19} strokeWidth={2.2} aria-hidden />
                      ) : (
                        <Eye size={19} strokeWidth={2.2} aria-hidden />
                      )}
                    </button>
                  }
                  hint={
                    mode === 'signup' && (
                      <p
                        id={hintId}
                        className={cx(
                          'mt-1.5 flex items-center gap-1.5 px-0.5 text-xs',
                          longEnough ? 'font-semibold text-gold-300' : 'text-zinc-400',
                        )}
                      >
                        {longEnough && <Check size={14} strokeWidth={2.8} aria-hidden />}
                        Pelo menos {PASSWORD_MIN_LENGTH} caracteres
                      </p>
                    )
                  }
                />
              )}

              {mode === 'signup' && (
                <Field
                  id={`${id}-confirm`}
                  inputRef={confirmRef}
                  label="Confirmar senha"
                  Icon={LockKeyhole}
                  name="confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  required
                  value={confirm}
                  onChange={change(setConfirm)}
                  readOnly={busy}
                  invalid={invalid('confirm')}
                  describedBy={describedBy('confirm')}
                />
              )}
            </div>

            {error && (
              <p
                key={error.id}
                id={alertId}
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-3 text-sm font-medium leading-snug text-rose-200 motion-safe:animate-fade-up"
              >
                <CircleAlert size={17} className="mt-0.5 shrink-0 text-rose-300" aria-hidden />
                <span>{error.message}</span>
              </p>
            )}

            {/* aria-disabled (e não disabled): o botão não perde o foco enquanto o pedido corre. */}
            <button
              type="submit"
              aria-disabled={busy}
              className={cx(
                BUTTON.primary,
                'mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold transition motion-reduce:transition-none',
                busy ? 'opacity-85' : 'active:scale-[0.98]',
              )}
            >
              {busy && <Spinner />}
              {busy ? copy.busy : copy.submit}
            </button>

            {mode === 'signin' && (
              <button
                type="button"
                onClick={() => switchMode('reset')}
                className="mx-auto mt-1.5 flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-gold-300 transition-colors motion-reduce:transition-none hover:text-gold-200"
              >
                Esqueci a senha
              </button>
            )}
          </form>
        )}
      </Card>

      {/* Quem abre o app pela primeira vez precisa achar isto sem procurar: um botão inteiro, não um link. */}
      {!sentTo && (
        <div className="mt-5 text-center motion-safe:animate-fade-up motion-safe:[animation-delay:120ms]">
          <p id={`${id}-switch`} className="text-sm text-zinc-400">
            {mode === 'signin' ? 'Primeira vez aqui?' : mode === 'signup' ? 'Já tem conta?' : 'Lembrou a senha?'}
          </p>
          <button
            type="button"
            aria-describedby={`${id}-switch`}
            onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
            className={cx(
              BUTTON.secondary,
              'mt-2 flex h-12 w-full items-center justify-center rounded-2xl text-sm font-bold transition active:scale-[0.98] motion-reduce:transition-none',
            )}
          >
            {mode === 'signin' ? 'Criar conta' : 'Entrar'}
          </button>
        </div>
      )}

      {/* Em uma linha, fica no centro; quando quebra (320 px), o texto segue alinhado ao escudo. */}
      <p className="mt-4 flex items-start justify-center gap-1.5 text-xs leading-relaxed text-zinc-400">
        <ShieldCheck size={14} className="mt-0.5 shrink-0 text-gold-400" aria-hidden />
        <span className="min-w-0">
          A senha não fica guardada neste aparelho.{' '}
          <a
            href="/privacidade.html"
            className="font-semibold text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-zinc-100"
          >
            Privacidade
          </a>
        </span>
      </p>
    </main>
  );
}
