// The bootstrap page of the token link (dev-env §15.3 "Access"; P1 Task 12): take the ticket
// from the fragment, drop it from the address bar and the history, exchange it for the session
// cookie, then open the app.
//
// An OIDC sign-in (P4 §2) hands off `#<ticket>&next=<same-origin path>`: the ticket is what
// precedes the `&`, and `next` is used only when it is a path of this origin (the server checked
// it already; this is the second look). A token link has no `&`, and opens `/` as before.
//
// Central mode with an OIDC provider (`GET /auth/config`, P4 §2) adds a "Sign in with <provider>"
// link for whoever has no ticket, or whose sign-in was refused. It goes to the provider's login
// route with `?next=` of this page's own (a same-origin path, else `/`). Single mode has no such
// route: the page is what it was.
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
  const query = new URLSearchParams(location.search);
  const own = query.get("next");
  const back = own && /^\/(?![/\\])[^\s\\]*$/.test(own) ? own : target;
  history.replaceState(null, "", location.pathname);
  // Offers the SSO links; true when there is at least one.
  function offerSso() {
    return fetch("/api/v1/auth/config", { credentials: "same-origin" }).then(function (answer) {
      return answer.ok ? answer.json() : null;
    }).then(function (config) {
      if (!config || config.mode !== "central" || config.methods.indexOf("oidc") < 0) {
        return false;
      }
      const box = document.getElementById("sso");
      config.providers.forEach(function (provider) {
        const link = document.createElement("a");
        link.href = "/api/v1/auth/oidc/" + encodeURIComponent(provider.id) + "/login?next=" + encodeURIComponent(back);
        link.textContent = "Sign in with " + provider.label;
        const item = document.createElement("p");
        item.appendChild(link);
        box.appendChild(item);
      });
      box.hidden = false;
      return true;
    }, function () {
      return false;
    });
  }
  function expired() {
    document.getElementById("wait").hidden = true;
    document.getElementById("expired").hidden = false;
  }
  // No usable ticket: the SSO link when the server offers one, else the token-link advice.
  function noTicket() {
    offerSso().then(function (offered) {
      if (offered) {
        document.getElementById("wait").hidden = true;
      } else {
        expired();
      }
    });
  }
  if (query.has("error")) {
    // An OIDC sign-in the server refused: only a coarse code, shown as is.
    document.getElementById("wait").hidden = true;
    document.getElementById("refused").hidden = false;
    offerSso();
    return;
  }
  if (!ticket) {
    noTicket();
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
      noTicket();
    }
  }, noTicket);
})();
