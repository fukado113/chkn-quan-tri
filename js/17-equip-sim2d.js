/* ==========================================================================
   17. MÔ PHỎNG 2D TƯƠNG TÁC SIÊU THỰC — TAB 10 KHO THIẾT BỊ CHKN
       - 3 mô hình vector 2D chi tiết cao (SVG + đổ bóng ánh kim + mặt cắt bồn
         + hoạt họa phun nước/bọt 2D & đèn chớp ưu tiên):
         1) Xe chữa cháy Rosenbauer PANTHER 6x6 (Panther 1 & 2)
         2) Xe chữa cháy TITAN 6x6
         3) Sơ đồ 2D Hạ tầng Nguồn nước Cảng (6 Bể = 2.520 m³ · 29 Trụ · 2 Hồ)
       - Chạm trực tiếp vào từng bộ phận trên hình -> hiện thông số kỹ thuật
         vắn tắt & trang bị thật theo QĐ 238-CHK / Phương án PCCC 2025.
       - Cho phép sửa & lưu thông số thật cho từng điểm chạm (cô lập tại
         chkn.equip.sim2d.v1, không ảnh hưởng Tab 0–9).
   ========================================================================== */
'use strict';

const SIM2D_CUSTOM_KEY = 'chkn.equip.sim2d.v1';

