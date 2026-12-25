import { isNativeApp, openExternalUrl } from '../native/index.js';

// Link para fora do app, numa aba nova. No app Android quem abre é o navegador do sistema (openUrl do
// plugin, que aceita qualquer endereço https), e não outro app que atenda por aquele site.
// `onOpen` é chamado no toque, antes de abrir; `notify` avisa se nenhum navegador pôde abrir.
export default function WebLink({ href, notify, onOpen, children, ...props }) {
  const open = (event) => {
    onOpen?.();
    if (!isNativeApp()) return;
    event.preventDefault();
    openExternalUrl(href).catch(() => notify?.('Não foi possível abrir o navegador', 'error'));
  };
  return (
    <a href={href} target="_blank" rel="noreferrer" onClick={open} {...props}>
      {children}
      <span className="sr-only"> (abre em outra janela)</span>
    </a>
  );
}
