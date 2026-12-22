import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  ShieldX,
  TriangleAlert,
  UserRound,
  UserRoundX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { auth, cloud } from '../cloud.js';
import { FIREBASE_DATABASE_URL } from '../config.js';
import { cx } from '../lib/cx.js';
import { buildRules } from '../lib/database.js';
import { consoleLinks } from '../lib/firebase-console.js';
import { onAppResume } from '../native/index.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import { GOLD_ICON, RowIcon, RowText, Section, rowClass } from './settings-ui.jsx';
import { BUTTON } from './theme.js';
import { Card, Spinner } from './ui.jsx';

const README_URL = 'https://github.com/eduardoaffonsoecon/diet-tracker#login-e-proteção-dos-dados';
// Marca, só deste aparelho, de que a pessoa já desativou os novos cadastros no Firebase.
const SIGNUP_TIP_KEY = 'diet-signup-tip-done';

const LINKS = consoleLinks(FIREBASE_DATABASE_URL);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Copia o texto. A API de área de transferência só existe em páginas seguras (https ou
// localhost); fora delas, tenta o comando antigo com um campo temporário.
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Sem permissão ou sem a API: tenta o jeito antigo, abaixo.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

function readFlag(key) {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key) {
  try {
    localStorage.setItem(key, '1');
  } catch {
    // Sem armazenamento: vale só enquanto a tela estiver aberta.
  }
}

// O banco aceita leitura sem login? Confere ao abrir a seção, quando o app volta para a tela e
// quando a internet volta. É um único GET sem token e sem dados (cloud.checkOpen).
// status: 'checking' | 'open' | 'locked' | 'unknown'.
function useProtection() {
  const [state, setState] = useState({ status: 'checking', checking: true });
  const latest = useRef(0);

  // Pergunta ao banco e guarda a resposta; só a da conferência mais recente vale.
  const probe = useCallback(async () => {
    const id = ++latest.current;
    const status = await cloud.checkOpen();
    if (id === latest.current) setState({ status, checking: false });
    return status;
  }, []);

  const check = useCallback(() => {
    setState((current) => ({ ...current, checking: true }));
    return probe();
  }, [probe]);

  useEffect(() => {
    probe(); // a primeira conferência (o estado inicial já é "conferindo")
    const stopResume = onAppResume(() => check());
    const onOnline = () => check();
    window.addEventListener('online', onOnline);
    return () => {
      stopResume();
      window.removeEventListener('online', onOnline);
    };
  }, [check, probe]);

  return { ...state, check };
}

// Botão pequeno à direita das linhas. O ::before completa a área de toque de 44px.
function RowButton({ onClick, busy = false, children, label }) {
  return (
    <button
      type="button"
      onClick={busy ? undefined : onClick}
      aria-disabled={busy}
      aria-label={label}
      className={cx(
        BUTTON.secondary,
        "relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold transition active:scale-[0.97] before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] motion-reduce:transition-none",
      )}
    >
      {busy && <Spinner size={14} />}
      {children}
    </button>
  );
}

function Step({ number, children }) {
  return (
    <li className="flex items-start gap-3">
      <span
        aria-hidden
        className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gold-400/15 text-xs font-bold tabular-nums text-gold-300 ring-1 ring-inset ring-gold-400/20"
      >
        {number}
      </span>
      <span className="min-w-0 flex-1 text-sm leading-snug text-zinc-300">{children}</span>
    </li>
  );
}

const Strong = ({ children }) => <strong className="font-semibold text-zinc-50">{children}</strong>;

// As regras prontas para colar (com o id do usuário e o UID da conta) e os botões de copiar e de
// abrir o console.
function RulesBlock({ rules, notify }) {
  const [copied, setCopied] = useState(false);
  const preRef = useRef(null);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    if (await copyText(rules)) {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2500);
      notify('Regras copiadas: agora é só colar no Firebase');
      return;
    }
    // Não deu para copiar: deixa o texto selecionado, pronto para copiar à mão.
    const selection = window.getSelection?.();
    if (selection && preRef.current) selection.selectAllChildren(preRef.current);
    notify('Não foi possível copiar: o texto ficou selecionado, copie à mão', 'warning');
  };

  return (
    <>
      <div data-dark className="mt-4 overflow-hidden rounded-2xl border border-white/8 bg-zinc-950">
        <p className="flex items-center justify-between gap-2 border-b border-white/6 px-3.5 py-2 text-[11px] font-bold uppercase tracking-widest text-zinc-400">
          Regras do banco
          <span className="font-mono font-medium normal-case tracking-normal">JSON</span>
        </p>
        {/* Região rolável também pelo teclado (as linhas das regras são longas). */}
        <pre
          ref={preRef}
          data-rules
          tabIndex={0}
          role="region"
          aria-label="Regras para colar no Firebase"
          className="thin-scrollbar overflow-x-auto px-3.5 py-3 font-mono text-xs leading-relaxed text-zinc-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-300/85"
        >
          {rules}
        </pre>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={copy}
          className={cx(
            BUTTON.primary,
            'flex h-12 min-w-fit flex-1 items-center justify-center gap-2 rounded-2xl px-4 font-bold transition active:scale-[0.98] motion-reduce:transition-none',
          )}
        >
          {copied ? (
            <Check size={18} strokeWidth={2.6} aria-hidden className="motion-safe:animate-pop" />
          ) : (
            <Copy size={17} strokeWidth={2.3} aria-hidden />
          )}
          {copied ? 'Copiadas' : 'Copiar regras'}
        </button>
        <a
          href={LINKS.rules}
          target="_blank"
          rel="noreferrer"
          className={cx(
            BUTTON.secondary,
            'flex h-12 min-w-fit flex-1 items-center justify-center gap-2 rounded-2xl px-4 font-semibold transition-colors motion-reduce:transition-none',
          )}
        >
          Abrir o Firebase
          <ExternalLink size={16} strokeWidth={2.2} aria-hidden />
          <span className="sr-only">(abre em outra janela)</span>
        </a>
      </div>
    </>
  );
}

