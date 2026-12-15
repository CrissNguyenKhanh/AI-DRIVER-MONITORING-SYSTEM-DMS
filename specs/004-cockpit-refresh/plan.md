# Plan

1. Giữ phần sở hữu camera, quyền mở phiên, bộ điều khiển xác minh và hàng đợi đồng bộ. Chụp baseline của route `/test3`.
2. Làm camera thành khối thao tác chính. Đưa xác minh và các trạng thái chờ/lỗi/cảnh báo vào cùng vùng nhìn. Đổi điều hướng responsive và giữ ngôn ngữ hiện có.
3. Chạy Playwright với camera/API giả lập từ màn hình nhỏ tới desktop. Kiểm tra cấp quyền, lỗi/retry, mất kết nối, cảnh báo, quyền riêng tư, điều hướng và đóng phiên.