const SIM2D_MODELS = {
  panther: {
    id: 'panther',
    title: '🚒 Xe chữa cháy Rosenbauer PANTHER 6×6 (Panther 1 & 2)',
    subtitle: 'Chạm trực tiếp vào lăng nóc, lăng mũi, cabin, bồn nước hoặc khoang dụng cụ để xem thông số & trang bị thật.',
    hotspots: [
      {
        id: 'roof_turret', num: 1, x: 470, y: 76,
        name: 'Lăng giá nóc (Roof Turret)',
        tag: 'Phun chính tầm xa',
        specs: [
          'Điều khiển điện-thủy lực từ Cabin',
          'Chế độ phun: Nước · Bọt Foam · Phun sương/đặc',
          'Góc xoay ngang 270° · Nâng hạ -15° đến +70°',
          'Trang bị theo xe: 3 lăng bọt + 5–7 lăng nước'
        ],
        note: 'Dùng dập cháy thân tàu bay, động cơ và khoang hàng từ khoảng cách an toàn.'
      },
      {
        id: 'bumper_turret', num: 2, x: 742, y: 214,
        name: 'Lăng mũi xe (Bumper Monitor)',
        tag: 'Phun cận & gầm tàu bay',
        specs: [
          'Điều khiển joystick trực tiếp trong Cabin',
          'Phun nước · Bọt Foam · Bột khô (DCP)',
          'Góc quét rộng phía trước & gầm thân tàu bay',
          'Tích hợp đầu phun bảo vệ gầm xe (Under-truck nozzles)'
        ],
        note: 'Ưu tiên dập cháy tràn nhiên liệu trên sân đỗ và làm mát bánh/càng tàu bay.'
      },
      {
        id: 'cabin', num: 3, x: 642, y: 152,
        name: 'Cabin Tổ lái & Tổ chiến đấu',
        tag: 'Trang bị QĐ 238-CHK',
        specs: [
          'Panther 1: 5 bộ SCBA · 5 bộ bảo hộ Rosenbauer',
          'Panther 2: 4 bộ SCBA · 4 bộ bảo hộ Rosenbauer',
          'Bộ đàm cầm tay · 4 đèn pin · 5 đèn pin gắn mũ',
          '4–5 dao cắt dây cứu hộ · 5 mũ & 5 đôi găng tay chống cháy'
        ],
        note: 'Ghế ngồi tích hợp giá cài bình khí thở SCBA giúp chiến sĩ mang nhanh khi xuất xe.'
      },
      {
        id: 'tanks', num: 4, x: 382, y: 154,
        name: 'Bồn Nước · Bồn Bọt Foam · Bình Bột DCP',
        tag: 'Mặt cắt trữ lượng',
        specs: [
          'Bồn nước chữa cháy dung tích lớn (chống sóng)',
          'Bồn dung dịch tạo bọt Foam AFFF chuyên dụng hàng không',
          'Hệ thống bột chữa cháy khô DCP kèm bình khí đẩy',
          'Hiển thị mức nước/bọt điện tử liên tục trong Cabin'
        ],
        note: 'Bạn có thể bấm "Sửa thông số" để điền chính xác số lít nước/bọt theo lý lịch máy thực tế.'
      },
      {
        id: 'pump', num: 5, x: 256, y: 198,
        name: 'Khoang Bơm chính & Bộ trộn bọt (PTO)',
        tag: 'Bơm ly tâm áp lực cao',
        specs: [
          'Bơm ly tâm công suất lớn (vừa chạy vừa phun Pump & Roll)',
          'Lăng phun đa năng Rosenbauer Rb 101 · Đầu nối foam Sx 101',
          'Ống hút foam · Giỏ lọc · 5 khóa mở họng phun hút',
          'Máy phát điện · Cuộn vòi su bên tài'
        ],
        note: 'Khởi động kiểm tra định kỳ tối thiểu 15 phút/lần theo QT kiểm tra hạ tầng PCCC.'
      },
      {
        id: 'rescue_bay', num: 6, x: 486, y: 206,
        name: 'Khoang Dụng cụ Cứu nạn (Hông xe)',
        tag: 'Trang bị QĐ 238-CHK',
        specs: [
          '1 bộ dụng cụ cứu nạn thủy lực · 1 cưa máy · 1 cưa xoay chiều',
          '5 cuộn vòi 30m (Ø50/Ø64) · 5–6 bộ khớp nối',
          '2–3 kìm cộng lực 61cm · Rìu cứu hộ · Xà beng 95cm/1.65m',
          '1 bình CO2 cầm tay + 1 bình bột DCP · 2 túi dây cứu hộ'
        ],
        note: 'Cửa cuốn nhôm chống bụi, đèn LED tự sáng khi mở khoang vào ban đêm.'
      },
      {
        id: 'chassis', num: 7, x: 356, y: 266,
        name: 'Khung gầm 6×6 & Hệ thống Bánh địa hình',
        tag: 'Cơ động sân bay',
        specs: [
          'Dẫn động 6×6 toàn thời gian (vượt địa hình mềm quanh đường CHC)',
          'Trang bị: Kích nâng ô tô · Chèn lốp · Tuýp mở lốp',
          'Gia tốc nhanh đáp ứng thời gian tiếp cận ≤ 3 phút',
          'Bố trí trực sẵn sàng tại Trạm cứu hỏa số 1 & số 2'
        ],
        note: 'Đảm bảo triển khai nhanh đến mọi điểm trên đường cất hạ cánh và sân đỗ.'
      }
    ]
  },

  titan: {
    id: 'titan',
    title: '🚒 Xe chữa cháy TITAN 6×6',
    subtitle: 'Chạm từng khu vực trên xe TITAN để xem thông số & danh mục trang bị thật theo QĐ 238-CHK.',
    hotspots: [
      {
        id: 'titan_roof', num: 1, x: 492, y: 76,
        name: 'Lăng giá nóc & Thang nới rộng cứu hộ',
        tag: 'Phun chính + Cứu hộ trên cao',
        specs: [
          'Lăng giá nóc điều khiển từ Cabin (có tay quay dự phòng)',
          '1 thang nới rộng cứu hộ tiếp cận cửa tàu bay (duy nhất trên TITAN)',
          '1 thang cứu hộ mục đích chung',
          'Phối hợp 3 lăng phun bọt + 6 lăng phun nước'
        ],
        note: 'TITAN mang thang nới rộng chuyên dụng phục vụ tiếp cận cứu nạn trên cao.'
      },
      {
        id: 'titan_bumper', num: 2, x: 744, y: 216,
        name: 'Lăng mũi xe & Đèn chiếu sáng hiện trường',
        tag: 'Phun tầm gần',
        specs: [
          'Lăng phun mũi xe dập cháy mặt sân đỗ & gầm tàu bay',
          'Hỗ trợ phun nước và bọt Foam',
          'Đèn pha chiếu sáng công suất cao khi tác chiến ban đêm'
        ],
        note: 'Phối hợp cùng Panther 1 & Panther 2 trong đội hình 3 xe chữa cháy chuyên ngành.'
      },
      {
        id: 'titan_cabin', num: 3, x: 644, y: 152,
        name: 'Cabin xe TITAN',
        tag: 'Trang bị QĐ 238-CHK',
        specs: [
          '4–5 bộ quần áo chống cháy (áo, quần, giày, mũ)',
          '4–5 bộ bình oxy & mặt nạ khí thở (SCBA)',
          '3 đèn cầm tay · 1 tay quay điều khiển lăng giá'
        ],
        note: 'Bố trí kíp lái xe và chiến sĩ sẵn sàng xuất kích ngay khi có báo động.'
      },
      {
        id: 'titan_tanks', num: 4, x: 374, y: 150,
        name: 'Bồn Nước · Bồn Bọt Foam & Hệ thống Bơm',
        tag: 'Nguồn chất chữa cháy',
        specs: [
          'Bồn chứa nước & bồn bọt Foam công suất lớn',
          'Ống hút foam · Giỏ lọc · 2 khóa mở trụ & van họng phun/hút',
          'Vòi su cuộn hai bên hông (bên tài & bên phụ)'
        ],
        note: 'Bấm "Sửa thông số" để cập nhật chính xác dung tích bồn và công suất bơm thực tế.'
      },
      {
        id: 'titan_hose', num: 5, x: 254, y: 204,
        name: 'Khoang Vòi chữa cháy & Khớp nối (12 cuộn)',
        tag: 'Mang nhiều vòi nhất Đội',
        specs: [
          '12 cuộn vòi chữa cháy 30m (Ø50mm & Ø64mm)',
          '6 lăng phun nước · 3 lăng phun bọt · 8 bộ khớp nối',
          '4 đầu chuyển đổi vòi · Tay quay vòi su'
        ],
        note: 'Đáp ứng triển khai đường vòi kéo dài từ các trụ nước nội Cảng vào hiện trường.'
      },
      {
        id: 'titan_rescue', num: 6, x: 486, y: 204,
        name: 'Khoang Dụng cụ Cứu nạn & Phá dỡ',
        tag: 'Trang bị QĐ 238-CHK',
        specs: [
          '1 bộ cứu nạn bằng tay + 1 thùng kìm nống, kích thủy lực (16 loại)',
          '1 máy cưa Husqvarna (lưỡi 300mm) · 2 cưa xoay chiều',
          '1 rìu lớn + 4 rìu nhỏ · 2 kìm cộng lực 61cm · 3 xà beng',
          '1 bình CO2 + 1 bình bột DCP · 1 thùng đồ nghề (11 loại)'
        ],
        note: 'Đầy đủ dụng cụ phá dỡ cơ khí & thủy lực khi tiếp cận khoang kín.'
      },
      {
        id: 'titan_chassis', num: 7, x: 356, y: 266,
        name: 'Khung gầm 6×6 & Phụ kiện an toàn',
        tag: 'Cơ động sân bay',
        specs: [
          '2 kích nâng ô tô · 2 chèn lốp · 1 tuýp mở lốp · 2 ma ní kéo cứu hộ',
          'Hệ thống treo tải nặng chuyên dụng sân bay',
          'Bố trí trực tại Trạm cứu hỏa số 1 & số 2'
        ],
        note: 'Kiểm tra áp suất lốp, phanh và PTO định kỳ theo sổ giao ca.'
      }
    ]
  },

  water_map: {
    id: 'water_map',
    title: '💧 Sơ đồ 2D Hạ tầng Nguồn nước PCCC — Cảng HKQT Đà Nẵng',
    subtitle: 'Tổng trữ lượng: 6 bể = 2.520 m³ · 29 trụ nước · 2 hồ dự phòng · 125 tủ họng nước vách tường (Phương án PCCC 2025).',
    hotspots: [
      {
        id: 'wm_t2', num: 1, x: 210, y: 120,
        name: 'Bể nước Nhà ga T2 (Lớn nhất Cảng)',
        tag: '970 m³',
        specs: [
          'Trữ lượng bể nước chữa cháy: 970 m³',
          'Trụ nước lân cận: 1 trụ khu bay hướng Nam T2 + 2 trụ gầm cầu vượt T2 (7 L/s)',
          'Nguồn cấp nước chủ lực cho khu vực nhà ga quốc tế T2'
        ],
        note: 'Chiếm gần 40% tổng trữ lượng nước chữa cháy toàn Cảng.'
      },
      {
        id: 'wm_ch2', num: 2, x: 645, y: 92,
        name: 'Bể nước & Trạm bơm — Trạm Cứu hỏa số 2',
        tag: '550 m³ · 4 trụ',
        specs: [
          'Trữ lượng bể nước: 550 m³ · 1 trạm bơm chữa cháy',
          '4 trụ nước ngoài trời (7 L/s) · 5 tủ họng nước · 4 họng tiếp · 2 họng hút',
          'Hệ thống Sprinkler tự động (238 đầu phun) & Báo cháy (106 đầu báo)'
        ],
        note: 'Điểm nạp nước nhanh trực tiếp cho các xe chữa cháy trực tại Trạm 2.'
      },
      {
        id: 'wm_t1', num: 3, x: 390, y: 155,
        name: 'Bể nước & Hệ thống — Nhà ga hành khách T1',
        tag: '450 m³ · 96 tủ họng',
        specs: [
          'Trữ lượng bể nước: 450 m³ · Trạm bơm chữa cháy',
          '8 trụ nước quanh Ga T1 (khu bay Nam/Bắc, mặt trước Nam/Bắc, cửa A4 — 7 L/s)',
          '96 tủ họng nước vách tường · 8 họng tiếp nước',
          '3.014 đầu phun Sprinkler + 51 đầu phun khí Ni-tơ + 859 đầu báo cháy'
        ],
        note: 'Khu vực tập trung đông hành khách nhất, có đầy đủ báo cháy & chữa cháy tự động.'
      },
      {
        id: 'wm_dh', num: 4, x: 540, y: 225,
        name: 'Bể nước Nhà Điều hành Cảng & Nhà khách VIP',
        tag: '250 m³ · 9 trụ',
        specs: [
          'Trữ lượng bể nước: 250 m³ · Trạm bơm chữa cháy',
          '4 trụ tại 4 góc Nhà ĐH (7 L/s) + 3 trụ đường giao thông (14 L/s) + 2 trụ sân VIP (7 L/s)',
          '21 tủ họng nước (Nhà ĐH: 18 · ĐH & VIP: 3) · 8 họng tiếp nước',
          '929 đầu phun Sprinkler · 541 đầu báo cháy (Nhà ĐH + VIP)'
        ],
        note: '3 trụ đường giao thông có lưu lượng cao 14 L/s.'
      },
      {
        id: 'wm_ch1', num: 5, x: 255, y: 230,
        name: 'Bể nước & Trạm bơm — Trạm Cứu hỏa số 1',
        tag: '200 m³ · 1 trụ',
        specs: [
          'Trữ lượng bể nước: 200 m³',
          '1 trụ nước chữa cháy tại Trạm CH1 (7 L/s)',
          '1 trụ khu vực phân tuyến khu bay gần kề (7 L/s)'
        ],
        note: 'Điểm nạp nước nhanh tại Trạm cứu hỏa số 1.'
      },
      {
        id: 'wm_hh', num: 6, x: 118, y: 215,
        name: 'Bể nước Nhà ga Hàng hóa',
        tag: '100 m³ · 1 trụ',
        specs: [
          'Trữ lượng bể nước: 100 m³ · Trạm bơm chữa cháy',
          '1 trụ nước Ga hàng hóa bên trong khu bay (7 L/s)',
          '3 tủ họng nước · 56 đầu phun Sprinkler · 108 đầu báo cháy'
        ],
        note: 'Phục vụ bảo vệ khu vực kho hàng hóa & tiếp giáp khu bay.'
      },
      {
        id: 'wm_ext', num: 7, x: 675, y: 255,
        name: 'Nguồn nước bên ngoài (Trụ 14 L/s & 2 Hồ lớn)',
        tag: 'Dự phòng vô hạn',
        specs: [
          '2 trụ nước đường Nguyễn Tri Phương (lưu lượng cao 14 L/s)',
          'Hồ nước Công viên thành phố (trữ lượng rất lớn)',
          'Hồ nước khu vực đầu Bắc & Nam đường Cất hạ cánh (hút nước liên tục)'
        ],
        note: 'Nguồn chi viện không giới hạn cho tình huống cháy lớn kéo dài.'
      }
    ]
  }
};

