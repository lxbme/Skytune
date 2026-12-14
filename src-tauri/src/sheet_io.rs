//! Local Sky-Tune (.skytune) and Sky Studio (.json / UTF-16LE .txt) sheet & audio file I/O,
//! plus executable-adjacent `sheets/` managed library (auto-copy on open, ordering, rename, duplicate, delete).

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

const SHEETS_MANIFEST_FILE: &str = ".sheets-meta.json";
const SUPPORTED_SHEET_EXTS: &[&str] = &["skytune", "json", "txt", "skysheet"];
const SUPPORTED_AUDIO_EXTS: &[&str] = &["mp3", "wav", "flac", "ogg", "m4a"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredSheetItem {
    pub id: String,
    pub name: String,
    pub category: String,
    pub sheet_path: String,
    pub paired_audio_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedSheetItem {
    pub id: String,
    pub file_name: String,
    pub display_name: String,
    pub sheet_path: String,
    pub format: String,
    pub bpm: Option<u32>,
    pub pitch_level: Option<u8>,
    pub note_count: Option<usize>,
    pub paired_audio_path: Option<String>,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSheetResult {
    pub item: ManagedSheetItem,
    pub copied: bool,
    pub already_in_library: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SheetsManifest {
    #[serde(default)]
    order: Vec<String>,
    #[serde(default)]
    display_names: HashMap<String, String>,
}

#[derive(Debug, Default)]
struct SheetSummary {
    title: Option<String>,
    bpm: Option<u32>,
    pitch_level: Option<u8>,
    note_count: Option<usize>,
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

// ---------------------------------------------------------------------------
// Managed `sheets/` Library (located next to the executable)
// ---------------------------------------------------------------------------

/// Find or create the `sheets` directory right beside the running executable.
pub fn resolve_sheets_dir() -> Result<PathBuf, String> {
    let base_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|p| p.to_path_buf()))
        .or_else(|| std::env::current_dir().ok())
        .ok_or_else(|| "无法定位可执行文件目录".to_string())?;
    let sheets_dir = base_dir.join("sheets");
    fs::create_dir_all(&sheets_dir)
        .map_err(|e| format!("无法创建 sheets 目录 ({}): {e}", sheets_dir.display()))?;
    Ok(sheets_dir)
}

pub fn get_sheets_dir_string() -> Result<String, String> {
    Ok(resolve_sheets_dir()?.to_string_lossy().to_string())
}

fn is_supported_sheet_ext(ext: &str) -> bool {
    SUPPORTED_SHEET_EXTS
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(ext))
}

fn validate_managed_file_name(file_name: &str) -> Result<&str, String> {
    let trimmed = file_name.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('.')
        || trimmed == ".."
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(format!("非法曲谱文件名: {file_name}"));
    }
    Ok(trimmed)
}

fn sanitize_file_stem(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.').trim();
    if trimmed.is_empty() {
        "sheet".to_string()
    } else {
        trimmed.chars().take(120).collect()
    }
}

fn split_stem_and_ext(file_name: &str) -> (String, String) {
    let path = Path::new(file_name);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .filter(|e| is_supported_sheet_ext(e))
        .unwrap_or_else(|| "skytune".to_string());
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("sheet");
    (sanitize_file_stem(stem), ext)
}

fn pick_unique_file_name(dir: &Path, stem: &str, ext: &str) -> String {
    let first = format!("{stem}.{ext}");
    if !dir.join(&first).exists() {
        return first;
    }
    for n in 2..10_000 {
        let cand = format!("{stem} ({n}).{ext}");
        if !dir.join(&cand).exists() {
            return cand;
        }
    }
    format!("{stem}_{}.{}", current_unix_ms(), ext)
}

fn current_unix_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn read_manifest(dir: &Path) -> SheetsManifest {
    let path = dir.join(SHEETS_MANIFEST_FILE);
    let Ok(text) = fs::read_to_string(path) else {
        return SheetsManifest::default();
    };
    serde_json::from_str::<SheetsManifest>(&text).unwrap_or_default()
}

fn write_manifest(dir: &Path, manifest: &SheetsManifest) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("无法创建 sheets 目录: {e}"))?;
    let path = dir.join(SHEETS_MANIFEST_FILE);
    let serialized = serde_json::to_string_pretty(manifest)
        .map_err(|e| format!("序列化曲库元数据失败: {e}"))?;
    fs::write(&path, serialized.as_bytes())
        .map_err(|e| format!("保存曲库元数据失败 ({}): {e}", path.display()))
}

