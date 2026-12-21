# Nội dung học tập

Trong `questions.json`, ID câu hỏi có dạng `lớp-bài-số_câu`. Ví dụ: `12-25-1` và `12-25-2` là hai câu cùng có `grade: 12`, `lesson: 25`. Khi thêm câu, chọn số tiếp theo chưa dùng trong bài; không đổi ID các câu cũ khi sắp xếp lại. Câu riêng do giáo viên tạo giữ ID Firestore tự sinh.
Mỗi khối có thư mục grade-10, grade-11, grade-12. Mỗi chương có chapter.json (number, title); mỗi bài có lesson.json (number, title, summary, status, images) và content.md. images là danh sách đường dẫn tương đối như images/hinh.png. Sau khi thêm hoặc sửa dữ liệu, chạy `python scripts/build_content.py` từ thư mục dự án. Markdown hiện hỗ trợ tiêu đề và đoạn văn. Dữ liệu lớp 10 chuyển từ JSON cũ, chưa xác minh với PDF.