let sim2dActiveModel = 'panther';
let sim2dActiveHotspot = 'roof_turret';
let sim2dSprayOn = false;
let sim2dCustomOverrides = {};

function loadSim2dOverrides() {
  try {
    const raw = JSON.parse(localStorage.getItem(SIM2D_CUSTOM_KEY) || '{}');
    sim2dCustomOverrides = (raw && typeof raw === 'object') ? raw : {};
  } catch (_) {
    sim2dCustomOverrides = {};
  }
}

function saveSim2dOverrides() {
  try { localStorage.setItem(SIM2D_CUSTOM_KEY, JSON.stringify(sim2dCustomOverrides)); } catch (_) {}
}

function getSim2dHotspotData(modelId, hsId) {
  const model = SIM2D_MODELS[modelId] || SIM2D_MODELS.panther;
  const base = model.hotspots.find(h => h.id === hsId) || model.hotspots[0];
  const ov = sim2dCustomOverrides[`${model.id}:${base.id}`];
  return ov ? { ...base, ...ov } : base;
}

function buildTruckSvg(isTitan) {
  const accent = isTitan ? '#b91c1c' : '#dc2626';
  const accentDark = isTitan ? '#7f1d1d' : '#991b1b';
  const bodyLabel = isTitan ? 'TITAN 6×6' : 'PANTHER 6×6';
  const sprayClass = sim2dSprayOn ? 'sim-spray-on' : 'sim-spray-off';
  const strobeClass = sim2dSprayOn ? 'sim-strobe-on' : '';

  return `
  <svg viewBox="0 0 820 330" class="sim2d-svg" role="img" aria-label="Mô phỏng 2D ${bodyLabel}">
    <defs>
      <linearGradient id="skyBg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="68%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#334155"/>
      </linearGradient>
      <linearGradient id="truckBody" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#ef4444"/>
        <stop offset="42%" stop-color="${accent}"/>
        <stop offset="100%" stop-color="${accentDark}"/>
      </linearGradient>
      <linearGradient id="metalShade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#e2e8f0"/>
        <stop offset="50%" stop-color="#94a3b8"/>
        <stop offset="100%" stop-color="#475569"/>
      </linearGradient>
      <linearGradient id="glassTint" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.55"/>
        <stop offset="50%" stop-color="#0f172a" stop-opacity="0.88"/>
        <stop offset="100%" stop-color="#0284c7" stop-opacity="0.45"/>
      </linearGradient>
      <linearGradient id="waterTank" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.72"/>
        <stop offset="100%" stop-color="#0284c7" stop-opacity="0.92"/>
      </linearGradient>
      <linearGradient id="foamTank" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fde047" stop-opacity="0.78"/>
        <stop offset="100%" stop-color="#ca8a04" stop-opacity="0.92"/>
      </linearGradient>
      <linearGradient id="sprayGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.95"/>
        <stop offset="60%" stop-color="#7dd3fc" stop-opacity="0.7"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
      <radialGradient id="wheelGrad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#475569"/>
        <stop offset="48%" stop-color="#1e293b"/>
        <stop offset="70%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#020617"/>
      </radialGradient>
    </defs>

    <!-- Nền đường băng & sân đỗ -->
    <rect x="0" y="0" width="820" height="330" rx="14" fill="url(#skyBg)"/>
    <rect x="0" y="276" width="820" height="54" fill="#1e293b"/>
    <line x1="0" y1="276" x2="820" y2="276" stroke="#475569" stroke-width="2"/>
    <line x1="24" y1="303" x2="796" y2="303" stroke="#eab308" stroke-width="2.5" stroke-dasharray="24 18" opacity="0.55"/>

    <!-- Bóng đổ dưới gầm xe -->
    <ellipse cx="430" cy="282" rx="315" ry="12" fill="#020617" opacity="0.65"/>

    <!-- Hoạt họa tia phun nước/bọt từ Lăng nóc & Lăng mũi -->
    <g class="${sprayClass}">
      <path d="M 498 68 Q 645 20 815 62 L 815 92 Q 645 48 498 78 Z" fill="url(#sprayGrad)"/>
      <path d="M 498 72 Q 650 32 815 76" stroke="#ffffff" stroke-width="3" stroke-dasharray="14 10" fill="none" class="sim-flow-line"/>
      <path d="M 756 212 Q 790 202 818 214 L 818 232 Q 790 220 756 220 Z" fill="url(#sprayGrad)"/>
      <path d="M 756 216 Q 788 210 818 222" stroke="#ffffff" stroke-width="2.5" stroke-dasharray="10 8" fill="none" class="sim-flow-line"/>
    </g>

    <!-- Khung thân chính -->
    <path d="M 132 108 L 570 108 L 622 114 L 708 154 L 732 204 L 732 246 L 132 246 Z" fill="url(#truckBody)" stroke="#fca5a5" stroke-opacity="0.35" stroke-width="1.5"/>

    <!-- Sọc phản quang vàng chanh hàng không -->
    <rect x="134" y="182" width="594" height="10" fill="#bef264" opacity="0.92"/>
    <rect x="134" y="194" width="594" height="3" fill="#ffffff" opacity="0.8"/>

    <!-- Kính lái cabin & cửa sổ -->
    <path d="M 596 118 L 686 154 L 700 180 L 596 180 Z" fill="url(#glassTint)" stroke="#93c5fd" stroke-opacity="0.55" stroke-width="1.5"/>
    <rect x="556" y="122" width="32" height="56" rx="4" fill="url(#glassTint)" stroke="#93c5fd" stroke-opacity="0.4"/>

    <!-- Mặt cắt Bồn nước & Bồn bọt Foam bên trong thân xe -->
    <rect x="296" y="120" width="142" height="54" rx="6" fill="#0f172a" stroke="#64748b" stroke-width="1.5"/>
    <rect x="300" y="128" width="96" height="42" rx="4" fill="url(#waterTank)"/>
    <rect x="400" y="132" width="34" height="38" rx="4" fill="url(#foamTank)"/>
    <text x="348" y="153" text-anchor="middle" fill="#ffffff" font-size="11" font-weight="700">NƯỚC</text>
    <text x="417" y="154" text-anchor="middle" fill="#1e293b" font-size="10" font-weight="800">BỌT</text>

    <!-- Khoang cửa cuốn nhôm hông xe (Bơm & Dụng cụ cứu nạn) -->
    <rect x="182" y="124" width="102" height="114" rx="4" fill="url(#metalShade)" stroke="#334155" stroke-width="1.5"/>
    <line x1="186" y1="142" x2="280" y2="142" stroke="#475569" stroke-width="1"/>
    <line x1="186" y1="160" x2="280" y2="160" stroke="#475569" stroke-width="1"/>
    <line x1="186" y1="178" x2="280" y2="178" stroke="#475569" stroke-width="1"/>
    <line x1="186" y1="196" x2="280" y2="196" stroke="#475569" stroke-width="1"/>
    <line x1="186" y1="214" x2="280" y2="214" stroke="#475569" stroke-width="1"/>

    <rect x="448" y="124" width="96" height="114" rx="4" fill="url(#metalShade)" stroke="#334155" stroke-width="1.5"/>
    <line x1="452" y1="144" x2="540" y2="144" stroke="#475569" stroke-width="1"/>
    <line x1="452" y1="164" x2="540" y2="164" stroke="#475569" stroke-width="1"/>
    <line x1="452" y1="184" x2="540" y2="184" stroke="#475569" stroke-width="1"/>
    <line x1="452" y1="204" x2="540" y2="204" stroke="#475569" stroke-width="1"/>
    <line x1="452" y1="224" x2="540" y2="224" stroke="#475569" stroke-width="1"/>

    <!-- Nhãn tên xe trên thân -->
    <text x="646" y="216" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="800" letter-spacing="0.5">${bodyLabel}</text>
    <text x="646" y="230" text-anchor="middle" fill="#fecaca" font-size="9.5" font-weight="700">CHKN ĐÀ NẴNG</text>

    <!-- Thang nới rộng trên nóc (riêng TITAN) -->
    ${isTitan ? `
      <rect x="165" y="92" width="270" height="12" rx="3" fill="#cbd5e1" stroke="#475569" stroke-width="1.2"/>
      <line x1="185" y1="92" x2="185" y2="104" stroke="#334155" stroke-width="2"/>
      <line x1="215" y1="92" x2="215" y2="104" stroke="#334155" stroke-width="2"/>
      <line x1="245" y1="92" x2="245" y2="104" stroke="#334155" stroke-width="2"/>
      <line x1="275" y1="92" x2="275" y2="104" stroke="#334155" stroke-width="2"/>
      <line x1="305" y1="92" x2="305" y2="104" stroke="#334155" stroke-width="2"/>
      <line x1="335" y1="92" x2="335" y2="104" stroke="#334155" stroke-width="2"/>
      <line x1="365" y1="92" x2="365" y2="104" stroke="#334155" stroke-width="2"/>
      <line x1="395" y1="92" x2="395" y2="104" stroke="#334155" stroke-width="2"/>
    ` : ''}

    <!-- Đèn chớp ưu tiên trên nóc cabin -->
    <rect x="572" y="96" width="38" height="11" rx="4" fill="#38bdf8" class="${strobeClass}"/>
    <rect x="592" y="96" width="18" height="11" rx="4" fill="#ef4444" class="${strobeClass}"/>

    <!-- Lăng giá nóc (Roof Turret) -->
    <g>
      <rect x="454" y="88" width="34" height="20" rx="4" fill="#64748b"/>
      <circle cx="471" cy="84" r="11" fill="#94a3b8" stroke="#334155" stroke-width="2"/>
      <path d="M 471 78 L 512 66 L 516 76 L 474 88 Z" fill="#e2e8f0" stroke="#334155" stroke-width="1.5"/>
    </g>

    <!-- Lăng mũi xe (Bumper Monitor) & cản trước -->
    <rect x="724" y="206" width="22" height="36" rx="4" fill="#334155"/>
    <path d="M 738 214 L 760 208 L 762 218 L 740 222 Z" fill="#e2e8f0" stroke="#475569" stroke-width="1.2"/>
    <circle cx="722" cy="216" r="5" fill="#fef08a"/>

    <!-- 3 bánh xe địa hình 6x6 -->
    ${[210, 342, 622].map(cx => `
      <g>
        <circle cx="${cx}" cy="252" r="34" fill="url(#wheelGrad)" stroke="#334155" stroke-width="3"/>
        <circle cx="${cx}" cy="252" r="17" fill="#cbd5e1" stroke="#475569" stroke-width="2"/>
        <circle cx="${cx}" cy="252" r="6" fill="#334155"/>
      </g>
    `).join('')}

    <!-- Các điểm chạm Hotspot phát sáng -->
    ${renderHotspotNodes(isTitan ? 'titan' : 'panther')}
  </svg>`;
}

