// Apoio aos testes das fotos de progresso (photos*.spec.js).
import { zipSync } from '../../src/lib/zip.js';
import { MOCK, expect, mock, openSettingsPage, test as base } from './fixtures.js';

export { expect, mock };

const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

// Trava de privacidade de todos os testes de fotos: guarda cada requisição que a página faz e, no
// fim do teste, confere que nenhuma levou dados de foto: o app não envia as fotos.
export function assertNoPhotoData(requests, appOrigin) {
  const mockOrigin = new URL(MOCK).origin;
  expect(requests.length, 'a página fez requisições (o vigia está ligado)').toBeGreaterThan(0);
  for (const { url, method, body } of requests) {
    const { protocol, origin } = new URL(url);
    if (protocol === 'blob:' || protocol === 'data:') continue; // imagens lidas do próprio aparelho
    expect([appOrigin, mockOrigin], `requisição para fora: ${method} ${url}`).toContain(origin);
    if (origin === appOrigin) {
      // Só os arquivos do app.
      expect(method, `${method} ${url}`).toBe('GET');
      expect(body, `corpo em ${method} ${url}`).toBeNull();
      continue;
    }
    // Firebase (falso): nem o caminho nem o corpo falam de fotos. E, neste build (sem o backup no
    // Drive), nada vai para o Drive nem para o Google Identity Services falsos.
    expect(url, `caminho com foto: ${method} ${url}`).not.toMatch(/photo|foto|thumb|image|google-drive|google-gsi/i);
    if (!body) continue;
    const text = body.toString('latin1');
    expect(body.includes(JPEG_MAGIC), `JPEG no corpo de ${method} ${url}`).toBe(false);
    expect(text, `imagem no corpo de ${method} ${url}`).not.toMatch(/data:image|\/9j\/|base64/i);
    expect(text, `campo de foto no corpo de ${method} ${url}`).not.toMatch(/photo|foto|thumb|image|blob/i);
    expect(body.length, `corpo grande demais em ${method} ${url}`).toBeLessThan(16 * 1024);
  }
}

export const test = base.extend({
  network: [
    async ({ page, baseURL }, use) => {
      const requests = [];
      page.on('request', (request) => {
        requests.push({ url: request.url(), method: request.method(), body: request.postDataBuffer() });
      });
      await use(requests);
      assertNoPhotoData(requests, new URL(baseURL).origin);
      // E o banco (falso) não guarda nada parecido com foto.
      const db = await (await fetch(`${MOCK}/__db`)).text();
      expect(db).not.toMatch(/photo|foto|thumb|data:image|\/9j\//i);
      for (const line of await mock.log()) expect(line).not.toMatch(/photo|foto|thumb/i);
    },
    { auto: true },
  ],
});

export async function todayIn(page) {
  return page.evaluate(() => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

export const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// "22 de dezembro" (com o ano quando não é o de hoje), como o app escreve.
export const longDate = (iso, today) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    ...(iso.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }),
  });

// Um JPEG de verdade, desenhado no navegador (sem arquivos binários no repositório).
export async function makeJpeg(page, { width = 600, height = 800, color = '#4b5d6e', label = '' } = {}) {
  const base64 = await page.evaluate(
    async ({ width, height, color, label }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = color;
      context.fillRect(0, 0, width, height);
      context.fillStyle = '#ffffff';
      context.font = `${Math.round(width / 10)}px sans-serif`;
      context.fillText(label, width / 12, height / 6);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      let binary = '';
      for (const byte of new Uint8Array(await blob.arrayBuffer())) binary += String.fromCharCode(byte);
      return btoa(binary);
    },
    { width, height, color, label },
  );
  return Buffer.from(base64, 'base64');
}

export const jpegFile = (buffer, name = 'foto.jpg') => ({ name, mimeType: 'image/jpeg', buffer });

// O que está guardado no aparelho: { 'AAAA-MM-DD|pose': { ...meta, sha } } (sha da imagem inteira).
export async function storedPhotos(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('diet-photos');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const all = (name) =>
      new Promise((resolve, reject) => {
        const store = db.transaction(name).objectStore(name);
        const keys = store.getAllKeys();
        const values = store.getAll();
        values.onsuccess = () => resolve(keys.result.map((key, i) => [key, values.result[i]]));
        values.onerror = () => reject(values.error);
      });
    const sha = async (buffer) =>
      [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))]
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
    const out = {};
    // Uma foto excluída deixa só a lápide no índice (ver storedTombstones): não conta como foto.
    for (const [key, meta] of await all('index')) if (!meta.deleted) out[key] = { ...meta };
    // Imagem sem registro de foto (órfã) aparece na lista, para o teste falhar.
    for (const [key, bytes] of await all('full')) (out[key] ??= { orphan: true }).sha = await sha(bytes);
    for (const [key, bytes] of await all('thumb')) (out[key] ??= { orphan: true }).thumbStored = bytes.byteLength;
    db.close();
    return out;
  });
}

