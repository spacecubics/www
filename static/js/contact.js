document.addEventListener("DOMContentLoaded", function () {
  const form = document.getElementById("contactForm");
  const submitBtn = document.getElementById("submitBtn");

  let captchaToken = null;

  submitBtn.disabled = true; // disable on load

  window.onTurnstileSuccess = function (token) {
    captchaToken = token;
    submitBtn.disabled = false; // enable submit button after captcha solved
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    if (!captchaToken || submitBtn.disabled) {
      return;
    }

    submitBtn.disabled = true; // prevent double submits

    const formData = new FormData(form);

    const payload = {
      name: formData.get("name"),
      email: formData.get("email"),
      role: formData.get("role"),
      message: formData.get("message"),
      website: formData.get("website"), // honeypot field
      captcha: captchaToken,
    };

    try {
      const res = await fetch("/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(errorText);
      }

      alert("✅ Message sent successfully!");
      form.reset();
    } catch (err) {
      alert(`❌ Failed to send message: ${err.message}`);
    } finally {
      // A failed request can still consume a single-use token.
      captchaToken = null;
      submitBtn.disabled = true;
      window.turnstile?.reset();
    }
  });
});
