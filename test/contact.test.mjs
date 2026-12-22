import assert from "node:assert/strict";
import { test } from "node:test";
import { onRequestPost } from "../functions/contact.js";

const submission = {
  name: "Visitor",
  email: "visitor@example.com",
  message: "A question\nwith a second line.",
  captcha: "token",
};

async function submit(t, { fields, env, verify, replies = [] } = {}) {
  const webhook = "https://example.com/webhook";
  const checks = [];
  const posts = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.method, "POST");
    if (url === webhook) {
      posts.push(JSON.parse(init.body));
      return replies.shift() ?? new Response("ok");
    }
    assert.equal(new URL(url).pathname, "/turnstile/v0/siteverify");
    assert.equal(posts.length, 0, "verification must precede delivery");
    checks.push(init.body);
    return verify ? verify() : Response.json({ success: true });
  });

  const request = new Request("https://example.com/contact", {
    method: "POST",
    headers: { "CF-Connecting-IP": "192.0.2.1" },
    body: JSON.stringify({ ...submission, ...fields }),
  });
  const response = await onRequestPost({
    request,
    env: { CAPTCHA_SECRET_KEY: "test-key", SLACK_WEBHOOK: webhook, ...env },
  });
  return { response, checks, posts };
}

for (const [form, role] of [["contact", null], ["application", "Engineer"]]) {
  test(`verify the token before forwarding the ${form} form`, async t => {
    const { response, checks, posts } = await submit(t, { fields: { role } });
    assert.equal(response.status, 200);
    assert.equal(checks.length, 1);
    assert.equal(checks[0].get("secret"), "test-key");
    assert.equal(checks[0].get("response"), submission.captcha);
    assert.equal(checks[0].get("remoteip"), "192.0.2.1");
    assert.equal(posts.length, 1);
    for (const field of [submission.name, submission.email, submission.message, role]) {
      if (field) {
        assert.ok(posts[0].text.includes(field));
      }
    }
  });
}

for (const fields of [
  { website: "filled" }, { name: "" }, { email: "" }, { message: "" },
  { name: true }, { email: ["visitor@example.com"] }, { message: { text: "Question" } },
]) {
  test(`reject ${JSON.stringify(fields)} before any outbound request`, async t => {
    const { response, checks, posts } = await submit(t, { fields });
    assert.equal(response.status, 400);
    assert.equal(checks.length, 0);
    assert.equal(posts.length, 0);
  });
}

for (const [reason, captcha] of [
  ["missing", undefined], ["blank", "  "], ["non-string", {}], ["oversized", "x".repeat(2049)],
]) {
  test(`reject ${reason} tokens before any outbound request`, async t => {
    const { response, checks, posts } = await submit(t, { fields: { captcha } });
    assert.equal(response.status, 400);
    assert.equal(checks.length, 0);
    assert.equal(posts.length, 0);
  });
}

test("missing verification key stops delivery", async t => {
  const { response, checks, posts } = await submit(t, { env: { CAPTCHA_SECRET_KEY: "" } });
  assert.equal(response.status, 503);
  assert.equal(checks.length, 0);
  assert.equal(posts.length, 0);
});

for (const [reason, verify, status] of [
  ["invalid token", () => Response.json({ success: false }), 400],
  ["expired or reused token", () => Response.json({
    success: false, "error-codes": ["timeout-or-duplicate"],
  }), 400],
  ["invalid key", () => Response.json({
    success: false, "error-codes": ["invalid-input-secret"],
  }), 503],
  ["verification service error", () => Response.json({
    success: false, "error-codes": ["internal-error"],
  }), 503],
  ["non-boolean success", () => Response.json({ success: "true" }), 503],
  ["missing verdict", () => Response.json({}), 503],
  ["malformed response", () => new Response("unavailable"), 503],
  ["HTTP error", () => Response.json({ success: true }, { status: 502 }), 503],
  ["network error", () => { throw new Error("offline"); }, 503],
]) {
  test(`do not forward after a verification failure (${reason})`, async t => {
    const { response, checks, posts } = await submit(t, { verify });
    assert.equal(response.status, status);
    assert.equal(checks.length, 1);
    assert.equal(posts.length, 0);
    assert.doesNotMatch(await response.text(), /test-key|invalid-input-secret|offline/);
  });
}

test("report a missing webhook without sending the submission", async t => {
  const { response, posts } = await submit(t, { env: { SLACK_WEBHOOK: "" } });
  assert.equal(response.status, 500);
  assert.equal(posts.length, 0);
});

test("do not retry an ambiguous webhook failure", async t => {
  const { response, posts } = await submit(t, {
    replies: [new Response("error", { status: 500 })],
  });
  assert.equal(response.status, 500);
  assert.equal(posts.length, 1);
});