fn key_name_to_pitch_level(raw: &str) -> Option<u8> {
    let upper = raw.trim().trim_matches('"').trim_matches('\'').to_ascii_uppercase();
    let token = upper.split_whitespace().next()?;
    match token {
        "C" => Some(0),
        "DB" | "C#" => Some(1),
        "D" => Some(2),
        "EB" | "D#" => Some(3),
        "E" => Some(4),
        "F" => Some(5),
        "GB" | "F#" => Some(6),
        "G" => Some(7),
        "AB" | "G#" => Some(8),
        "A" => Some(9),
        "BB" | "A#" => Some(10),
        "B" => Some(11),
        _ => None,
    }
}

fn count_skytune_notes_in_line(line: &str) -> usize {
    let trimmed = line.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('#')
        || trimmed.starts_with("//")
        || trimmed.starts_with('@')
        || trimmed.starts_with('[')
    {
        return 0;
    }
    let bytes = trimmed.as_bytes();
    let mut count = 0;
    let mut i = 0;
    while i + 1 < bytes.len() {
        let c0 = bytes[i].to_ascii_uppercase();
        let c1 = bytes[i + 1];
        if matches!(c0, b'A' | b'B' | b'C') && (b'1'..=b'5').contains(&c1) {
            let prev_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
            let next_ok = i + 2 >= bytes.len() || !bytes[i + 2].is_ascii_alphanumeric();
            if prev_ok && next_ok {
                count += 1;
                i += 2;
                continue;
            }
        }
        i += 1;
    }
    count
}

fn inspect_sheet_summary(path: &Path) -> SheetSummary {
    let Ok(bytes) = fs::read(path) else {
        return SheetSummary::default();
    };
    let Ok(raw_text) = decode_sheet_bytes(&bytes) else {
        return SheetSummary::default();
    };
    let trimmed = raw_text.trim_start_matches('\u{feff}').trim();

    let is_skytune = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("skytune"))
        .unwrap_or(false)
        || trimmed.starts_with("---")
        || trimmed.starts_with("format: skytune");

    if is_skytune {
        let mut summary = SheetSummary::default();
        let mut in_frontmatter = false;
        let mut frontmatter_closed = false;
        let mut in_raw_block = false;
        let mut note_count = 0usize;

        for (idx, line) in trimmed.lines().enumerate() {
            let l = line.trim();
            if idx == 0 && l == "---" {
                in_frontmatter = true;
                continue;
            }
            if in_frontmatter {
                if l == "---" {
                    in_frontmatter = false;
                    frontmatter_closed = true;
                    continue;
                }
                if let Some((k, v)) = l.split_once(':') {
                    let key = k.trim().to_ascii_lowercase();
                    let val = v.trim().trim_matches('"').trim_matches('\'').trim();
                    match key.as_str() {
                        "title" | "name" if !val.is_empty() => {
                            summary.title = Some(val.to_string());
                        }
                        "bpm" => {
                            if let Ok(b) = val.parse::<f64>() {
                                if b.is_finite() && b > 0.0 {
                                    summary.bpm = Some(b.round().clamp(30.0, 300.0) as u32);
                                }
                            }
                        }
                        "pitch_level" | "pitchlevel" => {
                            if let Ok(pl) = val.parse::<i32>() {
                                summary.pitch_level = Some(pl.rem_euclid(12) as u8);
                            }
                        }
                        "key" => {
                            if summary.pitch_level.is_none() {
                                summary.pitch_level = key_name_to_pitch_level(val);
                            }
                        }
                        _ => {}
                    }
                }
                continue;
            }

            if !frontmatter_closed && l.starts_with("format:") {
                continue;
            }
            if l.starts_with("@raw") {
                in_raw_block = true;
                continue;
            }
            if in_raw_block {
                if l.starts_with('@') || l.starts_with('[') || l.starts_with('|') {
                    in_raw_block = false;
                } else if !l.is_empty() && !l.starts_with('#') {
                    note_count += 1;
                    continue;
                }
            }
            if l.contains('|') {
                note_count += count_skytune_notes_in_line(l);
            }
        }
        summary.note_count = Some(note_count);
        return summary;
    }

    // Sky Studio JSON / UTF-16LE TXT / .skysheet
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
        let song = if let Some(arr) = val.as_array() {
            arr.first()
        } else if val.is_object() {
            Some(&val)
        } else {
            None
        };
        if let Some(obj) = song.and_then(|v| v.as_object()) {
            let title = obj
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let bpm = obj
                .get("bpm")
                .and_then(|v| v.as_f64())
                .filter(|b| b.is_finite() && *b > 0.0)
                .map(|b| b.round().clamp(30.0, 300.0) as u32);
            let pitch_level = obj
                .get("pitchLevel")
                .and_then(|v| v.as_i64())
                .map(|pl| pl.rem_euclid(12) as u8);
            let note_count = obj
                .get("songNotes")
                .and_then(|v| v.as_array())
                .map(|arr| arr.len());
            return SheetSummary {
                title,
                bpm,
                pitch_level,
                note_count,
            };
        }
    }

    SheetSummary::default()
}

