// VAPID ES256 keys suitable for the Web Push standard.
import { generateKeyPairSync } from 'node:crypto';
const {publicKey, privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const pub=publicKey.export({format:'jwk'});
const priv=privateKey.export({format:'jwk'});
function b64urlToBytes(v){return Buffer.from(v,'base64url');}
const publicBytes=Buffer.concat([Buffer.from([4]),b64urlToBytes(pub.x),b64urlToBytes(pub.y)]);
console.log('VAPID_PUBLIC_KEY='+publicBytes.toString('base64url'));
console.log('VAPID_PRIVATE_KEY='+priv.d);
console.log('Copy these values to Wrangler secrets; NEVER commit private key.');
