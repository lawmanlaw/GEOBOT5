export async function api(method, path, body) {
  let r;
  try { r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) }); }
  catch { throw new Error('No connection. Check your data or Wi-Fi, then try again.'); }
  let d = null; try { d = await r.json(); } catch { /* not json */ }
  if (!r.ok || !d) throw Object.assign(new Error(d?.error || 'GeoBots is not responding. Try again in a minute.'), { status: r.status });
  return d;
}
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const passkeysWork = () => !!(window.PublicKeyCredential && navigator.credentials && AuthenticatorAttestationResponse.prototype.getPublicKey);
const quiet = e => { throw new Error(e.name === 'NotAllowedError' ? 'Passkey cancelled. Nothing was changed.' : 'This device could not use a passkey. Try another browser.'); };
export async function createPasskey(name) {
  const s = await api('POST', '/auth/passkey/start', { kind: 'create' });
  const k = await navigator.credentials.create({ publicKey: { challenge: un(s.challenge), rp: { id: s.rpId, name: 'GeoBots' }, user: { id: un(s.userHandle), name, displayName: name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { residentKey: 'required', userVerification: 'required' }, timeout: 120000 } }).catch(quiet);
  return api('POST', '/auth/passkey/create', { name, id: b64(k.rawId), alg: k.response.getPublicKeyAlgorithm(), publicKey: b64(k.response.getPublicKey()), clientData: b64(k.response.clientDataJSON), authData: b64(k.response.getAuthenticatorData()) });
}
export async function usePasskey() {
  const s = await api('POST', '/auth/passkey/start', { kind: 'get' });
  const k = await navigator.credentials.get({ publicKey: { challenge: un(s.challenge), rpId: s.rpId, userVerification: 'required', timeout: 120000 } }).catch(quiet);
  return api('POST', '/auth/passkey/get', { id: b64(k.rawId), clientData: b64(k.response.clientDataJSON), authData: b64(k.response.authenticatorData), signature: b64(k.response.signature) });
}
