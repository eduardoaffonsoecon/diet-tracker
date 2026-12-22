// Preferências do registro privado (lib/private-log.js). Ficam só neste aparelho, no localStorage,
// fora dos ajustes sincronizados (lib/settings.js). Este módulo não faz requisições.
//
// - enabled: "Registro privado". Desligado, o cartão do Registrar, o do relatório e as marcas do
//   calendário somem; os dias já marcados continuam guardados.
// - hideNumbers: "Ocultar números no relatório". Ligado, o cartão do relatório abre fechado e os
//   números só aparecem ao tocar em "Mostrar".
// - label e icon: o nome e o ícone que a pessoa escolhe para o registro. O app não sabe (nem
//   precisa saber) o que está sendo marcado: mostra o nome escolhido, "Privado" por padrão.
// - labelAt e iconAt: a hora (ISO) em que o nome e o ícone foram escolhidos; null enquanto valem
//   os padrões. Quando dois aparelhos têm escolhas diferentes, vale a mais nova (mergeIdentity).
// - named: a pergunta "Que nome você quer dar a este registro?" já foi respondida (ou dispensada).
//   É feita uma vez só, no primeiro uso; depois, o nome muda em Ajustes.
//
// O nome e o ícone também vão para o arquivo de backup (lib/private-backup.js).
import { LEGACY_AT, cleanTimestamp, createDeviceStore, stampAfter } from './device-store.js';

export const PRIVATE_PREFS_KEY = 'diet-private-prefs';

export const PRIVATE_LABEL_MAX = 20;
export const DEFAULT_PRIVATE_LABEL = 'Privado';
// Ícones que podem ser escolhidos (os desenhos ficam em components/private-theme.js).
export const PRIVATE_ICONS = Object.freeze(['star', 'heart', 'flame', 'sparkles', 'lock']);
export const DEFAULT_PRIVATE_ICON = 'star';

export const DEFAULT_PRIVATE_PREFS = Object.freeze({
  enabled: true,
  hideNumbers: false,
  label: DEFAULT_PRIVATE_LABEL,
  icon: DEFAULT_PRIVATE_ICON,
  named: false,
  labelAt: null,
  iconAt: null,
});

// Caracteres de controle (inclusive tabulações e quebras de linha).
const CONTROL = /\p{Cc}/gu;

// O nome como será mostrado: sem caracteres de controle, com os espaços aparados e reduzidos a um,
// e com até 20 caracteres (o mesmo limite do campo de texto). Devolve '' se não sobrar nada ou se
// o valor não for um texto.
export function cleanLabel(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, PRIVATE_LABEL_MAX).join('').trim();
}

// O nome válido, ou "Privado" quando o valor não serve.
export const normalizeLabel = (value) => cleanLabel(value) || DEFAULT_PRIVATE_LABEL;

export const isPrivateIcon = (value) => PRIVATE_ICONS.includes(value);
export const normalizeIcon = (value) => (isPrivateIcon(value) ? value : DEFAULT_PRIVATE_ICON);

const pick = (value, fallback) => (typeof value === 'boolean' ? value : fallback);

// Só os campos conhecidos, cada um validado; o que não servir volta ao padrão.
// Um nome ou ícone diferente do padrão e sem hora (formato antigo) ganha a hora antiga e fixa.
export function normalizePrefs(value) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const label = normalizeLabel(source.label);
  const icon = normalizeIcon(source.icon);
  return Object.freeze({
    enabled: pick(source.enabled, DEFAULT_PRIVATE_PREFS.enabled),
    hideNumbers: pick(source.hideNumbers, DEFAULT_PRIVATE_PREFS.hideNumbers),
    label,
    icon,
    named: pick(source.named, DEFAULT_PRIVATE_PREFS.named),
    labelAt: cleanTimestamp(source.labelAt) ?? (label === DEFAULT_PRIVATE_LABEL ? null : LEGACY_AT),
    iconAt: cleanTimestamp(source.iconAt) ?? (icon === DEFAULT_PRIVATE_ICON ? null : LEGACY_AT),
  });
}

