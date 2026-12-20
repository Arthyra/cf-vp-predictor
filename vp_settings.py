"""Shared browser transport for both Streamlit v2 components."""
import json
import os
from pathlib import Path

import streamlit as st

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

_HANDLE_HTML = '<label for="cf-handle-input"></label><input id="cf-handle-input" type="text" autocomplete="off" spellcheck="false" /><small role="status"></small>'
_HANDLE_CSS = """
label {
  display: block;
  font-family: var(--st-font);
  color: var(--st-text-color);
  font-size: 0.875rem;
  margin-bottom: 0.45rem;
}
input {
  box-sizing: border-box;
  width: 100%;
  padding: 0.55rem 0.75rem;
  color: var(--st-text-color);
  background: var(--st-background-color);
  border: 1px solid var(--st-border-color, #999);
  border-radius: 0.5rem;
  font-family: var(--st-font);
  font-size: 1rem;
}
input:focus { outline: 2px solid var(--st-primary-color); outline-offset: 1px; }
"""
_HANDLE_JS = """
export default function({parentElement, data, setStateValue}) {
  const label = parentElement.querySelector('label');
  const input = parentElement.querySelector('input');
  label.textContent = data.label;
  const notice = parentElement.querySelector('small');
  const field = 'lastHandle';
  if (!input.dataset.initialized) {
    input.dataset.initialized = '1';
    input.value = data.value || '';
    settings({op:'get', field}, notice).then(saved => {
      if (!input.isConnected || input.dataset.edited || typeof saved !== 'string') return;
      input.value = saved;
      if (saved !== data.value) setStateValue('value', saved);
    });
  }

  input.oninput = () => {
    input.dataset.edited = '1';
    settings({op:'set', field, value:input.value.trim()}, notice);
  };
  const commit = () => {
    const value = input.value.trim();
    if (value !== data.value) setStateValue('value', value);
  };
  input.onchange = commit;
  input.onblur = commit;
  input.onkeydown = (event) => {
    if (event.key === 'Enter') { event.preventDefault(); commit(); input.blur(); }
  };
}
"""

_handle_component = st.components.v2.component(
    "cf_vp_handle_settings",
    html=_HANDLE_HTML,
    css=_HANDLE_CSS,
    js=STORAGE_JS + _HANDLE_JS,
)


def persistent_handle_input(label, *, default=""):
    """Render the input in the active container and return its committed value."""
    key = "cf_persistent_handle"
    state = st.session_state.get(key, {})
    value = state.get("value", default)
    result = _handle_component(
        data={"label": label, "value": value},
        default={"value": value},
        key=key,
        on_value_change=lambda: None,
    )
    return (result.value or "").strip()

_COMPONENT_JS = r"""
export default function({parentElement, data, setStateValue}) {
  const instance = parentElement.querySelector('span').dataset;
  const handle = (data.handle || '').trim().toLowerCase();
  const notice = parentElement.querySelector('span');
  const field = 'unratedVPs';
  const state = data.write;
  if (instance.handle !== handle) {
    instance.handle = handle;
    settings({op:'get', field, handle}, notice).then(keys => {
      if (!notice.isConnected || instance.handle !== handle) return;
      setStateValue('read', JSON.stringify({handle, keys:keys ?? []}));
    });
  }
  if (state && state.handle === handle && state.nonce &&
      instance.lastWrite !== state.nonce) {
    instance.lastWrite = state.nonce;
    settings({op:'set', field, handle, value:state.keys}, notice);
  }

  const mobile = window.matchMedia('(max-width: 767px)');
  const changeLayout = (event) => setStateValue('mobile', event.matches);
  if (mobile.matches !== data.mobile) changeLayout(mobile);
  mobile.addEventListener('change', changeLayout);
  return () => mobile.removeEventListener('change', changeLayout);
}
"""
# Component source is JS, rendered as a tiny transparent area.
_COMPONENT = st.components.v2.component(
    "cf_vp_unrated_settings",
    html="<span role='status'></span>",
    js=STORAGE_JS + _COMPONENT_JS,
)


def parse_saved_value(raw, expected_handle, valid_keys):
    """Never apply another Handle's settings or stale sessions."""
    try:
        payload = json.loads(raw or "")
        if payload.get("handle") != expected_handle.casefold():
            return None
        keys = payload.get("keys")
        if not isinstance(keys, list):
            return None
        return {k for k in keys if isinstance(k, str) and k in valid_keys}
    except (ValueError, AttributeError, TypeError):
        return None


def sync_unrated_storage(handle, *, write=None):
    """Return the saved Unrated payload and whether the browser is narrow.

    The optional write is {handle, keys, nonce}; caller must supply it only
    after a user-initiated checkbox edit. Existing Python session settings remain
    authoritative until a valid browser response arrives.
    """
    key = "unrated_browser_storage"
    mobile = st.session_state.get(key, {}).get("mobile", False)
    result = _COMPONENT(
        data={"handle": handle, "write": write, "mobile": mobile},
        default={"read": "", "mobile": False},
        key=key,
        on_read_change=lambda: None,
        on_mobile_change=lambda: None,
    )
    return result.read or "", result.mobile
