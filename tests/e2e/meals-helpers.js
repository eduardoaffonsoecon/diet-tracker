// Apoio aos testes do diário de refeições (meals.spec.js e o teste dele em drive.spec.js).
import { expect } from './fixtures.js';
import { jpegFile, makeJpeg } from './photos-helpers.js';

export const mealsRow = (page) => page.locator('[data-meals-row]');
export const mealCameraButton = (page) => mealsRow(page).locator('[data-meal-camera]');
export const mealThumbs = (page) => mealsRow(page).locator('[data-meal-thumb]');
export const mealCapture = (page) => page.getByRole('dialog', { name: 'Foto da refeição' });
export const mealViewer = (page) => page.getByRole('dialog', { name: /^Refeição de / });

// O diário como está guardado no aparelho: { id: { ...meta, sha, thumbStored } } (sha da imagem inteira).
export async function storedMeals(page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((db) => db.name);
    if (!names.includes('diet-meals')) return {};
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('diet-meals');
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
    // Uma foto excluída deixa só a lápide no índice: não conta como refeição.
    for (const [key, meta] of await all('index')) if (!meta.deleted) out[key] = { ...meta };
    // Imagem sem registro (órfã) aparece na lista, para o teste falhar.
    for (const [key, bytes] of await all('full')) (out[key] ??= { orphan: true }).sha = await sha(bytes);
    for (const [key, bytes] of await all('thumb')) (out[key] ??= { orphan: true }).thumbStored = bytes.byteLength;
    db.close();
    return out;
  });
}

// Uma foto pronta, pelo seletor de arquivos da tela da câmera (com ou sem a câmera do app).
export async function pickMeal(page, options) {
  const before = await mealThumbs(page).count();
  await mealCameraButton(page).click();
  await expect(mealCapture(page)).toBeVisible();
  await mealCapture(page)
    .locator('input[data-meal-input="gallery"]')
    .first()
    .setInputFiles(jpegFile(await makeJpeg(page, options), 'prato.jpg'));
  await expect(mealCapture(page)).toBeHidden();
  await expect(mealThumbs(page)).toHaveCount(before + 1);
}
