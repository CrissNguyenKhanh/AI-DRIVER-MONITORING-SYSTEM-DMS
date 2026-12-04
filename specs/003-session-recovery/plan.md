# Plan

1. Dùng một khóa lưu trữ cho mỗi phiên theo API và driver. Chỉ lưu session id, elapsed_ms và tổng chuẩn hóa. Việc ghi xảy ra đồng bộ trước keepalive POST. Giữ cùng payload khi retry, tuần tự trong tab và backoff với lỗi tạm thời.
2. Đưa thao tác đóng về một điểm trong runtime. Gắn với session đã được cấp quyền và dọn khi rời trang. Sử dụng kiểm tra owner/transaction/terminal lock hiện có ở backend.
3. Bổ sung elapsed_ms tùy chọn tại route end. Staging kiểm tra đủ hai dialect và client cũ. Triển khai backend trước frontend nếu cần thời lượng chính xác khi offline. Schema và đường đọc lịch sử dùng như hiện tại.
4. Kiểm thử queue, route và browser giả lập, ghi giới hạn và bản vá rollback. Đề xuất roadmap kỹ thuật theo hiệu quả có thể đo.
