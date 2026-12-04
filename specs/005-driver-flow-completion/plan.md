# Plan

1. Chụp baseline đăng nhập và lịch sử. Tái hiện truy vấn giao diện và cạnh tranh giữa hai lần đăng nhập.
2. Đổi giao diện đăng nhập, làm rõ trạng thái kết nối và ràng buộc đăng xuất với phiên ban đầu.
3. Cải tiến lịch sử, chuẩn hóa ngày giờ và làm một truy vấn lấy tổng cảnh báo cho cả trang. Giữ API, schema và quyền.
4. Chạy luồng DMS qua Playwright, unit tests cùng trình biên dịch. Kiểm thử SQL trên database dùng riêng cho QA nếu môi trường có thể khởi động.