// Lápides das fotos excluídas, como estão no IndexedDB: { 'AAAA-MM-DD|pose': deletedAt }.
export async function storedTombstones(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('diet-photos');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const entries = await new Promise((resolve, reject) => {
      const request = db.transaction('index').objectStore('index').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return Object.fromEntries(entries.filter((entry) => entry.deleted).map((entry) => [entry.key, entry.deletedAt]));
  });
}

// Põe fotos no aparelho pelo caminho de verdade: um .zip só de fotos importado em Ajustes > Backup e fotos.
// photos: [{ date, pose, color?, label? }]. Termina na aba Registrar.
export async function seedPhotos(page, photos) {
  const files = [];
  for (const { date, pose, color, label } of photos) {
    files.push({
      name: `${date}_${pose === 'front' ? 'frente' : 'lado'}.jpg`,
      data: new Uint8Array(await makeJpeg(page, { color, label: label ?? `${date.slice(5)} ${pose}` })),
    });
  }
  await openSettingsPage(page, 'backup');
  await page
    .locator('input[data-backup-import]')
    .setInputFiles({ name: 'fotos.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) });
  const dialog = page.getByRole('dialog', { name: 'Importar backup' });
  await dialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/^Backup importado: \d+ fotos?$/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(page.locator('[data-photos-card]')).toBeVisible();
}

// Câmera do app indisponível, como quando a permissão é negada.
export const denyCamera = (page) =>
  page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permissão negada', 'NotAllowedError'));
  });

// Guarda os streams abertos pela página, para conferir que a câmera foi desligada.
export const trackCameraStreams = (page) =>
  page.addInitScript(() => {
    window.__streams = [];
    const devices = navigator.mediaDevices;
    const original = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      window.__streams.push(stream);
      return stream;
    };
  });

export const liveCameraTracks = (page) =>
  page.evaluate(
    () =>
      window.__streams.flatMap((stream) => stream.getTracks()).filter((track) => track.readyState === 'live').length,
  );

export const openedCameraStreams = (page) => page.evaluate(() => window.__streams.length);

// Plugins Filesystem e Share do app Android simulado (depois de fakeAndroid, de native-fake.js).
// Estado em window.__nativeFiles: files (caminho -> base64 já gravado), shares (chamadas ao
// compartilhamento), calls (método e caminho) e cancelShare (a pessoa fecha a folha sem escolher).
export const fakeNativeFiles = (page) =>
  page.addInitScript(() => {
    const state = { files: {}, shares: [], calls: [], cancelShare: false };
    window.__nativeFiles = state;
    const promise = (name) => ({ name, rtype: 'promise' });
    window.Capacitor.PluginHeaders.push(
      { name: 'Filesystem', methods: ['writeFile', 'appendFile', 'rmdir', 'getUri'].map(promise) },
      { name: 'Share', methods: ['share'].map(promise) },
    );
    const bytes = (base64) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const join = (a, b) => {
      const out = new Uint8Array(a.length + b.length);
      out.set(a);
      out.set(b, a.length);
      return out;
    };
    const handlers = {
      writeFile: ({ path, data }) => {
        state.files[path] = bytes(data);
        return { uri: `file:///cache/${path}` };
      },
      appendFile: ({ path, data }) => {
        if (!state.files[path]) throw new Error('File does not exist');
        state.files[path] = join(state.files[path], bytes(data));
        return {};
      },
      rmdir: ({ path }) => {
        const inside = Object.keys(state.files).filter((file) => file.startsWith(`${path}/`));
        if (inside.length === 0) throw new Error('Directory does not exist');
        for (const file of inside) delete state.files[file];
        return {};
      },
      getUri: ({ path }) => ({ uri: `file:///cache/${path}` }),
      share: (options) => {
        state.shares.push(options);
        if (state.cancelShare) throw new Error('Share canceled');
        return { activityType: 'com.android.documentsui' };
      },
    };
    const native = window.Capacitor.nativePromise;
    window.Capacitor.nativePromise = async (plugin, method, args = {}) => {
      if (plugin !== 'Filesystem' && plugin !== 'Share') return native(plugin, method, args);
      state.calls.push(`${plugin}.${method}${args.path ? ` ${args.directory}:${args.path}` : ''}`);
      return handlers[method](args);
    };
  });

// Arquivos gravados pelo app simulado: { caminho: Buffer }, mais as chamadas feitas.
export async function nativeFiles(page) {
  const state = await page.evaluate(() => {
    const { files, shares, calls } = window.__nativeFiles;
    const base64 = (data) => {
      let binary = '';
      for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
      return btoa(binary);
    };
    return {
      shares,
      calls,
      files: Object.fromEntries(Object.entries(files).map(([path, data]) => [path, base64(data)])),
    };
  });
  return {
    ...state,
    files: Object.fromEntries(Object.entries(state.files).map(([path, data]) => [path, Buffer.from(data, 'base64')])),
  };
}
