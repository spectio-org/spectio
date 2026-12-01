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
//
// The look is link.css (the app's glass look, Spectio logo and brand violet; the idea is depictio's auth card); the messages for a refused sign-in
// (`?error=<code>`) follow depictio's ssoErrors.ts (MIT, same author).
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
  // Adapted from depictio depictio/viewer/src/auth/ssoErrors.ts (MIT, same author)
  const ERRORS = {
    sso_failed: "Single sign-on failed. Please try again.",
    sso_cancelled: "Single sign-on was cancelled.",
    sso_unavailable: "The single sign-on provider is not available right now. Please try again later.",
    registration_disabled: "Only people an administrator invited can sign in: ask one to add your email address, then try again.",
    email_not_verified: "The identity provider did not confirm your email address, so you cannot sign in with it.",
  };
  // The message for an `error` code; an unknown one gets the generic line, never its own text.
  function errorMessage(code) {
    return Object.prototype.hasOwnProperty.call(ERRORS, code) ? ERRORS[code] : "Sign-in failed. Please try again.";
  }
  // Adapted from depictio depictio/viewer/src/auth/components/SignInProviders.tsx (MIT, same author)
  function keyIcon() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    ["M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z", "M16.5 7.5h.01"].forEach(function (d) {
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    });
    return svg;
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
        link.className = "provider";
        link.href = "/api/v1/auth/oidc/" + encodeURIComponent(provider.id) + "/login?next=" + encodeURIComponent(back);
        link.appendChild(keyIcon());
        const label = document.createElement("span");
        label.textContent = "Sign in with " + provider.label;
        link.appendChild(label);
        box.appendChild(link);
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
    // An OIDC sign-in the server refused: only a coarse code, mapped to a readable message.
    document.getElementById("wait").hidden = true;
    const refused = document.getElementById("refused");
    refused.textContent = errorMessage(query.get("error"));
    refused.hidden = false;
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
