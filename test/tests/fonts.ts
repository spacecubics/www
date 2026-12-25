import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { BrowserContext } from '@playwright/test';

// Test-only workaround for google/fonts#11814. Identical stylesheet requests
// can select different Montserrat files with the same version. Match only
// the current URL so a changed request cannot silently reuse the old faces.
const stylesheet = 'https://fonts.googleapis.com/css2?family=Montserrat:wght@300..700' +
  '&family=Zen+Kaku+Gothic+New:wght@300;400;500;700;900&display=swap';

const montserrat = '@fontsource-variable/montserrat';
const zenKaku = '@fontsource/zen-kaku-gothic-new';
const css = [
  // Fontsource names the variable face separately and exposes all weights.
  readFileSync(require.resolve(montserrat), 'utf8')
    .replaceAll('Montserrat Variable', 'Montserrat')
    .replaceAll('100 900', '300 700'),
  ...[300, 400, 500, 700, 900].map(weight =>
    readFileSync(require.resolve(`${zenKaku}/${weight}.css`), 'utf8')),
].join('\n');

export async function useLocalFonts(context: BrowserContext) {
  // Use the same font files for the baseline and comparison builds.
  await context.route(stylesheet, route =>
    route.fulfill({ contentType: 'text/css', body: css }));

  // Fontsource URLs resolve relative to the intercepted stylesheet.
  await context.route('https://fonts.googleapis.com/files/*', route => {
    const file = basename(new URL(route.request().url()).pathname);
    const packageName = file.startsWith('montserrat-') ? montserrat : zenKaku;
    return route.fulfill({
      path: require.resolve(`${packageName}/files/${file}`),
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
}
