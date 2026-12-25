const onClick = (id, handler) => document.getElementById(id).addEventListener("click", handler);

onClick("throw", () => {
  const cart = undefined;
  cart.checkout();
});

onClick("reject", () => {
  Promise.reject(new Error("Payment service did not answer"));
});

onClick("log", () => {
  // The fake token shows that query strings are removed before a report is sent.
  console.error("Could not load %s", "https://shop.example/orders?token=demo-secret", { status: 500 });
});

// Shows that the page keeps working whatever happens to the widget or the API.
let clicks = 0;
onClick("count", () => {
  clicks += 1;
  document.getElementById("clicks").textContent = String(clicks);
});
