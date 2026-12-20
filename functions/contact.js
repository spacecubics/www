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

function slackSubmission({ name, email, role, message }) {
  const position = Array.isArray(role) ? role.join(", ") : role;
  return {
    text: `📬 *New Contact Form Submission:*\n*Name:* ${name}\n*Email:* ${email}\n*Role:* ${position}\n*Message:* ${message}`,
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

  const error = await response.text();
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

    const payload = slackSubmission(body);
    if (!env.SLACK_WEBHOOK) {
      return new Response("Missing Slack webhook", { status: 500 });
    }
    return await sendToSlack(env.SLACK_WEBHOOK, payload);
  } catch (err) {
    console.error("Server error:", err);
    return new Response(`Server error: ${err.message}`, { status: 500 });
  }
};
