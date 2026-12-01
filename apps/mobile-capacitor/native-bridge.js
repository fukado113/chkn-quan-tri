/* Cầu nối mỏng cho App Android (Capacitor) — lưu dữ liệu vào bộ nhớ nội bộ ứng dụng & xử lý nút Back */
(function () {
  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : {};
  }

  const DIR = 'DATA'; // Directory.Data (bộ nhớ riêng của app, không bị Chrome xóa cache)
  const SUBDIR = 'chkn_backups';

  window.CHKN_NATIVE = {
    platform: 'android-capacitor',
    async getBackupInfo() {
      return { folderName: 'Bộ nhớ riêng App Android (/chkn_backups)' };
    },
    async writeBackup({ latestFileName, dailyFileName, content, maxDays }) {
      const { Filesystem } = getPlugins();
      if (!Filesystem) throw new Error('Capacitor Filesystem chưa sẵn sàng.');
      const opts = { directory: DIR, encoding: 'utf8', recursive: true };
      await Filesystem.writeFile({ path: `${SUBDIR}/${latestFileName}`, data: content, ...opts });
      await Filesystem.writeFile({ path: `${SUBDIR}/${dailyFileName}`, data: content, ...opts });

      // Xoay vòng giữ đúng maxDays bản theo ngày
      try {
        const res = await Filesystem.readdir({ path: SUBDIR, directory: DIR });
        const files = (res.files || [])
          .map(f => (typeof f === 'string' ? f : f.name))
          .filter(n => /^CHKN_Backup_\d{4}-\d{2}-\d{2}\.json$/.test(n))
          .sort();
        const limit = Number(maxDays) || 30;
        while (files.length > limit) {
          const oldest = files.shift();
          if (oldest) await Filesystem.deleteFile({ path: `${SUBDIR}/${oldest}`, directory: DIR }).catch(() => {});
        }
      } catch (_) {}

      return { folderName: 'Bộ nhớ riêng App Android (/chkn_backups)' };
    },
    async readLatestBackup() {
      const { Filesystem } = getPlugins();
      if (!Filesystem) return '';
      try {
        const res = await Filesystem.readFile({
          path: `${SUBDIR}/CHKN_AutoBackup_Latest.json`,
          directory: DIR,
          encoding: 'utf8'
        });
        return typeof res.data === 'string' ? res.data : '';
      } catch (_) {
        return '';
      }
    }
  };

  // Nút Back vật lý trên Android: ưu tiên đóng modal -> về Tab 0 trước khi thoát app
  window.addEventListener('DOMContentLoaded', () => {
    const { App } = getPlugins();
    if (!App || typeof App.addListener !== 'function') return;
    App.addListener('backButton', () => {
      const openModal = document.querySelector('.modal.open, .cmd-modal.open, .modal-wrap.open');
      if (openModal) {
        openModal.classList.remove('open');
        return;
      }
      if (typeof state !== 'undefined' && state.activeTab !== 'dash' && typeof switchTab === 'function') {
        switchTab('dash');
        return;
      }
      App.exitApp();
    });
  });
})();
