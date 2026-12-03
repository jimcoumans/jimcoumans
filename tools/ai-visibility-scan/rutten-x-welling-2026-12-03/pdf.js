const { chromium } = require('playwright');
(async () => {
  const d = process.argv[2];
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('file://' + d + '/out.html'); await p.waitForTimeout(300);
  // Schermversie: lichtgrijze achtergrond, zoals in de browser
  await p.emulateMedia({ media: 'screen' });
  await p.pdf({ path: d + '/AI-Visibility-Scan-Rutten-x-Welling.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
  // Printversie: de @media print-regels, witte achtergrond
  await p.emulateMedia({ media: 'print' });
  await p.pdf({ path: d + '/AI-Visibility-Scan-Rutten-x-Welling-print.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true });
  await b.close();
})();
