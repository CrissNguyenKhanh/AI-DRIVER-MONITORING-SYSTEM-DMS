# A01 — Báo cáo cảnh báo HIGH_RISK

- Một đợt HIGH_RISK bắt đầu trong phiên giám sát đang hoạt động tăng tổng high_risk đúng một lần. Trạng thái tạm mất quan sát giữ đợt cũ đến khi có bằng chứng chuyển trạng thái mới.
- Phiên mới đặt baseline riêng. Cảnh báo đã bật trước khi mở phiên không tạo onset mới. Các cảnh báo thành phần vẫn được lưu theo loại.
- Tổng gửi lại và tổng khi đóng phiên giống nhau. Báo cáo và CSV dùng hợp đồng loại cảnh báo hiện có. Số cộng các loại được ghi rõ là tổng theo loại.