fn find_sibling_audio(dir: &Path, stem: &str) -> Option<String> {
    let base_stem = stem.trim_end_matches("_sky_studio");
    for candidate_stem in [stem, base_stem] {
        for ext in SUPPORTED_AUDIO_EXTS {
            let cand = dir.join(format!("{candidate_stem}.{ext}"));
            if cand.is_file() {
                return Some(cand.to_string_lossy().to_string());
            }
        }
    }
    None
}

fn build_managed_sheet_item(
    dir: &Path,
    file_name: &str,
    manifest: &SheetsManifest,
) -> Option<ManagedSheetItem> {
    let path = dir.join(file_name);
    if !path.is_file() {
        return None;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())?;
    if !is_supported_sheet_ext(&ext) {
        return None;
    }
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(file_name);
    let summary = inspect_sheet_summary(&path);
    let display_name = manifest
        .display_names
        .get(file_name)
        .cloned()
        .filter(|s| !s.trim().is_empty())
        .or(summary.title)
        .unwrap_or_else(|| stem.trim_end_matches("_sky_studio").to_string());
    let modified_ms = fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let paired_audio_path = find_sibling_audio(dir, stem);

    Some(ManagedSheetItem {
        id: format!("sheet:{file_name}"),
        file_name: file_name.to_string(),
        display_name,
        sheet_path: path.to_string_lossy().to_string(),
        format: ext,
        bpm: summary.bpm,
        pitch_level: summary.pitch_level,
        note_count: summary.note_count,
        paired_audio_path,
        modified_ms,
    })
}

fn list_managed_sheets_in_dir(dir: &Path) -> Result<Vec<ManagedSheetItem>, String> {
    fs::create_dir_all(dir)
        .map_err(|e| format!("无法创建 sheets 目录 ({}): {e}", dir.display()))?;
    let manifest = read_manifest(dir);

    let mut disk_files: Vec<String> = Vec::new();
    let entries = fs::read_dir(dir)
        .map_err(|e| format!("读取 sheets 目录失败 ({}): {e}", dir.display()))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(fname) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if fname.starts_with('.') {
            continue;
        }
        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        if is_supported_sheet_ext(ext) {
            disk_files.push(fname.to_string());
        }
    }

    let disk_set: HashSet<String> = disk_files.iter().cloned().collect();
    let mut ordered_names: Vec<String> = Vec::with_capacity(disk_files.len());
    let mut seen: HashSet<String> = HashSet::new();

    for name in &manifest.order {
        if disk_set.contains(name) && seen.insert(name.clone()) {
            ordered_names.push(name.clone());
        }
    }

    let mut extras: Vec<(String, u64)> = disk_files
        .into_iter()
        .filter(|name| !seen.contains(name))
        .map(|name| {
            let mtime = fs::metadata(dir.join(&name))
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            (name, mtime)
        })
        .collect();
    // Newly discovered files in Explorer appear newest-first, tie-breaking alphabetically
    extras.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    for (name, _) in extras {
        ordered_names.push(name);
    }

    let mut items = Vec::with_capacity(ordered_names.len());
    for fname in ordered_names {
        if let Some(item) = build_managed_sheet_item(dir, &fname, &manifest) {
            items.push(item);
        }
    }
    Ok(items)
}

