/* GreenSync · cẩm nang xử lý bệnh, sâu, ốc trên cải xanh và bắp cải. Dùng chung cho trang web, máy chủ và tin cảnh báo.
   Nội dung tóm tắt từ tài liệu khuyến nông ghi ở `sources`. Không nêu tên thuốc hóa học hay liều lượng. */
(function(root,make){const api=make();if(typeof module==='object'&&module.exports)module.exports=api;else root.GSAssistant=api;})(typeof self!=='undefined'?self:globalThis,()=>{'use strict';
const UC='https://ipm.ucanr.edu/',UMASS='https://www.umass.edu/agriculture-food-environment/vegetable/fact-sheets/';
const GUIDE={
  'thoi-den':{name:'Thối đen',cause:'Do vi khuẩn Xanthomonas. Lá đã bệnh không lành lại, nên việc chính là chặn lây sang cây khác.',
    look:'Vết vàng hình chữ V đi từ mép lá vào trong, sau khô nâu, gân lá trong vết thường bị đen.',
    first:'tách cây bệnh ra, cắt bỏ lá bệnh và ngừng tưới lên lá',
    now:['Tách khay hoặc chậu bệnh ra khỏi các cây còn lại.','Cắt lá bệnh cho vào túi kín rồi bỏ đi. Nếu gân và thân đã đen thì nhổ cả cây.','Rửa tay và kéo sau mỗi cây. Không chạm vào cây khi lá còn ướt.','Chỉ tưới vào gốc, vì nước bắn làm vi khuẩn lây sang cây khác.'],
    prevent:['Dùng hạt và cây con sạch bệnh.','Nghỉ trồng rau họ cải ít nhất 2 năm trên đất đã nhiễm, hoặc thay giá thể mới.','Dọn sạch xác lá và cỏ dại họ cải.'],
    sources:[['UC IPM, Black rot',UC+'agriculture/cole-crops/black-rot/']]},
  'suong-mai':{name:'Sương mai',cause:'Do nấm giả, phát mạnh khi mát và ẩm, lá ướt lâu.',
    look:'Mặt trên lá có đốm vàng góc cạnh, mặt dưới có lớp mốc trắng xám đến tím nhạt.',
    first:'cắt bỏ lá bệnh, bật quạt cho lá khô và ngừng tưới lên lá',
    now:['Cắt lá bệnh cho vào túi kín rồi bỏ đi.','Bật quạt và mở mái khi trời không mưa để giảm ẩm, giúp lá khô nhanh.','Tưới vào gốc, tưới sớm trong ngày, không tưới chiều tối.','Giãn khoảng cách giữa các cây cho thoáng. Kiểm tra mặt dưới lá mỗi ngày trong một tuần.'],
    prevent:['Giữ nhà kính thoáng và đủ nắng.','Dùng hạt sạch bệnh.','Dọn xác lá, cỏ dại họ cải và luân canh cây khác họ ít nhất 2 năm.'],
    sources:[['UMass Extension, Downy mildew',UMASS+'brassicas-downy-mildew']]},
  'dom-la':{name:'Đốm lá',cause:'Do nấm Alternaria, lây theo nước bắn, gió, côn trùng và dụng cụ.',
    look:'Đốm tròn nâu đến đen có các vòng đồng tâm và quầng vàng, thường bắt đầu ở lá già phía dưới. Giữa đốm có thể rách thủng.',
    first:'cắt bỏ lá già có đốm, giữ lá khô và ngừng tưới lên lá',
    now:['Cắt các lá già có đốm, cho vào túi kín rồi bỏ đi.','Tưới vào gốc vào buổi sáng để lá khô trước tối.','Bật quạt và giãn cây để lá không ướt lâu.','Chăm cây khỏe trước, cây bệnh sau. Rửa tay và dụng cụ khi xong.'],
    prevent:['Dùng hạt sạch bệnh.','Luân canh cây khác họ cải ít nhất 3 năm, hoặc thay giá thể mới.','Dọn xác lá ngay sau khi thu hoạch.'],
    sources:[['UMass Extension, Alternaria leaf spot',UMASS+'brassicas-alternaria-leaf-spot']]},
  'sau-an-la':{name:'Sâu ăn lá',cause:'Thường là sâu xanh bướm trắng hoặc sâu tơ.',
    look:'Lá thủng lỗ không đều, có phân sâu màu xanh nâu. Sâu xanh thường nằm ở mặt dưới lá hoặc trong nõn.',
    first:'lật mặt dưới lá, bắt sâu và gỡ trứng bằng tay',
    now:['Lật mặt dưới lá và kiểm tra nõn, bắt sâu và gỡ trứng bằng tay.','Kiểm tra lại mỗi ngày trong một tuần vì trứng nở dần.','Nếu sâu còn nhiều, dùng chế phẩm sinh học Bt (Bacillus thuringiensis) theo nhãn. Bt có tác dụng tốt nhất khi sâu còn nhỏ.'],
    prevent:['Đóng kín hoặc che lưới các chỗ bướm bay vào.','Dọn cỏ dại họ cải quanh nhà kính.','Tránh thuốc trừ sâu phổ rộng vì giết cả ong ký sinh và thiên địch.'],
    sources:[['UC IPM, Imported cabbageworm',UC+'agriculture/cole-crops/imported-cabbageworm/'],['Nông nghiệp và Môi trường, Quản lý sâu tơ','https://nongnghiepmoitruong.vn/quan-ly-sau-to-tren-rau-ho-thap-tu-d58166.html']]},
  'oc-sen':{name:'Ốc sên',cause:'Ốc và sên ăn lá chủ yếu vào ban đêm, thích chỗ ẩm.',
    look:'Lỗ thủng mép nhẵn và vệt nhớt bạc trên lá, khay hoặc đất.',
    first:'đeo găng bắt ốc lúc tối và chuyển sang tưới buổi sáng',
    now:['Đeo găng tay, soi đèn bắt ốc sau khi trời tối, ngày nào cũng làm trong thời gian đầu.','Kê một tấm ván cách đất khoảng 2 cm làm chỗ trú, sáng hôm sau lật lên bắt.','Tưới vào sáng sớm để mặt đất khô trước tối.'],
    prevent:['Dán băng đồng quanh chân kệ hoặc khay.','Dọn lá mục và vật ẩm làm chỗ trú.','Nếu cần bả, chọn bả sắt phốt phát và dùng theo nhãn. Không rắc muối vì làm mặn đất. Vỏ trứng chưa được chứng minh có tác dụng.'],
    sources:[['UC IPM, Snails and slugs',UC+'home-and-landscape/snails-and-slugs/pest-notes']]},
};
const ALIAS={'thoi den':'thoi-den','black rot':'thoi-den','suong mai':'suong-mai','downy mildew':'suong-mai','dom la':'dom-la','leaf spot':'dom-la','sau an la':'sau-an-la','sau':'sau-an-la','oc sen':'oc-sen','oc':'oc-sen'};
// Nhãn mô hình -> khóa cẩm nang; nhãn khỏe mạnh, nền hoặc lạ trả về null.
function find(label){if(typeof label!=='string')return null;const k=label.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().replace(/^benh /,'');return ALIAS[k]||null;}
const LEAF=['thoi-den','suong-mai','dom-la'];
const CHEMICAL='Nếu vẫn lan sau vài ngày, hỏi cán bộ khuyến nông về thuốc được phép dùng trên rau. Người lớn pha và phun theo đúng nhãn, tuân thủ thời gian cách ly trước khi ăn.';
return {GUIDE,LEAF,CHEMICAL,find};
});
