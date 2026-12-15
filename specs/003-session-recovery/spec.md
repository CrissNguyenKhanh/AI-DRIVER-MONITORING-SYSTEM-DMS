# A02 — Khôi phục thao tác đóng phiên

- Khi dừng, tạm dừng, đăng xuất hoặc rời trang, camera dừng theo luồng hiện tại. Yêu cầu đóng phiên chứa tổng cảnh báo cuối và thời lượng đo tại máy.
- Nếu yêu cầu chưa được xác nhận, cùng tài xế và API phục hồi yêu cầu đã lưu sau khi tải lại. Gửi lại cùng snapshot, kể cả khi phản hồi bị mất sau commit. Các tài khoản khác chỉ đọc được trạng thái của chính mình trong ứng dụng.
- Cockpit phân biệt đang gửi, chờ, cần xác thực lại, máy chủ từ chối và đã xác nhận. Nếu trình duyệt chặn lưu, nói rõ dữ liệu chỉ còn trong tab. Lịch sử đang mở đọc lại sau xác nhận.
- Client cũ không gửi elapsed_ms vẫn đóng theo giờ server. Client mới gửi thời lượng theo đồng hồ monotonic tính từ khi mở phiên được xác nhận. Server giới hạn kết quả theo lúc phiên mở và lúc nhận close.
- Không xác nhận đã đóng nếu chỉ nhận HTML/response lỗi hoặc đơn thuần tắt camera. Nếu tiến trình trình duyệt bị kill trước khi lưu intent thì xử lý phiên treo cần cơ chế server riêng.
