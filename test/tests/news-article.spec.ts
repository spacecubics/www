import { test, expect } from '@playwright/test';
import { useLocalFonts } from './fonts';

for (const path of ['/news/2025-09-04/', '/en/news/2025-09-04/']) {
  test(`news article heading hierarchy at ${path}`, async ({ page, context }) => {
    await useLocalFonts(context);
    await page.goto(path);

    const documentTitle = await page.title();
    const title = documentTitle.slice(0, documentTitle.lastIndexOf(' - '));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`NEWS: ${title}`);

    const article = page.getByRole('article');
    await expect(article.locator('header h1')).toBeVisible();
    await expect(article.getByRole('heading', { name: title, exact: true })).toHaveCount(0);
    await expect(article.locator('.news-article-content h2').first()).toBeVisible();
  });
}
