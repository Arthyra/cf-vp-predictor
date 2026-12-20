"""A browser-persistent Streamlit handle input using built-in Components v2.

The handle is stored only in the current browser's localStorage. No extra
server-side database, cookie service, or third-party component is required.
Requires Streamlit >= 1.51.
"""

import streamlit as st

from browser_storage import STORAGE_JS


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
    "cf_vp_persistent_handle",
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
