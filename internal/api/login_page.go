package api

import (
	"html/template"
	"net/http"
)

// loginPage is a real document, not a form drawn later by JavaScript.
// Chrome, Firefox, and Safari offer to save a password only when the
// fields are in the page that loaded and the user submits that form.
var loginPageTmpl = template.Must(template.New("login").Parse(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Sign in · Siroc</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background:
        radial-gradient(600px 280px at 70% 20%, rgba(226, 120, 58, 0.16), transparent 60%),
        #0c0b0a;
      color: #f4eadc;
      font: 16px/1.4 Outfit, "Segoe UI", sans-serif;
    }
    form {
      width: min(420px, 100%);
      box-sizing: border-box;
      padding: 28px;
      background: #171512;
      border: 1px solid rgba(244, 234, 220, 0.1);
      border-radius: 12px;
    }
    h1 { margin: 0; text-align: center; font-size: 30px; font-weight: 600; }
    p { margin: 10px 0 22px; text-align: center; color: #a89884; font-size: 12px; }
    label { display: block; margin: 0 0 8px; color: #a89884; font-size: 14px; }
    input[type="text"], input[type="password"] {
      display: block;
      width: 100%;
      box-sizing: border-box;
      height: 32px;
      margin: 0 0 24px;
      padding: 4px 11px;
      border: 1px solid rgba(244, 234, 220, 0.1);
      border-radius: 6px;
      background: #0e0d0c;
      color: #f4eadc;
      font: inherit;
    }
    input:focus { outline: none; border-color: #e2783a; }
    button[type="submit"] {
      display: block;
      width: 100%;
      height: 32px;
      margin-top: 8px;
      border: 0;
      border-radius: 6px;
      background: #e2783a;
      color: #fff;
      font: inherit;
      cursor: pointer;
    }
    .error {
      margin: 0 0 16px;
      padding: 8px 12px;
      border-radius: 8px;
      background: rgba(180, 40, 40, 0.25);
      color: #ffb4b4;
      font-size: 14px;
    }
    .captcha { display: flex; gap: 12px; align-items: center; margin-bottom: 16px; }
    .captcha[hidden] { display: none; }
    .captcha img { width: 140px; height: 48px; background: #fff; border-radius: 6px; }
    .captcha input { margin: 0; }
    .lang-switch { position: fixed; top: 16px; right: 16px; z-index: 2; }
    #lang-button {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 32px;
      padding: 0 10px;
      border: 1px solid rgba(244, 234, 220, 0.18);
      border-radius: 8px;
      background: #171512;
      color: #f4eadc;
      font: inherit;
      cursor: pointer;
    }
    .lang-menu {
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      min-width: 200px;
      max-height: 320px;
      overflow: auto;
      padding: 4px;
      border: 1px solid rgba(244, 234, 220, 0.18);
      border-radius: 8px;
      background: #171512;
    }
    .lang-menu[hidden] { display: none; }
    .lang-item {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      height: 32px;
      padding: 0 8px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: #f4eadc;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .lang-item.is-active { background: rgba(226, 120, 58, 0.22); }
    .flag { display: block; border-radius: 2px; }
  </style>
</head>
<body>
  <template id="flag-en"><svg class="flag" viewBox="0 0 60 30" width="20" height="14" aria-hidden="true" overflow="hidden"><rect width="60" height="30" fill="#012169"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" stroke-width="6"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#C8102E" stroke-width="4"/><path d="M30,0 V30 M0,15 H60" stroke="#fff" stroke-width="10"/><path d="M30,0 V30 M0,15 H60" stroke="#C8102E" stroke-width="6"/></svg></template>
  <template id="flag-th"><svg class="flag" viewBox="0 0 60 40" width="20" height="14" aria-hidden="true"><rect width="60" height="40" fill="#A51931"/><rect y="6.67" width="60" height="26.66" fill="#F4F5F8"/><rect y="13.33" width="60" height="13.34" fill="#2D2A4A"/></svg></template>
  <template id="flag-zh"><svg class="flag" viewBox="0 0 30 20" width="20" height="14" aria-hidden="true"><rect width="30" height="20" fill="#DE2910"/><polygon fill="#FFDE00" points="6,2.2 7.05,5.35 10.35,5.35 7.68,7.3 8.7,10.45 6,8.5 3.3,10.45 4.32,7.3 1.65,5.35 4.95,5.35"/><polygon fill="#FFDE00" points="11.2,1.6 11.55,2.55 12.55,2.55 11.75,3.15 12.05,4.1 11.2,3.5 10.35,4.1 10.65,3.15 9.85,2.55 10.85,2.55"/><polygon fill="#FFDE00" points="13.2,3.6 13.55,4.55 14.55,4.55 13.75,5.15 14.05,6.1 13.2,5.5 12.35,6.1 12.65,5.15 11.85,4.55 12.85,4.55"/><polygon fill="#FFDE00" points="13.2,6.6 13.55,7.55 14.55,7.55 13.75,8.15 14.05,9.1 13.2,8.5 12.35,9.1 12.65,8.15 11.85,7.55 12.85,7.55"/><polygon fill="#FFDE00" points="11.2,8.4 11.55,9.35 12.55,9.35 11.75,9.95 12.05,10.9 11.2,10.3 10.35,10.9 10.65,9.95 9.85,9.35 10.85,9.35"/></svg></template>
  <template id="flag-fr"><svg class="flag" viewBox="0 0 60 40" width="20" height="14" aria-hidden="true"><rect width="20" height="40" fill="#002395"/><rect x="20" width="20" height="40" fill="#fff"/><rect x="40" width="20" height="40" fill="#ED2939"/></svg></template>
  <template id="flag-other"><svg class="flag" viewBox="0 0 60 40" width="20" height="14" aria-hidden="true"><rect width="60" height="40" rx="3" fill="#5c6b7a"/><circle cx="30" cy="20" r="9" fill="none" stroke="#fff" stroke-width="2"/><path d="M21,20 h18 M30,11 v18" fill="none" stroke="#fff" stroke-width="1.5"/></svg></template>
  <div id="lang-switch" class="lang-switch">
    <button id="lang-button" type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="Language">
      <span id="lang-flag"><svg class="flag" viewBox="0 0 60 30" width="20" height="14" aria-hidden="true" overflow="hidden"><rect width="60" height="30" fill="#012169"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" stroke-width="6"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#C8102E" stroke-width="4"/><path d="M30,0 V30 M0,15 H60" stroke="#fff" stroke-width="10"/><path d="M30,0 V30 M0,15 H60" stroke="#C8102E" stroke-width="6"/></svg></span>
      <span id="lang-current">English</span>
    </button>
    <div id="lang-menu" class="lang-menu" hidden></div>
  </div>
  <form method="post" action="/api/login" autocomplete="on">
    <h1>Siroc</h1>
    <p data-i18n="login.subtitle">Siroc control panel</p>
    {{if .Error}}<div class="error">{{.Error}}</div>{{end}}
    <label for="username" data-i18n="login.username">Username</label>
    <input id="username" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus>
    <label for="password" data-i18n="login.password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" minlength="8" required>
    <div class="captcha" id="captcha-box" hidden>
      <img id="captcha-img" alt="Captcha" width="140" height="48">
      <div>
        <label for="captcha" data-i18n="login.captcha">Captcha</label>
        <input id="captcha" name="captcha" type="text" autocomplete="off">
        <input id="captchaId" name="captchaId" type="hidden" value="">
      </div>
    </div>
    <button type="submit" data-i18n="login.submit">Sign in</button>
  </form>
  <script>
    fetch("/api/me", {credentials: "same-origin"}).then(function (r) {
      if (r.ok) location.replace("/");
    }).catch(function () {});
    fetch("/api/login/captcha", {credentials: "same-origin"}).then(function (r) { return r.json(); }).then(function (st) {
      if (!st || !st.required || !st.captcha) return;
      document.getElementById("captcha-box").hidden = false;
      document.getElementById("captcha-img").src = st.captcha.image;
      document.getElementById("captchaId").value = st.captcha.id;
      document.getElementById("captcha").required = true;
    }).catch(function () {});
    (function () {
      var STORAGE = "siroc.lang";
      var root = document.getElementById("lang-switch");
      var button = document.getElementById("lang-button");
      var menu = document.getElementById("lang-menu");
      var current = document.getElementById("lang-current");
      var flagHost = document.getElementById("lang-flag");
      function stored() {
        try { return localStorage.getItem(STORAGE) || ""; } catch (e) { return ""; }
      }
      function remember(code) {
        try {
          if (!code) localStorage.removeItem(STORAGE);
          else localStorage.setItem(STORAGE, code);
        } catch (e) {}
      }
      function flag(code) {
        var id = document.getElementById("flag-" + code) ? code : "other";
        return document.getElementById("flag-" + id).content.firstElementChild.cloneNode(true);
      }
      function setFlag(code) {
        flagHost.textContent = "";
        flagHost.appendChild(flag(code));
      }
      function apply(messages) {
        var nodes = document.querySelectorAll("[data-i18n]");
        for (var i = 0; i < nodes.length; i++) {
          var value = messages[nodes[i].getAttribute("data-i18n")];
          if (value) nodes[i].textContent = value;
        }
        if (messages["login.documentTitle"]) document.title = messages["login.documentTitle"];
        if (messages["login.language"]) button.setAttribute("aria-label", messages["login.language"]);
      }
      function addItem(code, label, selected) {
        var item = document.createElement("button");
        item.type = "button";
        item.className = "lang-item" + (selected ? " is-active" : "");
        item.appendChild(flag(code || "other"));
        var span = document.createElement("span");
        span.textContent = label;
        item.appendChild(span);
        item.addEventListener("click", function () {
          remember(code);
          location.reload();
        });
        menu.appendChild(item);
      }
      button.addEventListener("click", function () {
        menu.hidden = !menu.hidden;
        button.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
      });
      document.addEventListener("click", function (ev) {
        if (!root.contains(ev.target)) menu.hidden = true;
      });
      fetch("/api/i18n", {credentials: "same-origin"}).then(function (r) { return r.json(); }).then(function (index) {
        var langs = (index && index.languages) || [];
        var known = {};
        langs.forEach(function (lang) { known[lang.code] = lang; });
        var picked = stored();
        if (picked && !known[picked]) picked = "";
        var fallback = known[index && index["default"]] ? index["default"] : "en";
        var code = picked || fallback;
        document.documentElement.lang = code;
        var lang = known[code] || {code: code, name: code};
        current.textContent = lang.name;
        setFlag(code);
        fetch("/api/i18n/" + encodeURIComponent(code), {credentials: "same-origin"}).then(function (r) { return r.json(); }).then(function (pack) {
          var messages = (pack && pack.messages) || {};
          apply(messages);
          menu.textContent = "";
          addItem("", messages["lang.panelDefault"] || "Panel default", picked === "");
          langs.forEach(function (item) { addItem(item.code, item.name, picked === item.code); });
        }).catch(function () {});
      }).catch(function () {});
    })();
  </script>
</body>
</html>
`))

func loginPage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_ = loginPageTmpl.Execute(w, struct{ Error string }{Error: r.URL.Query().Get("error")})
}
