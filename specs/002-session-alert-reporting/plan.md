# Plan

Dùng trạng thái attention từ server, một tracker theo phiên và outbox hiện hữu. Giữ sự kiện tại biên React runtime, và dùng hợp đồng hiện có target_count / final_counts của Flask. Hai dialect DB đã hỗ trợ tổng tăng đơn điệu. Rollback bằng bộ snapshot trước sửa. Không cần migration cho A01.