test("show the complete contact address below a short full-width heading", async t => {
  const { posts } = await submit(t);
  const [block] = posts[0].blocks;
  assert.equal(block.type, "container");
  assert.equal(block.width, "full");
  assert.equal(block.is_collapsible, true);
  assert.equal(block.default_collapsed, false);
  assert.deepEqual(block.title, { type: "plain_text", text: "Contact · Visitor" });
  const body = `${submission.email}\n\n${submission.message}`;
  assert.deepEqual(block.child_blocks[0].text, { type: "plain_text", text: body });
  assert.equal(posts[0].text, `Contact · Visitor\n${body}`);
  assert.equal(posts[0].unfurl_links, false);
  assert.equal(posts[0].unfurl_media, false);
});

const longDomain = `${"a".repeat(60)}.${"b".repeat(60)}.example.org`;

test("a long address does not displace the sender's name from the title", async t => {
  const email = `${"v".repeat(30)}@${longDomain}`;
  const { posts } = await submit(t, { fields: { email } });
  const [block] = posts[0].blocks;
  assert.equal(block.title.text, "Contact · Visitor");
  assert.equal(block.child_blocks[0].text.text, `${email}\n\n${submission.message}`);
});

test("the application body includes all roles", async t => {
  const { posts } = await submit(t, {
    fields: { role: ["Engineer", "Designer"] },
  });
  const [block] = posts[0].blocks;
  assert.equal(block.title.text, "Application · Visitor");
  assert.equal(block.width, "full");
  assert.equal(block.default_collapsed, false);
  assert.equal(block.child_blocks[0].text.text,
    `${submission.email}\nRole: Engineer, Designer\n\n${submission.message}`);
});

test("keep a long name and a multi-section message in one container", async t => {
  const name = "あ".repeat(160);
  const message = "あ".repeat(2999) + "📬\n".repeat(3200);
  const { posts } = await submit(t, { fields: { name, message } });
  assert.equal(posts[0].blocks.length, 1);
  const [block] = posts[0].blocks;
  assert.equal(block.title.text, "Contact");
  assert.equal(block.default_collapsed, false);
  const sections = block.child_blocks;
  assert.equal(sections.length, 4);
  for (const section of sections) {
    assert.ok(Array.from(section.text.text).length <= 3000);
    assert.ok(section.text.text.isWellFormed());
  }
  assert.equal(
    sections.map(section => section.text.text).join(""),
    `${name}\n${submission.email}\n\n${message}`
  );
});

test("retry a rejected block as complete plain text", async t => {
  const { response, posts } = await submit(t, {
    replies: [new Response("invalid_blocks", { status: 400 })],
  });
  assert.equal(response.status, 200);
  assert.equal(posts.length, 2);
  assert.equal(posts[1].blocks, undefined);
  assert.equal(posts[1].text, posts[0].text);
  assert.ok(posts[1].text.includes(submission.email));
  assert.ok(posts[1].text.includes(submission.message));
});

const role = "Engineer";
const applicationPrefix = `Application · ${submission.name}\n${submission.email}\nRole: ${role}\n\n`;
const atLimit = "あ".repeat(10_000 - Array.from(applicationPrefix).length - 1) + "📬";

test("deliver all 10,000 characters when the layout is rejected", async t => {
  const { response, posts } = await submit(t, {
    fields: { role, message: atLimit },
    replies: [new Response("invalid_blocks", { status: 400 })],
  });
  assert.equal(response.status, 200);
  assert.equal(posts.length, 2);
  assert.equal(posts[1].blocks, undefined);
  assert.equal(posts[1].text, applicationPrefix + atLimit);
});

test("reject 10,001 formatted characters before posting to the webhook", async t => {
  const { response, posts } = await submit(t, {
    fields: { role, message: atLimit + "x" },
  });
  assert.equal(response.status, 413);
  assert.match(await response.text(), /shorten.*10,000/i);
  assert.equal(posts.length, 0);
});

test("reject oversized contacts even when their domain is listed", async t => {
  const { response, posts } = await submit(t, {
    fields: { message: "x".repeat(1_500_001) },
    env: { SPAM_SENDERS: "example.com" },
  });
  assert.equal(response.status, 413);
  assert.equal(posts.length, 0);
});

test("report failure when Slack also rejects the fallback", async t => {
  const { response, posts } = await submit(t, {
    replies: [new Response("invalid_payload", { status: 400 }), new Response("error", { status: 500 })],
  });
  assert.equal(response.status, 500);
  assert.equal(posts.length, 2);
});

for (const senders of [undefined, "", " , \n", "example.org", "sub.example.com"]) {
  test(`unlisted contact stays expanded with list ${JSON.stringify(senders)}`, async t => {
    const { posts } = await submit(t, { env: { SPAM_SENDERS: senders } });
    const [block] = posts[0].blocks;
    assert.equal(block.default_collapsed, false);
    assert.doesNotMatch(block.title.text, /:spam:/);
  });
}

