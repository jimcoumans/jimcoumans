const { chromium } = require('playwright');
(async () => {
  const d = process.argv[2];
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('file://' + d + '/out.html'); await p.waitForTimeout(300);
  await p.pdf({ path: d + '/AI-Visibility-Scan-Rutten-x-Welling.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
  // Printversie: witte achtergrond, kaarten met een lijn
  await p.evaluate(() => document.body.classList.add('print')); await p.waitForTimeout(200);
  await p.pdf({ path: d + '/AI-Visibility-Scan-Rutten-x-Welling-print.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
  await b.close();
})();
