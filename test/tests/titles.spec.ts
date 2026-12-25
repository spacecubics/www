import { test, expect } from '@playwright/test';
import { useLocalFonts } from './fonts';

test.beforeEach(async ({ context }) => {
  await useLocalFonts(context);
});

const viewports = [
  { width: 320, fontSize: '32px' },
  { width: 375, fontSize: '32px' },
  { width: 767, fontSize: '32px' },
  { width: 768, fontSize: '40px' },
  { width: 769, fontSize: '40px' }, // Navigation cards switch to two columns.
  { width: 1023, fontSize: '40px' },
  { width: 1024, fontSize: '48px' },
];

for (const prefix of ['', '/en']) {
  test(`homepage heading hierarchy at ${prefix}/`, async ({ page }) => {
    await page.goto(`${prefix}/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(await page.title());

    const sections = page.locator('main .hero-section');
    for (const section of await sections.all()) {
      await expect(section.getByRole('heading', { level: 2 })).toHaveText(/\S/);
    }

    const products = sections.locator('.hero-content:has(a[href*="/products/"])');
    await expect(products.first()).toBeVisible();
    for (const product of await products.all()) {
      await expect(product.getByRole('heading', { level: 3 })).toHaveText(/\S/);
    }
  });

  for (const path of ['/', '/products/', '/investor-relations/', '/engineering/', '/news/2026-10-05/']) {
    test(`responsive titles at ${prefix}${path}`, async ({ page }) => {
      await page.goto(prefix + path);
      const headings = page.locator('main .title-block :is(h1, h2)');
      const expected = path === '/' ? await page.locator('main .hero-section').count() : 1;
      await expect(headings).toHaveCount(expected);
      const titles = headings.or(page.locator('main .card-header'));

      for (const { width, fontSize } of viewports) {
        await page.setViewportSize({ width, height: 720 });
        await page.evaluate(() => document.fonts.ready);
        for (const title of await titles.all()) {
          await expect(title).toBeVisible();
          await expect(title).toHaveCSS('font-size', fontSize);
          // Check individual words so titles can still wrap at spaces.
          const layout = await title.evaluate(element => {
            const range = document.createRange();
            const brokenWords: string[] = [];
            const text = element.firstChild;
            if (!(text instanceof Text)) throw new Error('Expected a text title');
            for (const match of text.data.matchAll(/[A-Za-z]+/g)) {
              range.setStart(text, match.index);
              range.setEnd(text, match.index + match[0].length);
              if (range.getClientRects().length > 1) brokenWords.push(match[0]);
            }
            return { brokenWords, overflow: element.scrollWidth > element.clientWidth };
          });
          expect(layout, `Title at ${width}px`).toEqual({ brokenWords: [], overflow: false });
        }
      }
    });
  }
}
