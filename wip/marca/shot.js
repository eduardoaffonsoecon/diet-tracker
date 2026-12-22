const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--lang=pt-BR'] });
  const p = await b.newPage({ viewport: { width: 760, height: 900 }, deviceScaleFactor: 2 });
  await p.goto('file://' + __dirname + '/aureo.html');
  await p.screenshot({ path: __dirname + '/aureo-icones.png', fullPage: true });
  await b.close();
})();