// Uma escolha (nome ou ícone) com a hora em que foi feita: { value, at }, ou null se não servir.
const cleanChoice = (choice, clean) => {
  if (choice === null || typeof choice !== 'object') return null;
  const value = clean(choice.value);
  const at = cleanTimestamp(choice.at);
  return value && at ? { value, at } : null;
};

// O nome e o ícone deste aparelho como escolhas com hora, para o backup e para a sincronização:
// { label: { value, at } | null, icon: { value, at } | null } (null enquanto vale o padrão).
export const identityOf = (prefs) => ({
  label: prefs.labelAt ? { value: prefs.label, at: prefs.labelAt } : null,
  icon: prefs.iconAt ? { value: prefs.icon, at: prefs.iconAt } : null,
});

// Junta o nome e o ícone de outro aparelho (`incoming`, no formato de identityOf) com as
// preferências daqui: em cada um, vale a escolha mais nova; no empate, a local. Lixo é ignorado.
// Devolve só os campos que mudam (um objeto vazio quando nada muda).
export function mergeIdentity(prefs, incoming) {
  const label = cleanChoice(incoming?.label, cleanLabel);
  const icon = cleanChoice(incoming?.icon, (value) => (isPrivateIcon(value) ? value : ''));
  return {
    ...(label && (!prefs.labelAt || label.at > prefs.labelAt) && { label: label.value, labelAt: label.at }),
    ...(icon && (!prefs.iconAt || icon.at > prefs.iconAt) && { icon: icon.value, iconAt: icon.at }),
  };
}

export function parsePrefs(raw) {
  if (typeof raw !== 'string' || !raw) return DEFAULT_PRIVATE_PREFS;
  try {
    return normalizePrefs(JSON.parse(raw));
  } catch {
    return DEFAULT_PRIVATE_PREFS;
  }
}

// `storage` e `events` são injetados nos testes (no app, o localStorage e a janela), assim como
// `now`, que devolve a hora atual em ISO.
export function createPrivatePrefs({ now = () => new Date().toISOString(), ...options } = {}) {
  const store = createDeviceStore({ key: PRIVATE_PREFS_KEY, parse: parsePrefs, serialize: JSON.stringify, ...options });

  // Altera só os campos informados: { hideNumbers: true }.
  const set = (patch) => {
    const next = normalizePrefs({ ...store.refresh(), ...patch });
    store.set(next);
    return next;
  };

  const after = (previous) => stampAfter(previous, now());

  return {
    get: store.get,
    set,
    // Dá nome (e, se informado, ícone) ao registro, com a hora da escolha, e marca a pergunta do
    // primeiro uso como respondida. Um nome vazio vira "Privado".
    rename(label, icon) {
      const current = store.refresh();
      return set({
        label,
        labelAt: after(current.labelAt),
        ...(icon !== undefined && { icon, iconAt: after(current.iconAt) }),
        named: true,
      });
    },
    // Troca só o ícone.
    setIcon: (icon) => set({ icon, iconAt: after(store.refresh().iconAt), named: true }),
    // "Agora não": mantém o nome atual e não pergunta de novo.
    dismissNaming: () => set({ named: true }),
    // Aplica o nome e o ícone vindos de outro aparelho ou de um backup (mergeIdentity): vale a
    // escolha mais nova. Devolve { label, icon }: se cada um ficou diferente do que era.
    applyIdentity(incoming) {
      const current = store.refresh();
      const patch = mergeIdentity(current, incoming);
      if (Object.keys(patch).length > 0) set({ ...patch, named: true });
      return {
        label: 'label' in patch && patch.label !== current.label,
        icon: 'icon' in patch && patch.icon !== current.icon,
      };
    },
    subscribe: store.subscribe,
  };
}

// As preferências deste aparelho.
export const privatePrefs = createPrivatePrefs();