fn import_sheet_bytes_to_dir(
    dir: &Path,
    raw_file_name: &str,
    bytes: &[u8],
) -> Result<ImportSheetResult, String> {
    fs::create_dir_all(dir)
        .map_err(|e| format!("无法创建 sheets 目录 ({}): {e}", dir.display()))?;
    let (stem, ext) = split_stem_and_ext(raw_file_name);
    let desired = format!("{stem}.{ext}");
    let mut manifest = read_manifest(dir);

    // Avoid duplicating identical file content when re-opening the same external sheet
    let exact_candidate = dir.join(&desired);
    if exact_candidate.is_file() {
        if let Ok(existing_bytes) = fs::read(&exact_candidate) {
            if existing_bytes == bytes {
                if !manifest.order.iter().any(|n| n == &desired) {
                    manifest.order.insert(0, desired.clone());
                    let _ = write_manifest(dir, &manifest);
                }
                let item = build_managed_sheet_item(dir, &desired, &manifest)
                    .ok_or_else(|| format!("无法读取曲库文件: {desired}"))?;
                return Ok(ImportSheetResult {
                    item,
                    copied: false,
                    already_in_library: true,
                });
            }
        }
    }

    let target_name = pick_unique_file_name(dir, &stem, &ext);
    let target_path = dir.join(&target_name);
    fs::write(&target_path, bytes)
        .map_err(|e| format!("复制曲谱到 sheets 目录失败 ({}): {e}", target_path.display()))?;

    manifest.order.retain(|n| n != &target_name);
    manifest.order.insert(0, target_name.clone());
    write_manifest(dir, &manifest)?;

    let item = build_managed_sheet_item(dir, &target_name, &manifest)
        .ok_or_else(|| format!("无法读取已导入的曲谱文件: {target_name}"))?;
    Ok(ImportSheetResult {
        item,
        copied: true,
        already_in_library: false,
    })
}

fn import_sheet_file_to_dir(dir: &Path, source_path: &Path) -> Result<ImportSheetResult, String> {
    fs::create_dir_all(dir)
        .map_err(|e| format!("无法创建 sheets 目录 ({}): {e}", dir.display()))?;

    if !source_path.is_file() {
        return Err(format!("找不到曲谱文件: {}", source_path.display()));
    }

    // If source_path is already directly inside `sheets/`, reuse it without making a copy
    if let (Ok(canon_dir), Ok(canon_src)) = (fs::canonicalize(dir), fs::canonicalize(source_path)) {
        if canon_src.parent() == Some(canon_dir.as_path()) {
            if let Some(fname) = canon_src.file_name().and_then(|s| s.to_str()) {
                let mut manifest = read_manifest(dir);
                if !manifest.order.iter().any(|n| n == fname) {
                    manifest.order.insert(0, fname.to_string());
                    let _ = write_manifest(dir, &manifest);
                }
                let item = build_managed_sheet_item(dir, fname, &manifest)
                    .ok_or_else(|| format!("无法读取曲库文件: {fname}"))?;
                return Ok(ImportSheetResult {
                    item,
                    copied: false,
                    already_in_library: true,
                });
            }
        }
    }

    let bytes = fs::read(source_path)
        .map_err(|e| format!("读取源文件失败 ({}): {e}", source_path.display()))?;
    let raw_name = source_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("sheet.skytune");
    import_sheet_bytes_to_dir(dir, raw_name, &bytes)
}

