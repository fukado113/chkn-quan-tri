use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use tauri::Manager;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BackupInfo {
    folder_name: String,
}

fn backup_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Không xác định được thư mục AppData: {}", e))?;
    let dir = base.join("backups");
    fs::create_dir_all(&dir).map_err(|e| format!("Không tạo được thư mục sao lưu: {}", e))?;
    Ok(dir)
}

#[tauri::command]
fn get_backup_info(app: tauri::AppHandle) -> Result<BackupInfo, String> {
    let dir = backup_dir(&app)?;
    Ok(BackupInfo {
        folder_name: dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
fn write_backup(
    app: tauri::AppHandle,
    latest_file_name: String,
    daily_file_name: String,
    content: String,
    max_days: usize,
) -> Result<BackupInfo, String> {
    let dir = backup_dir(&app)?;
    let safe_latest = PathBuf::from(&latest_file_name)
        .file_name()
        .ok_or("Tên tệp latest không hợp lệ")?
        .to_os_string();
    let safe_daily = PathBuf::from(&daily_file_name)
        .file_name()
        .ok_or("Tên tệp daily không hợp lệ")?
        .to_os_string();

    fs::write(dir.join(safe_latest), &content)
        .map_err(|e| format!("Lỗi ghi bản mới nhất: {}", e))?;
    fs::write(dir.join(safe_daily), &content)
        .map_err(|e| format!("Lỗi ghi bản theo ngày: {}", e))?;

    // Xoay vòng giữ đúng max_days bản sao lưu theo ngày (mặc định 30 ngày)
    let limit = if max_days == 0 { 30 } else { max_days };
    let mut daily_files: Vec<String> = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| name.starts_with("CHKN_Backup_") && name.ends_with(".json"))
        .collect();
    daily_files.sort();
    while daily_files.len() > limit {
        let oldest = daily_files.remove(0);
        let _ = fs::remove_file(dir.join(oldest));
    }

    Ok(BackupInfo {
        folder_name: dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
fn read_latest_backup(app: tauri::AppHandle) -> Result<String, String> {
    let dir = backup_dir(&app)?;
    let latest = dir.join("CHKN_AutoBackup_Latest.json");
    if !latest.exists() {
        return Ok(String::new());
    }
    fs::read_to_string(latest).map_err(|e| format!("Không đọc được bản sao lưu: {}", e))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_backup_info,
            write_backup,
            read_latest_backup
        ])
        .run(tauri::generate_context!())
        .expect("Lỗi khởi chạy App Windows Quản trị Đội CHKN");
}
