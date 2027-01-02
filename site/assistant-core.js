/* GreenSync · cẩm nang xử lý bệnh, sâu, ốc và chăm cây theo sự phát triển, cho cải xanh và bắp cải. Dùng chung cho trang web, máy chủ và tin cảnh báo.
   Nội dung tóm tắt từ tài liệu khuyến nông ghi ở `sources`. Không nêu tên thuốc hóa học hay liều lượng. */
(function(root,make){const api=make();if(typeof module==='object'&&module.exports)module.exports=api;else root.GSAssistant=api;})(typeof self!=='undefined'?self:globalThis,()=>{'use strict';
const UC='https://ipm.ucanr.edu/',UMASS='https://www.umass.edu/agriculture-food-environment/vegetable/fact-sheets/';
const GUIDE={
  'thoi-den':{name:'Thối đen',cause:'Do vi khuẩn Xanthomonas. Lá đã bệnh không lành lại, nên việc chính là chặn lây sang cây khác.',
    look:'Vết vàng hình chữ V đi từ mép lá vào trong, sau khô nâu, gân lá trong vết thường bị đen.',
    first:'tách cây bệnh ra, cắt bỏ lá bệnh và ngừng tưới lên lá',
    now:['Tách khay hoặc chậu bệnh ra khỏi các cây còn lại.','Cắt lá bệnh cho vào túi kín rồi bỏ đi. Nếu gân và thân đã đen thì nhổ cả cây.','Rửa tay và kéo sau mỗi cây. Không chạm vào cây khi lá còn ướt.','Chỉ tưới vào gốc, vì nước bắn làm vi khuẩn lây sang cây khác.'],
    prevent:['Dùng hạt và cây con sạch bệnh.','Nghỉ trồng rau họ cải ít nhất 2 năm trên đất đã nhiễm, hoặc thay giá thể mới.','Dọn sạch xác lá và cỏ dại họ cải.'],
    plans:[['Nhẹ, mới vài lá','Cắt lá bệnh, tách chậu, ngừng tưới lên lá. Theo dõi các cây bên cạnh mỗi ngày trong một tuần.'],['Nặng, lan nhiều cây','Nhổ bỏ cả cây bệnh để cứu cây còn lại, thay giá thể, rửa khay. Không có cách chữa cho cây đã đen gân thân.']],
    sources:[['UC IPM, Black rot',UC+'agriculture/cole-crops/black-rot/']]},
  'suong-mai':{name:'Sương mai',cause:'Do nấm giả, phát mạnh khi mát và ẩm, lá ướt lâu.',
    look:'Mặt trên lá có đốm vàng góc cạnh, mặt dưới có lớp mốc trắng xám đến tím nhạt.',
    first:'cắt bỏ lá bệnh, bật quạt cho lá khô và ngừng tưới lên lá',
    now:['Cắt lá bệnh cho vào túi kín rồi bỏ đi.','Bật quạt và mở mái khi trời không mưa để giảm ẩm, giúp lá khô nhanh.','Tưới vào gốc, tưới sớm trong ngày, không tưới chiều tối.','Giãn khoảng cách giữa các cây cho thoáng. Kiểm tra mặt dưới lá mỗi ngày trong một tuần.'],
    prevent:['Giữ nhà kính thoáng và đủ nắng.','Dùng hạt sạch bệnh.','Dọn xác lá, cỏ dại họ cải và luân canh cây khác họ ít nhất 2 năm.'],
    plans:[['Nhẹ, mới vài lá','Cắt lá bệnh, bật quạt, chuyển tưới sang buổi sáng và chỉ tưới gốc.'],['Nặng, lan nhiều cây','Nhổ cây nặng nhất, giãn thưa các cây còn lại, giữ nhà kính khô thoáng liên tục. Hỏi cán bộ khuyến nông nếu cần thuốc.']],
    sources:[['UMass Extension, Downy mildew',UMASS+'brassicas-downy-mildew']]},
  'dom-la':{name:'Đốm lá',cause:'Do nấm Alternaria, lây theo nước bắn, gió, côn trùng và dụng cụ.',
    look:'Đốm tròn nâu đến đen có các vòng đồng tâm và quầng vàng, thường bắt đầu ở lá già phía dưới. Giữa đốm có thể rách thủng.',
    first:'cắt bỏ lá già có đốm, giữ lá khô và ngừng tưới lên lá',
    now:['Cắt các lá già có đốm, cho vào túi kín rồi bỏ đi.','Tưới vào gốc vào buổi sáng để lá khô trước tối.','Bật quạt và giãn cây để lá không ướt lâu.','Chăm cây khỏe trước, cây bệnh sau. Rửa tay và dụng cụ khi xong.'],
    prevent:['Dùng hạt sạch bệnh.','Luân canh cây khác họ cải ít nhất 3 năm, hoặc thay giá thể mới.','Dọn xác lá ngay sau khi thu hoạch.'],
    plans:[['Nhẹ, mới vài lá','Cắt các lá già có đốm, giữ lá khô. Cây vẫn lớn bình thường nếu lá non còn sạch.'],['Nặng, lan nhiều cây','Cắt hết lá có đốm, thu hoạch sớm những lá còn lành, nhổ cây bị nặng. Hỏi cán bộ khuyến nông nếu cần thuốc.']],
    sources:[['UMass Extension, Alternaria leaf spot',UMASS+'brassicas-alternaria-leaf-spot']]},
  'sau-an-la':{name:'Sâu ăn lá',cause:'Thường là sâu xanh bướm trắng hoặc sâu tơ.',
    look:'Lá thủng lỗ không đều, có phân sâu màu xanh nâu. Sâu xanh thường nằm ở mặt dưới lá hoặc trong nõn.',
    first:'lật mặt dưới lá, bắt sâu và gỡ trứng bằng tay',
    now:['Lật mặt dưới lá và kiểm tra nõn, bắt sâu và gỡ trứng bằng tay.','Kiểm tra lại mỗi ngày trong một tuần vì trứng nở dần.','Nếu sâu còn nhiều, dùng chế phẩm sinh học Bt (Bacillus thuringiensis) theo nhãn. Bt có tác dụng tốt nhất khi sâu còn nhỏ.'],
    prevent:['Đóng kín hoặc che lưới các chỗ bướm bay vào.','Dọn cỏ dại họ cải quanh nhà kính.','Tránh thuốc trừ sâu phổ rộng vì giết cả ong ký sinh và thiên địch.'],
    plans:[['Nhẹ, mới vài lá','Bắt tay mỗi ngày, gỡ trứng ở mặt dưới lá.'],['Nặng, lan nhiều cây','Dùng chế phẩm Bt theo nhãn khi sâu còn nhỏ, phun cả mặt dưới lá, rồi che lưới chặn bướm.']],
    sources:[['UC IPM, Imported cabbageworm',UC+'agriculture/cole-crops/imported-cabbageworm/'],['Nông nghiệp và Môi trường, Quản lý sâu tơ','https://nongnghiepmoitruong.vn/quan-ly-sau-to-tren-rau-ho-thap-tu-d58166.html']]},
  'oc-sen':{name:'Ốc sên',cause:'Ốc và sên ăn lá chủ yếu vào ban đêm, thích chỗ ẩm.',
    look:'Lỗ thủng mép nhẵn và vệt nhớt bạc trên lá, khay hoặc đất.',
    first:'đeo găng bắt ốc lúc tối và chuyển sang tưới buổi sáng',
    now:['Đeo găng tay, soi đèn bắt ốc sau khi trời tối, ngày nào cũng làm trong thời gian đầu.','Kê một tấm ván cách đất khoảng 2 cm làm chỗ trú, sáng hôm sau lật lên bắt.','Tưới vào sáng sớm để mặt đất khô trước tối.'],
    prevent:['Dán băng đồng quanh chân kệ hoặc khay.','Dọn lá mục và vật ẩm làm chỗ trú.','Nếu cần bả, chọn bả sắt phốt phát và dùng theo nhãn. Không rắc muối vì làm mặn đất. Vỏ trứng chưa được chứng minh có tác dụng.'],
    plans:[['Nhẹ, mới vài lá','Bắt tay buổi tối, kê ván làm bẫy.'],['Nặng, lan nhiều cây','Thêm băng đồng quanh chân khay và bả sắt phốt phát theo nhãn, dọn hết chỗ ẩm.']],
    sources:[['UC IPM, Snails and slugs',UC+'home-and-landscape/snails-and-slugs/pest-notes']]},
};
// Tư vấn theo sự phát triển, chọn từ kết quả đo diện tích lá (GSGrowth.trend). Cùng cấu trúc với GUIDE.
const UMD='https://extension.umd.edu/resource/',SRC={usu:['Utah State University Extension, Mustard','https://extension.usu.edu/yardandgarden/research/mustard-in-the-garden.php'],umn:['University of Minnesota Extension, Cabbage','https://extension.umn.edu/vegetables/growing-cabbage'],greens:['University of Maryland Extension, Leafy greens',UMD+'growing-leafy-greens-home-garden'],seed:['University of Maryland Extension, Vegetable seedlings',UMD+'care-vegetable-seedlings'],uga:['University of Georgia, Cabbage and leafy greens','https://fieldreport.caes.uga.edu/publications/B1181/commercial-production-and-management-of-cabbage-and-leafy-greens/']};
const GROW={
  'lon-cham':{name:'Cây lớn chậm',state:'stalled',cause:'Thường do thiếu nắng, tưới không đều, thiếu đạm, quá nóng hoặc rễ bị úng. Bắp cải đang cuốn bắp thì tán lá gần như không rộng thêm, đó là bình thường.',
    look:'Diện tích lá gần như không tăng sau ít nhất 3 ngày. Xem cây có thân vươn dài (thiếu sáng), lá già vàng (có thể thiếu đạm) hoặc đất sũng nước (úng rễ) không.',
    now:['Kiểm tra nắng: cải cần khoảng 4 đến 6 giờ nắng trực tiếp mỗi ngày. Thiếu thì chuyển chỗ hoặc bật đèn lâu hơn.','Kiểm tra đất: giữ ẩm đều, không để khô rồi tưới dồn, không để đọng nước.','Hạ nhiệt khi trời nóng bằng quạt và mở mái. Cải xanh lớn tốt nhất khi nhiệt độ không quá 24 °C.','Lật lá tìm sâu, rầy và đốm bệnh, vì cây bệnh cũng lớn chậm.'],
    prevent:['Chụp ảnh cùng giờ mỗi ngày để thấy sớm khi cây chững lại.','Bón thúc nhẹ theo tuổi cây và theo nhãn phân.','Tỉa thưa để cây không che nắng nhau.'],
    plans:[['Mới chững vài ngày','Chỉnh nắng, nước và nhiệt độ trước, chưa bón thêm phân. Đo lại sau 3 ngày.'],['Chững hơn một tuần','Nếu nắng và nước đã ổn mà lá già vàng, bón thúc loãng có đạm theo nhãn. Nhấc thử một cây xem rễ có thối hay sưng không.']],
    sources:[SRC.greens,SRC.usu]},
  'la-giam':{name:'Lá bị giảm',state:'shrinking',cause:'Có thể do héo, rụng lá, bị sâu hoặc ốc ăn, vừa hái lá, hoặc camera bị lệch.',
    look:'Diện tích lá đo được giảm rõ so với vài ngày trước. Trước hết xem ảnh mới và ảnh cũ có cùng vị trí, khoảng cách không.',
    now:['So hai ảnh trong nhật ký. Nếu camera bị dời thì mở đợt theo dõi mới, cây có thể vẫn khỏe.','Nếu lá rũ mà đất khô: tưới vào gốc, che bớt nắng gắt.','Nếu lá rũ mà đất ướt: ngừng tưới, cho thoát nước và kiểm tra rễ.','Nếu lá có lỗ thủng: xem mục Sâu ăn lá hoặc Ốc sên.'],
    prevent:['Cố định camera và khung đo.','Giữ đất ẩm đều, thoát nước tốt.','Lật lá kiểm tra sâu mỗi ngày.'],
    plans:[['Lá rũ rồi tươi lại buổi chiều','Cây mất nước do nắng nóng. Bật quạt, che nắng trưa, tưới sáng sớm.'],['Lá rũ cả ngày hoặc mất nhiều lá','Kiểm tra rễ và thân ngay, tách cây ra riêng. Nếu gân hoặc thân bị đen, xem mục Thối đen.']],
    sources:[SRC.usu,SRC.seed]},
  'lon-deu':{name:'Cây lớn đều',state:'growing',cause:'Lá đang tăng diện tích. Việc chính là giữ ổn định và làm đúng việc của từng giai đoạn.',
    look:'Diện tích lá tăng từ 3% trở lên sau ít nhất 3 ngày, lá xanh, không có đốm hay lỗ thủng.',
    now:['Giữ nguyên lịch tưới và ánh sáng đang dùng.','Giữ đất ẩm đều, vì lúc khô lúc ướt làm lá dai và kém ngon.','Kiểm tra mặt dưới lá mỗi ngày để bắt sâu sớm.'],
    prevent:['Giãn cây khi lá bắt đầu chạm nhau.','Hạ nhiệt khi trời nóng, vì nóng làm cải xanh trổ ngồng và đắng.'],
    plans:[['Muốn ăn dần','Cải xanh: hái lá già bên ngoài trước, chừa đọt để cây ra lá tiếp.'],['Muốn thu cả cây','Cải xanh: thu khi lá đủ lớn, trước khi trổ ngồng. Bắp cải: chờ bắp cuốn chặt, chắc tay.']],
    sources:[SRC.usu,SRC.umn]},
};
// Việc theo giai đoạn. Camera chỉ gợi ý giai đoạn; người trồng nhìn cây để chọn.
const STAGES={
  nay_mam:{name:'Nảy mầm',care:{'cai-xanh':'Giữ mặt đất ẩm, không sũng nước để tránh chết rạp. Cho đủ sáng ngay khi mầm nhú để cây không vươn dài.','bap-cai':'Giữ mặt đất ẩm, không sũng nước để tránh chết rạp. Nóng quá làm cây con cao và yếu.'}},
  cay_con:{name:'Cây con',care:{'cai-xanh':'Khi có 3 đến 4 lá thật thì tỉa bớt cây yếu. Bón thúc khoảng 4 tuần sau khi tỉa hoặc trồng.','bap-cai':'Mỗi chỗ chỉ để một cây khỏe, cách nhau rộng. Bón thúc khi cây cao khoảng 10 cm.'}},
  truong_thanh:{name:'Trưởng thành',care:{'cai-xanh':'Giữ nước đều và mát. Có thể hái dần lá ngoài.','bap-cai':'Giữ nước đều lúc cuốn bắp. Ngừng bón đạm trước khi thu hoạch theo thời gian ghi trên nhãn.'}},
  thu_hoach:{name:'Thu hoạch',care:{'cai-xanh':'Thường thu sau 35 đến 50 ngày từ khi gieo. Thu trước khi trổ ngồng.','bap-cai':'Thường thu sau 70 đến 120 ngày từ khi trồng cây con. Cắt khi bắp chắc tay và đừng tưới dồn vì bắp dễ nứt.'}},
};
const ALL={...GUIDE,...GROW};
const ALIAS={'thoi den':'thoi-den','black rot':'thoi-den','suong mai':'suong-mai','downy mildew':'suong-mai','dom la':'dom-la','leaf spot':'dom-la','sau an la':'sau-an-la','sau':'sau-an-la','oc sen':'oc-sen','oc':'oc-sen'};
// Nhãn mô hình -> khóa cẩm nang; nhãn khỏe mạnh, nền hoặc lạ trả về null.
function find(label){if(typeof label!=='string')return null;const k=label.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim().replace(/^benh /,'');return ALIAS[k]||null;}
const LEAF=['thoi-den','suong-mai','dom-la'];
const CHEMICAL='Nếu vẫn lan sau vài ngày, hỏi cán bộ khuyến nông về thuốc được phép dùng trên rau. Người lớn pha và phun theo đúng nhãn, tuân thủ thời gian cách ly trước khi ăn.';
const stageKey=l=>String(l).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[\s-]+/g,'_');
return {stageKey,GUIDE,GROW,ALL,STAGES,LEAF,CHEMICAL,find};
});
