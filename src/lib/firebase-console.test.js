import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONSOLE_HOME, consoleLinks } from './firebase-console.js';

test('o banco padrão do projeto leva direto às regras e ao Authentication', () => {
  assert.deepEqual(consoleLinks('https://diet-tracker-eduardo-default-rtdb.firebaseio.com'), {
    home: 'https://console.firebase.google.com/project/diet-tracker-eduardo/overview',
    rules:
      'https://console.firebase.google.com/project/diet-tracker-eduardo/database/diet-tracker-eduardo-default-rtdb/rules',
    signIn: 'https://console.firebase.google.com/project/diet-tracker-eduardo/authentication/providers',
    settings: 'https://console.firebase.google.com/project/diet-tracker-eduardo/authentication/settings',
    project: 'diet-tracker-eduardo',
  });
  // Bancos fora dos Estados Unidos ficam em firebasedatabase.app.
  const regional = consoleLinks('https://meu-app-default-rtdb.europe-west1.firebasedatabase.app/');
  assert.equal(regional.project, 'meu-app');
  assert.equal(
    regional.rules,
    'https://console.firebase.google.com/project/meu-app/database/meu-app-default-rtdb/rules',
  );
  // Projetos antigos: o banco tem o nome do projeto.
  assert.equal(consoleLinks('https://projeto-antigo.firebaseio.com').project, 'projeto-antigo');
});

test('sem descobrir o projeto, os links levam à página inicial do console', () => {
  const urls = [
    'http://localhost:9400',
    'https://outro-banco.europe-west1.firebasedatabase.app',
    'https://exemplo.com/banco',
    'não é uma url',
    '',
    undefined,
  ];
  for (const url of urls) {
    assert.deepEqual(consoleLinks(url), {
      home: CONSOLE_HOME,
      rules: CONSOLE_HOME,
      signIn: CONSOLE_HOME,
      settings: CONSOLE_HOME,
      project: null,
    });
  }
});
