use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::fs;

const MAX_BYTES: usize = 300 * 1024;

#[derive(Debug, Deserialize)]
struct Manifest {
    file: String,
    bytes: u64,
    triangles: u32,
    seal_node: String,
    front_material: String,
    license: String,
    max_bytes: Option<usize>,
}

#[derive(Debug, Serialize)]
struct CheckOutput {
    file: String,
    bytes: u64,
    triangles: u32,
    seal_node: String,
    front_material: String,
    license: String,
    valid: bool,
    errors: Vec<String>,
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 3 || (args[1] != "check" && args[1] != "check --json") {
        anyhow::bail!("usage: fz-asset check <glb> <manifest.json>");
    }

    let json_mode = args.len() >= 4 && args[2] == "--json";
    // args[1] is the command, args[2] is the glb path when --json is absent,
    // or "--json" when present. Rebuild the pair robustly.
    let (glb_path, manifest_path) = if json_mode {
        // args: fz-asset check --json <glb> <manifest>
        if args.len() != 5 {
            anyhow::bail!("usage: fz-asset check --json <glb> <manifest.json>");
        }
        (args[3].clone(), args[4].clone())
    } else {
        if args.len() != 4 {
            anyhow::bail!("usage: fz-asset check <glb> <manifest.json>");
        }
        (args[2].clone(), args[3].clone())
    };

    let raw = fs::read(&glb_path).with_context(|| format!("read {}", glb_path))?;
    let glb_ok = check_glb(&raw).is_ok();

    let manifest_text = fs::read_to_string(&manifest_path)?;
    let manifest: Manifest = serde_json::from_str(&manifest_text)?;

    let mut errors = Vec::new();

    let manifest_file = std::path::Path::new(&glb_path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default();
    if !manifest.file.is_empty() && manifest.file != manifest_file {
        errors.push(format!(
            "manifest file mismatch: manifest {} vs actual {}",
            manifest.file, manifest_file
        ));
    }

    let limit = manifest.max_bytes.unwrap_or(MAX_BYTES);
    if raw.len() as u64 != manifest.bytes {
        errors.push(format!(
            "file size mismatch: manifest {} vs actual {}",
            manifest.bytes,
            raw.len()
        ));
    }
    if manifest.bytes as usize > limit {
        errors.push(format!("GLB exceeds {} bytes budget", limit));
    }
    if manifest.triangles > 50_000 {
        errors.push(format!(
            "triangles {} exceed 50k budget",
            manifest.triangles
        ));
    }
    if manifest.seal_node.is_empty() || manifest.front_material.is_empty() {
        errors.push("manifest must declare sealNode and frontMaterial".to_string());
    }
    if manifest.license.is_empty() {
        errors.push("manifest must declare license".to_string());
    }
    if !glb_ok {
        // check_glb already produced an error; capture a generic one.
        errors.push("GLB header invalid".to_string());
    }

    let valid = errors.is_empty();

    if json_mode {
        let out = CheckOutput {
            file: glb_path,
            bytes: raw.len() as u64,
            triangles: manifest.triangles,
            seal_node: manifest.seal_node,
            front_material: manifest.front_material,
            license: manifest.license,
            valid,
            errors,
        };
        println!("{}", serde_json::to_string(&out)?);
    } else {
        if !valid {
            for e in &errors {
                eprintln!("ERROR: {}", e);
            }
            std::process::exit(1);
        }
        println!(
            "OK {} bytes={} triangles={} seal={} license={}",
            glb_path,
            raw.len(),
            manifest.triangles,
            manifest.seal_node,
            manifest.license,
        );
    }
    Ok(())
}

fn check_glb(raw: &[u8]) -> Result<()> {
    if raw.len() < 12 {
        anyhow::bail!("GLB too short");
    }
    if &raw[0..4] != b"glTF" {
        anyhow::bail!("bad GLB magic");
    }
    let version = u32::from_le_bytes([raw[4], raw[5], raw[6], raw[7]]);
    if version != 2 {
        anyhow::bail!("unsupported GLB version {}", version);
    }
    let length = u32::from_le_bytes([raw[8], raw[9], raw[10], raw[11]]) as usize;
    if length > raw.len() {
        anyhow::bail!("GLB length {} exceeds file size {}", length, raw.len());
    }
    Ok(())
}