fn save_managed_sheet_in_dir(
    dir: &Path,
    file_name: &str,
    content: &str,
    utf16le: bool,
) -> Result<ManagedSheetItem, String> {
    fs::create_dir_all(dir)
        .map_err(|e| format!("无法创建 sheets 目录 ({}): {e}", dir.display()))?;
    let safe = validate_managed_file_name(file_name)?;
    let target_path = dir.join(safe);
    write_sheet_text(&target_path.to_string_lossy(), content, utf16le)?;

    let mut manifest = read_manifest(dir);
    if !manifest.order.iter().any(|n| n == safe) {
        manifest.order.insert(0, safe.to_string());
        write_manifest(dir, &manifest)?;
    }

    build_managed_sheet_item(dir, safe, &manifest)
        .ok_or_else(|| format!("无法读取已保存的曲谱文件: {safe}"))
}

fn delete_managed_sheet_in_dir(dir: &Path, file_name: &str) -> Result<(), String> {
    let safe = validate_managed_file_name(file_name)?;
    let path = dir.join(safe);
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|e| format!("删除曲谱文件失败 ({}): {e}", path.display()))?;
    }
    let mut manifest = read_manifest(dir);
    manifest.order.retain(|n| n != safe);
    manifest.display_names.remove(safe);
    write_manifest(dir, &manifest)
}

fn reorder_managed_sheets_in_dir(
    dir: &Path,
    ordered_file_names: &[String],
) -> Result<Vec<ManagedSheetItem>, String> {
    let mut manifest = read_manifest(dir);
    let mut next_order: Vec<String> = Vec::with_capacity(ordered_file_names.len());
    let mut seen: HashSet<String> = HashSet::new();

    for name in ordered_file_names {
        if let Ok(safe) = validate_managed_file_name(name) {
            if dir.join(safe).is_file() && seen.insert(safe.to_string()) {
                next_order.push(safe.to_string());
            }
        }
    }
    for existing in &manifest.order {
        if dir.join(existing).is_file() && seen.insert(existing.clone()) {
            next_order.push(existing.clone());
        }
    }

    manifest.order = next_order;
    write_manifest(dir, &manifest)?;
    list_managed_sheets_in_dir(dir)
}

fn rename_managed_sheet_in_dir(
    dir: &Path,
    file_name: &str,
    new_name: &str,
) -> Result<ManagedSheetItem, String> {
    let safe = validate_managed_file_name(file_name)?;
    let old_path = dir.join(safe);
    if !old_path.is_file() {
        return Err(format!("找不到要重命名的曲谱: {safe}"));
    }

    let trimmed_title = new_name.trim();
    if trimmed_title.is_empty() {
        return Err("曲谱名称不能为空".to_string());
    }

    let (_, ext) = split_stem_and_ext(safe);
    let desired_stem = sanitize_file_stem(trimmed_title);
    let desired_file_name = format!("{desired_stem}.{ext}");

    let final_file_name = if desired_file_name.eq_ignore_ascii_case(safe) {
        if desired_file_name != safe {
            let _ = fs::rename(&old_path, dir.join(&desired_file_name));
            desired_file_name
        } else {
            safe.to_string()
        }
    } else {
        let unique = pick_unique_file_name(dir, &desired_stem, &ext);
        fs::rename(&old_path, dir.join(&unique))
            .map_err(|e| format!("重命名曲谱文件失败: {e}"))?;
        unique
    };

    let mut manifest = read_manifest(dir);
    if let Some(pos) = manifest.order.iter().position(|n| n == safe) {
        manifest.order[pos] = final_file_name.clone();
    } else if !manifest.order.iter().any(|n| n == &final_file_name) {
        manifest.order.insert(0, final_file_name.clone());
    }
    manifest.display_names.remove(safe);
    manifest
        .display_names
        .insert(final_file_name.clone(), trimmed_title.to_string());
    write_manifest(dir, &manifest)?;

    build_managed_sheet_item(dir, &final_file_name, &manifest)
        .ok_or_else(|| format!("重命名后无法读取曲谱: {final_file_name}"))
}

