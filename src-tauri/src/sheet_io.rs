//! Local Sky-Tune (.skytune) and Sky Studio (.json / UTF-16LE .txt) sheet & audio file I/O.

use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredSheetItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub sheet_path: String,
    pub paired_audio_path: Option<String>,
}

/// Decode UTF-16LE/BE (Sky Studio .txt) or UTF-8 (.json) bytes cleanly into a Rust String.
pub fn decode_sheet_bytes(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() >= 2 {
        // UTF-16LE BOM (0xFF 0xFE) or BOM-less UTF-16LE JSON ('[' 0x00 / '{' 0x00)
        let is_utf16le_bom = bytes[0] == 0xFF && bytes[1] == 0xFE;
        let is_utf16le_heuristic = (bytes[0] == b'[' || bytes[0] == b'{') && bytes[1] == 0x00;
        if is_utf16le_bom || is_utf16le_heuristic {
            let start = if is_utf16le_bom { 2 } else { 0 };
            let slice = &bytes[start..];
            let units: Vec<u16> = slice
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .collect();
            return String::from_utf16(&units).map_err(|e| format!("UTF-16LE decode failed: {e}"));
        }

        // UTF-16BE BOM (0xFE 0xFF)
        if bytes[0] == 0xFE && bytes[1] == 0xFF {
            let units: Vec<u16> = bytes[2..]
                .chunks_exact(2)
                .map(|c| u16::from_be_bytes([c[0], c[1]]))
                .collect();
            return String::from_utf16(&units).map_err(|e| format!("UTF-16BE decode failed: {e}"));
        }
    }

    // Strip optional UTF-8 BOM
    let utf8_bytes = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        &bytes[3..]
    } else {
        bytes
    };
    String::from_utf8(utf8_bytes.to_vec()).map_err(|e| format!("UTF-8 decode failed: {e}"))
}

pub fn read_sheet_text(path: &str) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("Failed to read {path}: {e}"))?;
    decode_sheet_bytes(&bytes)
}

pub fn write_sheet_text(path: &str, content: &str, utf16le: bool) -> Result<(), String> {
    if utf16le {
        let mut bytes = Vec::with_capacity(2 + content.len() * 2);
        bytes.push(0xFF);
        bytes.push(0xFE);
        for unit in content.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        fs::write(path, bytes).map_err(|e| format!("Failed to write UTF-16LE sheet {path}: {e}"))
    } else {
        fs::write(path, content.as_bytes())
            .map_err(|e| format!("Failed to write JSON sheet {path}: {e}"))
    }
}

pub fn read_binary_file(path: &str) -> Result<Vec<u8>, String> {
    fs::read(path).map_err(|e| format!("Failed to read audio {path}: {e}"))
}

/// Locate parent `sky-tune` repository root by walking upward from current executable / CWD.
fn find_repo_root() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(p) = exe.parent() {
            candidates.push(p.to_path_buf());
        }
    }
    for start in candidates {
        let mut cur = Some(start.as_path());
        while let Some(dir) = cur {
            if dir.join("pyproject.toml").exists() && dir.join("src").join("skytune").exists() {
                return Some(dir.to_path_buf());
            }
            cur = dir.parent();
        }
    }
    None
}

fn collect_sheets_recursive(dir: &Path, out: &mut Vec<PathBuf>, depth: usize) {
    if depth > 4 || !dir.exists() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_sheets_recursive(&path, out, depth + 1);
        } else if let Some(fname) = path.file_name().and_then(|s| s.to_str()) {
            if fname.ends_with(".skytune") || fname.ends_with("_sky_studio.json") {
                out.push(path);
            }
        }
    }
}

