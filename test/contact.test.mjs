import assert from "node:assert/strict";
import { test } from "node:test";
import { onRequestPost } from "../functions/contact.js";

const submission = {
  name: "Visitor",
  email: "visitor@example.com",
  message: "A question\nwith a second line.",
  captcha: "token",
};

async function submit(t, { fields, env, replies = [] } = {}) {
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
    return Response.json({ success: true });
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

for (const fields of [{ website: "filled" }, { name: "" }, { email: "" }, { message: "" }]) {
  test(`reject invalid ${Object.keys(fields)[0]} before any outbound request`, async t => {
    const { response, checks, posts } = await submit(t, { fields });
    assert.equal(response.status, 400);
    assert.equal(checks.length, 0);
    assert.equal(posts.length, 0);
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
