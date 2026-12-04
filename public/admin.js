/* Admin sign-in by passkey: the owner is recognised by a device of their own, not by a typed word.
   Enrolling a device needs the owner password once. After that the device proves itself with a key it never gives up, unlocked
   by its own fingerprint, face or PIN check, and the Worker answers with an owner token good for 12 hours (kept for this
   browser tab only). Worker side: `passkey` in worker/worker.js. Nothing secret is stored by this file. */
(function () {
  var CFG = window.ATLAS_CONFIG || {}, TOK = 'atlas.ownerToken';
  var url = (location.protocol !== 'file:' && !/github\.io$/.test(location.hostname)) ? '/api' : CFG.aiEndpoint;
  function b64u(buf) { var s = '', u = new Uint8Array(buf), i; for (i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function unb64u(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); var bin = atob(s), u = new Uint8Array(bin.length), i; for (i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function utf8(s) { return new TextEncoder().encode(s); }
  function post(body, headers) {
    if (!url) return Promise.reject(new Error('The server address is not set.'));
    return fetch(url, { method: 'POST', credentials: 'same-origin', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify({ passkey: body }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || String(r.status)); e.code = r.status; throw e; } return j; }); });
  }
  function keep(j) { try { sessionStorage.setItem(TOK, JSON.stringify({ t: j.token, exp: j.exp })); } catch (e) {} return j; }
  function token() { try { var v = JSON.parse(sessionStorage.getItem(TOK) || 'null'); return v && v.exp > Date.now() + 5000 ? v.t : ''; } catch (e) { return ''; } }
  function supported() { return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext); }

  // Resolves with { ok: true } when this device is recognised, { ok: false, why: 'none' | 'refused' | 'unsupported' } otherwise.
  function signIn() {
    if (token()) return Promise.resolve({ ok: true });
    if (!supported()) return Promise.resolve({ ok: false, why: 'unsupported' });
    return post({ op: 'challenge' }).then(function (c) {
      if (!c.ids || !c.ids.length) return { ok: false, why: 'none' };
      return navigator.credentials.get({ publicKey: { challenge: utf8(c.challenge), rpId: location.hostname, userVerification: 'required', timeout: 60000,
        allowCredentials: c.ids.map(function (id) { return { type: 'public-key', id: unb64u(id) }; }) } }).then(function (a) {
        return post({ op: 'login', id: b64u(a.rawId), authData: b64u(a.response.authenticatorData), clientData: b64u(a.response.clientDataJSON), sig: b64u(a.response.signature) }).then(keep).then(function () { return { ok: true }; });
      });
    }).catch(function (e) { return { ok: false, why: e && e.code === 429 ? 'locked' : 'refused', message: e && e.message }; });
  }
  // Enrols this device. Needs the owner password; the password is sent once and not kept.
  function enrol(password) {
    if (!supported()) return Promise.reject(new Error('This browser cannot hold a passkey.'));
    return post({ op: 'challenge' }).then(function (c) {
      var uid = new Uint8Array(16); crypto.getRandomValues(uid);
      return navigator.credentials.create({ publicKey: { challenge: utf8(c.challenge), rp: { name: 'Tripoli: Open Source', id: location.hostname },
        user: { id: uid, name: 'admin', displayName: 'Admin' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], timeout: 60000, attestation: 'none',
        authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
        excludeCredentials: (c.ids || []).map(function (id) { return { type: 'public-key', id: unb64u(id) }; }) } });
    }).then(function (cr) {
      var r = cr.response;
      if (!r.getPublicKey || r.getPublicKeyAlgorithm() !== -7) throw new Error('This device offers a kind of key the site does not accept.');
      return post({ op: 'register', id: b64u(cr.rawId), spki: b64u(r.getPublicKey()), alg: -7, clientData: b64u(r.clientDataJSON), label: (navigator.platform || '').slice(0, 40) }, { 'X-Owner-Code': password }).then(keep);
    });
  }
  window.ATLAS_ADMIN = { signIn: signIn, enrol: enrol, token: token, supported: supported, board: 'stats.html',
    signOut: function () { try { sessionStorage.removeItem(TOK); } catch (e) {} } };
})();
