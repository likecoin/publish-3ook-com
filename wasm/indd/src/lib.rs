//! WebAssembly binding of indd-utils for publish.3ook.com's INDD to IDML page.

use js_sys::{Array, Object, Reflect, Uint8Array};
use wasm_bindgen::prelude::*;

/// Converts INDD bytes to an IDML package: `{ idml: Uint8Array, warnings: string[] }`.
#[wasm_bindgen(unchecked_return_type = "{ idml: Uint8Array, warnings: string[] }")]
pub fn convert(bytes: &[u8], name: &str) -> Result<Object, JsError> {
    let conversion = indd::convert(bytes, name).map_err(|e| JsError::new(&e.to_string()))?;
    let warnings: Array = conversion
        .warnings
        .iter()
        .map(|w| JsValue::from_str(&w.to_string()))
        .collect();
    let result = Object::new();
    Reflect::set(&result, &"idml".into(), &Uint8Array::from(conversion.idml.as_slice()))
        .map_err(|_| JsError::new("failed to build result"))?;
    Reflect::set(&result, &"warnings".into(), &warnings)
        .map_err(|_| JsError::new("failed to build result"))?;
    Ok(result)
}
