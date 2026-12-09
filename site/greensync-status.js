(() => {
  window.addEventListener('greensync:bridge-status',(event)=>{
    const detail=event.detail||{};
    const target=document.getElementById('gsSafety');
    const info=document.getElementById('gsSafetyText');
    if(!target||!info)return;
    target.dataset.online=String(Boolean(detail.online));
    target.dataset.live=String(Boolean(detail.hardwareAllowed&&detail.hardwareVerified));
    if(detail.error)info.textContent='Kết nối Internet: '+detail.error+'. Không có lệnh nào được gửi khi mất mạng.';
    else if(detail.online)info.textContent=detail.simulated
      ? 'ESP32/mô phỏng đã kết nối qua Internet. GPIO vật lý bị khóa, mọi lệnh chỉ thay đổi trạng thái giả lập.'
      : detail.hardwareAllowed
        ? 'Hồ sơ phần cứng đã báo xác minh. Chỉ bật điều khiển thật sau khi đối chiếu dây nối và thử an toàn.'
        : 'ESP32 kết nối Internet, nhưng máy chủ vẫn khóa các đầu ra thật.';
    else info.textContent='Chưa có dữ liệu trực tuyến từ ESP32. Đầu ra vật lý vẫn bị khóa.';
  });
})();
