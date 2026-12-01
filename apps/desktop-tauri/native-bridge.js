/* Cầu nối mỏng cho App Windows (Tauri v2) — nối js/15-storage-vault.js vào ổ cứng thật */
(function () {
  function getInvoke() {
    return window.__TAURI__ && window.__TAURI__.core && typeof window.__TAURI__.core.invoke === 'function'
      ? window.__TAURI__.core.invoke
      : null;
  }

  window.CHKN_NATIVE = {
    platform: 'windows-tauri',
    async getBackupInfo() {
      const invoke = getInvoke();
      if (!invoke) return { folderName: 'CHKN_QuanTri/backups' };
      return invoke('get_backup_info');
    },
    async writeBackup({ latestFileName, dailyFileName, content, maxDays }) {
      const invoke = getInvoke();
      if (!invoke) throw new Error('Tauri runtime chưa sẵn sàng.');
      return invoke('write_backup', {
        latestFileName,
        dailyFileName,
        content,
        maxDays: Number(maxDays) || 30
      });
    },
    async readLatestBackup() {
      const invoke = getInvoke();
      if (!invoke) return '';
      return invoke('read_latest_backup');
    }
  };
})();
