//! Persistent storage for user-imported Sky-Tune Studio Theme Packs (`*.skytune-theme.json`).

use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

pub fn sanitize_theme_id(id: &str) -> Result<String, String> {
    let cleaned: String = id
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-').to_string();
    if trimmed.is_empty() || trimmed == "default" {
        return Err("Invalid theme pack id".to_string());
    }
    Ok(trimmed.chars().take(64).collect())
}

fn themes_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    let dir = base.join("themes");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create themes dir: {e}"))?;
    Ok(dir)
}

pub fn read_theme_file(path: &str) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("Failed to read theme file {path}: {e}"))?;
    let slice = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        &bytes[3..]
    } else {
        &bytes
    };
    String::from_utf8(slice.to_vec()).map_err(|e| format!("Theme file must be valid UTF-8 JSON: {e}"))
}

fn list_themes_in_dir(dir: &Path) -> Result<Vec<String>, String> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut paths: Vec<PathBuf> = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read themes directory: {e}"))?
        .flatten()
        .map(|entry| entry.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|ext| ext.to_str())
                    .map(|ext| ext.eq_ignore_ascii_case("json"))
                    .unwrap_or(false)
        })
        .collect();
    paths.sort();

    let mut out = Vec::with_capacity(paths.len());
    for p in paths {
        if let Ok(text) = read_theme_file(&p.to_string_lossy()) {
            out.push(text);
        }
    }
    Ok(out)
}

fn save_theme_in_dir(dir: &Path, id: &str, content: &str) -> Result<String, String> {
    let safe_id = sanitize_theme_id(id)?;
    fs::create_dir_all(dir).map_err(|e| format!("Failed to create themes dir: {e}"))?;
    let file_path = dir.join(format!("{safe_id}.skytune-theme.json"));
    fs::write(&file_path, content.as_bytes())
        .map_err(|e| format!("Failed to save theme pack: {e}"))?;
    Ok(file_path.to_string_lossy().to_string())
}

fn delete_theme_in_dir(dir: &Path, id: &str) -> Result<(), String> {
    let safe_id = sanitize_theme_id(id)?;
    let file_path = dir.join(format!("{safe_id}.skytune-theme.json"));
    if file_path.exists() {
        fs::remove_file(&file_path).map_err(|e| format!("Failed to delete theme pack: {e}"))?;
    }
    Ok(())
}

pub fn list_installed_themes(app: &AppHandle) -> Result<Vec<String>, String> {
    let dir = themes_dir(app)?;
    list_themes_in_dir(&dir)
}

pub fn save_installed_theme(app: &AppHandle, id: &str, content: &str) -> Result<String, String> {
    let dir = themes_dir(app)?;
    save_theme_in_dir(&dir, id, content)
}

pub fn delete_installed_theme(app: &AppHandle, id: &str) -> Result<(), String> {
    let dir = themes_dir(app)?;
    delete_theme_in_dir(&dir, id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_theme_ids_and_rejects_default() {
        assert_eq!(sanitize_theme_id("My Theme! 01").unwrap(), "my-theme--01");
        assert!(sanitize_theme_id("default").is_err());
        assert!(sanitize_theme_id("   ").is_err());
    }

    #[test]
    fn saves_lists_and_deletes_theme_pack_files() {
        let dir = std::env::temp_dir().join("skytune_theme_io_unit_test");
        let _ = fs::remove_dir_all(&dir);

        let sample = r#"{"id":"pastel-sky","name":"Pastel Sky"}"#;
        let saved = save_theme_in_dir(&dir, "pastel-sky", sample).unwrap();
        assert!(saved.ends_with("pastel-sky.skytune-theme.json"));

        let listed = list_themes_in_dir(&dir).unwrap();
        assert_eq!(listed, vec![sample.to_string()]);

        delete_theme_in_dir(&dir, "pastel-sky").unwrap();
        assert!(list_themes_in_dir(&dir).unwrap().is_empty());

        let _ = fs::remove_dir_all(&dir);
    }
}
