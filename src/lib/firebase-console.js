// Links para o console do Firebase, mostrados nos passos de "Proteger meus dados" (Ajustes → Conta).
//
// O id do projeto sai do endereço do banco: o banco padrão de um projeto se chama
// {projeto}-default-rtdb (ou só {projeto}, nos projetos antigos em firebaseio.com). Quando o
// endereço não tem esse formato (outro banco do projeto, servidor de testes), os links levam à
// página inicial do console.
export const CONSOLE_HOME = 'https://console.firebase.google.com/';

const DEFAULT_SUFFIX = '-default-rtdb';

// { home, rules, signIn, settings, project }: página das regras do banco, dos provedores de login
// e das configurações do Authentication. `project` é null quando não deu para descobrir o projeto.
export function consoleLinks(databaseUrl) {
  let host = '';
  try {
    host = new URL(databaseUrl).hostname;
  } catch {
    // Endereço inválido: fica com a página inicial.
  }
  const legacy = host.match(/^([a-z0-9-]+)\.firebaseio\.com$/);
  const regional = host.match(/^([a-z0-9-]+)\.[a-z0-9-]+\.firebasedatabase\.app$/);
  const instance = (legacy ?? regional)?.[1] ?? null;
  const project = instance?.endsWith(DEFAULT_SUFFIX)
    ? instance.slice(0, -DEFAULT_SUFFIX.length)
    : legacy
      ? instance
      : null;
  if (!project)
    return { home: CONSOLE_HOME, rules: CONSOLE_HOME, signIn: CONSOLE_HOME, settings: CONSOLE_HOME, project };
  const base = `${CONSOLE_HOME}project/${project}`;
  return {
    home: `${base}/overview`,
    rules: `${base}/database/${instance}/rules`,
    signIn: `${base}/authentication/providers`,
    settings: `${base}/authentication/settings`,
    project,
  };
}
