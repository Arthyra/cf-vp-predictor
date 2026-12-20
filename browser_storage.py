"""Shared browser transport for both Streamlit v2 components."""
import json
import os
from pathlib import Path

_origin = os.getenv("VP_PARENT_ORIGIN", "https://cfvp.arthyra.cn").strip().rstrip("/")
_local = (Path(__file__).parent / "web" / "storage.js").read_text(encoding="utf-8-sig")
STORAGE_JS = _local + "\nconst parentOrigin = " + json.dumps(_origin) + ";\n" + r"""
async function settings(request, notice) {
  let response;
  // Community Cloud wraps the app in a same-origin frame even on direct visits.
  let local = false;
  try { local = window.top.location.origin === location.origin; }
  catch { /* cross-origin Pages host */ }
  if (local) {
    response = accessSettings(request);
  } else if (parentOrigin) {
    response = await new Promise(resolve => {
      const id = crypto.randomUUID();
      const channel = 'cf-vp-v1';
      function finish(result) {
        clearTimeout(timer);
        window.removeEventListener('message', receive);
        resolve(result);
      }
      function receive(e) {
        if (e.origin === parentOrigin && e.source === window.top &&
            e.data?.channel === channel && e.data.id === id) finish(e.data);
      }
      const timer = setTimeout(() => finish(null), 4000);
      window.addEventListener('message', receive);
      try { window.top.postMessage({...request, channel, id}, parentOrigin); }
      catch { finish(null); }
    });
  }
  notice.textContent = response?.ok ? '' : 'Local storage unavailable · 无法读写本地设置';
  return response?.ok ? response.value : undefined;
}
"""
