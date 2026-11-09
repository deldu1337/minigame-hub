# 1. Nginx가 포함된 기반 이미지
FROM nginx:alpine

# 2. 웹사이트 파일을 Nginx의 정적 콘텐츠 디렉터리에 복사
COPY web/ /usr/share/nginx/html/

# 3. 컨테이너 내부 HTTP 서비스 포트
EXPOSE 80