// Último passo, recomendado: sem novos cadastros, ninguém mais cria conta no projeto.
const SIGNUP_TIP = (
  <>
    desative novos cadastros em <Strong>Authentication → Configurações → Ações do usuário</Strong> (Settings → User
    actions), desmarcando <Strong>Ativar criação (inscrição)</Strong>. Assim ninguém mais cria conta no seu projeto.{' '}
    <a
      href={LINKS.settings}
      target="_blank"
      rel="noreferrer"
      className="whitespace-nowrap font-semibold text-gold-300 underline decoration-gold-300/40 underline-offset-2 hover:text-gold-200"
    >
      Abrir no Firebase
      <span className="sr-only"> (abre em outra janela)</span>
    </a>
  </>
);

// O banco responde sem login: aviso e passo a passo para publicar as regras.
function OpenDatabaseCard({ rules, notify, onRecheck, rechecking }) {
  const titleId = useId();
  return (
    <Card
      data-protection="open"
      aria-labelledby={titleId}
      className="relative overflow-hidden border-orange-400/30! bg-linear-to-b from-orange-400/8 to-transparent to-45%"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-orange-400/15 text-orange-400 ring-1 ring-inset ring-orange-400/25">
          <ShieldAlert size={22} strokeWidth={2.1} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h4 id={titleId} className="font-bold leading-tight text-zinc-50">
            Seu banco ainda está aberto
          </h4>
          <p className="mt-1 text-sm leading-snug text-zinc-300">
            Quem tiver o endereço do banco consegue ler e alterar os seus registros, mesmo sem login. Para fechar,
            publique as regras abaixo no Firebase.
          </p>
        </div>
      </div>

      <h5 className="mt-5 text-[11px] font-bold uppercase tracking-widest text-zinc-400">Proteger meus dados</h5>
      <ol className="mt-2.5 space-y-2.5">
        <Step number={1}>
          Abra o <Strong>console do Firebase</Strong> e entre no seu projeto.
        </Step>
        <Step number={2}>
          No menu, vá em <Strong>Realtime Database</Strong> e abra a aba <Strong>Regras</Strong>.
        </Step>
        <Step number={3}>
          Apague o que estiver lá e <Strong>cole as regras abaixo</Strong>. Elas já trazem o seu usuário e o código
          (UID) desta conta.
        </Step>
        <Step number={4}>
          Toque em <Strong>Publicar</Strong> e volte para cá: o app confere sozinho.
        </Step>
      </ol>

      <RulesBlock rules={rules} notify={notify} />

      <button
        type="button"
        onClick={rechecking ? undefined : onRecheck}
        aria-disabled={rechecking}
        className="mx-auto mt-2 flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-gold-300 transition-colors motion-reduce:transition-none hover:text-gold-200"
      >
        {rechecking ? <Spinner size={15} /> : <RefreshCw size={15} strokeWidth={2.4} aria-hidden />}
        Já publiquei: conferir de novo
      </button>

      <p className="mt-2 flex items-start gap-2.5 rounded-2xl bg-white/4 px-3.5 py-3 text-xs leading-relaxed text-zinc-400">
        <UserRoundX size={16} className="mt-0.5 shrink-0 text-zinc-300" aria-hidden />
        <span>
          <Strong>Por último (recomendado):</Strong> {SIGNUP_TIP}
        </span>
      </p>
    </Card>
  );
}

