// Links para o console do Firebase, mostrados em Ajustes → Conta ("Proteger meus dados").
//
// O id do projeto sai do endereço do banco: o banco padrão de um projeto se chama
// {projeto}-default-rtdb (ou só {projeto}, nos projetos antigos em firebaseio.com). Quando o
// endereço não tem esse formato (outro banco do projeto, servidor de testes), os links levam à
// página inicial do console.
export const CONSOLE_HOME = 'https://console.firebase.google.com/';

const DEFAULT_SUFFIX = '-default-rtdb';

// { rules, settings, project }: a página das regras do banco e a das configurações do
// Authentication (onde se desativam os novos cadastros). `project` é null quando não deu para
// descobrir o projeto.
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
  if (!project) return { rules: CONSOLE_HOME, settings: CONSOLE_HOME, project };
  const base = `${CONSOLE_HOME}project/${project}`;
  return {
    rules: `${base}/database/${instance}/rules`,
    settings: `${base}/authentication/settings`,
    project,
  };
}
