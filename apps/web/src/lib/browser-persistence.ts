// Owner report 2026-11-16, TEA H-2: iPhone Safari with Block All Cookies (and some embedded
// browsers) throws on every storage access. A bare read during render or start-up then crashed the
// whole web app ("Application error"), landing included. Every storage read goes through here and
// answers null where the browser refuses storage, which every caller already reads as signed out.
import { storageKeyNames } from '@couture/api-client'

export const WEB_ACCESS_TOKEN_STORAGE_KEY = 'couturecast.access-token'

export function readStorage(area: 'local' | 'session', key: string): string | null {
  try {
    return (area === 'local' ? window.localStorage : window.sessionStorage).getItem(key)
  } catch {
    return null
  }
}

const APP_STORAGE_PREFIX = 'couturecast.'
/** Picks made before anybody signed in. No key says whose they are, so a deletion clears them. */
export const GUEST_PREVIEW_STORAGE_KEY = 'couturecast.guest-preview'

function removeKeys(
  area: 'localStorage' | 'sessionStorage',
  matches: (key: string) => boolean
) {
  try {
    const store = window[area]
    const keys = Array.from({ length: store.length }, (_, index) => store.key(index))
    for (const key of keys)
      if (key?.startsWith(APP_STORAGE_PREFIX) && matches(key)) store.removeItem(key)
  } catch {
    // Storage the browser refuses holds nothing.
  }
}

/**
 * Story 8.17: removes what the app stored in this browser for one member. Another member of a
 * shared browser keeps their drafts, and text size and appearance belong to the browser.
 */
export function clearAccountStorage(owner: string): void {
  removeKeys(
    'localStorage',
    (key) => key === GUEST_PREVIEW_STORAGE_KEY || storageKeyNames(key, owner)
  )
}

/** Story 8.17: removes what this tab holds of the session that has just ended. */
export function clearTabStorage(): void {
  removeKeys('sessionStorage', () => true)
}

/**
 * The first head script. Where the browser refuses to read localStorage or sessionStorage, it
 * puts an in-memory store of the same shape in its place before any other script runs, so the
 * auth and analytics SDKs, which read storage while they load, start instead of crashing the app.
 * A person in that browser stays signed in for as long as the tab is open. Where reads work but
 * writes fail (a full store, TEA F4), the real store stays readable, so a stored session still
 * counts, and new writes go to memory on top of it; key() and length list the real store's keys
 * and the memory ones once each (TEA R1: an SDK that clears its keys by walking them).
 */
export function blockedStorageFallbackScript(): string {
  return "(function(){function memory(base){var m=Object.create(null);var gone=Object.create(null);function all(){var keys=[];var seen=Object.create(null);function add(k){if(k!==null&&!(k in gone)&&!(k in seen)){seen[k]=1;keys.push(k)}}if(base){try{for(var i=0;i<base.length;i++)add(base.key(i))}catch(e){}}for(var k in m)add(k);return keys}function read(k){k=String(k);if(k in m)return m[k];if(k in gone||!base)return null;try{return base.getItem(k)}catch(e){return null}}return{getItem:read,setItem:function(k,v){k=String(k);try{if(base){base.setItem(k,String(v));delete m[k];delete gone[k];return}}catch(e){}m[k]=String(v);delete gone[k]},removeItem:function(k){k=String(k);delete m[k];gone[k]=1;try{if(base)base.removeItem(k)}catch(e){}},clear:function(){var keys=all();m=Object.create(null);for(var i=0;i<keys.length;i++)gone[keys[i]]=1;try{if(base)base.clear()}catch(e){}},key:function(i){var keys=all();return i<keys.length?keys[i]:null},get length(){return all().length}}}function fallback(name){var s;try{s=window[name];s.getItem('__couturecast_probe__')}catch(e){try{Object.defineProperty(window,name,{value:memory(null),configurable:true})}catch(e2){}return}try{var k='__couturecast_probe__';s.setItem(k,k);s.removeItem(k)}catch(e){try{Object.defineProperty(window,name,{value:memory(s),configurable:true})}catch(e2){}}}fallback('localStorage');fallback('sessionStorage')})()"
}