// Com login, o banco recusa esta conta: as regras publicadas apontam para outro UID.
function DeniedCard({ rules, notify, open }) {
  const titleId = useId();
  return (
    <Card data-protection="denied" aria-labelledby={titleId} className="border-rose-400/30! bg-rose-500/6">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-rose-400/15 text-rose-300 ring-1 ring-inset ring-rose-400/25">
          <ShieldX size={22} strokeWidth={2.1} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h4 id={titleId} className="font-bold leading-tight text-zinc-50">
            O banco recusou o acesso desta conta
          </h4>
          <p className="mt-1 text-sm leading-snug text-zinc-300">
            {open
              ? 'O banco não aceitou o login desta conta. A chave de API pode ser de outro projeto do Firebase.'
              : 'As regras publicadas no Firebase não liberam esta conta.'}{' '}
            Suas alterações continuam guardadas neste aparelho e são enviadas quando o acesso for liberado.
          </p>
        </div>
      </div>
      <ul className="mt-4 space-y-2 text-sm leading-snug text-zinc-300">
        <li className="flex gap-2.5">
          <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-300" />
          <span>
            <Strong>Entrou com outra conta?</Strong> Saia e entre com a conta certa.
          </span>
        </li>
        <li className="flex gap-2.5">
          <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-300" />
          <span>
            <Strong>A conta é esta?</Strong> Publique de novo as regras abaixo em Realtime Database → Regras: elas já
            trazem o código (UID) desta conta.
          </span>
        </li>
      </ul>
      <RulesBlock rules={rules} notify={notify} />
    </Card>
  );
}

// Login desligado (sem chave de API): o que falta para ligar a proteção.
function LoginOffCard() {
  const titleId = useId();
  return (
    <Section title="Conta">
      <Card data-login-off aria-labelledby={titleId} className="flex items-start gap-3">
        <RowIcon Icon={KeyRound} className="bg-orange-400/12 text-orange-400 ring-1 ring-inset ring-orange-400/20" />
        <div className="min-w-0 flex-1">
          <h4 id={titleId} className="font-semibold leading-tight text-zinc-100">
            Proteção com login
          </h4>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            O app já sabe pedir e-mail e senha, mas o login está desligado: falta a chave de API do Firebase. Até lá,
            quem tiver o endereço do banco consegue ler e alterar os dados.
          </p>
          <a
            href={README_URL}
            target="_blank"
            rel="noreferrer"
            className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-gold-300 transition-colors motion-reduce:transition-none hover:text-gold-200"
          >
            Ver o passo a passo
            <ExternalLink size={14} strokeWidth={2.4} aria-hidden />
            <span className="sr-only">(abre em outra janela)</span>
          </a>
        </div>
      </Card>
    </Section>
  );
}