fn duplicate_managed_sheet_in_dir(dir: &Path, file_name: &str) -> Result<ManagedSheetItem, String> {
    let safe = validate_managed_file_name(file_name)?;
    let src_path = dir.join(safe);
    if !src_path.is_file() {
        return Err(format!("找不到要复制的曲谱: {safe}"));
    }

    let manifest_before = read_manifest(dir);
    let original_item = build_managed_sheet_item(dir, safe, &manifest_before);
    let (stem, ext) = split_stem_and_ext(safe);
    let copy_stem = format!("{stem} (副本)");
    let copy_file_name = pick_unique_file_name(dir, &copy_stem, &ext);
    fs::copy(&src_path, dir.join(&copy_file_name))
        .map_err(|e| format!("复制曲谱副本失败: {e}"))?;

    let mut manifest = manifest_before;
    if let Some(pos) = manifest.order.iter().position(|n| n == safe) {
        manifest.order.insert(pos + 1, copy_file_name.clone());
    } else {
        manifest.order.insert(0, copy_file_name.clone());
    }
    if let Some(orig) = original_item {
        manifest
            .display_names
            .insert(copy_file_name.clone(), format!("{} (副本)", orig.display_name));
    }
    write_manifest(dir, &manifest)?;

    build_managed_sheet_item(dir, &copy_file_name, &manifest)
        .ok_or_else(|| format!("无法读取新建的曲谱副本: {copy_file_name}"))
}

pub fn list_managed_sheets() -> Result<Vec<ManagedSheetItem>, String> {
    let dir = resolve_sheets_dir()?;
    list_managed_sheets_in_dir(&dir)
}

pub fn import_sheet_file(source_path: &str) -> Result<ImportSheetResult, String> {
    let dir = resolve_sheets_dir()?;
    import_sheet_file_to_dir(&dir, Path::new(source_path))
}

pub fn import_sheet_bytes(file_name: &str, bytes: &[u8]) -> Result<ImportSheetResult, String> {
    let dir = resolve_sheets_dir()?;
    import_sheet_bytes_to_dir(&dir, file_name, bytes)
}

pub fn save_managed_sheet(
    file_name: &str,
    content: &str,
    utf16le: bool,
) -> Result<ManagedSheetItem, String> {
    let dir = resolve_sheets_dir()?;
    save_managed_sheet_in_dir(&dir, file_name, content, utf16le)
}

pub fn delete_managed_sheet(file_name: &str) -> Result<(), String> {
    let dir = resolve_sheets_dir()?;
    delete_managed_sheet_in_dir(&dir, file_name)
}

pub fn reorder_managed_sheets(ordered_file_names: &[String]) -> Result<Vec<ManagedSheetItem>, String> {
    let dir = resolve_sheets_dir()?;
    reorder_managed_sheets_in_dir(&dir, ordered_file_names)
}

pub fn rename_managed_sheet(file_name: &str, new_name: &str) -> Result<ManagedSheetItem, String> {
    let dir = resolve_sheets_dir()?;
    rename_managed_sheet_in_dir(&dir, file_name, new_name)
}

pub fn duplicate_managed_sheet(file_name: &str) -> Result<ManagedSheetItem, String> {
    let dir = resolve_sheets_dir()?;
    duplicate_managed_sheet_in_dir(&dir, file_name)
}