/// Discover Sky Studio sheets under `benchmarks/results` and `output` in the parent sky-tune repo,
/// automatically pairing matching original audio tracks when present.
pub fn discover_project_sheets() -> Vec<DiscoveredSheetItem> {
    let Some(root) = find_repo_root() else {
        return Vec::new();
    };

    let bench_audio_dir = root.join("benchmarks").join("audio");
    let scan_roots = [
        ("Hybrid", root.join("benchmarks").join("results").join("hybrid")),
        ("MIR", root.join("benchmarks").join("results").join("pipeline")),
        ("Output", root.join("output")),
    ];

    let mut items = Vec::new();
    for (category, dir) in scan_roots {
        let mut found = Vec::new();
        collect_sheets_recursive(&dir, &mut found, 0);
        found.sort();

        // Deduplicate sibling `.skytune` vs `_sky_studio.json` for the same stem, preferring `.skytune`
        let mut preferred_by_key: HashMap<(PathBuf, String), PathBuf> = HashMap::new();
        for sheet_path in found {
            let fname = sheet_path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("sheet");
            let is_skytune = fname.ends_with(".skytune");
            let base_stem = if is_skytune {
                fname.trim_end_matches(".skytune")
            } else {
                fname.trim_end_matches("_sky_studio.json")
            };
            let parent = sheet_path.parent().unwrap_or_else(|| Path::new("")).to_path_buf();
            let key = (parent, base_stem.to_string());
            match preferred_by_key.get(&key) {
                Some(existing) if existing.extension().and_then(|e| e.to_str()) == Some("skytune") => {}
                _ => {
                    preferred_by_key.insert(key, sheet_path);
                }
            }
        }

        let mut deduped: Vec<PathBuf> = preferred_by_key.into_values().collect();
        deduped.sort();

        for sheet_path in deduped {
            let fname = sheet_path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("sheet");
            let base_stem = if fname.ends_with(".skytune") {
                fname.trim_end_matches(".skytune")
            } else {
                fname.trim_end_matches("_sky_studio.json")
            };

            // Try to auto-pair original benchmark audio or sibling audio
            let mut paired_audio: Option<String> = None;
            for ext in ["mp3", "wav", "flac", "ogg", "m4a"] {
                let cand_bench = bench_audio_dir.join(format!("{base_stem}.{ext}"));
                if cand_bench.exists() {
                    paired_audio = Some(cand_bench.to_string_lossy().to_string());
                    break;
                }
                if let Some(parent) = sheet_path.parent() {
                    let cand_sib = parent.join(format!("{base_stem}.{ext}"));
                    if cand_sib.exists() {
                        paired_audio = Some(cand_sib.to_string_lossy().to_string());
                        break;
                    }
                }
            }

            let path_str = sheet_path.to_string_lossy().to_string();
            items.push(DiscoveredSheetItem {
                id: format!("{category}:{base_stem}"),
                name: base_stem.to_string(),
                category: category.to_string(),
                sheet_path: path_str,
                paired_audio_path: paired_audio,
            });
        }
    }

    items
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf8_and_utf16le_sky_sheets() {
        let sample = r#"[{"name":"Test","pitchLevel":0,"songNotes":[]}]"#;
        assert_eq!(decode_sheet_bytes(sample.as_bytes()).unwrap(), sample);

        let mut utf16_bytes = vec![0xFFu8, 0xFEu8];
        for u in sample.encode_utf16() {
            utf16_bytes.extend_from_slice(&u.to_le_bytes());
        }
        let decoded = decode_sheet_bytes(&utf16_bytes).unwrap();
        assert_eq!(decoded, sample);

        let tmp_dir = std::env::temp_dir();
        let json_path = tmp_dir.join("skytune_test_roundtrip.json");
        let txt_path = tmp_dir.join("skytune_test_roundtrip.txt");
        write_sheet_text(json_path.to_str().unwrap(), sample, false).unwrap();
        write_sheet_text(txt_path.to_str().unwrap(), sample, true).unwrap();
        assert_eq!(read_sheet_text(json_path.to_str().unwrap()).unwrap(), sample);
        assert_eq!(read_sheet_text(txt_path.to_str().unwrap()).unwrap(), sample);
        let _ = fs::remove_file(json_path);
        let _ = fs::remove_file(txt_path);
    }

    #[test]
    fn collects_sheets_and_pairs_sibling_audio_in_temp_dir() {
        let base = std::env::temp_dir().join("skytune_sheet_io_unit_test");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        let sheet_path = base.join("canon_test_sky_studio.json");
        let skytune_path = base.join("elegy_test.skytune");
        let audio_path = base.join("canon_test.mp3");
        fs::write(&sheet_path, r#"[{"name":"Canon","pitchLevel":2,"songNotes":[]}]"#).unwrap();
        fs::write(&skytune_path, "---\nformat: skytune/1\ntitle: Elegy\n---\n| B3 - - - |\n").unwrap();
        fs::write(&audio_path, b"fake-mp3").unwrap();

        let mut found = Vec::new();
        collect_sheets_recursive(&base, &mut found, 0);
        found.sort();
        assert_eq!(found.len(), 2);
        assert!(found.contains(&sheet_path));
        assert!(found.contains(&skytune_path));

        let _ = fs::remove_dir_all(&base);
    }
}