function buildWaterMapSvg() {
  const flowCls = sim2dSprayOn ? 'sim-flow-line' : '';
  return `
  <svg viewBox="0 0 820 330" class="sim2d-svg" role="img" aria-label="Sơ đồ 2D Hạ tầng Nguồn nước PCCC Cảng HKQT Đà Nẵng">
    <defs>
      <linearGradient id="mapBg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0b1320"/>
        <stop offset="100%" stop-color="#17253a"/>
      </linearGradient>
    </defs>

    <rect x="0" y="0" width="820" height="330" rx="14" fill="url(#mapBg)"/>

    <!-- Đường Cất Hạ Cánh & Sân đỗ -->
    <rect x="24" y="22" width="772" height="34" rx="4" fill="#1e293b" stroke="#475569" stroke-width="1.2"/>
    <line x1="40" y1="39" x2="780" y2="39" stroke="#cbd5e1" stroke-width="2" stroke-dasharray="18 14" opacity="0.5"/>
    <text x="410" y="43" text-anchor="middle" fill="#94a3b8" font-size="11" font-weight="700" letter-spacing="1.5">ĐƯỜNG CẤT HẠ CÁNH (BẮC ↔ NAM) · KHU BAY</text>

    <!-- Đường ống cấp nước mạch vòng nội Cảng -->
    <path d="M 118 215 L 255 230 L 390 155 L 210 120 L 645 92 L 540 225 L 390 155" fill="none" stroke="#0ea5e9" stroke-width="3" stroke-dasharray="10 6" opacity="0.65" class="${flowCls}"/>
    <path d="M 540 225 L 675 255" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="6 6" opacity="0.65" class="${flowCls}"/>

    <!-- Các công trình & bể nước thực tế -->
    <g font-family="sans-serif">
      <rect x="135" y="92" width="150" height="58" rx="8" fill="#1e3a5f" stroke="#38bdf8" stroke-width="1.5"/>
      <text x="210" y="114" text-anchor="middle" fill="#ffffff" font-size="11.5" font-weight="800">NHÀ GA T2</text>
      <text x="210" y="132" text-anchor="middle" fill="#7dd3fc" font-size="11" font-weight="700">💧 Bể 970 m³</text>

      <rect x="572" y="66" width="146" height="52" rx="8" fill="#451a1a" stroke="#f87171" stroke-width="1.5"/>
      <text x="645" y="87" text-anchor="middle" fill="#ffffff" font-size="11" font-weight="800">TRẠM CỨU HỎA 2</text>
      <text x="645" y="104" text-anchor="middle" fill="#fde047" font-size="10.5" font-weight="700">💧 550 m³ · 4 trụ</text>

      <rect x="315" y="128" width="150" height="56" rx="8" fill="#1e3a5f" stroke="#38bdf8" stroke-width="1.5"/>
      <text x="390" y="150" text-anchor="middle" fill="#ffffff" font-size="11.5" font-weight="800">NHÀ GA T1</text>
      <text x="390" y="168" text-anchor="middle" fill="#7dd3fc" font-size="10.5" font-weight="700">💧 450 m³ · 96 tủ họng</text>

      <rect x="466" y="198" width="148" height="54" rx="8" fill="#1f2937" stroke="#60a5fa" stroke-width="1.5"/>
      <text x="540" y="219" text-anchor="middle" fill="#ffffff" font-size="11" font-weight="800">NHÀ ĐH &amp; VIP</text>
      <text x="540" y="237" text-anchor="middle" fill="#93c5fd" font-size="10.5" font-weight="700">💧 250 m³ · 9 trụ</text>

      <rect x="190" y="204" width="130" height="52" rx="8" fill="#451a1a" stroke="#f87171" stroke-width="1.5"/>
      <text x="255" y="225" text-anchor="middle" fill="#ffffff" font-size="11" font-weight="800">TRẠM CỨU HỎA 1</text>
      <text x="255" y="242" text-anchor="middle" fill="#fde047" font-size="10.5" font-weight="700">💧 200 m³ · 1 trụ</text>

      <rect x="52" y="190" width="128" height="50" rx="8" fill="#1f2937" stroke="#60a5fa" stroke-width="1.5"/>
      <text x="116" y="210" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="800">GA HÀNG HÓA</text>
      <text x="116" y="227" text-anchor="middle" fill="#93c5fd" font-size="10.5" font-weight="700">💧 100 m³ · 1 trụ</text>

      <rect x="615" y="232" width="176" height="50" rx="8" fill="#0f2f2e" stroke="#2dd4bf" stroke-width="1.5"/>
      <text x="703" y="252" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="800">NGUỒN NGOÀI CẢNG</text>
      <text x="703" y="269" text-anchor="middle" fill="#5eead4" font-size="10" font-weight="700">2 trụ 14 L/s · 2 Hồ lớn</text>

      <text x="28" y="314" fill="#94a3b8" font-size="10.5" font-weight="600">TỔNG: 6 BỂ = 2.520 m³ · 29 TRỤ NƯỚC · 2 HỒ DỰ PHÒNG · 125 TỦ HỌNG NƯỚC</text>
    </g>

    ${renderHotspotNodes('water_map')}
  </svg>`;
}

