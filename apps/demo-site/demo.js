const API_URL = "http://localhost:8787";

const form = document.querySelector("#report-form");
const button = form.querySelector("button");
const status = document.querySelector("#status");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  button.disabled = true;
  status.textContent = "Sending…";

  try {
    const response = await fetch(`${API_URL}/v1/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: form.elements.message.value }),
    });
    const result = await response.json();

    if (response.ok) {
      status.textContent = `Sent. Report ID: ${result.id}`;
      form.reset();
    } else {
      status.textContent = `${result.message} (request ${result.requestId})`;
    }
  } catch {
    // The browser gives the same error for an offline API and a blocked origin.
    status.textContent = `Could not reach the API at ${API_URL}. Check that it is running and allows ${location.origin}.`;
  } finally {
    button.disabled = false;
  }
});