const env = { SPAM_SENDERS: " Example.COM, example.org\n Sales@Example.net " };
test("keep the spam emoji and domain visible when a contact is folded", async t => {
  const { posts } = await submit(t, { env });
  const [block] = posts[0].blocks;
  assert.equal(block.width, "full");
  assert.equal(block.default_collapsed, true);
  assert.equal(block.title, undefined);
  assert.deepEqual(block.rich_text_title, {
    type: "rich_text",
    elements: [{
      type: "rich_text_section",
      elements: [
        { type: "emoji", name: "spam" },
        { type: "text", text: " Possible spam · Visitor · example.com" },
      ],
    }],
  });
  assert.equal(block.child_blocks[0].text.text, `${submission.email}\n\n${submission.message}`);
});

test("preserve a multiline name and the spam warning on plain-text retry", async t => {
  const name = "First\nLast";
  const { response, posts } = await submit(t, {
    env,
    fields: { name },
    replies: [new Response("invalid_blocks", { status: 400 })],
  });
  assert.equal(response.status, 200);
  const title = "Possible spam · example.com";
  const [block] = posts[0].blocks;
  assert.equal(block.rich_text_title.elements[0].elements[1].text, ` ${title}`);
  assert.equal(posts[1].blocks, undefined);
  assert.equal(posts[1].text, `${title}\n${name}\n${submission.email}\n\n${submission.message}`);
});

test("omit a domain that would overflow the spam title but keep the full address", async t => {
  const email = `user@${longDomain}`;
  const { posts } = await submit(t, {
    env: { SPAM_SENDERS: longDomain },
    fields: { email },
  });
  const [block] = posts[0].blocks;
  assert.equal(block.rich_text_title.elements[0].elements[1].text, " Possible spam · Visitor");
  assert.equal(block.child_blocks[0].text.text, `${email}\n\n${submission.message}`);
});

for (const email of ["other@EXAMPLE.com", " person@example.org ", "sales@example.NET"]) {
  test(`fold the application from ${email.trim()} without dropping the body`, async t => {
    const { response, posts } = await submit(t, { env, fields: { email, role: "Engineer" } });
    assert.equal(response.status, 200);
    assert.equal(posts.length, 1);
    const [block] = posts[0].blocks;
    assert.equal(block.is_collapsible, true);
    assert.equal(block.default_collapsed, true);
    const domain = email.trim().split("@")[1].toLowerCase();
    const title = `Possible spam · Visitor · ${domain}`;
    assert.equal(block.rich_text_title.elements[0].elements[1].text, ` ${title}`);
    const body = `${email}\nRole: Engineer\n\n${submission.message}`;
    assert.equal(block.child_blocks[0].text.text, body);
    assert.equal(posts[0].text, `${title}\n${body}`);
  });
}

for (const email of [
  "user@anexample.org", "user@foo.example.org", "user@example.org.jp", "example.org",
  "user@example.net", "presales@example.net", "sales+tag@example.net",
]) {
  test(`forward ${email} without a spam flag or folding`, async t => {
    const { response, posts } = await submit(t, { env, fields: { email } });
    assert.equal(response.status, 200);
    assert.equal(posts.length, 1);
    const [block] = posts[0].blocks;
    assert.equal(block.default_collapsed, false);
    assert.doesNotMatch(block.title.text, /:spam:/);
    assert.equal(block.child_blocks[0].text.text, `${email}\n\n${submission.message}`);
  });
}

for (const domain of ["foo.example.org", "example.org.jp"]) {
  test(`fold ${domain} when listed explicitly`, async t => {
    const { posts } = await submit(t, {
      env: { SPAM_SENDERS: domain },
      fields: { email: `user@${domain}` },
    });
    assert.equal(posts[0].blocks[0].default_collapsed, true);
  });

  test(`listing ${domain} leaves example.org expanded`, async t => {
    const { posts } = await submit(t, {
      env: { SPAM_SENDERS: domain },
      fields: { email: "user@example.org" },
    });
    assert.equal(posts[0].blocks[0].default_collapsed, false);
  });
}

test("honor the existing domain list when the sender list is unset", async t => {
  const { posts } = await submit(t, { env: { SPAM_DOMAINS: "example.com" } });
  assert.equal(posts[0].blocks[0].default_collapsed, true);
});

test("an explicitly empty sender list disables the old domain list", async t => {
  const { posts } = await submit(t, { env: { SPAM_SENDERS: "", SPAM_DOMAINS: "example.com" } });
  assert.equal(posts[0].blocks[0].default_collapsed, false);
});

test("fold all sections of a long contact from a listed domain together", async t => {
  const message = "あ".repeat(9001);
  const { posts } = await submit(t, { env, fields: { message } });
  assert.equal(posts[0].blocks.length, 1);
  const [block] = posts[0].blocks;
  assert.equal(block.default_collapsed, true);
  assert.equal(block.child_blocks.map(section => section.text.text).join(""),
    `${submission.email}\n\n${message}`);
  assert.ok(posts[0].text.includes(message));
});

test("a domain match cannot bypass CAPTCHA verification", async t => {
  const { response, posts } = await submit(t, {
    env,
    verify: () => Response.json({ success: false }),
  });
  assert.equal(response.status, 400);
  assert.equal(posts.length, 0);
});