function renderHotspotNodes(modelId) {
  const model = SIM2D_MODELS[modelId];
  if (!model) return '';
  return model.hotspots.map(h => {
    const active = h.id === sim2dActiveHotspot;
    return `
      <g class="sim2d-hs ${active ? 'active' : ''}" tabindex="0" role="button" aria-label="${esc(h.name)}"
         onclick="selectSim2dHotspot('${h.id}')">
        <circle cx="${h.x}" cy="${h.y}" r="${active ? 22 : 17}" class="sim2d-hs-pulse"/>
        <circle cx="${h.x}" cy="${h.y}" r="13" class="sim2d-hs-dot"/>
        <text x="${h.x}" y="${h.y + 4}" text-anchor="middle" class="sim2d-hs-num">${h.num}</text>
      </g>
    `;
  }).join('');
}

function switchSim2dModel(modelId) {
  if (!SIM2D_MODELS[modelId]) return;
  sim2dActiveModel = modelId;
  sim2dActiveHotspot = SIM2D_MODELS[modelId].hotspots[0].id;
  renderSim2dPanel();
}

function selectSim2dHotspot(hsId) {
  sim2dActiveHotspot = hsId;
  renderSim2dPanel();
}

function toggleSim2dSpray() {
  sim2dSprayOn = !sim2dSprayOn;
  renderSim2dPanel();
}

