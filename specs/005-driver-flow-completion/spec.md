# Hoàn thiện luồng tài xế

- Khi thiếu phiên, tài xế vào bằng mã dùng một lần. Lỗi chỉ rõ bước cần làm. Phiên hết hạn, gián đoạn mạng và đăng xuất có thông báo khác nhau. Khi nối mạng lại, phiên chỉ mở sau xác nhận từ máy chủ.
- Tài xế tìm phiên bằng mã hoặc ngày giờ đang hiển thị, lọc trạng thái, xem thời lượng và tổng theo loại cảnh báo trên desktop và mobile. Chi tiết vẫn mở và được cập nhật khi thao tác đóng phiên nhận xác nhận.
- Báo cáo giữ dữ liệu theo quyền hiện có và tách giá trị thiếu khỏi số 0. CSV và bản in bảo toàn phạm vi dữ liệu đã lọc cùng bảo vệ thông tin hồ sơ.
