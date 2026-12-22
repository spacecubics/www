// Slack truncates the plain-text fallback after 40,000 characters.
// Our lower limit keeps the entire body in one collapsible container.
const SUBMISSION_TEXT_LIMIT = 10_000;
const CONTAINER_TITLE_LIMIT = 150;

async function verifyCaptcha(token, secret, remoteIp) {
  const invalidToken = () => new Response("Please complete the CAPTCHA again.", { status: 400 });
  const unavailable = () => new Response(
    "CAPTCHA verification is unavailable. Please try again later.", { status: 503 }
  );
  if (typeof token !== "string" || !token.trim() || token.length > 2048) {
    return invalidToken();
  }
  if (!secret?.trim()) {
    return unavailable();
  }

  const formData = new FormData();
  formData.append("secret", secret);
  formData.append("response", token);
  if (remoteIp) {
    formData.append("remoteip", remoteIp);
  }

  let result;
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData,
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      return unavailable();
    }
    result = await response.json();
  } catch {
    return unavailable();
  }

  if (result?.success === true) {
    return null;
  }

  const errors = result?.["error-codes"] ?? [];
  const serviceErrors = ["internal-error", "missing-input-secret", "invalid-input-secret"];
  if (result?.success !== false || !Array.isArray(errors) ||
      errors.some(code => serviceErrors.includes(code))) {
    return unavailable();
  }
  return invalidToken();
}

function matchedSpamDomain(email, senders = "") {
  const address = email.trim().toLowerCase();
  const domain = address.match(/^[^@\s]+@([^@\s]+)$/)?.[1];
  if (!domain) {
    return;
  }
  for (const entry of senders.split(/[,\n]/)) {
    const sender = entry.trim().toLowerCase();
    if (sender === address || sender === domain) {
      return domain;
    }
  }
}

function slackTitle(title, spam) {
  if (!spam) {
    return { title: { type: "plain_text", text: title } };
  }

  // Plain-text container titles can display the literal emoji shortcode.
  return {
    rich_text_title: {
      type: "rich_text",
      elements: [{
        type: "rich_text_section",
        elements: [
          { type: "emoji", name: "spam" },
          { type: "text", text: ` ${title}` },
        ],
      }],
    },
  };
}

function slackSubmission({ name, email, role, message }, spamDomain) {
  const position = Array.isArray(role) ? role.join(", ") : role;
  const form = position ? "Application" : "Contact";
  const spam = Boolean(spamDomain);
  const heading = spam ? "Possible spam" : form;
  let title = `${heading} · ${name}`;
  const details = position ? `${email}\nRole: ${position}` : email;
  let body = `${details}\n\n${message}`;

  // Keep the sender's name in the body if it won't fit on the title line.
  if (title.length > CONTAINER_TITLE_LIMIT || /[\r\n]/.test(title)) {
    title = heading;
    body = `${name}\n${body}`;
  }
  const suffix = spam ? ` · ${spamDomain}` : "";
  if (title.length + suffix.length <= CONTAINER_TITLE_LIMIT) {
    title += suffix;
  }

  // Count Unicode code points without allocating an array for oversized input.
  const text = `${title}\n${body}`;
  let length = 0;
  for (const _ of text) {
    if (++length > SUBMISSION_TEXT_LIMIT) {
      return null;
    }
  }

  // At 10,000 characters we need at most four of the container's ten sections.
  const sections = body.match(/.{1,3000}/gsu).map(text => ({
    type: "section",
    text: { type: "plain_text", text },
  }));

  return {
    text,
    mrkdwn: false,
    unfurl_links: false,
    unfurl_media: false,
    blocks: [{
      type: "container",
      width: "full",
      ...slackTitle(title, spam),
      is_collapsible: true,
      default_collapsed: spam,
      child_blocks: sections,
    }],
  };
}

async function sendToSlack(webhook, payload) {
  const response = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (response.ok) {
    return new Response("Message sent to Slack", { status: 200 });
  }

  // Retry only an explicit formatting rejection to avoid duplicate posts.
  const error = (await response.text()).trim();
  if (payload.blocks && response.status === 400 &&
      ["invalid_blocks", "invalid_payload"].includes(error)) {
    const { blocks, ...fallback } = payload;
    return sendToSlack(webhook, fallback);
  }
  return new Response(`Slack error: ${error}`, { status: 500 });
}

export const onRequestPost = async ({ request, env }) => {
  try {
    const body = await request.json();
    const { name, email, message, website, captcha } = body;

    // Honeypot anti-spam check
    if (website && website.trim() !== "") {
      return new Response("Bot detected (honeypot)", { status: 400 });
    }

    if (![name, email, message].every(value => typeof value === "string" && value)) {
      return new Response("Missing required fields", { status: 400 });
    }

    const remoteIp = request.headers.get("CF-Connecting-IP");
    const captchaError = await verifyCaptcha(captcha, env.CAPTCHA_SECRET_KEY, remoteIp);
    if (captchaError) {
      return captchaError;
    }

    if (!env.SLACK_WEBHOOK) {
      return new Response("Missing Slack webhook", { status: 500 });
    }

    const spamDomain = matchedSpamDomain(email, env.SPAM_SENDERS ?? env.SPAM_DOMAINS);
    const payload = slackSubmission(body, spamDomain);
    if (!payload) {
      const limit = SUBMISSION_TEXT_LIMIT.toLocaleString("en-US");
      return new Response(
        `Please shorten your submission and try again. The ${limit}-character limit includes all fields and formatting.`,
        { status: 413 }
      );
    }
    return await sendToSlack(env.SLACK_WEBHOOK, payload);
  } catch (err) {
    console.error("Server error:", err);
    return new Response(`Server error: ${err.message}`, { status: 500 });
  }
};
