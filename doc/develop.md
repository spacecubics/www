# Development

## Prerequisites
- Install [Zola](https://www.getzola.org/documentation/getting-started/installation/)
  - Use the exact version recorded in [`ZOLA_VERSION`](../ZOLA_VERSION).

## Technology Stack
- **Static Site Generator**: [Zola](https://www.getzola.org/) (Rust-based)
- **Styling**: SCSS with custom CSS variables
- **JavaScript**: JS for interactivity
- **Deployment**: Cloudflare Pages with Workers
- **Forms**: Cloudflare Turnstile CAPTCHA + Slack integration

## Indentation
- **Use spaces, not tabs** for indentation
- **2 spaces** per indentation level
- This is configured in `.editorconfig` and should be followed by all contributors

## Design System
### Color Scheme
This site is designed with white text on a navy blue (primary color) background.
Orange is used as an accent color (hover highlight, dividers, scroll bar, etc.)
- **Primary**: `#353946` (navy blue)
- **Accent**: `#ff7800` (orange)

### Typography
- **Alphanumeric**: [Montserrat](https://fonts.google.com/specimen/Montserrat)
- **Japanese**: [Zen Kaku Gothic New](https://fonts.google.com/specimen/Zen+Kaku+Gothic+New)

Use `title-heading` for page titles, homepage section titles and the
navigation cards above the footer. Choose the heading level from the
document structure. The shared rule in `sass/_title.scss` sets the size
for both `h1` and `h2`.

| Viewport width | Title size |
| --- | --- |
| Below 768px | 2rem |
| 768px to 1023px | 2.5rem |
| 1024px and wider | 3rem |

Check long labels at 320px in both languages. Let titles wrap between
words and keep individual words together where space allows.

### Components
The site uses custom Tera components for reusable content.

Examples on how to use these components on a page are shown below:

### Templates
#### Linking to Local Pages

Use `get_url()` with the `@/` prefix and the current page's `lang`
variable to link to local pages within the site.

**Example of calling `get_url()` in a template or component**

```html
<a href="{{ get_url(path=link, lang=lang) }}">{{ link_text }}</a>
```
See [this PR](https://github.com/spacecubics/www/pull/158) for more details.

We ask content writers to pass in a local link with "@/" prefix.

```
{{ <product_display
    lang
    img="sc-obc_module_v1.png"
    title="SC-OBC Module V1"
    details_link="@/products/scobc_v1.md"
/> }}
```

Component and template authors must handle local links with
`get_url()` to generate the correct URL.


#### Hero Elements
```html
{% <hero_element title="PRODUCTS" bg="" subtitle="Make the impossible" slogan="POSSIBLE"> %}
Content here
{% </hero_element> %}
```

#### Prefooter Cards

Prefooter cards appear near the bottom of the page and allow users to
navigate between sections. Most pages or sections can specify which
cards to display using the prefooter_cards field in the TOML front
matter.

```toml
[extra]
prefooter_cards = ["products/_index.md", "recruit/_index.md", "contact/_index.md"]
```

#### HTML header line

It seems H1 headline tag should be used for once in a page. All
segment titles should be converted to H2.

## Content Management
### Adding New Section
1. Create a new folder, such as: `content/your_new_section/`
2. Add `_index.md` and `_index.en.md` files
2. Add front matter and content (text and component elements)
   ```markdown
   +++
   title = "Section Title"
   description = "Section description"
   +++

   Content here...
   ```

### Adding New Page
1. Create a new file, such as: `content/your_new_page.md`
2. Add front matter and content (text and component elements)
   ```markdown
   +++
   title = "Page Title"
   description = "Page description"
   +++

   Content here...
   ```

### Adding New News Articles
1. Create a new file in `content/news/`
2. Name it by date. ex) `2025-06-01.md` and `2025-06-01.en.md`
3. Add title (string) and date (YYYY-MM-DD) variables to front matter.
4. Add link variable under [extra] if article has external link.
5. Example:
   ```toml
   +++
   title = "「JAXAベンチャー」の認定"
   date = 2018-05-29

   [extra]
   link = "https://aerospacebiz.jaxa.jp/venture/"
   +++
   ```

## Deployment
### Cloudflare Pages
The site is deployed on Cloudflare Pages using the `zola build` command.

### Test with Cloudflare environment

```
zola build && wrangler pages dev public
```

### Environment Variables
Required for contact form functionality:
- `CAPTCHA_SECRET_KEY`: Cloudflare Turnstile secret
- `SLACK_WEBHOOK`: Slack webhook URL for notifications

### Contact and application notifications

Each notification uses a full-width collapsible container. The title
shows the form type and sender's name. The body shows the full email
address, any roles, and the message. If the name contains a line break
or makes the title too long, the handler moves it into the body.

To flag repeat senders, add `SPAM_SENDERS` in the Pages project's
**Settings → Variables and Secrets**.
Select **Encrypt** and save the secret before deploying. Keep the list
outside the repository.

Separate entries with commas or newlines. You can mix full email addresses
and domains, for example `sales@example.net,example.org`. An entry with
`@` matches the complete address. An entry without `@` matches the entire
domain after `@`.

`SPAM_SENDERS` accepts literal strings only. The regexes below illustrate
the comparison after the handler trims and lowercases both the sender's
address and each entry.

| Entry | Equivalent regex | Matches | Does not match |
| --- | --- | --- | --- |
| `sales@example.net` | `^sales@example\.net$` | `sales@example.net` | `support@example.net` |
| `example.org` | `^[^@\s]+@example\.org$` | `user@example.org` | `user@anexample.org` |

List each domain and subdomain separately. The entry `example.org` also
leaves `user@example.org.jp` and `user@foo.example.org` unflagged.

Anyone can enter an address, so prefer individual addresses for shared
email providers.

A match starts the message collapsed. Its rich text title shows the
custom `:spam:` emoji, “Possible spam”, the sender's name, and the email
domain if it fits. Other messages start expanded.

If `SPAM_SENDERS` is unset, the existing `SPAM_DOMAINS` list still
applies. Set `SPAM_SENDERS` to an empty value to disable flagging.

Slack [truncates the top-level `text` field][slack-truncation] after
**40,000 characters**, even when the incoming webhook reports success.
The handler uses this field as the plain-text fallback.

Our handler limits the complete notification to **10,000 Unicode code
points**, including the heading, sender, role, and line breaks. At this
limit the body fits in one collapsible container with at most four
sections of 3,000 characters each. If the notification exceeds our limit,
the handler returns HTTP 413 without posting to Slack. The form keeps
the visitor's input so they can shorten it and retry.

[slack-truncation]: https://docs.slack.dev/changelog/2018-truncating-really-long-messages/

Run `node test/contact.test.mjs` to test delivery with a mock webhook
and `node test/contact-form.test.mjs` to test retries in the form.

## Playwright Integration
We use [Playwright](https://playwright.dev/) for Visual Regression
Test (VRT).

#### Configuration
Playwright is configured via `test/playwright.config.ts`.
This file can be expanded to define test variables (URLs), and web server details.

**Temporary workaround for web fonts**

Google Fonts can serve different files under the same CSS family name and
version. In one CI run, two identical stylesheet requests for Montserrat
weights 300–700 returned different WOFF2 URLs. Both files were Montserrat
v31 (embedded version 9.000). One covered weights 100–900 and the other
300–700. At weight 400, 22 of 232 characters had different advance widths.
[Our GitHub comment on google/fonts#11814][montserrat-report] includes both
files and explains how to reproduce the differences with HarfBuzz.

Switching only the font file in WebKit reproduced all 305 pixel differences
in the privacy dialog comparison for PR #420. CI did not archive the
baseline font, so we cannot verify which file it used.

The workaround is a test-only hack. `test/tests/fonts.ts` intercepts the
stylesheet request and serves both font families from packages pinned in
`test/package.json`. This keeps the font files identical across both builds
but bypasses live font delivery. Production still uses Google Fonts.

The route matches the exact stylesheet URL in `templates/partials/head.html`.
If you change that URL, update the route, font families, and weight ranges
together. Revisit the workaround when repeated requests reliably select
the same font files.

[montserrat-report]: https://github.com/google/fonts/issues/11814#issuecomment-8053524954

All Playwright related files are under `test/` directory. `cd test` to
run the following commands.

#### How to Install

```
cd test
npm install
npx playwright install --with-deps
```

#### How to Use
- `npx playwright test` - Run all tests in `test/tests/` directory
- `npx playwright test --update-snapshots` - Update reference screenshots
- `npx playwright show-report /path/to/playwright-report/` - View test results

We do not keep reference screenshots in the repository. Therefore, you
need to generate them first before running the actual tests.

#### Use with CI

We run Playwright in GitHub Actions and upload results as
Artifacts. When a “Visual Regression Test” job fails, download the
artifact and inspect it locally.

1. **Open the failed run -> Job summary**

   ![Open the failed job’s Summary panel](job.png)


2. **Download the artifact**

   In the “vrt summary” card, click **Download VRT artifact**.

   ![Click “Download VRT artifact” in the job summary](summary.png)

3. **Unzip and confirm contents**

   ```
   unar -o /tmp ~Downloads/artifact.zip
   ```

   After extracting, you should have:
   ```
   ❯ tree -L1 /tmp/artifact/
   /tmp/artifact
   |-- playwright-report
   `-- test-results
   ```

4. **Open the report locally**

   ```
   cd www
   npx playwright show-report /tmp/artifact/playwright-report/
   ```

#### Writing Tests
Tests are located in the `tests/` directory and use Playwright's testing framework:
- Use `.spec.ts` extension when creating new test files
- Workflow file `visual-regression-test.yml` currently triggers `tests/visual-regression-test.spec.ts`

## Troubleshooting
### Following Tera Rules
Some common programming syntax is not supported by Tera.

For example, ternary operators are not supported in Tera templates - instead use `if`/`else` blocks:

```
/* ❌ Incorrect - This will not work: */
{{ is_active ? "active" : "inactive" }}

/* ✅ Correct - Use if/else blocks instead: */
{% if is_active %}
active
{% else %}
inactive
{% endif %}
```

See the Tera documentation for more details.

### SCSS Compilation
- Ensure new SCSS files are prefixed with an underscore (`_`)
- Ensure all SCSS files are imported in `sass/style.scss`
- Check for syntax errors in SCSS files (they can break the site)

### Server Behavior Differences

- Zola uses https://github.com/hyperium/hyper
- Cloudflare uses https://github.com/cloudflare/workerd

When accessing a directory, say `foo`, these two servers behave
differently. Zola returns a 404 if there is no `foo.md`, even if
`foo/_index.md` exists. Cloudflare, on the other hand, redirects
`/foo` to `/foo/` with a 308 status code.
