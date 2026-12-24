//! WebAssembly binding of indd-utils for publish.3ook.com's INDD to IDML page.

use wasm_bindgen::prelude::*;

#[wasm_bindgen(getter_with_clone)]
pub struct Conversion {
    /// The IDML package (a ZIP file).
    pub idml: Vec<u8>,
    pub warnings: Vec<String>,
}

#[wasm_bindgen]
pub fn convert(bytes: &[u8], name: &str) -> Result<Conversion, JsError> {
    let conversion = indd::convert(bytes, name).map_err(|e| JsError::new(&e.to_string()))?;
    Ok(Conversion {
        idml: conversion.idml,
        warnings: conversion.warnings.iter().map(ToString::to_string).collect(),
    })
}
