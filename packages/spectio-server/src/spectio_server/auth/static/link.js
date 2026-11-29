// The bootstrap page of the token link (dev-env §15.3 "Access"; P1 Task 12): take the ticket
// from the fragment, drop it from the address bar and the history, exchange it for the session
// cookie, then open the app.
//
// An OIDC sign-in (P4 §2) hands off `#<ticket>&next=<same-origin path>`: the ticket is what
// precedes the `&`, and `next` is used only when it is a path of this origin (the server checked
// it already; this is the second look). A token link has no `&`, and opens `/` as before.
"use strict";
(function () {
  const parts = location.hash.slice(1).split("&");
  const ticket = parts[0];
  let target = "/";
  for (const part of parts.slice(1)) {
    if (part.startsWith("next=")) {
      try {
        const next = decodeURIComponent(part.slice(5));
        if (/^\/(?![/\\])[^\s\\]*$/.test(next)) {
          target = next;
        }
      } catch (e) {
        // a malformed escape: stay on `/`
      }
    }
  }
  history.replaceState(null, "", location.pathname);
  function expired() {
    document.getElementById("wait").hidden = true;
    document.getElementById("expired").hidden = false;
  }
  if (new URLSearchParams(location.search).has("error")) {
    // An OIDC sign-in the server refused: only a coarse code, shown as is.
    document.getElementById("wait").hidden = true;
    document.getElementById("refused").hidden = false;
    return;
  }
  if (!ticket) {
    expired();
    return;
  }
  fetch("/api/v1/auth/magic-links:exchange", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticket: ticket }),
    credentials: "same-origin",
  }).then(function (answer) {
    if (answer.ok) {
      location.replace(target);
    } else {
      expired();
    }
  }, expired);
})();
