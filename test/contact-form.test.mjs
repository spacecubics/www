import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

test("a failed submission preserves the form and requires a fresh token", async t => {
  let submitForm;
  const button = {};
  const form = {
    addEventListener(event, handler) { submitForm = () => handler({ preventDefault() {} }); },
    reset: t.mock.fn(),
  };
  const window = { turnstile: { reset: t.mock.fn() } };
  const tokens = [];
  const script = readFileSync(new URL("../static/js/contact.js", import.meta.url), "utf8");
  runInNewContext(script, {
    window,
    document: {
      addEventListener(event, handler) { handler(); },
      getElementById(id) { return id === "contactForm" ? form : button; },
    },
    FormData: class { get() { return "field"; } },
    alert() {},
    async fetch(url, init) {
      tokens.push(JSON.parse(init.body).captcha);
      return new Response("", { status: tokens.length === 1 ? 400 : 200 });
    },
  });

  window.onTurnstileSuccess("old");
  await submitForm();
  assert.equal(form.reset.mock.callCount(), 0);
  assert.equal(window.turnstile.reset.mock.callCount(), 1);
  assert.equal(button.disabled, true);
  await submitForm();
  assert.deepEqual(tokens, ["old"]);

  window.onTurnstileSuccess("new");
  assert.equal(button.disabled, false);
  await submitForm();
  assert.deepEqual(tokens, ["old", "new"]);
  assert.equal(form.reset.mock.callCount(), 1);
  assert.equal(window.turnstile.reset.mock.callCount(), 2);
  assert.equal(button.disabled, true);
});
