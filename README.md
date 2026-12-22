# Vật Lý THPT

Giao diện web học Vật Lý THPT theo chương trình Kết nối tri thức.

## Chạy thử

Mở `index.html` trực tiếp trên trình duyệt, hoặc chạy server tĩnh:

```bash
python -m http.server 8000
```

Sau đó truy cập http://localhost:8000.

## Cấu trúc

- `index.html`: trang tổng quan học tập
- `styles.css`: giao diện responsive
- `app.js`: tương tác lọc lớp, nút học và toast thông báo
- `Docs/`: tài liệu gốc của dự án
- `data/content-model.json`: schema bài học và câu hỏi
- `data/sample-content.json`: dữ liệu mẫu, chưa phải nội dung PDF đã kiểm duyệt
- `data/pdf-inventory.json`: inventory 3 PDF, tổng cộng 198 trang
- `scripts/extract_pdf_inventory.py`: kiểm kê PDF và đánh dấu trạng thái OCR

## Trạng thái nội dung PDF

Ba PDF trong `D:/class_002/Pr21_Web/pdf24_đã_chuyển_đổi` là dạng scan/hình ảnh và chưa có lớp văn bản đọc được. Website không tự động công khai nội dung chưa kiểm duyệt. Firebase/backend chưa được thêm vì chưa có thông tin dự án hoặc credential; website hiện chạy độc lập bằng dữ liệu local.