function editSim2dHotspotSpecs() {
  const cur = getSim2dHotspotData(sim2dActiveModel, sim2dActiveHotspot);
  const currentText = (cur.specs || []).join('\n');
  const next = prompt(
    `✏️ Cập nhật thông số thật cho "${cur.name}" (mỗi dòng là 1 thông số ngắn):`,
    currentText
  );
  if (next === null) return;
  const lines = next.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) return;
  sim2dCustomOverrides[`${sim2dActiveModel}:${cur.id}`] = { specs: lines };
  saveSim2dOverrides();
  renderSim2dPanel();
  if (typeof showToast === 'function') showToast(`✅ Đã lưu thông số tùy chỉnh cho "${cur.name}"!`, 'ok');
}

function renderSim2dPanel() {
  const stage = document.getElementById('sim2dStage');
  const inspector = document.getElementById('sim2dInspector');
  const pillsWrap = document.getElementById('sim2dHotspotPills');
  const titleEl = document.getElementById('sim2dModelTitle');
  const subEl = document.getElementById('sim2dModelSub');
  const sprayBtn = document.getElementById('btnSim2dSpray');
  if (!stage || !inspector) return;

  const model = SIM2D_MODELS[sim2dActiveModel] || SIM2D_MODELS.panther;
  if (titleEl) titleEl.textContent = model.title;
  if (subEl) subEl.textContent = model.subtitle;

  document.querySelectorAll('[data-sim-model]').forEach(btn => {
    btn.classList.toggle('teal', btn.dataset.simModel === sim2dActiveModel);
  });

  if (sprayBtn) {
    if (sim2dActiveModel === 'water_map') {
      sprayBtn.textContent = sim2dSprayOn ? '⏹️ Tắt dòng chảy ống' : '💧 Mô phỏng dòng chảy ống';
    } else {
      sprayBtn.textContent = sim2dSprayOn ? '⏹️ Tắt phun & đèn chớp' : '💦 Thử phun 2D & đèn chớp';
    }
    sprayBtn.classList.toggle('teal', sim2dSprayOn);
  }

  stage.innerHTML = sim2dActiveModel === 'water_map'
    ? buildWaterMapSvg()
    : buildTruckSvg(sim2dActiveModel === 'titan');

  if (pillsWrap) {
    pillsWrap.innerHTML = model.hotspots.map(h => `
      <button type="button" class="btn sm ${h.id === sim2dActiveHotspot ? 'teal' : ''}" onclick="selectSim2dHotspot('${h.id}')">
        ${h.num}. ${esc(h.name.split('(')[0].trim())}
      </button>
    `).join('');
  }

  const hs = getSim2dHotspotData(sim2dActiveModel, sim2dActiveHotspot);
  inspector.innerHTML = `
    <div class="row center between" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
      <div class="row center" style="gap:8px;flex-wrap:wrap">
        <span class="badge ok">#${hs.num}</span>
        <strong style="font-size:15px">${esc(hs.name)}</strong>
        <span class="pill teal">${esc(hs.tag)}</span>
      </div>
      <button type="button" class="btn sm" onclick="editSim2dHotspotSpecs()">✏️ Sửa thông số thật</button>
    </div>
    <ul class="sim2d-spec-list">
      ${(hs.specs || []).map(s => `<li>${esc(s)}</li>`).join('')}
    </ul>
    ${hs.note ? `<div class="small muted" style="margin-top:6px">💡 ${esc(hs.note)}</div>` : ''}
  `;
}

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    loadSim2dOverrides();
    renderSim2dPanel();
  });
}