pub fn open_sheets_folder(select_file: Option<&str>) -> Result<(), String> {
    let dir = resolve_sheets_dir()?;
    let target_file = select_file
        .and_then(|f| validate_managed_file_name(f).ok())
        .map(|f| dir.join(f))
        .filter(|p| p.is_file());

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("explorer");
        if let Some(file_path) = target_file {
            cmd.arg(format!("/select,{}", file_path.display()));
        } else {
            cmd.arg(&dir);
        }
        cmd.spawn()
            .map_err(|e| format!("无法打开资源管理器: {e}"))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        if let Some(file_path) = target_file {
            cmd.arg("-R").arg(file_path);
        } else {
            cmd.arg(&dir);
        }
        cmd.spawn().map_err(|e| format!("无法打开 Finder: {e}"))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = target_file;
        Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("无法打开文件管理器: {e}"))?;
        Ok(())
    }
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

    #[test]
    fn managed_sheets_import_reorder_rename_duplicate_and_delete() {
        let root = std::env::temp_dir().join("skytune_managed_sheets_unit_test");
        let _ = fs::remove_dir_all(&root);
        let sheets_dir = root.join("sheets");
        let external_dir = root.join("external");
        fs::create_dir_all(&external_dir).unwrap();

        let ext_json = external_dir.join("starlight.json");
        let ext_skytune = external_dir.join("moon.skytune");
        fs::write(
            &ext_json,
            r#"[{"name":"Starlight","bpm":96,"pitchLevel":2,"songNotes":[{"time":0,"key":"1Key0"},{"time":500,"key":"1Key4"}]}]"#,
        )
        .unwrap();
        fs::write(
            &ext_skytune,
            "---\nformat: skytune/1\ntitle: Moon River\nbpm: 84\nkey: F\n---\n| A1 B3 C1 - |\n",
        )
        .unwrap();

        // Import first external sheet -> copied into sheets/
        let res1 = import_sheet_file_to_dir(&sheets_dir, &ext_json).unwrap();
        assert!(res1.copied);
        assert!(!res1.already_in_library);
        assert_eq!(res1.item.display_name, "Starlight");
        assert_eq!(res1.item.bpm, Some(96));
        assert_eq!(res1.item.pitch_level, Some(2));
        assert_eq!(res1.item.note_count, Some(2));

        // Re-importing identical external file deduplicates cleanly
        let res1_dup = import_sheet_file_to_dir(&sheets_dir, &ext_json).unwrap();
        assert!(!res1_dup.copied);
        assert!(res1_dup.already_in_library);
        assert_eq!(res1_dup.item.file_name, res1.item.file_name);

        // Opening a file already inside sheets/ does not copy
        let res1_inplace =
            import_sheet_file_to_dir(&sheets_dir, Path::new(&res1.item.sheet_path)).unwrap();
        assert!(!res1_inplace.copied);
        assert!(res1_inplace.already_in_library);

        // Import second sheet -> prepended to top
        let res2 = import_sheet_file_to_dir(&sheets_dir, &ext_skytune).unwrap();
        assert!(res2.copied);
        assert_eq!(res2.item.display_name, "Moon River");
        assert_eq!(res2.item.bpm, Some(84));
        assert_eq!(res2.item.pitch_level, Some(5)); // F major
        assert_eq!(res2.item.note_count, Some(3));

        let listed = list_managed_sheets_in_dir(&sheets_dir).unwrap();
        assert_eq!(
            listed.iter().map(|i| i.file_name.as_str()).collect::<Vec<_>>(),
            vec!["moon.skytune", "starlight.json"]
        );

        // Reorder list
        let reordered = reorder_managed_sheets_in_dir(
            &sheets_dir,
            &["starlight.json".to_string(), "moon.skytune".to_string()],
        )
        .unwrap();
        assert_eq!(
            reordered.iter().map(|i| i.file_name.as_str()).collect::<Vec<_>>(),
            vec!["starlight.json", "moon.skytune"]
        );

        // Rename preserves list position & updates display name + filename
        let renamed =
            rename_managed_sheet_in_dir(&sheets_dir, "starlight.json", "星光序曲").unwrap();
        assert_eq!(renamed.file_name, "星光序曲.json");
        assert_eq!(renamed.display_name, "星光序曲");
        let after_rename = list_managed_sheets_in_dir(&sheets_dir).unwrap();
        assert_eq!(
            after_rename.iter().map(|i| i.file_name.as_str()).collect::<Vec<_>>(),
            vec!["星光序曲.json", "moon.skytune"]
        );

        // Duplicate inserts right after original
        let duplicated = duplicate_managed_sheet_in_dir(&sheets_dir, "星光序曲.json").unwrap();
        assert_eq!(duplicated.display_name, "星光序曲 (副本)");
        let after_dup = list_managed_sheets_in_dir(&sheets_dir).unwrap();
        assert_eq!(after_dup.len(), 3);
        assert_eq!(after_dup[1].file_name, duplicated.file_name);

        // Delete removes file and manifest entry
        delete_managed_sheet_in_dir(&sheets_dir, &duplicated.file_name).unwrap();
        let after_del = list_managed_sheets_in_dir(&sheets_dir).unwrap();
        assert_eq!(after_del.len(), 2);

        // Reject path traversal
        assert!(delete_managed_sheet_in_dir(&sheets_dir, "../evil.json").is_err());

        let _ = fs::remove_dir_all(&root);
    }
}