function SignedInAccount({ user, pendingCount, notify }) {
  const { status, checking, check } = useProtection();
  const denied = useSyncExternalStore(cloud.onAccessChange, cloud.accessDenied);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [tipDone, setTipDone] = useState(() => readFlag(SIGNUP_TIP_KEY));
  const rules = buildRules(cloud.userId, user.uid);
  const previous = useRef(status);

  // O banco acabou de ser fechado (as regras foram publicadas): comemora.
  useEffect(() => {
    if (previous.current === 'open' && status === 'locked') notify('Pronto: seus dados estão protegidos');
    previous.current = status;
  }, [status, notify]);

  const recheck = async () => {
    if ((await check()) === 'open') {
      notify('O banco continua aberto: confira se as regras foram publicadas', 'warning');
    }
  };

  const dismissTip = () => {
    writeFlag(SIGNUP_TIP_KEY);
    setTipDone(true);
  };

  const protection = denied
    ? null
    : {
        checking: {
          icon: <Spinner size={19} />,
          iconClass: 'bg-white/6 text-zinc-300',
          title: 'Conferindo a proteção…',
          hint: 'Vendo se o banco aceita acesso sem login',
        },
        locked: {
          icon: <ShieldCheck size={20} strokeWidth={2.2} aria-hidden />,
          iconClass: 'bg-gold-400/15 text-gold-300 ring-1 ring-inset ring-gold-400/25',
          title: 'Seus dados estão protegidos',
          hint: 'O banco só aceita a sua conta',
        },
        unknown: {
          icon: <ShieldQuestion size={20} strokeWidth={2.2} aria-hidden />,
          iconClass: 'bg-white/6 text-zinc-300',
          title: 'Proteção não conferida',
          hint: 'Sem conexão com o banco: não deu para conferir agora',
          action: (
            <RowButton onClick={check} busy={checking} label="Conferir a proteção de novo">
              Conferir
            </RowButton>
          ),
        },
      }[status];

  return (
    <Section title="Conta" titleProps={{ tabIndex: -1, 'data-account-title': '', className: 'outline-hidden' }}>
      <div className="space-y-3" data-account>
        <Card className="divide-y divide-white/6 overflow-hidden p-0!">
          <div className={rowClass}>
            <RowIcon Icon={UserRound} className={GOLD_ICON} />
            <span className="min-w-0 flex-1">
              <span data-account-email className="block truncate font-semibold leading-tight text-zinc-100">
                {user.email || 'Conta conectada'}
              </span>
              <span className="mt-0.5 block text-xs leading-snug text-zinc-400">Conectado neste aparelho</span>
            </span>
            <RowButton onClick={() => setConfirmingSignOut(true)}>
              <LogOut size={15} strokeWidth={2.4} aria-hidden />
              Sair
            </RowButton>
          </div>
          {protection && (
            <div className={rowClass} data-protection={status} aria-live="polite">
              <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-xl', protection.iconClass)}>
                {protection.icon}
              </span>
              <RowText title={protection.title} hint={protection.hint} />
              {protection.action}
            </div>
          )}
        </Card>

        {denied && <DeniedCard rules={rules} notify={notify} open={status === 'open'} />}
        {!denied && status === 'open' && (
          <OpenDatabaseCard rules={rules} notify={notify} onRecheck={recheck} rechecking={checking} />
        )}
        {!denied && status === 'locked' && !tipDone && (
          <div
            data-signup-tip
            className="flex items-start gap-2.5 rounded-3xl border border-white/6 bg-surface px-3.5 py-3 text-xs leading-relaxed text-zinc-400"
          >
            <UserRoundX size={16} className="mt-0.5 shrink-0 text-zinc-300" aria-hidden />
            <p className="min-w-0 flex-1">
              <Strong>Último passo (recomendado):</Strong> {SIGNUP_TIP}
            </p>
            <button
              type="button"
              onClick={dismissTip}
              aria-label="Já desativei os novos cadastros: esconder esta dica"
              title="Já fiz"
              className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors motion-reduce:transition-none hover:bg-white/6 hover:text-zinc-100"
            >
              <X size={17} strokeWidth={2.4} aria-hidden />
            </button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmingSignOut}
        Icon={LogOut}
        iconClass={GOLD_ICON}
        title="Sair da conta?"
        description="Você volta para a tela de login. Seus dados continuam guardados neste aparelho."
        confirmLabel="Sair"
        onConfirm={() => auth.signOut()}
        onCancel={() => setConfirmingSignOut(false)}
      >
        {pendingCount > 0 && (
          <p
            data-signout-pending
            className="flex gap-2 rounded-2xl bg-orange-400/8 px-3 py-2.5 text-sm leading-snug text-orange-100/90"
          >
            <TriangleAlert size={17} className="mt-0.5 shrink-0 text-orange-400" aria-hidden />
            <span>
              Há{' '}
              {plural(pendingCount, 'alteração que ainda não foi enviada', 'alterações que ainda não foram enviadas')}.{' '}
              {pendingCount === 1 ? 'Ela fica guardada' : 'Elas ficam guardadas'} neste aparelho e{' '}
              {pendingCount === 1 ? 'é enviada' : 'são enviadas'} quando você entrar de novo.
            </span>
          </p>
        )}
      </ConfirmDialog>
    </Section>
  );
}

// Seção "Conta" dos Ajustes. Com o login ligado: a conta conectada, "Sair" e a proteção do
// banco. Com o login desligado: um cartão curto dizendo o que falta para ligá-lo.
export default function AccountSection({ pendingCount = 0, notify }) {
  const { user } = useSyncExternalStore(auth.subscribe, auth.state);
  if (!auth.enabled) return <LoginOffCard />;
  if (!user) return null; // a tela de login já tomou o lugar do app
  return <SignedInAccount user={user} pendingCount={pendingCount} notify={notify} />;
}
