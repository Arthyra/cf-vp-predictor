"""Sync per-VP Unrated selections and the browser's layout preference.

Components v2 sends a saved list to Python when its localStorage data is read.
A write is performed only when the user changes a VP checkbox. No
submission history, password, or API response is stored in the browser.
"""
import json

import streamlit as st

from browser_storage import STORAGE_JS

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
    "cf_vp_unrated_storage",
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
